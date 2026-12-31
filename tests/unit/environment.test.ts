import * as fs from 'fs';
import * as path from 'path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import * as exec from '@actions/exec';
import {
  formatVersion,
  matcherPath,
  readVersion,
  updateEnvironment,
  VersionInfo
} from '../../src/environment.js';

vi.mock('@actions/exec');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  exportVariable: vi.fn(),
  addPath: vi.fn()
}));

function info(over: Partial<VersionInfo>): VersionInfo {
  return {
    major: 3,
    minor: 16,
    micro: 0,
    releaselevel: 'final',
    serial: 0,
    freethreaded: false,
    userScripts: '/u/Scripts',
    ...over
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  delete process.env.LD_LIBRARY_PATH;
});

describe('formatVersion', () => {
  // @lat: [[tests#Environment#Writes the version like setup-python]]
  it.each([
    [info({}), '3.16.0'],
    [info({releaselevel: 'alpha', serial: 3}), '3.16.0-alpha.3'],
    [info({releaselevel: 'beta', serial: 1}), '3.16.0-beta.1'],
    [info({releaselevel: 'candidate', serial: 2}), '3.16.0-rc.2'],
    [
      info({releaselevel: 'alpha', serial: 3, freethreaded: true}),
      '3.16.0-alpha.3t'
    ],
    [info({micro: 4, freethreaded: true}), '3.16.4t']
  ])('writes %o as %s', (version, text) => {
    expect(formatVersion(version)).toBe(text);
  });
});

describe('readVersion', () => {
  it('reads the version from the interpreter', async () => {
    const want = info({releaselevel: 'alpha', serial: 3});
    vi.mocked(exec.getExecOutput).mockResolvedValue({
      exitCode: 0,
      stdout: JSON.stringify(want) + '\n',
      stderr: ''
    });
    expect(await readVersion('/p/bin/python')).toEqual(want);
    expect(vi.mocked(exec.getExecOutput).mock.calls[0][0]).toBe(
      '/p/bin/python'
    );
  });
});

describe('updateEnvironment', () => {
  function exported(): Record<string, string> {
    return Object.fromEntries(
      vi.mocked(core.exportVariable).mock.calls.map(([k, v]) => [k, `${v}`])
    );
  }

  // @lat: [[tests#Environment#Sets the variables setup-python sets]]
  it('sets the variables and PATH', () => {
    updateEnvironment('/tc/cpython-main/x64', 'darwin', '/u/bin');
    expect(exported()).toEqual({
      pythonLocation: '/tc/cpython-main/x64',
      PKG_CONFIG_PATH: '/tc/cpython-main/x64/lib/pkgconfig',
      Python_ROOT_DIR: '/tc/cpython-main/x64',
      Python2_ROOT_DIR: '/tc/cpython-main/x64',
      Python3_ROOT_DIR: '/tc/cpython-main/x64'
    });
    // addPath puts each folder first, so bin ends up before the root.
    expect(vi.mocked(core.addPath).mock.calls).toEqual([
      ['/tc/cpython-main/x64'],
      [path.join('/tc/cpython-main/x64', 'bin')]
    ]);
  });

  // @lat: [[tests#Environment#Adds lib to LD_LIBRARY_PATH on Linux]]
  it.each([
    [undefined, '/p/lib'],
    ['/other', '/p/lib:/other']
  ])('puts lib first in LD_LIBRARY_PATH %s', (current, want) => {
    if (current) {
      process.env.LD_LIBRARY_PATH = current;
    }
    updateEnvironment('/p', 'linux', '/u/bin');
    expect(exported().LD_LIBRARY_PATH).toBe(want);
  });

  it('leaves LD_LIBRARY_PATH alone when lib is in it', () => {
    process.env.LD_LIBRARY_PATH = '/other:/p/lib';
    updateEnvironment('/p', 'linux', '/u/bin');
    expect(exported().LD_LIBRARY_PATH).toBeUndefined();
  });

  // @lat: [[tests#Environment#Windows gets Scripts on PATH]]
  it('puts Scripts and the user Scripts folder on PATH on Windows', () => {
    updateEnvironment('C:\\tc\\x64', 'win32', 'C:\\u\\Scripts');
    expect(exported().LD_LIBRARY_PATH).toBeUndefined();
    expect(exported().PKG_CONFIG_PATH).toBe('C:\\tc\\x64/lib/pkgconfig');
    expect(vi.mocked(core.addPath).mock.calls).toEqual([
      ['C:\\tc\\x64'],
      [path.join('C:\\tc\\x64', 'Scripts')],
      ['C:\\u\\Scripts']
    ]);
  });
});

describe('matcherPath', () => {
  // @lat: [[tests#Environment#Problem matcher is in the action]]
  it('points from the bundle folder to .github/python.json', () => {
    const file = matcherPath(path.resolve('dist', 'setup'));
    expect(file).toBe(path.resolve('.github', 'python.json'));
    const matcher = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(matcher.problemMatcher[0].owner).toBe('python');
  });
});
