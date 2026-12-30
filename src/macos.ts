import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as os from 'os';
import * as path from 'path';

// The Homebrew formulae the build needs, from CPython's Misc/Brewfile. The
// Brewfile uses aliases such as openssl@3.5, pkg-config and tcl-tk@9. Here
// they are the canonical names, because brew list prints those, and an alias
// would count as missing every time. pkgconf must be there: configure finds
// mpdecimal, xz and zstd through it.
export const BREW_PACKAGES = [
  'gdbm',
  'mpdecimal',
  'openssl@3',
  'pkgconf',
  'tcl-tk',
  'xz',
  'zstd'
];

// Skip what slows brew down and is of no use on a runner.
const BREW_ENV = {
  HOMEBREW_NO_AUTO_UPDATE: '1',
  HOMEBREW_NO_ANALYTICS: '1',
  HOMEBREW_NO_INSTALL_CLEANUP: '1',
  HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK: '1'
};

function brewEnv(): Record<string, string> {
  return {...(process.env as Record<string, string>), ...BREW_ENV};
}

// Picks the formulae that brew list --versions did not print. Each line of
// its output is "<formula> <version>...".
export function missingFormulae(formulae: string[], output: string): string[] {
  const installed = new Set(
    output
      .split('\n')
      .map(line => line.trim().split(/\s+/)[0])
      .filter(Boolean)
  );
  return formulae.filter(f => !installed.has(f));
}

export async function installBrewPackages(): Promise<void> {
  core.startGroup('Install build dependencies');
  try {
    let output: string;
    try {
      ({stdout: output} = await exec.getExecOutput(
        'brew',
        ['list', '--versions', '--formula', ...BREW_PACKAGES],
        {silent: true, ignoreReturnCode: true, env: brewEnv()}
      ));
    } catch (err) {
      throw new Error(
        'The macOS build needs Homebrew. ' + (err as Error).message
      );
    }
    const missing = missingFormulae(BREW_PACKAGES, output);
    if (missing.length === 0) {
      core.info('All build dependencies are installed.');
      return;
    }
    core.info(`Installing: ${missing.join(' ')}`);
    await exec.exec('brew', ['install', ...missing], {env: brewEnv()});
  } finally {
    core.endGroup();
  }
}

export function configureArgs(
  prefix: string,
  brewPrefix: string,
  freethreaded: boolean
): string[] {
  const opt = (formula: string) => path.join(brewPrefix, 'opt', formula);
  const args = [
    `--prefix=${prefix}`,
    '--enable-shared',
    `--with-openssl=${opt('openssl@3')}`,
    // gdbm has no pkg-config file.
    `GDBM_CFLAGS=-I${opt('gdbm')}/include`,
    `GDBM_LIBS=-L${opt('gdbm')}/lib -lgdbm`
  ];
  if (freethreaded) {
    args.push('--disable-gil');
  }
  return args;
}

// Builds the source in srcDir and installs it into prefix. Run
// installBrewPackages first.
export async function buildMacos(
  srcDir: string,
  prefix: string,
  freethreaded: boolean
): Promise<void> {
  const {stdout} = await exec.getExecOutput('brew', ['--prefix'], {
    silent: true,
    env: brewEnv()
  });
  const brewPrefix = stdout.trim();
  core.startGroup('Configure');
  try {
    await exec.exec(
      './configure',
      configureArgs(prefix, brewPrefix, freethreaded),
      {cwd: srcDir}
    );
  } finally {
    core.endGroup();
  }
  core.startGroup('Build');
  try {
    // The make that comes with Xcode is enough.
    await exec.exec('make', [`-j${os.availableParallelism()}`], {cwd: srcDir});
  } finally {
    core.endGroup();
  }
  core.startGroup('Install');
  try {
    await exec.exec('make', ['install'], {cwd: srcDir});
  } finally {
    core.endGroup();
  }
}
