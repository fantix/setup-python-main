import * as core from '@actions/core';
import * as os from 'os';
import {build, checkBuildWritten} from './build.js';
import {findCommit} from './commit.js';
import {readInputs} from './inputs.js';

// Entry point of the main step. Kept apart from setup.ts so tests can call
// it without running the action on import.
export async function run(
  platform: string = process.platform,
  runnerArch: string = os.arch()
): Promise<void> {
  try {
    const inputs = readInputs(platform, runnerArch);
    core.info(`Architecture: ${inputs.architecture}`);
    checkBuildWritten(platform);
    const commit = await findCommit(inputs.token);
    core.setOutput('commit', commit);
    const python = await build(commit, inputs, platform);
    core.info(`Built ${python}`);
  } catch (err) {
    core.setFailed((err as Error).message);
  }
}
