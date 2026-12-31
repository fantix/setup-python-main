import {beforeEach, describe, expect, it, vi} from 'vitest';
import * as exec from '@actions/exec';
import {
  BREW_PACKAGES,
  buildMacos,
  configureArgs,
  installBrewPackages,
  missingFormulae
} from '../../src/macos.js';

vi.mock('@actions/exec');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  info: vi.fn(),
  startGroup: vi.fn(),
  endGroup: vi.fn()
}));

// Fakes brew: list prints the installed formulae, --prefix the prefix.
function brewHas(installed: string[]) {
  vi.mocked(exec.getExecOutput).mockImplementation(async (_cmd, args) => {
    const stdout =
      args?.[0] === '--prefix'
        ? '/opt/homebrew\n'
        : installed.map(f => `${f} 1.0`).join('\n');
    return {exitCode: 0, stdout, stderr: ''};
  });
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('missingFormulae', () => {
  it('keeps the formulae brew did not list', () => {
    expect(
      missingFormulae(['xz', 'gdbm', 'zstd'], 'xz 5.8.1\nzstd 1.5.7 1.5.6\n')
    ).toEqual(['gdbm']);
  });
});

describe('installBrewPackages', () => {
  // @lat: [[tests#Building#Installs only missing formulae on macOS]]
  it('installs only what is missing, without updating brew', async () => {
    brewHas(BREW_PACKAGES.filter(f => f !== 'gdbm' && f !== 'xz'));
    await installBrewPackages();
    const [cmd, args, options] = vi.mocked(exec.exec).mock.calls[0];
    expect([cmd, args]).toEqual(['brew', ['install', 'gdbm', 'xz']]);
    expect(options?.env?.HOMEBREW_NO_AUTO_UPDATE).toBe('1');
  });

  it('runs no install when everything is there', async () => {
    brewHas(BREW_PACKAGES);
    await installBrewPackages();
    expect(exec.exec).not.toHaveBeenCalled();
  });

  it('says the build needs Homebrew when it is missing', async () => {
    vi.mocked(exec.getExecOutput).mockRejectedValue(
      new Error('Unable to locate executable file: brew.')
    );
    await expect(installBrewPackages()).rejects.toThrow(
      'The macOS build needs Homebrew.'
    );
  });
});

describe('configureArgs', () => {
  // @lat: [[tests#Building#Configures macOS with Homebrew libraries]]
  it('points configure at the Homebrew OpenSSL and gdbm', () => {
    expect(configureArgs('/p', '/opt/homebrew', false)).toEqual([
      '--prefix=/p',
      '--enable-shared',
      '--with-openssl=/opt/homebrew/opt/openssl@3',
      'GDBM_CFLAGS=-I/opt/homebrew/opt/gdbm/include',
      'GDBM_LIBS=-L/opt/homebrew/opt/gdbm/lib -lgdbm'
    ]);
    expect(configureArgs('/p', '/opt/homebrew', true)).toContain(
      '--disable-gil'
    );
  });
});

describe('buildMacos', () => {
  it('configures, makes and installs in the source folder', async () => {
    brewHas([]);
    await buildMacos('/src', '/p', false);
    const calls = vi.mocked(exec.exec).mock.calls;
    expect(calls.map(c => c[0])).toEqual(['./configure', 'make', 'make']);
    expect(calls[0][1]).toContain('--with-openssl=/opt/homebrew/opt/openssl@3');
    expect(calls[2][1]).toEqual(['install']);
    for (const call of calls) {
      expect(call[2]?.cwd).toBe('/src');
    }
  });
});
