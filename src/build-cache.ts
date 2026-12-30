import * as cache from '@actions/cache';
import * as core from '@actions/core';
import * as exec from '@actions/exec';
import {createHash} from 'crypto';
import * as fs from 'fs';
import * as os from 'os';

// Bump this when the way we build changes, so old entries are not used.
export const RECIPE_VERSION = 'r1';
const PREFIX = 'setup-python-main-build';
// Test-only: adds a name to the key, so test runs do not share entries with
// each other or with real use. Not a documented input.
export const CACHE_NAME_VARIABLE = 'SETUP_PYTHON_MAIN_CACHE_NAME';

export interface KeyParts {
  osRelease: string;
  arch: string;
  freethreaded: boolean;
  installDir: string;
  commit: string;
}

// The first part of the key. It tells build variants apart and stays the
// same from one commit to the next.
export function variantKey(parts: KeyParts): string {
  const name = process.env[CACHE_NAME_VARIABLE];
  const pathHash = createHash('sha256')
    .update(parts.installDir)
    .digest('hex')
    .slice(0, 12);
  return [
    PREFIX,
    ...(name ? [name] : []),
    parts.osRelease,
    parts.arch,
    parts.freethreaded ? 'freethreaded' : 'default',
    pathHash
  ].join('-');
}

// The full key: the variant, then the parts that go out of date.
export function cacheKey(parts: KeyParts): string {
  return `${variantKey(parts)}-${RECIPE_VERSION}-${parts.commit}`;
}

// Reads ID and VERSION_ID from /etc/os-release, like "ubuntu-26.04".
export function parseOsRelease(text: string): string {
  const values: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const match = /^(\w+)=(.*)$/.exec(line.trim());
    if (match) {
      values[match[1]] = match[2].replace(/^["']|["']$/g, '');
    }
  }
  return `${values.ID ?? 'linux'}-${values.VERSION_ID ?? 'unknown'}`;
}

// The OS release the build is for. The runner image version is left out on
// purpose, see lat.md/action.md.
export async function osRelease(platform: string): Promise<string> {
  if (platform === 'linux') {
    return parseOsRelease(fs.readFileSync('/etc/os-release', 'utf8'));
  }
  if (platform === 'darwin') {
    const {stdout} = await exec.getExecOutput('sw_vers', ['-productVersion'], {
      silent: true
    });
    return `macos-${stdout.trim().split('.')[0]}`;
  }
  return `${platform}-${os.release()}`;
}

// Restores the build for exactly this key into dir. Returns true on a hit.
// A failed restore counts as a miss.
export async function restoreBuild(dir: string, key: string): Promise<boolean> {
  if (!cache.isFeatureAvailable()) {
    core.info('The Actions cache is not available here.');
    return false;
  }
  try {
    // restoreCache matches by prefix, so check that the key is ours.
    const found = await cache.restoreCache([dir], key);
    if (found === key) {
      core.info(`Restored the build from the cache: ${key}`);
      return true;
    }
    core.info(`No build in the cache for ${key}`);
  } catch (err) {
    core.warning(`Could not restore the build: ${(err as Error).message}`);
  }
  return false;
}

// Saves dir under key. A refused save, for example in a pull request from a
// fork, is normal and only logged. Returns true when it was saved.
export async function saveBuild(dir: string, key: string): Promise<boolean> {
  if (!cache.isFeatureAvailable()) {
    return false;
  }
  try {
    const id = await cache.saveCache([dir], key);
    if (id !== -1) {
      core.info(`Saved the build to the cache: ${key}`);
      return true;
    }
  } catch (err) {
    core.warning(`Could not save the build: ${(err as Error).message}`);
  }
  return false;
}
