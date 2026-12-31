import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as os from 'os';
import * as path from 'path';

// The apt packages the build needs. Taken from CPython's
// .github/workflows/posix-deps-apt.sh, without the ones only its tests use,
// and with the real names of libncurses-dev and libreadline-dev.
export const APT_PACKAGES = [
  'build-essential',
  'pkg-config',
  'libb2-dev',
  'libbz2-dev',
  'libffi-dev',
  'libgdbm-compat-dev',
  'libgdbm-dev',
  'liblzma-dev',
  'libmpdec-dev',
  'libncurses-dev',
  'libreadline-dev',
  'libsqlite3-dev',
  'libssl-dev',
  'libzstd-dev',
  'tk-dev',
  'uuid-dev',
  'zlib1g-dev'
];

// Picks the packages that dpkg-query did not report as installed. Each
// line of its output is "<package> <status>".
export function missingPackages(packages: string[], dpkgOutput: string) {
  const installed = new Set<string>();
  for (const line of dpkgOutput.split('\n')) {
    const [name, ...status] = line.trim().split(/\s+/);
    if (status.join(' ') === 'install ok installed') {
      // Multi-arch packages show up as name:arch.
      installed.add(name.split(':')[0]);
    }
  }
  return packages.filter(p => !installed.has(p));
}

// Picks the package names from apt-cache show output.
export function knownPackages(aptCacheOutput: string): Set<string> {
  const known = new Set<string>();
  for (const line of aptCacheOutput.split('\n')) {
    const match = /^Package:\s*(\S+)/.exec(line);
    if (match) {
      known.add(match[1]);
    }
  }
  return known;
}

// Runs an apt command as root. Runners have passwordless sudo. A container
// job often runs as root and has no sudo. sudo drops the environment, so
// env sets the variable after sudo.
function apt(args: string[]): Promise<number> {
  const env = 'DEBIAN_FRONTEND=noninteractive';
  if (process.getuid?.() === 0) {
    return exec.exec(args[0], args.slice(1), {
      env: {...process.env, DEBIAN_FRONTEND: 'noninteractive'}
    });
  }
  // -n: fail at once instead of asking for a password.
  return exec.exec('sudo', ['-n', 'env', env, ...args]);
}

async function installedState(): Promise<string> {
  try {
    const {stdout} = await exec.getExecOutput(
      'dpkg-query',
      ['--show', '--showformat=${Package} ${Status}\\n', ...APT_PACKAGES],
      {silent: true, ignoreReturnCode: true}
    );
    return stdout;
  } catch (err) {
    throw new Error(
      'The Linux build needs dpkg and apt, as on Ubuntu and Debian. ' +
        (err as Error).message
    );
  }
}

export async function installPackages(): Promise<void> {
  core.startGroup('Install build dependencies');
  try {
    const missing = missingPackages(APT_PACKAGES, await installedState());
    if (missing.length === 0) {
      core.info('All build dependencies are installed.');
      return;
    }
    await apt(['apt-get', 'update', '-q']);
    // Some releases lack a package, such as libmpdec-dev on Ubuntu 24.04.
    // Build without it rather than fail.
    const {stdout} = await exec.getExecOutput(
      'apt-cache',
      ['show', '--no-all-versions', ...missing],
      {silent: true, ignoreReturnCode: true}
    );
    const known = knownPackages(stdout);
    const unknown = missing.filter(p => !known.has(p));
    if (unknown.length > 0) {
      core.warning(
        `apt has no ${unknown.join(', ')} here. The build goes on without ` +
          'it, so some modules may be missing or slower.'
      );
    }
    const toInstall = missing.filter(p => known.has(p));
    if (toInstall.length > 0) {
      core.info(`Installing: ${toInstall.join(' ')}`);
      await apt([
        'apt-get',
        'install',
        '-yq',
        '--no-install-recommends',
        ...toInstall
      ]);
    }
  } finally {
    core.endGroup();
  }
}

export function configureArgs(prefix: string, freethreaded: boolean) {
  const args = [
    `--prefix=${prefix}`,
    '--enable-shared',
    // So the interpreter finds libpython without LD_LIBRARY_PATH.
    `LDFLAGS=-Wl,-rpath,${path.join(prefix, 'lib')}`
  ];
  if (freethreaded) {
    args.push('--disable-gil');
  }
  return args;
}

// Builds the source in srcDir and installs it into prefix. Run
// installPackages first.
export async function buildLinux(
  srcDir: string,
  prefix: string,
  freethreaded: boolean
): Promise<void> {
  const jobs = `-j${os.availableParallelism()}`;
  core.startGroup('Configure');
  try {
    await exec.exec('./configure', configureArgs(prefix, freethreaded), {
      cwd: srcDir
    });
  } finally {
    core.endGroup();
  }
  core.startGroup('Build');
  try {
    await exec.exec('make', [jobs], {cwd: srcDir});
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
