import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {describe, expect, it, vi} from 'vitest';
import * as exec from '@actions/exec';
import {fetchSource} from '../../src/source.js';

vi.mock('@actions/exec');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  startGroup: vi.fn(),
  endGroup: vi.fn()
}));

describe('fetchSource', () => {
  // @lat: [[tests#Building#Fetches one commit as branch main]]
  it('fetches only that commit and checks it out as main', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spm-src-'));
    fs.writeFileSync(path.join(dir, 'stale'), '');
    const sha = 'a'.repeat(40);
    await fetchSource(sha, dir);
    expect(fs.existsSync(path.join(dir, 'stale'))).toBe(false);
    expect(vi.mocked(exec.exec).mock.calls.map(c => c[1])).toEqual([
      ['init', '--quiet'],
      [
        'fetch',
        '--quiet',
        '--depth=1',
        '--no-tags',
        'https://github.com/python/cpython.git',
        sha
      ],
      ['checkout', '--quiet', '-B', 'main', 'FETCH_HEAD']
    ]);
    fs.rmSync(dir, {recursive: true, force: true});
  });
});
