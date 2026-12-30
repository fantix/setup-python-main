import * as cache from '@actions/cache';
import * as core from '@actions/core';
import * as os from 'os';
import {findCommit} from './commit.js';
import {
  addProblemMatcher,
  formatVersion,
  readVersion,
  updateEnvironment
} from './environment.js';
import {readInputs} from './inputs.js';
import {installPip} from './pip.js';
import {getInterpreter} from './interpreter.js';
import {dependencyHash, restorePipCache} from './pip-cache.js';
import {osRelease} from './build-cache.js';

// The hash of the dependency files, or '' when there is no dependency
// cache to restore.
async function dependencyCacheHash(
  packageManager: string,
  dependencyPath: string
): Promise<string> {
  if (!packageManager) {
    return '';
  }
  if (!cache.isFeatureAvailable()) {
    core.warning(
      'The Actions cache is not available here, so the pip cache is skipped.'
    );
    return '';
  }
  return dependencyHash(dependencyPath);
}

// Entry point of the main step. Kept apart from setup.ts so tests can call
// it without running the action on import.
export async function run(
  platform: string = process.platform,
  runnerArch: string = os.arch()
): Promise<void> {
  try {
    const inputs = readInputs(platform, runnerArch);
    core.info(`Architecture: ${inputs.architecture}`);
    const commit = await findCommit(inputs.token);
    core.setOutput('commit', commit);
    // Hashed before the build, so a missing dependency file fails early.
    const hash = await dependencyCacheHash(
      inputs.cache,
      inputs.cacheDependencyPath
    );
    const {dir, python, cacheHit} = await getInterpreter(
      commit,
      inputs,
      platform
    );
    core.setOutput('build-cache-hit', cacheHit);
    const info = await readVersion(python);
    const version = formatVersion(info);
    core.info(`Python ${version} is at ${python}`);
    core.setOutput('python-version', version);
    core.setOutput('python-path', python);
    if (inputs.updateEnvironment) {
      updateEnvironment(dir, platform, info.userScripts);
    }
    await installPip(python, inputs.pipVersion);
    if (hash) {
      await restorePipCache(python, {
        osRelease: await osRelease(platform),
        arch: inputs.architecture,
        version,
        hash
      });
    }
    addProblemMatcher();
  } catch (err) {
    core.setFailed((err as Error).message);
  }
}
