import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as exec from '@actions/exec';
import {
  addPlainNames,
  build,
  checkBuildWritten,
  checkVersionText,
  verify
} from '../../src/build.js';
import {buildLinux} from '../../src/linux.js';
import {fetchSource} from '../../src/source.js';
import {Inputs} from '../../src/inputs.js';

vi.mock('@actions/exec');
vi.mock('../../src/linux.js');
vi.mock('../../src/source.js');

const COMMIT = '5a2479894de2426ffda278a1b81424cbc90ab5c2';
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

beforeEach(() => {
  vi.resetAllMocks();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spm-test-'));
  process.env.RUNNER_TOOL_CACHE = path.join(tmp, 'tool-cache');
  process.env.RUNNER_TEMP = path.join(tmp, 'temp');
});

afterEach(() => {
  fs.rmSync(tmp, {recursive: true, force: true});
  delete process.env.RUNNER_TOOL_CACHE;
  delete process.env.RUNNER_TEMP;
});

describe('checkVersionText', () => {
  // @lat: [[tests#Building#Checks that python -VV shows the commit]]
  it.each([
    'Python 3.16.0a3+ (heads/main:5a24798, Dec 30 2026, 12:00:00) [GCC 13.3.0]',
    'Python 3.16.0a3+ (heads/main:5a2479894de, Dec 30 2026, 12:00:00)',
    'Python 3.16.0a3+ (main:5a24798) [Clang]'
  ])('accepts %s', text => {
    expect(() => checkVersionText(text, COMMIT)).not.toThrow();
  });

  it.each([
    'Python 3.16.0a3+ (heads/main:1234567, Dec 30 2026, 12:00:00)',
    'Python 3.16.0a3+ (main, Dec 30 2026, 12:00:00)',
    ''
  ])('rejects %s', text => {
    expect(() => checkVersionText(text, COMMIT)).toThrow(
      'python -VV does not show commit 5a2479894de2'
    );
  });
});

describe('checkBuildWritten', () => {
  // @lat: [[tests#Main step#Fails early where no build is written]]
  it('fails for a system with no build', () => {
    expect(() => checkBuildWritten('aix')).toThrow(
      'There is no build for aix. ' +
        'This action builds on Linux, macOS and Windows.'
    );
    for (const platform of ['linux', 'darwin', 'win32']) {
      expect(() => checkBuildWritten(platform)).not.toThrow();
    }
  });
});

describe('addPlainNames', () => {
  // @lat: [[tests#Building#Adds python and pip]]
  it('links python and pip to python3 and pip3', () => {
    fs.writeFileSync(path.join(tmp, 'python3'), '');
    fs.writeFileSync(path.join(tmp, 'pip3'), '');
    addPlainNames(tmp);
    expect(fs.readlinkSync(path.join(tmp, 'python'))).toBe('python3');
    expect(fs.readlinkSync(path.join(tmp, 'pip'))).toBe('pip3');
    // A second call leaves the links alone.
    addPlainNames(tmp);
  });
});

describe('build', () => {
  // @lat: [[tests#Building#Builds into the install folder]]
  it('fetches and builds into the install folder', async () => {
    const dir = path.join(tmp, 'tool-cache', 'cpython-main', 'x64');
    fs.mkdirSync(dir, {recursive: true});
    fs.writeFileSync(path.join(dir, 'old-build'), '');
    vi.mocked(buildLinux).mockImplementation(async (_src, prefix) => {
      fs.mkdirSync(path.join(prefix, 'bin'), {recursive: true});
      fs.writeFileSync(path.join(prefix, 'bin', 'python3'), '');
    });

    await build(COMMIT, INPUTS, dir, 'linux');

    const src = path.join(tmp, 'temp', 'cpython-main-source');
    expect(fetchSource).toHaveBeenCalledWith(COMMIT, src);
    expect(buildLinux).toHaveBeenCalledWith(src, dir, false);
    expect(fs.existsSync(path.join(dir, 'old-build'))).toBe(false);
    expect(fs.readlinkSync(path.join(dir, 'bin', 'python'))).toBe('python3');
  });
});

describe('verify', () => {
  function pythonSays(text: string) {
    vi.mocked(exec.getExecOutput).mockResolvedValue({
      exitCode: 0,
      stdout: text,
      stderr: ''
    });
  }

  // @lat: [[tests#Building#Checks the interpreter]]
  it('checks the commit and imports the modules that need libraries', async () => {
    pythonSays('Python 3.16.0a3+ (heads/main:5a24798, Dec 30 2026)\n');
    const python = await verify('/p', COMMIT, 'linux');
    expect(python).toBe(path.join('/p', 'bin', 'python'));
    expect(exec.getExecOutput).toHaveBeenCalledWith(python, ['-VV']);
    expect(exec.exec).toHaveBeenCalledWith(python, [
      '-I',
      '-c',
      'import bz2, ctypes, lzma, sqlite3, ssl, zlib'
    ]);
  });

  // @lat: [[tests#Building#Fails when the build shows another commit]]
  it('fails when python -VV shows another commit', async () => {
    pythonSays('Python 3.16.0a3+ (heads/main:1234567, Dec 30 2026)\n');
    await expect(verify('/p', COMMIT, 'linux')).rejects.toThrow(
      'python -VV does not show commit'
    );
    expect(exec.exec).not.toHaveBeenCalled();
  });

  it('checks the Homebrew modules on macOS', async () => {
    pythonSays('Python 3.16.0a3+ (heads/main:5a24798, Dec 30 2026)\n');
    await verify('/p', COMMIT, 'darwin');
    expect(vi.mocked(exec.exec).mock.calls[0][1]).toEqual([
      '-I',
      '-c',
      'import bz2, ctypes, lzma, sqlite3, ssl, zlib, _decimal, _gdbm, _zstd'
    ]);
  });

  it('fails when a module does not import', async () => {
    pythonSays('Python 3.16.0a3+ (heads/main:5a24798, Dec 30 2026)\n');
    vi.mocked(exec.exec).mockRejectedValue(new Error('exit code 1'));
    await expect(verify('/p', COMMIT, 'linux')).rejects.toThrow('exit code 1');
  });
});
