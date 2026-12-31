import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {KeyParts} from '../../src/build-cache.js';
import {
  makeRecord,
  readRecord,
  RECORD_FILE,
  removeRecord,
  sameBuild,
  writeRecord
} from '../../src/install-record.js';

const PARTS: KeyParts = {
  osRelease: 'ubuntu-26.04',
  arch: 'x64',
  freethreaded: false,
  installDir: '/tc/cpython-main/x64',
  commit: 'a'.repeat(40)
};

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spm-record-'));
});

afterEach(() => {
  fs.rmSync(dir, {recursive: true, force: true});
});

describe('install record', () => {
  // @lat: [[tests#Install folder reuse#Record matches only the same build]]
  it('matches only the same commit, recipe, system and options', () => {
    const record = makeRecord(PARTS, '3.16.0-alpha.3', 'build');
    expect(sameBuild(record, PARTS)).toBe(true);
    expect(sameBuild(undefined, PARTS)).toBe(false);
    for (const change of [
      {commit: 'b'.repeat(40)},
      {recipe: 'r0'},
      {osRelease: 'ubuntu-24.04'},
      {arch: 'arm64'},
      {freethreaded: true}
    ]) {
      expect(sameBuild({...record, ...change}, PARTS)).toBe(false);
    }
  });

  it('writes and reads back the record', () => {
    const record = makeRecord(
      PARTS,
      '3.16.0-alpha.3',
      'cache',
      new Date('2026-01-02T03:04:05Z')
    );
    writeRecord(dir, record);
    expect(readRecord(dir)).toEqual({
      commit: 'a'.repeat(40),
      recipe: 'r1',
      osRelease: 'ubuntu-26.04',
      arch: 'x64',
      freethreaded: false,
      version: '3.16.0-alpha.3',
      source: 'cache',
      installedAt: '2026-01-02T03:04:05.000Z'
    });
  });

  it('removes the record and nothing else', () => {
    writeRecord(dir, makeRecord(PARTS, '3.16.0-alpha.3', 'build'));
    fs.writeFileSync(path.join(dir, 'python'), '');
    removeRecord(dir);
    removeRecord(dir);
    expect(readRecord(dir)).toBeUndefined();
    expect(fs.existsSync(path.join(dir, 'python'))).toBe(true);
  });

  it('reads nothing from a missing or broken record', () => {
    expect(readRecord(dir)).toBeUndefined();
    for (const text of ['{not json', 'null', '"text"']) {
      fs.writeFileSync(path.join(dir, RECORD_FILE), text);
      expect(readRecord(dir)).toBeUndefined();
      expect(sameBuild(readRecord(dir), PARTS)).toBe(false);
    }
  });
});
