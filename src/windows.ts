import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as path from 'path';

// Parts of the install that Platforms\Windows\layout adds besides the core,
// to match what make install ships on Linux and macOS. pip is left out
// here and installed with ensurepip afterwards, so that the pip commands
// land in Scripts, as in setup-python. alias and alias3 make python.exe and
// python3.exe.
export const LAYOUT_OPTIONS = [
  'stable',
  'tcltk',
  'idle',
  'tests',
  'venv',
  'dev',
  'alias',
  'alias3'
];

async function step(name: string, fn: () => Promise<unknown>): Promise<void> {
  core.startGroup(name);
  try {
    await fn();
  } finally {
    core.endGroup();
  }
}

// Nothing to install first: the runner has Visual Studio, and build.bat
// gets the external libraries, such as OpenSSL, while it builds.
export async function prepareWindows(): Promise<void> {}

// Where build.bat puts the build. A free-threaded build has its own folder.
export function buildDir(srcDir: string, freethreaded: boolean): string {
  return path.join(srcDir, 'PCbuild', freethreaded ? 'amd64t' : 'amd64');
}

export function layoutArgs(
  srcDir: string,
  build: string,
  prefix: string,
  freethreaded: boolean
): string[] {
  const options = freethreaded
    ? [...LAYOUT_OPTIONS, 'freethreaded']
    : LAYOUT_OPTIONS;
  return [
    path.join(srcDir, 'Platforms', 'Windows', 'layout'),
    '--source',
    srcDir,
    '--build',
    build,
    '--copy',
    prefix,
    ...options.map(o => `--include-${o}`)
  ];
}

// Builds the source in srcDir with build.bat and lays it out in prefix.
export async function buildWindows(
  srcDir: string,
  prefix: string,
  freethreaded: boolean
): Promise<void> {
  const args = ['-e', '-p', 'x64', '-c', 'Release'];
  if (freethreaded) {
    args.push('--disable-gil');
  }
  await step('Build', () =>
    exec.exec(path.join(srcDir, 'Platforms', 'Windows', 'build.bat'), args, {
      cwd: srcDir
    })
  );

  const build = buildDir(srcDir, freethreaded);
  await step('Install', async () => {
    await exec.exec(
      path.join(build, 'python.exe'),
      layoutArgs(srcDir, build, prefix, freethreaded),
      {cwd: srcDir}
    );
    // Installs pip and puts pip.exe, pip3.exe and pip3.X.exe in Scripts.
    // -I keeps files in the current folder off sys.path.
    await exec.exec(path.join(prefix, 'python.exe'), [
      '-I',
      '-m',
      'ensurepip',
      '--default-pip'
    ]);
  });
}
