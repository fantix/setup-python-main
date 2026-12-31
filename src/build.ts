import * as exec from '@actions/exec';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {Inputs, systemName} from './inputs.js';
import {buildLinux} from './linux.js';
import {installDir, pythonPath} from './paths.js';
import {fetchSource} from './source.js';

// Systems whose build code is written.
const BUILDS: Record<string, typeof buildLinux> = {
  linux: buildLinux
};

export function checkBuildWritten(platform: string): void {
  if (!BUILDS[platform]) {
    throw new Error(
      `The build for ${systemName(platform)} is not written yet. ` +
        'For now this action only builds on Linux.'
    );
  }
}

// Adds the plain names that make install leaves out: python and pip next
// to python3 and pip3.
export function addPlainNames(binDir: string): void {
  for (const [name, target] of [
    ['python', 'python3'],
    ['pip', 'pip3']
  ]) {
    const link = path.join(binDir, name);
    if (!fs.existsSync(link) && fs.existsSync(path.join(binDir, target))) {
      fs.symlinkSync(target, link);
    }
  }
}

// Checks that python -VV names the commit, like "(heads/main:5a24798, ...".
export function checkVersionText(text: string, commit: string): void {
  const match = /\(\S*?:([0-9a-f]{7,40})[,)]/.exec(text);
  if (!match || !commit.startsWith(match[1])) {
    throw new Error(
      `python -VV does not show commit ${commit.slice(0, 12)}: ${text.trim()}`
    );
  }
}

export interface Build {
  // The install folder.
  dir: string;
  // The python executable in it.
  python: string;
}

// Builds the commit into the install folder.
export async function build(
  commit: string,
  inputs: Inputs,
  platform: string = process.platform
): Promise<Build> {
  checkBuildWritten(platform);
  const dir = installDir(inputs.architecture, inputs.freethreaded);
  const srcDir = path.join(
    process.env.RUNNER_TEMP || os.tmpdir(),
    'cpython-main-source'
  );
  await fetchSource(commit, srcDir);
  // The folder may hold an older build. Start clean.
  fs.rmSync(dir, {recursive: true, force: true});
  await BUILDS[platform](srcDir, dir, inputs.freethreaded);
  addPlainNames(path.join(dir, 'bin'));

  const python = pythonPath(dir, platform);
  const {stdout} = await exec.getExecOutput(python, ['-VV']);
  checkVersionText(stdout, commit);
  return {dir, python};
}
