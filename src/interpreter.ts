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

export interface Interpreter {
  // The install folder.
  dir: string;
  // The python executable in it.
  python: string;
  // True when the build came from the build cache.
  cacheHit: boolean;
}

// Gets an interpreter built from the commit: from the build cache when it
// has one that works, or else by building it and saving it right away.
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

  // Never unpack over an older build.
  fs.rmSync(dir, {recursive: true, force: true});
  let broken = false;
  if (await restoreBuild(dir, key)) {
    try {
      const python = await verify(dir, commit, platform);
      return {dir, python, cacheHit: true};
    } catch (err) {
      broken = true;
      core.warning(
        `The cached build does not work, so it is built again: ` +
          (err as Error).message
      );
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
  return {dir, python, cacheHit: false};
}
