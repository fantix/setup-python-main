import * as path from 'path';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import * as exec from '@actions/exec';
import {buildDir, buildWindows, layoutArgs} from '../../src/windows.js';

vi.mock('@actions/exec');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  startGroup: vi.fn(),
  endGroup: vi.fn()
}));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('layoutArgs', () => {
  // @lat: [[tests#Building#Lays out the Windows install]]
  it('includes what make install ships on Linux and macOS', () => {
    expect(layoutArgs('S', 'B', 'P', false)).toEqual([
      path.join('S', 'Platforms', 'Windows', 'layout'),
      '--source',
      'S',
      '--build',
      'B',
      '--copy',
      'P',
      '--include-stable',
      '--include-tcltk',
      '--include-idle',
      '--include-tests',
      '--include-venv',
      '--include-dev',
      '--include-alias',
      '--include-alias3'
    ]);
  });

  it('adds the free-threaded binaries for a free-threaded build', () => {
    expect(layoutArgs('S', 'B', 'P', true)).toContain('--include-freethreaded');
  });
});

describe('buildWindows', () => {
  // @lat: [[tests#Building#Builds on Windows with build.bat]]
  it('builds, lays out and installs pip', async () => {
    await buildWindows('S', 'P', false);
    const calls = vi.mocked(exec.exec).mock.calls;
    const build = path.join('S', 'PCbuild', 'amd64');
    expect(calls[0][0]).toBe(
      path.join('S', 'Platforms', 'Windows', 'build.bat')
    );
    expect(calls[0][1]).toEqual(['-e', '-p', 'x64', '-c', 'Release']);
    expect(calls[1][0]).toBe(path.join(build, 'python.exe'));
    expect(calls[1][1]).toEqual(layoutArgs('S', build, 'P', false));
    expect(calls[2]).toEqual([
      path.join('P', 'python.exe'),
      ['-I', '-m', 'ensurepip', '--default-pip']
    ]);
  });

  // @lat: [[tests#Building#Free-threaded Windows builds have their own folder]]
  it('builds without the GIL into amd64t', async () => {
    await buildWindows('S', 'P', true);
    const calls = vi.mocked(exec.exec).mock.calls;
    expect(calls[0][1]).toContain('--disable-gil');
    expect(buildDir('S', true)).toBe(path.join('S', 'PCbuild', 'amd64t'));
    expect(calls[1][0]).toBe(path.join('S', 'PCbuild', 'amd64t', 'python.exe'));
    expect(calls[1][1]).toContain('--include-freethreaded');
  });
});
