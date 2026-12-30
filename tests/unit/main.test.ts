import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import {build} from '../../src/build.js';
import {findCommit} from '../../src/commit.js';
import {run} from '../../src/main.js';
import {setInputs} from './helpers.js';

vi.mock('@actions/core', async importOriginal => {
  const actual = await importOriginal<typeof core>();
  return {...actual, info: vi.fn(), setFailed: vi.fn(), setOutput: vi.fn()};
});
vi.mock('../../src/commit.js', () => ({
  findCommit: vi.fn(async () => 'd'.repeat(40))
}));
vi.mock('../../src/build.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  build: vi.fn(async () => '/tool-cache/cpython-main/x64/bin/python')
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
    expect(build).toHaveBeenCalledWith(
      'd'.repeat(40),
      expect.objectContaining({architecture: 'x64'}),
      'linux'
    );
  });

  // @lat: [[tests#Main step#Fails early where no build is written]]
  it.each([
    ['darwin', 'arm64', 'macOS'],
    ['win32', 'x64', 'Windows']
  ])(
    'fails on %s before it looks for a commit',
    async (platform, arch, name) => {
      clear = setInputs();
      await run(platform, arch);
      expect(core.setFailed).toHaveBeenCalledWith(
        `The build for ${name} is not written yet. ` +
          'For now this action only builds on Linux.'
      );
      expect(findCommit).not.toHaveBeenCalled();
      expect(build).not.toHaveBeenCalled();
    }
  );

  // @lat: [[tests#Main step#Fails the step on an error]]
  it('fails the step with the error message', async () => {
    clear = setInputs({freethreaded: 'maybe'});
    await run('linux', 'x64');
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('freethreaded')
    );
  });
});
