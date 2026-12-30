import * as core from '@actions/core';
import * as exec from '@actions/exec';

// major[.minor][.patch], as setup-python takes it.
const PIP_VERSION = /^\d+(\.\d+)?(\.\d+)?$/;

export function checkPipVersion(version: string): string {
  if (version && !PIP_VERSION.test(version)) {
    throw new Error(
      `Invalid pip-version "${version}". ` +
        'Give a version in the form major[.minor][.patch].'
    );
  }
  return version;
}

// Installs the pip version asked for, the way setup-python does. The cached
// build keeps the pip it was built with.
export async function installPip(
  python: string,
  version: string
): Promise<void> {
  if (!version) {
    return;
  }
  core.info(`Installing pip ${version}`);
  // -I keeps files in the current folder off sys.path.
  await exec.exec(python, [
    '-I',
    '-m',
    'pip',
    'install',
    '--upgrade',
    `pip==${version}`,
    '--disable-pip-version-check',
    '--no-warn-script-location'
  ]);
}
