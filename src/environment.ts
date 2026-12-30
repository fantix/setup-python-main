import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as path from 'path';
import {fileURLToPath} from 'url';

export interface VersionInfo {
  major: number;
  minor: number;
  micro: number;
  releaselevel: string;
  serial: number;
  freethreaded: boolean;
  // Where pip install --user puts commands.
  userScripts: string;
}

const LEVELS: Record<string, string> = {
  alpha: 'alpha',
  beta: 'beta',
  candidate: 'rc'
};

// Writes the version the way setup-python does, such as 3.16.0-alpha.3,
// with t added for a free-threaded build.
export function formatVersion(info: VersionInfo): string {
  let version = `${info.major}.${info.minor}.${info.micro}`;
  if (info.releaselevel !== 'final') {
    const level = LEVELS[info.releaselevel] ?? info.releaselevel;
    version += `-${level}.${info.serial}`;
  }
  return info.freethreaded ? version + 't' : version;
}

const VERSION_SCRIPT = `
import json, sys, sysconfig
v = sys.version_info
print(json.dumps({
    "major": v.major, "minor": v.minor, "micro": v.micro,
    "releaselevel": v.releaselevel, "serial": v.serial,
    "freethreaded": bool(sysconfig.get_config_var("Py_GIL_DISABLED")),
    "userScripts": sysconfig.get_path(
        "scripts", sysconfig.get_preferred_scheme("user")),
}))
`;

export async function readVersion(python: string): Promise<VersionInfo> {
  // -I keeps files in the current folder off sys.path.
  const {stdout} = await exec.getExecOutput(
    python,
    ['-I', '-c', VERSION_SCRIPT],
    {
      silent: true
    }
  );
  return JSON.parse(stdout) as VersionInfo;
}

// Sets PATH and the variables setup-python sets. userScripts is where
// pip install --user puts commands; only Windows needs it on PATH.
export function updateEnvironment(
  dir: string,
  platform: string,
  userScripts: string
): void {
  core.exportVariable('pythonLocation', dir);
  core.exportVariable('PKG_CONFIG_PATH', dir + '/lib/pkgconfig');
  // For CMake's FindPython, FindPython2 and FindPython3.
  core.exportVariable('Python_ROOT_DIR', dir);
  core.exportVariable('Python2_ROOT_DIR', dir);
  core.exportVariable('Python3_ROOT_DIR', dir);
  if (platform === 'linux') {
    const lib = path.join(dir, 'lib');
    const current = process.env.LD_LIBRARY_PATH ?? '';
    if (!current.split(':').includes(lib)) {
      core.exportVariable(
        'LD_LIBRARY_PATH',
        current ? `${lib}:${current}` : lib
      );
    }
  }
  // addPath puts each folder first, so the last one wins, as in
  // setup-python.
  core.addPath(dir);
  if (platform === 'win32') {
    core.addPath(path.join(dir, 'Scripts'));
    core.addPath(userScripts);
  } else {
    core.addPath(path.join(dir, 'bin'));
  }
}

// Where the problem matcher is, seen from the folder of the bundle,
// dist/setup.
export function matcherPath(bundleDir: string): string {
  return path.join(bundleDir, '..', '..', '.github', 'python.json');
}

// Turns on the problem matcher for Python tracebacks, as setup-python does.
export function addProblemMatcher(): void {
  const bundleDir = path.dirname(fileURLToPath(import.meta.url));
  core.info(`##[add-matcher]${matcherPath(bundleDir)}`);
}
