import * as exec from '@actions/exec';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {Inputs, systemName} from './inputs.js';
import {buildLinux, installPackages} from './linux.js';
import {buildMacos, installBrewPackages} from './macos.js';
import {buildWindows, prepareWindows} from './windows.js';
import {pythonPath} from './paths.js';
import {fetchSource} from './source.js';

interface SystemBuild {
  // Installs what the build and the built interpreter need. Runs on a
  // cache hit too, since the interpreter links against these libraries.
  prepare(): Promise<void>;
  // Builds the source in srcDir and installs it into prefix.
  compile(srcDir: string, prefix: string, freethreaded: boolean): Promise<void>;
}

// Systems whose build code is written.
const BUILDS: Record<string, SystemBuild> = {
  linux: {prepare: installPackages, compile: buildLinux},
  darwin: {prepare: installBrewPackages, compile: buildMacos},
  win32: {prepare: prepareWindows, compile: buildWindows}
};

export function checkBuildWritten(platform: string): void {
  if (!BUILDS[platform]) {
    throw new Error(
      `There is no build for ${systemName(platform)}. ` +
        'This action builds on Linux, macOS and Windows.'
    );
  }
}

export async function prepare(platform: string): Promise<void> {
  checkBuildWritten(platform);
  await BUILDS[platform].prepare();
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

// Modules that need system libraries. If one does not import, the build
// or the libraries on this runner are broken.
export const CHECK_MODULES = [
  'bz2',
  'ctypes',
  'lzma',
  'sqlite3',
  'ssl',
  'zlib'
];

// More of them per system. On macOS they come from Homebrew, which changes
// much faster than the system libraries on Linux.
const MORE_CHECK_MODULES: Record<string, string[]> = {
  darwin: ['_decimal', '_gdbm', '_zstd']
};

export function checkModules(platform: string): string[] {
  return [...CHECK_MODULES, ...(MORE_CHECK_MODULES[platform] ?? [])];
}

// Checks that the interpreter in dir runs, is built from the commit, and
// can import the modules that need system libraries. Returns its path.
export async function verify(
  dir: string,
  commit: string,
  platform: string
): Promise<string> {
  const python = pythonPath(dir, platform);
  const {stdout} = await exec.getExecOutput(python, ['-VV']);
  // -I keeps files in the current folder off sys.path.
  checkVersionText(stdout, commit);
  const modules = checkModules(platform).join(', ');
  await exec.exec(python, ['-I', '-c', `import ${modules}`]);
  return python;
}

// Builds the commit into dir. Call prepare first.
export async function build(
  commit: string,
  inputs: Inputs,
  dir: string,
  platform: string
): Promise<void> {
  checkBuildWritten(platform);
  const srcDir = path.join(
    process.env.RUNNER_TEMP || os.tmpdir(),
    'cpython-main-source'
  );
  await fetchSource(commit, srcDir);
  // The folder may hold an older build. Start clean.
  fs.rmSync(dir, {recursive: true, force: true});
  await BUILDS[platform].compile(srcDir, dir, inputs.freethreaded);
  addPlainNames(path.join(dir, 'bin'));
}
