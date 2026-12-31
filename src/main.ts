import * as core from '@actions/core';
import * as os from 'os';
import {build, checkBuildWritten} from './build.js';
import {findCommit} from './commit.js';
import {
  addProblemMatcher,
  formatVersion,
  readVersion,
  updateEnvironment
} from './environment.js';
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
    const {dir, python} = await build(commit, inputs, platform);
    const version = formatVersion(await readVersion(python));
    core.info(`Built Python ${version} at ${python}`);
    core.setOutput('python-version', version);
    core.setOutput('python-path', python);
    if (inputs.updateEnvironment) {
      updateEnvironment(dir, platform);
    }
    addProblemMatcher();
  } catch (err) {
    core.setFailed((err as Error).message);
  }
}
