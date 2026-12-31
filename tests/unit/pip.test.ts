import {beforeEach, describe, expect, it, vi} from 'vitest';
import * as exec from '@actions/exec';
import {checkPipVersion, installPip} from '../../src/pip.js';

vi.mock('@actions/exec');
vi.mock('@actions/core', async importOriginal => ({
  ...(await importOriginal<object>()),
  info: vi.fn()
}));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('checkPipVersion', () => {
  // @lat: [[tests#Pip version#Takes major, minor and patch]]
  it.each(['', '25', '25.1', '25.1.1'])('accepts %j', version => {
    expect(checkPipVersion(version)).toBe(version);
  });

  // @lat: [[tests#Pip version#Rejects other forms]]
  it.each(['latest', '25.*', '>=25', '25.1.1.1', 'v25', '25.'])(
    'rejects %j',
    version => {
      expect(() => checkPipVersion(version)).toThrow(
        `Invalid pip-version "${version}".`
      );
    }
  );
});

describe('installPip', () => {
  // @lat: [[tests#Pip version#Installs that pip]]
  it('installs that pip version with the interpreter', async () => {
    await installPip('/p/bin/python', '25.1');
    expect(exec.exec).toHaveBeenCalledWith('/p/bin/python', [
      '-I',
      '-m',
      'pip',
      'install',
      '--upgrade',
      'pip==25.1',
      '--disable-pip-version-check',
      '--no-warn-script-location'
    ]);
  });

  // @lat: [[tests#Pip version#Leaves pip alone without a version]]
  it('does nothing without a version', async () => {
    await installPip('/p/bin/python', '');
    expect(exec.exec).not.toHaveBeenCalled();
  });
});
