import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import * as cache from '@actions/cache';
import * as core from '@actions/core';
import {
  CACHE_NAME_VARIABLE,
  cacheKey,
  KeyParts,
  parseOsRelease,
  restoreBuild,
  saveBuild,
  variantKey
} from '../../src/build-cache.js';

vi.mock('@actions/cache');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  info: vi.fn(),
  warning: vi.fn()
}));

const COMMIT = 'a'.repeat(40);
const PARTS: KeyParts = {
  osRelease: 'ubuntu-26.04',
  arch: 'x64',
  freethreaded: false,
  installDir: '/opt/hostedtoolcache/cpython-main/x64',
  commit: COMMIT
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(cache.isFeatureAvailable).mockReturnValue(true);
});

afterEach(() => {
  delete process.env[CACHE_NAME_VARIABLE];
});

describe('cacheKey', () => {
  // @lat: [[tests#Build cache#Key has a variant and a commit part]]
  it('is the variant, the recipe version and the commit', () => {
    const variant = variantKey(PARTS);
    expect(variant).toMatch(
      /^setup-python-main-build-ubuntu-26\.04-x64-default-[0-9a-f]{12}$/
    );
    expect(cacheKey(PARTS)).toBe(`${variant}-r1-${COMMIT}`);
  });

  // @lat: [[tests#Build cache#Variants get different keys]]
  it('gives each variant its own first part', () => {
    const variants = [
      PARTS,
      {...PARTS, osRelease: 'ubuntu-24.04'},
      {...PARTS, arch: 'arm64'},
      {...PARTS, freethreaded: true},
      {...PARTS, installDir: '/other/cpython-main/x64'}
    ].map(variantKey);
    expect(new Set(variants).size).toBe(variants.length);
    // The commit does not change the variant.
    expect(variantKey({...PARTS, commit: 'b'.repeat(40)})).toBe(variants[0]);
  });

  // @lat: [[tests#Build cache#Test runs add a name]]
  it('adds the test-only name after the prefix', () => {
    process.env[CACHE_NAME_VARIABLE] = 'e2e-123-1';
    expect(variantKey(PARTS)).toMatch(
      /^setup-python-main-build-e2e-123-1-ubuntu-26\.04-/
    );
  });
});

describe('parseOsRelease', () => {
  it('reads ID and VERSION_ID', () => {
    const text = 'NAME="Ubuntu"\nVERSION_ID="26.04"\nID=ubuntu\n';
    expect(parseOsRelease(text)).toBe('ubuntu-26.04');
  });

  it('still makes a name when a field is missing', () => {
    expect(parseOsRelease('NAME=Something\n')).toBe('linux-unknown');
  });
});

describe('restoreBuild', () => {
  // @lat: [[tests#Build cache#Only an exact key is a hit]]
  it('counts only the exact key as a hit', async () => {
    vi.mocked(cache.restoreCache).mockResolvedValue('k');
    expect(await restoreBuild('/d', 'k')).toBe(true);
    expect(cache.restoreCache).toHaveBeenCalledWith(['/d'], 'k');

    vi.mocked(cache.restoreCache).mockResolvedValue('k-longer');
    expect(await restoreBuild('/d', 'k')).toBe(false);

    vi.mocked(cache.restoreCache).mockResolvedValue(undefined);
    expect(await restoreBuild('/d', 'k')).toBe(false);
  });

  // @lat: [[tests#Build cache#A failed restore is a miss]]
  it('treats an error as a miss', async () => {
    vi.mocked(cache.restoreCache).mockRejectedValue(new Error('broken'));
    expect(await restoreBuild('/d', 'k')).toBe(false);
    expect(core.warning).toHaveBeenCalledWith(
      'Could not restore the build: broken'
    );
  });

  it('skips the cache where it is not available', async () => {
    vi.mocked(cache.isFeatureAvailable).mockReturnValue(false);
    expect(await restoreBuild('/d', 'k')).toBe(false);
    expect(cache.restoreCache).not.toHaveBeenCalled();
  });
});

describe('saveBuild', () => {
  it('saves the install folder under the key', async () => {
    vi.mocked(cache.saveCache).mockResolvedValue(42);
    expect(await saveBuild('/d', 'k')).toBe(true);
    expect(cache.saveCache).toHaveBeenCalledWith(['/d'], 'k');
  });

  it('skips the save where the cache is not available', async () => {
    vi.mocked(cache.isFeatureAvailable).mockReturnValue(false);
    expect(await saveBuild('/d', 'k')).toBe(false);
    expect(cache.saveCache).not.toHaveBeenCalled();
  });

  // @lat: [[tests#Build cache#A refused save is fine]]
  it('carries on when the save is refused', async () => {
    vi.mocked(cache.saveCache).mockResolvedValue(-1);
    expect(await saveBuild('/d', 'k')).toBe(false);
    vi.mocked(cache.saveCache).mockRejectedValue(new Error('denied'));
    expect(await saveBuild('/d', 'k')).toBe(false);
    expect(core.warning).toHaveBeenCalledWith(
      'Could not save the build: denied'
    );
  });
});
