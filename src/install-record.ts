// A small file in the install folder that says which build is in it, so a
// runner that keeps its tool cache, like a self-hosted one, can reuse it.
// It is written only after this run checked the folder, and never goes
// into the build cache, so a restore that stopped halfway has no record.
import * as fs from 'fs';
import * as path from 'path';
import {KeyParts, RECIPE_VERSION} from './build-cache.js';

export const RECORD_FILE = 'setup-python-main.json';

export interface InstallRecord {
  commit: string;
  recipe: string;
  osRelease: string;
  arch: string;
  freethreaded: boolean;
  // As in the python-version output.
  version: string;
  // Whether this runner built it or restored it from the build cache.
  source: 'build' | 'cache';
  // When it was installed, as an ISO date.
  installedAt: string;
}

export function makeRecord(
  parts: KeyParts,
  version: string,
  source: InstallRecord['source'],
  installedAt: Date = new Date()
): InstallRecord {
  return {
    commit: parts.commit,
    recipe: RECIPE_VERSION,
    osRelease: parts.osRelease,
    arch: parts.arch,
    freethreaded: parts.freethreaded,
    version,
    source,
    installedAt: installedAt.toISOString()
  };
}

// Written after the build or the restore passed the check, and after the
// save, so the cache entry does not have it.
export function writeRecord(dir: string, record: InstallRecord): void {
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(
    path.join(dir, RECORD_FILE),
    JSON.stringify(record, null, 2) + '\n'
  );
}

// Deletes the record, so the folder is no longer taken for a whole build.
export function removeRecord(dir: string): void {
  fs.rmSync(path.join(dir, RECORD_FILE), {force: true});
}

// The record in dir, or undefined when there is none or it cannot be read.
export function readRecord(dir: string): InstallRecord | undefined {
  try {
    const record: unknown = JSON.parse(
      fs.readFileSync(path.join(dir, RECORD_FILE), 'utf8')
    );
    return typeof record === 'object' && record !== null
      ? (record as InstallRecord)
      : undefined;
  } catch {
    return undefined;
  }
}

// True when the record is for the same build the cache key describes.
export function sameBuild(
  record: InstallRecord | undefined,
  parts: KeyParts
): boolean {
  return (
    record !== undefined &&
    record.commit === parts.commit &&
    record.recipe === RECIPE_VERSION &&
    record.osRelease === parts.osRelease &&
    record.arch === parts.arch &&
    record.freethreaded === parts.freethreaded
  );
}
