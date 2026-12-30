import {beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import {run} from '../../src/main.js';

vi.mock('@actions/core');

beforeEach(() => {
  vi.resetAllMocks();
});

describe('run', () => {
  // @lat: [[tests#Main step#Runs and logs a greeting]]
  it('logs a greeting and does not fail', async () => {
    await run();
    expect(core.info).toHaveBeenCalledWith('Hello from setup-python-main.');
    expect(core.setFailed).not.toHaveBeenCalled();
  });
});
