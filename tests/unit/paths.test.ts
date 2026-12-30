import * as path from 'path';
import {afterEach, describe, expect, it} from 'vitest';
import {installDir, pythonPath} from '../../src/paths.js';

afterEach(() => {
  delete process.env.RUNNER_TOOL_CACHE;
});

describe('installDir', () => {
  // @lat: [[tests#Building#Install folder has no version in it]]
  it('is the tool cache, cpython-main and the arch', () => {
    process.env.RUNNER_TOOL_CACHE = '/tc';
    expect(installDir('x64', false)).toBe(
      path.join('/tc', 'cpython-main', 'x64')
    );
    expect(installDir('arm64', true)).toBe(
      path.join('/tc', 'cpython-main', 'arm64-freethreaded')
    );
  });

  it('fails without a tool cache', () => {
    expect(() => installDir('x64', false)).toThrow(
      'RUNNER_TOOL_CACHE is not set'
    );
  });
});

describe('pythonPath', () => {
  it('is bin/python, or python.exe on Windows', () => {
    expect(pythonPath('/p', 'linux')).toBe(path.join('/p', 'bin', 'python'));
    expect(pythonPath('/p', 'win32')).toBe(path.join('/p', 'python.exe'));
  });
});
