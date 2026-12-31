import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import {build, prepare, verify} from '../../src/build.js';
import {osRelease, restoreBuild, saveBuild} from '../../src/build-cache.js';
import {Inputs} from '../../src/inputs.js';
import {getInterpreter} from '../../src/interpreter.js';

vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  warning: vi.fn()
}));
vi.mock('../../src/build.js');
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
    order.push('save');
    return true;
  });
});

afterEach(() => {
  fs.rmSync(tmp, {recursive: true, force: true});
  delete process.env.RUNNER_TOOL_CACHE;
});

describe('getInterpreter', () => {
  // @lat: [[tests#Build cache#A hit skips the build]]
  it('uses a cached build that works', async () => {
    vi.mocked(restoreBuild).mockImplementation(async () => {
      // The folder is emptied before the restore.
      expect(fs.existsSync(path.join(dir, 'old-build'))).toBe(false);
      order.push('restore');
      return true;
    });
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result).toEqual({dir, python: '/python', cacheHit: true});
    expect(order).toEqual(['prepare', 'restore', 'verify']);
    const key = vi.mocked(restoreBuild).mock.calls[0][1];
    expect(key).toMatch(/^setup-python-main-build-ubuntu-26\.04-x64-/);
    expect(key.endsWith(`-r1-${COMMIT}`)).toBe(true);
  });

  // @lat: [[tests#Build cache#A miss builds and saves at once]]
  it('builds, checks and saves on a miss', async () => {
    vi.mocked(restoreBuild).mockResolvedValue(false);
    const result = await getInterpreter(COMMIT, INPUTS, 'linux');
    expect(result).toEqual({dir, python: '/python', cacheHit: false});
    expect(order).toEqual(['prepare', 'build', 'verify', 'save']);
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
});
