import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import {run} from '../../src/main.js';
import {setInputs} from './helpers.js';

vi.mock('@actions/core', async importOriginal => {
  const actual = await importOriginal<typeof core>();
  return {...actual, info: vi.fn(), setFailed: vi.fn()};
});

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

  // @lat: [[tests#Main step#Fails the step on an error]]
  it('fails the step with the error message', async () => {
    clear = setInputs({freethreaded: 'maybe'});
    await run('linux', 'x64');
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('freethreaded')
    );
  });
});
