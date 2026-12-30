import {readFileSync} from 'fs';
import {afterEach, describe, expect, it} from 'vitest';
import {parse} from 'yaml';
import {checkPlatform, readInputs} from '../../src/inputs.js';
import {DEFAULT_INPUTS, setInputs} from './helpers.js';

let clear = () => {};

afterEach(() => {
  clear();
});

describe('readInputs', () => {
  // @lat: [[tests#Inputs#Reads every input]]
  it('reads every input', () => {
    clear = setInputs({
      architecture: 'arm64',
      freethreaded: 'true',
      cache: 'pip',
      'cache-dependency-path': 'requirements/*.txt',
      'pip-version': '25.1',
      'update-environment': 'false',
      token: 'secret'
    });
    expect(readInputs('linux', 'arm64')).toEqual({
      architecture: 'arm64',
      freethreaded: true,
      cache: 'pip',
      cacheDependencyPath: 'requirements/*.txt',
      pipVersion: '25.1',
      updateEnvironment: false,
      token: 'secret'
    });
  });

  // @lat: [[tests#Inputs#Defaults to the runner architecture]]
  it('uses the runner architecture when the input is empty', () => {
    clear = setInputs();
    const inputs = readInputs('linux', 'x64');
    expect(inputs.architecture).toBe('x64');
    expect(inputs.freethreaded).toBe(false);
    expect(inputs.updateEnvironment).toBe(true);
  });

  // @lat: [[tests#Inputs#Rejects a bad boolean]]
  it.each(['freethreaded', 'update-environment'])(
    'rejects a %s value that is not a boolean',
    name => {
      clear = setInputs({[name]: 'yes please'});
      expect(() => readInputs('linux', 'x64')).toThrow(name);
    }
  );

  // @lat: [[tests#Dependency cache#Fails on another cache before the build]]
  it('rejects a cache other than pip while reading the inputs', () => {
    clear = setInputs({cache: 'poetry'});
    expect(() => readInputs('linux', 'x64')).toThrow(
      "Caching for 'poetry' is not supported."
    );
  });

  // @lat: [[tests#Pip version#Fails before the build]]
  it('rejects a bad pip-version while reading the inputs', () => {
    clear = setInputs({'pip-version': 'latest'});
    expect(() => readInputs('linux', 'x64')).toThrow(
      'Invalid pip-version "latest".'
    );
  });

  // @lat: [[tests#Inputs#Ignores the case of architecture]]
  it('accepts the architecture in upper case', () => {
    clear = setInputs({architecture: 'ARM64'});
    expect(readInputs('darwin', 'arm64').architecture).toBe('arm64');
  });

  // @lat: [[tests#Inputs#Matches action.yml]]
  it('reads the inputs and defaults that action.yml declares', () => {
    const action = parse(readFileSync('action.yml', 'utf8'));
    const declared: Record<string, string> = {};
    for (const [name, spec] of Object.entries(action.inputs)) {
      const value = (spec as {default?: unknown}).default;
      declared[name] =
        name === 'token' || value === undefined ? '' : String(value);
    }
    expect(declared).toEqual(DEFAULT_INPUTS);
  });
});

describe('checkPlatform', () => {
  // @lat: [[tests#Inputs#Accepts the supported runners]]
  it.each([
    ['linux', 'x64'],
    ['linux', 'arm64'],
    ['darwin', 'arm64'],
    ['win32', 'x64']
  ])('accepts %s on %s', (platform, arch) => {
    expect(checkPlatform(platform, arch, '')).toBe(arch);
    expect(checkPlatform(platform, arch, arch)).toBe(arch);
  });

  // @lat: [[tests#Inputs#Rejects unsupported runners]]
  it.each([
    ['darwin', 'x64', 'macOS on x64'],
    ['win32', 'arm64', 'Windows on arm64'],
    ['linux', 'ia32', 'Linux on ia32'],
    ['freebsd', 'x64', 'freebsd on x64']
  ])('rejects %s on %s', (platform, arch, name) => {
    expect(() => checkPlatform(platform, arch, '')).toThrow(
      `This action does not support ${name}.`
    );
  });

  // @lat: [[tests#Inputs#Architecture must match the runner]]
  it.each([
    ['x64', 'arm64'],
    ['arm64', 'x64'],
    ['x64', 'x86']
  ])('rejects %s on an %s runner', (runner, requested) => {
    expect(() => checkPlatform('linux', runner, requested)).toThrow(
      `The architecture input is ${requested}, but this runner is ${runner}.`
    );
  });
});
