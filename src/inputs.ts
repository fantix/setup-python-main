import * as core from '@actions/core';
import * as os from 'os';
import {checkCache} from './pip-cache.js';
import {checkPipVersion} from './pip.js';

export type Arch = 'x64' | 'arm64';

export interface Inputs {
  architecture: Arch;
  freethreaded: boolean;
  cache: string;
  cacheDependencyPath: string;
  pipVersion: string;
  updateEnvironment: boolean;
  token: string;
}

// Systems and architectures the action can build for.
const SUPPORTED: Record<string, Arch[]> = {
  linux: ['x64', 'arm64'],
  darwin: ['arm64'],
  win32: ['x64']
};

const SYSTEM_NAMES: Record<string, string> = {
  linux: 'Linux',
  darwin: 'macOS',
  win32: 'Windows'
};

export function systemName(platform: string): string {
  return SYSTEM_NAMES[platform] ?? platform;
}

// Fails unless the runner is one the action can build on, and the
// architecture input, if given, matches the runner.
export function checkPlatform(
  platform: string,
  runnerArch: string,
  requested: string
): Arch {
  const arches = SUPPORTED[platform];
  if (!arches || !(arches as string[]).includes(runnerArch)) {
    throw new Error(
      `This action does not support ${systemName(platform)} on ${runnerArch}. ` +
        'It runs on Linux x64 and arm64, macOS arm64 and Windows x64.'
    );
  }
  if (requested && requested !== runnerArch) {
    throw new Error(
      `The architecture input is ${requested}, but this runner is ` +
        `${runnerArch}. The action builds for the runner it runs on, so ` +
        'leave the input out or set it to match.'
    );
  }
  return runnerArch as Arch;
}

export function readInputs(
  platform: string = process.platform,
  runnerArch: string = os.arch()
): Inputs {
  return {
    architecture: checkPlatform(
      platform,
      runnerArch,
      core.getInput('architecture').toLowerCase()
    ),
    freethreaded: core.getBooleanInput('freethreaded'),
    cache: checkCache(core.getInput('cache')),
    cacheDependencyPath: core.getInput('cache-dependency-path'),
    // Checked here, so a typo fails before a long build.
    pipVersion: checkPipVersion(core.getInput('pip-version')),
    updateEnvironment: core.getBooleanInput('update-environment'),
    token: core.getInput('token')
  };
}
