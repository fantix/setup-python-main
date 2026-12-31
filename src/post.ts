import * as core from '@actions/core';
import {savePipCache} from './pip-cache.js';

// The post step, which saves the dependency cache.
export async function runPost(): Promise<void> {
  try {
    if (core.getInput('cache')) {
      await savePipCache();
    }
  } catch (err) {
    core.setFailed((err as Error).message);
  }
}
