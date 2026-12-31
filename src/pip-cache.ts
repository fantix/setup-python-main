// The dependency cache for pip, ported from setup-python.
import * as cache from '@actions/cache';
import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as glob from '@actions/glob';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {CACHE_NAME_VARIABLE} from './build-cache.js';

const PREFIX = 'setup-python-main-pip';
export const DEFAULT_DEPENDENCY_PATH = '**/requirements.txt';
// Used when nothing matches the dependency path, as in setup-python.
export const BACKUP_DEPENDENCY_PATH = '**/pyproject.toml';

// Names of the values the main step hands to the post step.
export enum State {
  PRIMARY_KEY = 'cache-primary-key',
  MATCHED_KEY = 'cache-matched-key',
  PATHS = 'cache-paths'
}

// Fails unless the cache input is empty or pip, the only one we support.
export function checkCache(packageManager: string): string {
  if (packageManager && packageManager !== 'pip') {
    throw new Error(
      `Caching for '${packageManager}' is not supported. ` +
        'This action only caches pip.'
    );
  }
  return packageManager;
}

// Hashes the dependency files, falling back to pyproject.toml. Fails when
// no file matches, since then there is nothing to key the cache on.
export async function dependencyHash(dependencyPath: string): Promise<string> {
  const pattern = dependencyPath || DEFAULT_DEPENDENCY_PATH;
  const hash =
    (await glob.hashFiles(pattern)) ||
    (await glob.hashFiles(BACKUP_DEPENDENCY_PATH));
  if (!hash) {
    const files = `${pattern.split('\n').join(',')} or ${BACKUP_DEPENDENCY_PATH}`;
    throw new Error(
      `No file in ${process.cwd()} matched [${files}] for pip. Make sure ` +
        'the repository is checked out, or remove the cache input if there ' +
        'are no dependencies to cache.'
    );
  }
  return hash;
}

export interface PipKeyParts {
  osRelease: string;
  arch: string;
  // The version as in the python-version output, with a "t" when
  // free-threaded.
  version: string;
  hash: string;
}

// The key leaves the commit out, so a newer commit of the same version
// still finds the cache. The restore key ends with "-" so 3.16.0-alpha.3
// does not match 3.16.0-alpha.3t.
export function pipCacheKeys(parts: PipKeyParts): {
  primaryKey: string;
  restoreKey: string;
} {
  const name = process.env[CACHE_NAME_VARIABLE];
  const restoreKey =
    [PREFIX, ...(name ? [name] : []), parts.osRelease, parts.arch].join('-') +
    `-python-${parts.version}-`;
  return {primaryKey: restoreKey + parts.hash, restoreKey};
}

// Asks pip for its cache folder. -I keeps files in the current folder off
// sys.path.
export async function pipCacheDir(python: string): Promise<string> {
  const {exitCode, stdout, stderr} = await exec.getExecOutput(
    python,
    ['-I', '-m', 'pip', 'cache', 'dir'],
    {ignoreReturnCode: true, silent: true}
  );
  if (exitCode !== 0) {
    throw new Error(
      `Could not get the pip cache folder: ${stderr.trim() || stdout.trim()}`
    );
  }
  let dir = stdout.trim();
  if (dir.startsWith('~')) {
    dir = path.join(os.homedir(), dir.slice(1));
  }
  return dir;
}

// Restores the pip cache and sets the cache-hit output. A failed restore
// is only a warning, as in setup-python.
export async function restorePipCache(
  python: string,
  parts: PipKeyParts
): Promise<void> {
  const {primaryKey, restoreKey} = pipCacheKeys(parts);
  const paths = [await pipCacheDir(python)];
  core.saveState(State.PATHS, paths);
  let matchedKey: string | undefined;
  try {
    matchedKey = await cache.restoreCache(paths, primaryKey, [restoreKey]);
  } catch (err) {
    core.warning(`Could not restore the pip cache: ${(err as Error).message}`);
    core.setOutput('cache-hit', false);
    return;
  }
  core.saveState(State.PRIMARY_KEY, primaryKey);
  if (matchedKey) {
    core.saveState(State.MATCHED_KEY, matchedKey);
    core.info(`Cache restored from key: ${matchedKey}`);
  } else {
    core.info('pip cache is not found');
  }
  core.setOutput('cache-hit', matchedKey === primaryKey);
}

// The post step: saves the pip cache unless the exact key was restored.
// Problems are warnings, so they do not fail a job that passed.
export async function savePipCache(): Promise<void> {
  const state = core.getState(State.PATHS);
  const primaryKey = core.getState(State.PRIMARY_KEY);
  if (!state || !primaryKey) {
    core.info('The pip cache was not restored, so it is not saved.');
    return;
  }
  const paths = JSON.parse(state) as string[];
  if (!paths.some(p => fs.existsSync(p))) {
    core.warning(
      `The pip cache folder does not exist: ${paths.join(', ')}. Maybe ` +
        'nothing was installed. Remove the cache input if it is not needed.'
    );
    return;
  }
  if (core.getState(State.MATCHED_KEY) === primaryKey) {
    core.info(`Cache hit on the primary key ${primaryKey}, not saving.`);
    return;
  }
  let cacheId: number;
  try {
    cacheId = await cache.saveCache(paths, primaryKey);
  } catch (err) {
    core.warning(`Could not save the pip cache: ${(err as Error).message}`);
    return;
  }
  if (cacheId === -1) {
    // @actions/cache already logged why.
    return;
  }
  core.info(`Cache saved with the key: ${primaryKey}`);
}
