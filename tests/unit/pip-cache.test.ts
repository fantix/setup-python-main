import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as cache from '@actions/cache';
import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as glob from '@actions/glob';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {CACHE_NAME_VARIABLE} from '../../src/build-cache.js';
import {
  checkCache,
  dependencyHash,
  pipCacheDir,
  pipCacheKeys,
  PipKeyParts,
  restorePipCache,
  savePipCache,
  State
} from '../../src/pip-cache.js';
import {runPost} from '../../src/post.js';
import {setInputs} from './helpers.js';

vi.mock('@actions/cache');
vi.mock('@actions/exec');
vi.mock('@actions/glob');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  info: vi.fn(),
  warning: vi.fn(),
  setOutput: vi.fn(),
  setFailed: vi.fn(),
  saveState: vi.fn(),
  getState: vi.fn()
}));

const PARTS: PipKeyParts = {
  osRelease: 'ubuntu-26.04',
  arch: 'x64',
  version: '3.16.0-alpha.3',
  hash: 'f00d'
};
const RESTORE_KEY =
  'setup-python-main-pip-ubuntu-26.04-x64-python-3.16.0-alpha.3-';
const PRIMARY_KEY = `${RESTORE_KEY}f00d`;

// What the main step saved, as the post step reads it back.
function setState(values: Partial<Record<State, string>>): void {
  vi.mocked(core.getState).mockImplementation(
    name => values[name as State] ?? ''
  );
}

function pipSays(exitCode: number, stdout: string, stderr = ''): void {
  vi.mocked(exec.getExecOutput).mockResolvedValue({exitCode, stdout, stderr});
}

let tmp = '';
let clear = () => {};

beforeEach(() => {
  vi.resetAllMocks();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pip-cache-'));
});

afterEach(() => {
  delete process.env[CACHE_NAME_VARIABLE];
  fs.rmSync(tmp, {recursive: true, force: true});
  clear();
});

describe('checkCache', () => {
  // @lat: [[tests#Dependency cache#Only pip is supported]]
  it('accepts pip or nothing and rejects the rest', () => {
    expect(checkCache('')).toBe('');
    expect(checkCache('pip')).toBe('pip');
    for (const name of ['poetry', 'pipenv', 'Pip']) {
      expect(() => checkCache(name)).toThrow(
        `Caching for '${name}' is not supported. This action only caches pip.`
      );
    }
  });
});

describe('dependencyHash', () => {
  // @lat: [[tests#Dependency cache#Hashes the dependency files]]
  it('hashes requirements.txt by default', async () => {
    vi.mocked(glob.hashFiles).mockResolvedValue('abc');
    expect(await dependencyHash('')).toBe('abc');
    expect(glob.hashFiles).toHaveBeenCalledWith('**/requirements.txt');
  });

  it('hashes the given path, then falls back to pyproject.toml', async () => {
    vi.mocked(glob.hashFiles).mockImplementation(async pattern =>
      pattern === '**/pyproject.toml' ? 'def' : ''
    );
    expect(await dependencyHash('a.txt\nb.txt')).toBe('def');
    expect(glob.hashFiles).toHaveBeenCalledWith('a.txt\nb.txt');
  });

  // @lat: [[tests#Dependency cache#Fails without dependency files]]
  it('fails when no file matches', async () => {
    vi.mocked(glob.hashFiles).mockResolvedValue('');
    await expect(dependencyHash('a.txt\nb.txt')).rejects.toThrow(
      'matched [a.txt,b.txt or **/pyproject.toml] for pip'
    );
  });
});

describe('pipCacheKeys', () => {
  // @lat: [[tests#Dependency cache#Key has the version but no commit]]
  it('builds the keys from the system, the version and the hash', () => {
    expect(pipCacheKeys(PARTS)).toEqual({
      primaryKey: PRIMARY_KEY,
      restoreKey: RESTORE_KEY
    });
    // A free-threaded build must not restore the default one's cache, and
    // the other way round.
    const ft = pipCacheKeys({...PARTS, version: '3.16.0-alpha.3t'});
    expect(ft.primaryKey.startsWith(RESTORE_KEY)).toBe(false);
    expect(PRIMARY_KEY.startsWith(ft.restoreKey)).toBe(false);
  });

  it('adds the test cache name', () => {
    process.env[CACHE_NAME_VARIABLE] = 'e2e-1';
    expect(pipCacheKeys(PARTS).restoreKey).toBe(
      'setup-python-main-pip-e2e-1-ubuntu-26.04-x64-python-3.16.0-alpha.3-'
    );
  });
});

describe('pipCacheDir', () => {
  // @lat: [[tests#Dependency cache#Asks the interpreter for the cache folder]]
  it('asks pip in the interpreter that was set up', async () => {
    pipSays(0, '/home/u/.cache/pip\n');
    expect(await pipCacheDir('/p/bin/python')).toBe('/home/u/.cache/pip');
    expect(exec.getExecOutput).toHaveBeenCalledWith(
      '/p/bin/python',
      ['-I', '-m', 'pip', 'cache', 'dir'],
      {ignoreReturnCode: true, silent: true}
    );
  });

  it('expands ~', async () => {
    pipSays(0, '~/pip\n');
    expect(await pipCacheDir('python')).toBe(path.join(os.homedir(), 'pip'));
  });

  it('fails when pip fails', async () => {
    pipSays(1, '', 'cache is disabled\n');
    await expect(pipCacheDir('python')).rejects.toThrow(
      'Could not get the pip cache folder: cache is disabled'
    );
  });
});

describe('restorePipCache', () => {
  beforeEach(() => {
    pipSays(0, '/c/pip\n');
  });

  // @lat: [[tests#Dependency cache#Restores and sets cache-hit]]
  it('sets cache-hit to true only on the exact key', async () => {
    vi.mocked(cache.restoreCache).mockResolvedValue(PRIMARY_KEY);
    await restorePipCache('python', PARTS);
    expect(cache.restoreCache).toHaveBeenCalledWith(['/c/pip'], PRIMARY_KEY, [
      RESTORE_KEY
    ]);
    expect(core.saveState).toHaveBeenCalledWith(State.PATHS, ['/c/pip']);
    expect(core.saveState).toHaveBeenCalledWith(State.PRIMARY_KEY, PRIMARY_KEY);
    expect(core.saveState).toHaveBeenCalledWith(State.MATCHED_KEY, PRIMARY_KEY);
    expect(core.setOutput).toHaveBeenCalledWith('cache-hit', true);
  });

  it('sets cache-hit to false on a restore key match', async () => {
    vi.mocked(cache.restoreCache).mockResolvedValue(`${RESTORE_KEY}0ld`);
    await restorePipCache('python', PARTS);
    expect(core.saveState).toHaveBeenCalledWith(
      State.MATCHED_KEY,
      `${RESTORE_KEY}0ld`
    );
    expect(core.setOutput).toHaveBeenCalledWith('cache-hit', false);
  });

  it('sets cache-hit to false on a miss', async () => {
    vi.mocked(cache.restoreCache).mockResolvedValue(undefined);
    await restorePipCache('python', PARTS);
    expect(core.saveState).not.toHaveBeenCalledWith(
      State.MATCHED_KEY,
      expect.anything()
    );
    expect(core.setOutput).toHaveBeenCalledWith('cache-hit', false);
  });

  // @lat: [[tests#Dependency cache#A failed restore only warns]]
  it('only warns when the restore fails', async () => {
    vi.mocked(cache.restoreCache).mockRejectedValue(new Error('down'));
    await restorePipCache('python', PARTS);
    expect(core.warning).toHaveBeenCalledWith(
      'Could not restore the pip cache: down'
    );
    expect(core.setOutput).toHaveBeenCalledWith('cache-hit', false);
    expect(core.saveState).not.toHaveBeenCalledWith(
      State.PRIMARY_KEY,
      expect.anything()
    );
  });
});

describe('savePipCache', () => {
  // @lat: [[tests#Dependency cache#Saves unless the exact key was restored]]
  it('saves on a miss', async () => {
    setState({[State.PATHS]: JSON.stringify([tmp]), [State.PRIMARY_KEY]: 'k'});
    vi.mocked(cache.saveCache).mockResolvedValue(7);
    await savePipCache();
    expect(cache.saveCache).toHaveBeenCalledWith([tmp], 'k');
  });

  it('does not save after an exact hit', async () => {
    setState({
      [State.PATHS]: JSON.stringify([tmp]),
      [State.PRIMARY_KEY]: 'k',
      [State.MATCHED_KEY]: 'k'
    });
    await savePipCache();
    expect(cache.saveCache).not.toHaveBeenCalled();
  });

  it('does not save when the restore failed or never ran', async () => {
    setState({[State.PATHS]: JSON.stringify([tmp])});
    await savePipCache();
    expect(cache.saveCache).not.toHaveBeenCalled();
  });

  it('warns when the folder does not exist', async () => {
    const missing = path.join(tmp, 'missing');
    setState({
      [State.PATHS]: JSON.stringify([missing]),
      [State.PRIMARY_KEY]: 'k'
    });
    await savePipCache();
    expect(cache.saveCache).not.toHaveBeenCalled();
    expect(core.warning).toHaveBeenCalledWith(expect.stringContaining(missing));
  });

  // @lat: [[tests#Dependency cache#A failed save only warns]]
  it('only warns when the save fails', async () => {
    setState({[State.PATHS]: JSON.stringify([tmp]), [State.PRIMARY_KEY]: 'k'});
    vi.mocked(cache.saveCache).mockRejectedValue(new Error('full'));
    await savePipCache();
    expect(core.warning).toHaveBeenCalledWith(
      'Could not save the pip cache: full'
    );
    expect(core.setFailed).not.toHaveBeenCalled();
  });
});

describe('runPost', () => {
  // @lat: [[tests#Dependency cache#Post step needs the cache input]]
  it('saves only when the cache input is set', async () => {
    setState({[State.PATHS]: JSON.stringify([tmp]), [State.PRIMARY_KEY]: 'k'});
    clear = setInputs();
    await runPost();
    expect(cache.saveCache).not.toHaveBeenCalled();
    clear();
    clear = setInputs({cache: 'pip'});
    await runPost();
    expect(cache.saveCache).toHaveBeenCalledWith([tmp], 'k');
  });
});
