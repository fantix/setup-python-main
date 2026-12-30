import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as exec from '@actions/exec';
import {findCommit, PIN_VARIABLE} from '../../src/commit.js';

vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  info: vi.fn()
}));
vi.mock('@actions/exec');

const SHA_API = 'a'.repeat(40);
const SHA_GIT = 'b'.repeat(40);
const SHA_PIN = 'c'.repeat(40);

const fetchMock = vi.fn();

function apiAnswers(status: number, body: string) {
  fetchMock.mockResolvedValue(new Response(body, {status}));
}

function gitAnswers(stdout: string) {
  vi.mocked(exec.getExecOutput).mockResolvedValue({
    exitCode: 0,
    stdout,
    stderr: ''
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  delete process.env[PIN_VARIABLE];
  delete process.env.GITHUB_SERVER_URL;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env[PIN_VARIABLE];
  delete process.env.GITHUB_SERVER_URL;
});

describe('findCommit', () => {
  // @lat: [[tests#Finding the commit#Asks the GitHub API first]]
  it('asks the GitHub API with the token', async () => {
    apiAnswers(200, SHA_API);
    expect(await findCommit('the-token')).toBe(SHA_API);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://api.github.com/repos/python/cpython/commits/main'
    );
    expect(init.headers.Authorization).toBe('Bearer the-token');
    expect(init.headers.Accept).toBe('application/vnd.github.sha');
    expect(exec.getExecOutput).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Finding the commit#Works without a token]]
  it('sends no Authorization header without a token', async () => {
    apiAnswers(200, SHA_API);
    expect(await findCommit('')).toBe(SHA_API);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  // @lat: [[tests#Finding the commit#Falls back to git ls-remote]]
  it.each([
    ['an error status', () => apiAnswers(403, 'rate limited')],
    ['a body that is not a hash', () => apiAnswers(200, '<html>')],
    ['a network error', () => fetchMock.mockRejectedValue(new Error('down'))],
    [
      'a timeout',
      () =>
        fetchMock.mockRejectedValue(
          new DOMException('The operation timed out.', 'TimeoutError')
        )
    ]
  ])('falls back to git ls-remote on %s', async (_name, setup) => {
    setup();
    gitAnswers(`${SHA_GIT}\trefs/heads/main\n`);
    expect(await findCommit('the-token')).toBe(SHA_GIT);
    expect(exec.getExecOutput).toHaveBeenCalledWith(
      'git',
      ['ls-remote', 'https://github.com/python/cpython.git', 'refs/heads/main'],
      expect.anything()
    );
  });

  // @lat: [[tests#Finding the commit#Times out a slow API]]
  it('gives the API request a timeout', async () => {
    apiAnswers(200, SHA_API);
    await findCommit('');
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  // @lat: [[tests#Finding the commit#Keeps the token on its server]]
  it('sends no token to github.com from another server', async () => {
    process.env.GITHUB_SERVER_URL = 'https://ghes.example.com';
    apiAnswers(200, SHA_API);
    await findCommit('the-token');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  // @lat: [[tests#Finding the commit#Fails when both ways fail]]
  it.each([
    [
      'git lists nothing',
      () => gitAnswers(''),
      'git ls-remote did not list refs/heads/main.'
    ],
    [
      'git fails',
      () =>
        vi.mocked(exec.getExecOutput).mockResolvedValue({
          exitCode: 128,
          stdout: '',
          stderr: 'fatal: unable to access\n'
        }),
      'git ls-remote failed with exit code 128: fatal: unable to access'
    ]
  ])('fails when the API fails and %s', async (_name, setup, message) => {
    apiAnswers(500, '');
    setup();
    await expect(findCommit('')).rejects.toThrow(message);
  });

  // @lat: [[tests#Finding the commit#Shortens a bad answer]]
  it('cuts a long bad answer short in the error', async () => {
    apiAnswers(200, 'x'.repeat(5000));
    gitAnswers('z'.repeat(5000) + '\trefs/heads/main');
    await expect(findCommit('')).rejects.toThrow(
      `git ls-remote gave "${'z'.repeat(100)}", not a commit hash.`
    );
  });

  // @lat: [[tests#Finding the commit#A pin skips the lookup]]
  it('uses the pinned commit without asking anyone', async () => {
    process.env[PIN_VARIABLE] = SHA_PIN.toUpperCase();
    expect(await findCommit('the-token')).toBe(SHA_PIN);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(exec.getExecOutput).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Finding the commit#Rejects a bad pin]]
  it('rejects a pin that is not a full hash', async () => {
    process.env[PIN_VARIABLE] = 'abc123';
    await expect(findCommit('')).rejects.toThrow(
      `${PIN_VARIABLE} gave "abc123", not a commit hash.`
    );
  });
});
