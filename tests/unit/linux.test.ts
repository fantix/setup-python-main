import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as core from '@actions/core';
import * as exec from '@actions/exec';
import {
  APT_PACKAGES,
  buildLinux,
  configureArgs,
  installPackages,
  missingPackages
} from '../../src/linux.js';

vi.mock('@actions/exec');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  info: vi.fn(),
  warning: vi.fn(),
  startGroup: vi.fn(),
  endGroup: vi.fn()
}));

// Fakes dpkg-query, which reports what is installed, and apt-cache, which
// knows every package except those in unknown.
function systemHas(installed: string[], unknown: string[] = []) {
  vi.mocked(exec.getExecOutput).mockImplementation(async (cmd, args) => {
    let stdout = '';
    if (cmd === 'dpkg-query') {
      stdout = installed.map(p => `${p} install ok installed`).join('\n');
    } else if (cmd === 'apt-cache') {
      stdout = (args ?? [])
        .filter(a => !a.startsWith('-') && !unknown.includes(a))
        .map(p => `Package: ${p}\nVersion: 1\n`)
        .join('\n');
    }
    return {exitCode: 0, stdout, stderr: ''};
  });
}

const ALL_BUT_MPDEC = APT_PACKAGES.filter(p => p !== 'libmpdec-dev');

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('missingPackages', () => {
  // @lat: [[tests#Building#Installs only missing packages]]
  it('keeps the packages that are not fully installed', () => {
    const output = [
      'libssl-dev install ok installed',
      'zlib1g-dev:amd64 install ok installed',
      'tk-dev deinstall ok config-files',
      ''
    ].join('\n');
    expect(
      missingPackages(
        ['libssl-dev', 'zlib1g-dev', 'tk-dev', 'uuid-dev'],
        output
      )
    ).toEqual(['tk-dev', 'uuid-dev']);
  });
});

describe('installPackages', () => {
  it('asks dpkg-query about every package', async () => {
    systemHas(APT_PACKAGES);
    await installPackages();
    expect(exec.getExecOutput).toHaveBeenCalledWith(
      'dpkg-query',
      ['--show', '--showformat=${Package} ${Status}\\n', ...APT_PACKAGES],
      expect.anything()
    );
  });

  it('runs apt only when something is missing', async () => {
    systemHas(APT_PACKAGES);
    await installPackages();
    expect(exec.exec).not.toHaveBeenCalled();
  });

  it('installs the missing packages with sudo', async () => {
    vi.spyOn(process, 'getuid').mockReturnValue(1001);
    systemHas(ALL_BUT_MPDEC);
    await installPackages();
    const calls = vi.mocked(exec.exec).mock.calls.map(c => [c[0], c[1]]);
    const sudo = ['-n', 'env', 'DEBIAN_FRONTEND=noninteractive'];
    expect(calls).toEqual([
      ['sudo', [...sudo, 'apt-get', 'update', '-q']],
      [
        'sudo',
        [
          ...sudo,
          'apt-get',
          'install',
          '-yq',
          '--no-install-recommends',
          'libmpdec-dev'
        ]
      ]
    ]);
  });

  it('skips sudo when running as root', async () => {
    vi.spyOn(process, 'getuid').mockReturnValue(0);
    systemHas(ALL_BUT_MPDEC);
    await installPackages();
    const [cmd, , options] = vi.mocked(exec.exec).mock.calls[0];
    expect(cmd).toBe('apt-get');
    expect(options?.env?.DEBIAN_FRONTEND).toBe('noninteractive');
  });

  // @lat: [[tests#Building#Skips packages apt does not have]]
  it('warns about and skips packages apt does not have', async () => {
    vi.spyOn(process, 'getuid').mockReturnValue(0);
    systemHas(
      ALL_BUT_MPDEC.filter(p => p !== 'tk-dev'),
      ['libmpdec-dev']
    );
    await installPackages();
    expect(core.warning).toHaveBeenCalledWith(
      expect.stringContaining('apt has no libmpdec-dev here.')
    );
    const install = vi.mocked(exec.exec).mock.calls[1][1];
    expect(install).toContain('tk-dev');
    expect(install).not.toContain('libmpdec-dev');
  });

  it('installs nothing when apt has none of the missing packages', async () => {
    vi.spyOn(process, 'getuid').mockReturnValue(0);
    systemHas(ALL_BUT_MPDEC, ['libmpdec-dev']);
    await installPackages();
    expect(vi.mocked(exec.exec).mock.calls.map(c => c[1])).toEqual([
      ['update', '-q']
    ]);
    expect(exec.getExecOutput).toHaveBeenCalledWith(
      'apt-cache',
      ['show', '--no-all-versions', 'libmpdec-dev'],
      expect.anything()
    );
  });

  // @lat: [[tests#Building#Says when dpkg is missing]]
  it('says the build needs dpkg when it is missing', async () => {
    vi.mocked(exec.getExecOutput).mockRejectedValue(
      new Error('Unable to locate executable file: dpkg-query.')
    );
    await expect(installPackages()).rejects.toThrow(
      'The Linux build needs dpkg and apt, as on Ubuntu and Debian.'
    );
  });
});

describe('configureArgs', () => {
  // @lat: [[tests#Building#Configures a shared build with an rpath]]
  it('builds a shared library and finds it through an rpath', () => {
    expect(configureArgs('/opt/py', false)).toEqual([
      '--prefix=/opt/py',
      '--enable-shared',
      'LDFLAGS=-Wl,-rpath,/opt/py/lib'
    ]);
  });

  it('disables the GIL for a free-threaded build', () => {
    expect(configureArgs('/opt/py', true)).toContain('--disable-gil');
  });
});

describe('buildLinux', () => {
  it('configures, makes and installs in the source folder', async () => {
    systemHas(APT_PACKAGES);
    await buildLinux('/src', '/opt/py', false);
    const calls = vi.mocked(exec.exec).mock.calls;
    expect(calls.map(c => c[0])).toEqual(['./configure', 'make', 'make']);
    expect(calls[1][1]?.[0]).toMatch(/^-j\d+$/);
    expect(calls[2][1]).toEqual(['install']);
    for (const call of calls) {
      expect(call[2]?.cwd).toBe('/src');
    }
  });
});
