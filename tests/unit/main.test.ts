import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import {getInterpreter} from '../../src/interpreter.js';
import {installPip} from '../../src/pip.js';
import * as cache from '@actions/cache';
import {dependencyHash, restorePipCache} from '../../src/pip-cache.js';
import {findCommit} from '../../src/commit.js';
import {addProblemMatcher, updateEnvironment} from '../../src/environment.js';
import {run} from '../../src/main.js';
import {setInputs} from './helpers.js';

vi.mock('@actions/core', async importOriginal => {
  const actual = await importOriginal<typeof core>();
  return {
    ...actual,
    info: vi.fn(),
    warning: vi.fn(),
    setFailed: vi.fn(),
    setOutput: vi.fn()
  };
});
vi.mock('../../src/commit.js', () => ({
  findCommit: vi.fn(async () => 'd'.repeat(40))
}));
vi.mock('../../src/environment.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  readVersion: vi.fn(async () => ({
    major: 3,
    minor: 16,
    micro: 0,
    releaselevel: 'alpha',
    serial: 3,
    freethreaded: false,
    userScripts: '/home/u/.local/bin'
  })),
  updateEnvironment: vi.fn(),
  addProblemMatcher: vi.fn()
}));
vi.mock('../../src/pip.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  installPip: vi.fn()
}));
vi.mock('@actions/cache', () => ({isFeatureAvailable: vi.fn(() => true)}));
vi.mock('../../src/build-cache.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  osRelease: vi.fn(async () => 'ubuntu-26.04')
}));
vi.mock('../../src/pip-cache.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  dependencyHash: vi.fn(async () => 'f00d'),
  restorePipCache: vi.fn()
}));
vi.mock('../../src/interpreter.js', () => ({
  getInterpreter: vi.fn(async () => ({
    dir: '/tc/cpython-main/x64',
    python: '/tc/cpython-main/x64/bin/python',
    cacheHit: true
  }))
}));

let clear = () => {};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  clear();
});

describe('run', () => {
  // @lat: [[tests#Main step#Succeeds with valid inputs]]
  it('does not fail with valid inputs', async () => {
    clear = setInputs();
    await run('linux', 'x64');
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Main step#Sets the commit output]]
  it('sets the commit output', async () => {
    clear = setInputs();
    await run('linux', 'x64');
    expect(core.setOutput).toHaveBeenCalledWith('commit', 'd'.repeat(40));
  });

  // @lat: [[tests#Main step#Builds the commit it found]]
  it('builds the commit it found', async () => {
    clear = setInputs();
    await run('linux', 'x64');
    expect(getInterpreter).toHaveBeenCalledWith(
      'd'.repeat(40),
      expect.objectContaining({architecture: 'x64'}),
      'linux'
    );
  });

  // @lat: [[tests#Main step#Sets the outputs and the environment]]
  it('sets the outputs, the environment and the problem matcher', async () => {
    clear = setInputs();
    await run('linux', 'x64');
    expect(core.setOutput).toHaveBeenCalledWith(
      'python-version',
      '3.16.0-alpha.3'
    );
    expect(core.setOutput).toHaveBeenCalledWith(
      'python-path',
      '/tc/cpython-main/x64/bin/python'
    );
    expect(updateEnvironment).toHaveBeenCalledWith(
      '/tc/cpython-main/x64',
      'linux',
      '/home/u/.local/bin'
    );
    expect(core.setOutput).toHaveBeenCalledWith('build-cache-hit', true);
    expect(addProblemMatcher).toHaveBeenCalled();
  });

  // @lat: [[tests#Main step#Restores the pip cache when asked]]
  it('hashes before the build and restores after the pip install', async () => {
    clear = setInputs({cache: 'pip', 'cache-dependency-path': 'r.txt'});
    await run('linux', 'x64');
    expect(dependencyHash).toHaveBeenCalledWith('r.txt');
    expect(restorePipCache).toHaveBeenCalledWith(
      '/tc/cpython-main/x64/bin/python',
      {
        osRelease: 'ubuntu-26.04',
        arch: 'x64',
        version: '3.16.0-alpha.3',
        hash: 'f00d'
      }
    );
    const order = (fn: unknown) =>
      vi.mocked(fn as () => void).mock.invocationCallOrder[0];
    expect(order(dependencyHash)).toBeLessThan(order(getInterpreter));
    expect(order(installPip)).toBeLessThan(order(restorePipCache));
  });

  it('fails before the build when no dependency file matches', async () => {
    vi.mocked(dependencyHash).mockRejectedValueOnce(new Error('No file'));
    clear = setInputs({cache: 'pip'});
    await run('linux', 'x64');
    expect(core.setFailed).toHaveBeenCalledWith('No file');
    expect(getInterpreter).not.toHaveBeenCalled();
  });

  it('leaves the pip cache alone without the cache input', async () => {
    clear = setInputs();
    await run('linux', 'x64');
    expect(dependencyHash).not.toHaveBeenCalled();
    expect(restorePipCache).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Main step#Skips the pip cache without the cache service]]
  it('only warns when the cache service is not there', async () => {
    vi.mocked(cache.isFeatureAvailable).mockReturnValueOnce(false);
    clear = setInputs({cache: 'pip'});
    await run('linux', 'x64');
    expect(core.warning).toHaveBeenCalledWith(
      expect.stringContaining('the pip cache is skipped')
    );
    expect(restorePipCache).not.toHaveBeenCalled();
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Main step#Installs the pip version asked for]]
  it('installs the pip version after the environment', async () => {
    clear = setInputs({'pip-version': '25.1'});
    await run('linux', 'x64');
    expect(installPip).toHaveBeenCalledWith(
      '/tc/cpython-main/x64/bin/python',
      '25.1'
    );
    // The build cache was saved inside getInterpreter, with the bundled pip.
    const pipOrder = vi.mocked(installPip).mock.invocationCallOrder[0];
    expect(vi.mocked(getInterpreter).mock.invocationCallOrder[0]).toBeLessThan(
      pipOrder
    );
    expect(
      vi.mocked(updateEnvironment).mock.invocationCallOrder[0]
    ).toBeLessThan(pipOrder);
  });

  // @lat: [[tests#Main step#Leaves the environment alone when asked]]
  it('skips the environment with update-environment false', async () => {
    clear = setInputs({'update-environment': 'false'});
    await run('linux', 'x64');
    expect(core.setOutput).toHaveBeenCalledWith(
      'python-path',
      '/tc/cpython-main/x64/bin/python'
    );
    expect(updateEnvironment).not.toHaveBeenCalled();
    expect(addProblemMatcher).toHaveBeenCalled();
  });

  // @lat: [[tests#Main step#Fails the step on an error]]
  it('fails the step with the error message', async () => {
    clear = setInputs({freethreaded: 'maybe'});
    await run('linux', 'x64');
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('freethreaded')
    );
  });
});
