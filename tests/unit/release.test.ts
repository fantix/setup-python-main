import {execFileSync} from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {parse} from 'yaml';

// The script of the release workflow, run with bash against a fake gh that
// logs its calls.
const workflow = parse(
  fs.readFileSync('.github/workflows/release.yml', 'utf8')
);
const script: string = workflow.jobs['move-major-tag'].steps.find(
  (step: {name?: string}) => step.name === 'Move the major tag'
).run;

const SHA = 'c'.repeat(40);
const FAKE_GH = `#!/bin/bash
echo "gh $*" >> "$GH_LOG"
case "$*" in
  "api repos/o/r/git/matching-refs/tags/"*)
    for tag in $TAGS; do echo "refs/tags/$tag"; done ;;
  "api repos/o/r/commits/v404"*) echo "Not Found" >&2; exit 1 ;;
  "api repos/o/r/commits/"*) echo ${SHA} ;;
  "api repos/o/r/git/ref/tags/"*) [ "$HAS_MAJOR" = yes ] ;;
esac
`;

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spm-release-'));
  fs.writeFileSync(path.join(tmp, 'gh'), FAKE_GH, {mode: 0o755});
});

afterEach(() => {
  fs.rmSync(tmp, {recursive: true, force: true});
});

// Runs the script for a release tag. tags are the tags of the repo, the
// release among them.
function moveTag(
  tag: string,
  hasMajor: boolean,
  tags: string[] = [tag]
): string[] {
  const log = path.join(tmp, 'log');
  fs.writeFileSync(log, '');
  // As GitHub runs a step's script.
  execFileSync(
    'bash',
    ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script],
    {
      env: {
        PATH: `${tmp}${path.delimiter}${process.env.PATH}`,
        TAG: tag,
        GH_REPO: 'o/r',
        GH_LOG: log,
        TAGS: tags.join(' '),
        HAS_MAJOR: hasMajor ? 'yes' : 'no'
      },
      stdio: 'pipe'
    }
  );
  return fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
}

describe.skipIf(process.platform === 'win32')('release workflow', () => {
  // @lat: [[tests#Release#Moves the major tag]]
  it('moves an existing major tag to the release commit', () => {
    expect(
      moveTag('v1.2.3', true, ['v1.0.0', 'v1.2.3', 'v1.10.0-rc1'])
    ).toEqual([
      'gh api repos/o/r/git/matching-refs/tags/v1. --jq .[].ref',
      'gh api repos/o/r/commits/v1.2.3 --jq .sha',
      'gh api repos/o/r/git/ref/tags/v1',
      `gh api -X PATCH repos/o/r/git/refs/tags/v1 -f sha=${SHA} -F force=true`
    ]);
  });

  // @lat: [[tests#Release#Creates the major tag]]
  it('creates the major tag on the first release', () => {
    expect(moveTag('v2.0.0', false).at(-1)).toBe(
      `gh api -X POST repos/o/r/git/refs -f ref=refs/tags/v2 -f sha=${SHA}`
    );
  });

  // @lat: [[tests#Release#Leaves the major tag on a newer release]]
  it('does not move the major tag back for a fix to an older minor', () => {
    expect(moveTag('v1.1.5', true, ['v1.1.5', 'v1.2.0', 'v1.9.9'])).toEqual([
      'gh api repos/o/r/git/matching-refs/tags/v1. --jq .[].ref'
    ]);
  });

  it('compares versions as numbers', () => {
    expect(moveTag('v1.10.0', true, ['v1.9.0', 'v1.10.0']).at(-1)).toContain(
      '-X PATCH'
    );
  });

  // @lat: [[tests#Release#Rejects other tags]]
  it.each(['v1', 'v1.2', '1.2.3', 'v1.2.3-rc1', 'main'])(
    'fails on %j without touching tags',
    tag => {
      expect(() => moveTag(tag, true)).toThrow('is not a release tag');
      expect(fs.readFileSync(path.join(tmp, 'log'), 'utf8')).toBe('');
    }
  );

  it('stops before touching tags when the commit lookup fails', () => {
    expect(() => moveTag('v404.0.0', false)).toThrow();
    const log = fs.readFileSync(path.join(tmp, 'log'), 'utf8');
    expect(log).not.toContain('-X');
  });
});
