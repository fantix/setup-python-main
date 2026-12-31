import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import {build, prepare, verify} from '../../src/build.js';
import {osRelease, restoreBuild, saveBuild} from '../../src/build-cache.js';
import {Inputs} from '../../src/inputs.js';
import {getInterpreter} from '../../src/interpreter.js';
import {deleteEntries, listEntries} from '../../src/cache-cleanup.js';
import {PIN_VARIABLE} from '../../src/commit.js';
import {readVersion} from '../../src/environment.js';
import {
  InstallRecord,
  RECORD_FILE,
  readRecord,
  writeRecord
} from '../../src/install-record.js';

vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  warning: vi.fn()
}));
vi.mock('../../src/build.js');
vi.mock('../../src/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  readVersion: vi.fn()
}));
vi.mock('../../src/cache-cleanup.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  listEntries: vi.fn(),
  deleteEntries: vi.fn()
}));
vi.mock('../../src/build-cache.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  osRelease: vi.fn(),
  restoreBuild: vi.fn(),
  saveBuild: vi.fn()
}));

const COMMIT = 'a'.repeat(40);
const INPUTS: Inputs = {
  architecture: 'x64',
  freethreaded: false,
  cache: '',
  cacheDependencyPath: '',
  pipVersion: '',
  updateEnvironment: true,
  token: ''
};

let tmp: string;
let dir: string;
const order: string[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  order.length = 0;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spm-test-'));
  process.env.RUNNER_TOOL_CACHE = tmp;
  dir = path.join(tmp, 'cpython-main', 'x64');
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'old-build'), '');
  vi.mocked(osRelease).mockResolvedValue('ubuntu-26.04');
  vi.mocked(prepare).mockImplementation(async () => {
    order.push('prepare');
  });
  vi.mocked(build).mockImplementation(async () => {
    order.push('build');
  });
  vi.mocked(verify).mockImplementation(async () => {
    order.push('verify');
    return '/python';
  });
  vi.mocked(saveBuild).mockImplementation(async () => {
    // The record stays out of the cache entry, so a restore that stops
    // halfway leaves no record behind.
    expect(readRecord(dir)).toBeUndefined();
    order.push('save');
    return true;
  });
  vi.mocked(readVersion).mockResolvedValue({
    major: 3,
    minor: 16,
    micro: 0,
    releaselevel: 'alpha',
    serial: 3,
    freethreaded: false,
    userScripts: ''
  });
  vi.mocked(listEntries).mockImplementation(async () => {
    order.push('list');
    return undefined;
  });
  vi.mocked(deleteEntries).mockImplementation(async (_token, entries) => {
    order.push(`delete ${entries.map(e => e.id).join(',')}`);
  });
});

// Entries the list finds: ours, an older commit and another variant.
function cacheHolds(key: string) {
  const variant = key.slice(0, key.length - `-r1-${COMMIT}`.length);
  vi.mocked(listEntries).mockImplementation(async (_token, prefix) => {
    order.push('list');
    expect(prefix).toBe(`${variant}-`);
    return [
      {id: 1, key},
      {id: 2, key: `${variant}-r1-${'b'.repeat(40)}`},
      {id: 3, key: `${variant}-r1-${'c'.repeat(40)}`}
    ];
  });
}

afterEach(() => {
  fs.rmSync(tmp, {recursive: true, force: true});
  delete process.env.RUNNER_TOOL_CACHE;
  delete process.env[PIN_VARIABLE];
});

// What a build of COMMIT in this test writes into the install folder.
const RECORD: InstallRecord = {
  commit: COMMIT,
  recipe: 'r1',
  osRelease: 'ubuntu-26.04',
  arch: 'x64',
  freethreaded: false,
  version: '3.16.0-alpha.3',
  source: 'build',
  installedAt: '2026-01-02T03:04:05.000Z'
};

describe('getInterpreter', () => {
  // @lat: [[tests#Install folder reuse#Uses a folder that holds the build]]
  it('uses the install folder when it holds this build', async () => {
    writeRecord(dir, RECORD);
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result).toMatchObject({dir, python: '/python', cacheHit: true});
    expect(result.info.serial).toBe(3);
    expect(order).toEqual(['prepare', 'verify']);
    // Not written again.
    expect(readRecord(dir)).toEqual(RECORD);
    expect(fs.existsSync(path.join(dir, 'old-build'))).toBe(true);
    expect(restoreBuild).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Install folder reuse#Replaces a folder with another build]]
  it('replaces the install folder when it holds another build', async () => {
    writeRecord(dir, {...RECORD, commit: 'b'.repeat(40)});
    vi.mocked(restoreBuild).mockImplementation(async () => {
      expect(fs.existsSync(path.join(dir, 'old-build'))).toBe(false);
      order.push('restore');
      return true;
    });
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result.cacheHit).toBe(true);
    expect(order).toEqual(['prepare', 'restore', 'verify']);
    expect(readRecord(dir)).toMatchObject({commit: COMMIT, source: 'cache'});
  });

  // @lat: [[tests#Install folder reuse#Replaces a folder that does not work]]
  it('replaces the install folder when its build does not work', async () => {
    writeRecord(dir, RECORD);
    vi.mocked(verify).mockImplementationOnce(async () => {
      order.push('verify');
      throw new Error('no ssl');
    });
    vi.mocked(restoreBuild).mockImplementation(async () => {
      expect(fs.existsSync(path.join(dir, 'old-build'))).toBe(false);
      order.push('restore');
      return true;
    });
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result.cacheHit).toBe(true);
    expect(core.warning).toHaveBeenCalledWith(
      expect.stringContaining('does not work, so it is replaced: no ssl')
    );
    expect(order).toEqual(['prepare', 'verify', 'restore', 'verify']);
  });

  // @lat: [[tests#Install folder reuse#Records the build]]
  it('records a build after the save', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(false);
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    const record = readRecord(dir);
    expect(record).toEqual({...RECORD, installedAt: expect.any(String)});
    expect(Date.parse(record!.installedAt)).not.toBeNaN();
    expect(fs.existsSync(path.join(dir, RECORD_FILE))).toBe(true);
    expect(result.info.serial).toBe(3);
  });

  // @lat: [[tests#Install folder reuse#Records a restored build]]
  it('records a restored build after the check', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(true);
    await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(readRecord(dir)).toEqual({
      ...RECORD,
      source: 'cache',
      installedAt: expect.any(String)
    });
  });

  it('records the rebuild, not a restored build that does not work', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(true);
    vi.mocked(verify).mockImplementationOnce(async () => {
      // Nothing is recorded before the check.
      expect(readRecord(dir)).toBeUndefined();
      throw new Error('broken');
    });
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result.cacheHit).toBe(false);
    expect(readRecord(dir)).toMatchObject({source: 'build'});
  });

  it('leaves no record when the build does not work', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(true);
    vi.mocked(verify).mockRejectedValue(new Error('broken'));
    await expect(getInterpreter(COMMIT, INPUTS, 'linux')).rejects.toThrow(
      'broken'
    );
    expect(readRecord(dir)).toBeUndefined();
  });

  // @lat: [[tests#Install folder reuse#A failed record only warns]]
  it('only warns when the record cannot be written', async () => {
    vi.mocked(restoreBuild).mockImplementation(async () => {
      // A file where the install folder should be makes the write fail.
      fs.rmSync(dir, {recursive: true, force: true});
      fs.writeFileSync(dir, '');
      return true;
    });
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result.cacheHit).toBe(true);
    expect(core.warning).toHaveBeenCalledWith(
      expect.stringContaining('Could not record the build')
    );
    expect(deleteEntries).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Build cache#A hit skips the build]]
  it('uses a cached build that works', async () => {
    vi.mocked(restoreBuild).mockImplementation(async () => {
      // The folder is emptied before the restore.
      expect(fs.existsSync(path.join(dir, 'old-build'))).toBe(false);
      order.push('restore');
      return true;
    });
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result).toMatchObject({dir, python: '/python', cacheHit: true});
    expect(order).toEqual(['prepare', 'restore', 'verify']);
    const key = vi.mocked(restoreBuild).mock.calls[0][1];
    expect(key).toMatch(/^setup-python-main-build-ubuntu-26\.04-x64-/);
    expect(key.endsWith(`-r1-${COMMIT}`)).toBe(true);
  });

  // @lat: [[tests#Build cache#A miss builds and saves at once]]
  it('builds, checks and saves on a miss', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(false);
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result).toMatchObject({dir, python: '/python', cacheHit: false});
    expect(order).toEqual(['prepare', 'list', 'build', 'verify', 'save']);
    expect(saveBuild).toHaveBeenCalledWith(
      dir,
      vi.mocked(restoreBuild).mock.calls[0][1]
    );
  });

  // @lat: [[tests#Build cache#A broken cached build is a miss]]
  it('builds again when the cached build does not work', async () => {
    vi.mocked(restoreBuild).mockImplementation(async () => {
      order.push('restore');
      return true;
    });
    vi.mocked(verify)
      .mockImplementationOnce(async () => {
        order.push('verify');
        throw new Error('ssl does not import');
      })
      .mockImplementation(async () => {
        order.push('verify');
        return '/python';
      });
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result.cacheHit).toBe(false);
    expect(order).toEqual([
      'prepare',
      'restore',
      'verify',
      'list',
      'build',
      'verify',
      'save'
    ]);
    expect(core.warning).toHaveBeenCalledWith(
      expect.stringContaining('ssl does not import')
    );
  });

  it('does not save a build that does not work', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(false);
    vi.mocked(verify).mockRejectedValue(new Error('broken'));
    await expect(getInterpreter(COMMIT, INPUTS, 'linux')).rejects.toThrow(
      'broken'
    );
    expect(saveBuild).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Cache cleanup#Lists before the build and deletes after the save]]
  it('deletes older entries of the variant after the save', async () => {
    vi.mocked(restoreBuild).mockImplementation(async (_dir, key) => {
      cacheHolds(key);
      return false;
    });
    await getInterpreter(COMMIT, {...INPUTS, token: 'tok'}, 'linux');
    expect(order).toEqual([
      'prepare',
      'list',
      'build',
      'verify',
      'save',
      'delete 2,3'
    ]);
    expect(vi.mocked(listEntries).mock.calls[0][0]).toBe('tok');
  });

  // @lat: [[tests#Cache cleanup#Deletes nothing without a saved copy]]
  it.each([
    [
      'the save is refused',
      () => vi.mocked(saveBuild).mockResolvedValue(false)
    ],
    [
      'the build fails',
      () => vi.mocked(build).mockRejectedValue(new Error('make failed'))
    ]
  ])('deletes nothing when %s', async (_name, setup) => {
    vi.mocked(restoreBuild).mockImplementation(async (_dir, key) => {
      cacheHolds(key);
      return false;
    });
    setup();
    await getInterpreter(COMMIT, INPUTS, 'linux').catch(() => {});
    expect(deleteEntries).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Cache cleanup#Replaces a broken entry]]
  it('deletes a broken entry with our key before saving again', async () => {
    vi.mocked(restoreBuild).mockImplementation(async (_dir, key) => {
      cacheHolds(key);
      order.push('restore');
      return true;
    });
    vi.mocked(verify)
      .mockImplementationOnce(async () => {
        order.push('verify');
        throw new Error('broken');
      })
      .mockImplementation(async () => {
        order.push('verify');
        return '/python';
      });
    await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(order).toEqual([
      'prepare',
      'restore',
      'verify',
      'list',
      'delete 1',
      'build',
      'verify',
      'save',
      'delete 2,3'
    ]);
  });

  it('still builds and saves when the list fails after a broken hit', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(true);
    vi.mocked(verify)
      .mockRejectedValueOnce(new Error('broken'))
      .mockResolvedValue('/python');
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result.cacheHit).toBe(false);
    expect(saveBuild).toHaveBeenCalled();
    expect(deleteEntries).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Cache cleanup#A pinned commit cleans nothing]]
  it('does not clean up when the commit is pinned', async () => {
    process.env[PIN_VARIABLE] = COMMIT;
    vi.mocked(restoreBuild).mockResolvedValue(false);
    await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(listEntries).not.toHaveBeenCalled();
    expect(deleteEntries).not.toHaveBeenCalled();
  });
});
