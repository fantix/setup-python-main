import * as core from '@actions/core';

// Entry point of the main step. Kept apart from setup.ts so tests can call
// it without running the action on import.
export async function run(): Promise<void> {
  try {
    core.info('Hello from setup-python-main.');
  } catch (err) {
    core.setFailed((err as Error).message);
  }
}
