import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as fs from 'fs';
import {CPYTHON_BRANCH, CPYTHON_REPO} from './commit.js';

// Gets the source of one commit into dir, as a git checkout of a local
// branch named main. The build reads the commit from .git, so python -VV
// shows it, like "heads/main:5a24798".
export async function fetchSource(commit: string, dir: string): Promise<void> {
  core.startGroup(`Fetch CPython ${commit}`);
  try {
    fs.rmSync(dir, {recursive: true, force: true});
    fs.mkdirSync(dir, {recursive: true});
    const git = (...args: string[]) => exec.exec('git', args, {cwd: dir});
    await git('init', '--quiet');
    await git(
      'fetch',
      '--quiet',
      '--depth=1',
      '--no-tags',
      `https://github.com/${CPYTHON_REPO}.git`,
      commit
    );
    await git('checkout', '--quiet', '-B', CPYTHON_BRANCH, 'FETCH_HEAD');
  } finally {
    core.endGroup();
  }
}
