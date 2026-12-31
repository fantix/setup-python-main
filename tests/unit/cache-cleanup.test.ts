import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import {
  CacheEntry,
  deleteEntries,
  listEntries,
  staleEntries
} from '../../src/cache-cleanup.js';

vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  info: vi.fn()
}));

const VARIANT = 'setup-python-main-build-ubuntu-26.04-x64-default-0123456789ab';
const OURS = `${VARIANT}-r1-${'a'.repeat(40)}`;
const fetchMock = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  process.env.GITHUB_REPOSITORY = 'owner/repo';
  process.env.GITHUB_API_URL = 'https://api.example.com';
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GITHUB_REPOSITORY;
  delete process.env.GITHUB_API_URL;
});

function page(keys: string[], start = 1): Response {
  const actions_caches = keys.map((key, i) => ({id: start + i, key, ref: 'x'}));
  return new Response(JSON.stringify({actions_caches}), {status: 200});
}

describe('staleEntries', () => {
  // @lat: [[tests#Cache cleanup#Deletes only older entries of the variant]]
  it('picks the same variant with another commit or recipe', () => {
    const entries: CacheEntry[] = [
      {id: 1, key: OURS},
      {id: 2, key: `${VARIANT}-r1-${'b'.repeat(40)}`},
      {id: 3, key: `${VARIANT}-r0-${'a'.repeat(40)}`},
      {id: 4, key: `${VARIANT}0-r1-${'b'.repeat(40)}`},
      {id: 5, key: `${VARIANT.replace('x64', 'arm64')}-r1-${'b'.repeat(40)}`},
      {id: 6, key: `${VARIANT}-something-else`},
      {id: 7, key: `${VARIANT}-r2-${'b'.repeat(40)}`}
    ];
    expect(staleEntries(entries, VARIANT, OURS).map(e => e.id)).toEqual([2, 3]);
  });
});

describe('listEntries', () => {
  // @lat: [[tests#Cache cleanup#Lists every page]]
  it('lists by key prefix on every branch, page by page', async () => {
    const first = Array.from({length: 100}, (_, i) => `${VARIANT}-k${i}`);
    fetchMock
      .mockResolvedValueOnce(page(first))
      .mockResolvedValueOnce(page([`${VARIANT}-last`], 101));
    const entries = await listEntries('tok', `${VARIANT}-`);
    expect(entries).toHaveLength(101);
    expect(entries?.[100]).toEqual({id: 101, key: `${VARIANT}-last`});
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://api.example.com/repos/owner/repo/actions/caches?' +
        new URLSearchParams({key: `${VARIANT}-`, per_page: '100', page: '1'})
    );
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(fetchMock.mock.calls[1][0]).toContain('page=2');
  });

  it('stops after ten pages', async () => {
    const full = Array.from({length: 100}, (_, i) => `${VARIANT}-k${i}`);
    fetchMock.mockImplementation(async () => page(full));
    expect(await listEntries('tok', VARIANT)).toHaveLength(1000);
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  // @lat: [[tests#Cache cleanup#Skips cleanup without permission]]
  it.each([
    ['no token', '', () => {}],
    [
      'a 403',
      'tok',
      () => fetchMock.mockResolvedValue(new Response('', {status: 403}))
    ],
    [
      'a network error',
      'tok',
      () => fetchMock.mockRejectedValue(new Error('down'))
    ],
    [
      'a 401',
      'tok',
      () => fetchMock.mockResolvedValue(new Response('', {status: 401}))
    ],
    [
      'a 500',
      'tok',
      () => fetchMock.mockResolvedValue(new Response('', {status: 500}))
    ],
    [
      'no repository',
      'tok',
      () => {
        delete process.env.GITHUB_REPOSITORY;
      }
    ]
  ])('gives up quietly on %s', async (_name, token, setup) => {
    setup();
    expect(await listEntries(token, VARIANT)).toBeUndefined();
  });
});

describe('deleteEntries', () => {
  // @lat: [[tests#Cache cleanup#An entry already gone is fine]]
  it('deletes by id and accepts an entry that is already gone', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(null, {status: 204}))
      .mockResolvedValueOnce(new Response('', {status: 404}));
    await deleteEntries('tok', [
      {id: 7, key: 'a'},
      {id: 8, key: 'b'}
    ]);
    expect(fetchMock.mock.calls.map(c => [c[0], c[1].method])).toEqual([
      ['https://api.example.com/repos/owner/repo/actions/caches/7', 'DELETE'],
      ['https://api.example.com/repos/owner/repo/actions/caches/8', 'DELETE']
    ]);
    expect(core.info).toHaveBeenCalledWith('Deleted old build cache entry b');
  });

  it('stops at the first 403 and never throws', async () => {
    fetchMock.mockResolvedValue(new Response('', {status: 403}));
    await deleteEntries('tok', [
      {id: 7, key: 'a'},
      {id: 8, key: 'b'}
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('goes on after a network error', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(new Response(null, {status: 204}));
    await deleteEntries('tok', [
      {id: 7, key: 'a'},
      {id: 8, key: 'b'}
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
