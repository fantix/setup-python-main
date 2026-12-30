import * as core from '@actions/core';
import * as fs from 'fs';
import {build, prepare, verify} from './build.js';
import {cacheKey, osRelease, restoreBuild, saveBuild} from './build-cache.js';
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
  const key = cacheKey({
    osRelease: await osRelease(platform),
    arch: inputs.architecture,
    freethreaded: inputs.freethreaded,
    installDir: dir,
    commit
  });

  // Never unpack over an older build.
  fs.rmSync(dir, {recursive: true, force: true});
  if (await restoreBuild(dir, key)) {
    try {
      const python = await verify(dir, commit, platform);
      return {dir, python, cacheHit: true};
    } catch (err) {
      core.warning(
        `The cached build does not work, so it is built again: ` +
          (err as Error).message
      );
    }
  }

  await build(commit, inputs, dir, platform);
  const python = await verify(dir, commit, platform);
  // Save now, not at the end of the job, so a later failing step does not
  // throw the build away.
  await saveBuild(dir, key);
  return {dir, python, cacheHit: false};
}
