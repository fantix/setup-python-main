import * as core from '@actions/core';
import * as exec from '@actions/exec';
import * as os from 'os';

export const CPYTHON_REPO = 'python/cpython';
export const CPYTHON_BRANCH = 'main';
// Test-only: pins the commit so a test can be repeated. Not a documented
// input.
export const PIN_VARIABLE = 'SETUP_PYTHON_MAIN_COMMIT';

const SHA = /^[0-9a-f]{40}$/;
const API_TIMEOUT_MS = 10_000;

function checkSha(sha: string, source: string): string {
  const clean = sha.trim().toLowerCase();
  if (!SHA.test(clean)) {
    // Cut it short: a proxy can answer with a whole web page.
    const shown = JSON.stringify(sha.slice(0, 100));
    throw new Error(`${source} gave ${shown}, not a commit hash.`);
  }
  return clean;
}

// Asks the GitHub API for the head of main. The "sha" media type makes the
// API answer with just the hash. The token is only sent when the workflow
// runs on github.com, so a GitHub Enterprise token stays on its server.
export async function fromApi(token: string): Promise<string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github.sha',
    'User-Agent': 'setup-python-main',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  const server = process.env.GITHUB_SERVER_URL || 'https://github.com';
  if (token && server === 'https://github.com') {
    headers.Authorization = `Bearer ${token}`;
  }
  const url = `https://api.github.com/repos/${CPYTHON_REPO}/commits/${CPYTHON_BRANCH}`;
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(API_TIMEOUT_MS)
  });
  if (!response.ok) {
    throw new Error(`GitHub API answered ${response.status}.`);
  }
  return checkSha(await response.text(), 'The GitHub API');
}

// Asks the git server directly. Needs no token. Runs outside the checkout,
// so the settings of the user's repo do not apply.
export async function fromGit(): Promise<string> {
  const ref = `refs/heads/${CPYTHON_BRANCH}`;
  const {exitCode, stdout, stderr} = await exec.getExecOutput(
    'git',
    ['ls-remote', `https://github.com/${CPYTHON_REPO}.git`, ref],
    {
      silent: true,
      ignoreReturnCode: true,
      cwd: os.tmpdir(),
      env: {...process.env, GIT_TERMINAL_PROMPT: '0'}
    }
  );
  if (exitCode !== 0) {
    throw new Error(
      `git ls-remote failed with exit code ${exitCode}: ${stderr.trim()}`
    );
  }
  const line = stdout.split('\n').find(l => l.trim().endsWith(ref));
  if (!line) {
    throw new Error(`git ls-remote did not list ${ref}.`);
  }
  return checkSha(line.split(/\s+/)[0], 'git ls-remote');
}

// Finds the commit to build: the pin if set, else the head of main.
export async function findCommit(token: string): Promise<string> {
  const pinned = process.env[PIN_VARIABLE];
  if (pinned) {
    const sha = checkSha(pinned, PIN_VARIABLE);
    core.info(`Using the commit pinned by ${PIN_VARIABLE}: ${sha}`);
    return sha;
  }
  try {
    const sha = await fromApi(token);
    core.info(`Latest commit on ${CPYTHON_BRANCH}: ${sha}`);
    return sha;
  } catch (err) {
    core.info(
      `Could not ask the GitHub API for the latest commit: ` +
        `${(err as Error).message} Trying git ls-remote.`
    );
  }
  const sha = await fromGit();
  core.info(`Latest commit on ${CPYTHON_BRANCH}: ${sha}`);
  return sha;
}
