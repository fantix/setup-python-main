import * as core from '@actions/core';
import * as fs from 'fs';
import {build, prepare, verify} from './build.js';
import {
  cacheKey,
  KeyParts,
  osRelease,
  restoreBuild,
  saveBuild,
  variantKey
} from './build-cache.js';
import {deleteEntries, listEntries, staleEntries} from './cache-cleanup.js';
import {PIN_VARIABLE} from './commit.js';
import {Inputs} from './inputs.js';
import {installDir} from './paths.js';
import {formatVersion, readVersion, VersionInfo} from './environment.js';
import {
  InstallRecord,
  makeRecord,
  readRecord,
  removeRecord,
  sameBuild,
  writeRecord
} from './install-record.js';

export interface Interpreter {
  // The install folder.
  dir: string;
  // The python executable in it.
  python: string;
  // What the interpreter says about its version.
  info: VersionInfo;
  // True when nothing was built: the build came from the build cache or
  // was already in the install folder.
  cacheHit: boolean;
}

// Gets an interpreter built from the commit: from the install folder when
// it already holds that build, from the build cache when it has one that
// works, or else by building it and saving it right away.
export async function getInterpreter(
  commit: string,
  inputs: Inputs,
  platform: string
): Promise<Interpreter> {
  const dir = installDir(inputs.architecture, inputs.freethreaded);
  // The interpreter links against these, so they are needed on a hit too.
  await prepare(platform);
  const parts: KeyParts = {
    osRelease: await osRelease(platform),
    arch: inputs.architecture,
    freethreaded: inputs.freethreaded,
    installDir: dir,
    commit
  };
  const variant = variantKey(parts);
  const key = cacheKey(parts);

  // A runner that keeps its tool cache may have the build already.
  if (sameBuild(readRecord(dir), parts)) {
    try {
      const python = await verify(dir, commit, platform);
      core.info(`The build of ${commit} in ${dir} is used as it is.`);
      return {dir, python, info: await readVersion(python), cacheHit: true};
    } catch (err) {
      core.warning(
        `The build in ${dir} does not work, so it is replaced: ` +
          (err as Error).message
      );
    }
  }

  // Never unpack over an older build. The record goes first, so a job
  // killed while deleting leaves no record next to a half-deleted build.
  removeRecord(dir);
  fs.rmSync(dir, {recursive: true, force: true});
  let broken = false;
  if (await restoreBuild(dir, key)) {
    let python: string | undefined;
    try {
      python = await verify(dir, commit, platform);
    } catch (err) {
      broken = true;
      core.warning(
        `The cached build does not work, so it is built again: ` +
          (err as Error).message
      );
    }
    if (python) {
      return {...(await record(dir, python, parts, 'cache')), cacheHit: true};
    }
  }

  // List before the build. Every entry of this variant that is already
  // there is for an older commit, so it is safe to delete after our save.
  // A test that pins an old commit must not delete newer builds.
  const entries = process.env[PIN_VARIABLE]
    ? undefined
    : await listEntries(inputs.token, `${variant}-`);
  if (broken && entries) {
    // The cache does not take a second entry with the same key.
    await deleteEntries(
      inputs.token,
      entries.filter(e => e.key === key)
    );
  }

  await build(commit, inputs, dir, platform);
  const python = await verify(dir, commit, platform);
  // Save now, not at the end of the job, so a later failing step does not
  // throw the build away.
  if ((await saveBuild(dir, key)) && entries) {
    // Only after our save worked, so there is always a copy left.
    await deleteEntries(inputs.token, staleEntries(entries, variant, key));
  }
  return {...(await record(dir, python, parts, 'build')), cacheHit: false};
}

// Records a build that passed the check, so a later run can reuse it.
async function record(
  dir: string,
  python: string,
  parts: KeyParts,
  source: InstallRecord['source']
): Promise<Omit<Interpreter, 'cacheHit'>> {
  const info = await readVersion(python);
  try {
    writeRecord(dir, makeRecord(parts, formatVersion(info), source));
  } catch (err) {
    // Only a shortcut for later runs, so not worth failing for.
    core.warning(`Could not record the build: ${(err as Error).message}`);
  }
  return {dir, python, info};
}
