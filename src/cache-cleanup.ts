import * as core from '@actions/core';

// One build cache entry, as the GitHub API lists it.
export interface CacheEntry {
  id: number;
  key: string;
}

// The rest of a key after its variant part: the recipe version and the
// commit, see cacheKey.
const SECOND_PART = /^r(\d+)-[0-9a-f]{40}$/;

function recipeNumber(key: string, prefix: string): number | undefined {
  if (!key.startsWith(prefix)) {
    return undefined;
  }
  const match = SECOND_PART.exec(key.slice(prefix.length));
  return match ? Number(match[1]) : undefined;
}

// Picks the entries we may delete: the same variant, another commit, and
// the same recipe version or an older one. A newer recipe belongs to a newer
// version of this action that may run next to us, so it is left alone.
// Called before the build, so every entry it picks was already there when
// this job started, and so is for an older commit.
export function staleEntries(
  entries: CacheEntry[],
  variant: string,
  ourKey: string
): CacheEntry[] {
  const prefix = `${variant}-`;
  const ours = recipeNumber(ourKey, prefix);
  if (ours === undefined) {
    return [];
  }
  return entries.filter(e => {
    const recipe = recipeNumber(e.key, prefix);
    return e.key !== ourKey && recipe !== undefined && recipe <= ours;
  });
}

class NotAllowed extends Error {}

function api(token: string) {
  const base = process.env.GITHUB_API_URL || 'https://api.github.com';
  const repo = process.env.GITHUB_REPOSITORY;
  if (!repo || !token) {
    return undefined;
  }
  return async (method: string, path: string): Promise<Response> => {
    const response = await fetch(
      `${base}/repos/${repo}/actions/caches${path}`,
      {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'setup-python-main',
          'X-GitHub-Api-Version': '2022-11-28'
        },
        signal: AbortSignal.timeout(30_000)
      }
    );
    if (response.status === 401 || response.status === 403) {
      throw new NotAllowed(`GitHub API answered ${response.status}.`);
    }
    return response;
  };
}

// Lists the entries whose key starts with prefix, on every branch.
export async function listEntries(
  token: string,
  prefix: string
): Promise<CacheEntry[] | undefined> {
  const call = api(token);
  if (!call) {
    core.info('No token, so old build cache entries are not cleaned up.');
    return undefined;
  }
  const entries: CacheEntry[] = [];
  try {
    for (let page = 1; ; page++) {
      const query = new URLSearchParams({
        key: prefix,
        per_page: '100',
        page: `${page}`
      });
      const response = await call('GET', `?${query}`);
      if (!response.ok) {
        throw new Error(`GitHub API answered ${response.status}.`);
      }
      const body = (await response.json()) as {actions_caches: CacheEntry[]};
      entries.push(...body.actions_caches.map(({id, key}) => ({id, key})));
      // Stop at a short page, and after 1000 entries in any case.
      if (body.actions_caches.length < 100 || page >= 10) {
        return entries;
      }
    }
  } catch (err) {
    core.info(
      `Could not list old build cache entries, so they are not cleaned up: ` +
        (err as Error).message
    );
    return undefined;
  }
}

// Deletes the entries. One that is already gone is fine. Never fails the
// step.
export async function deleteEntries(
  token: string,
  entries: CacheEntry[]
): Promise<void> {
  const call = api(token);
  if (!call) {
    return;
  }
  for (const entry of entries) {
    try {
      const response = await call('DELETE', `/${entry.id}`);
      if (response.ok || response.status === 404) {
        core.info(`Deleted old build cache entry ${entry.key}`);
      } else {
        core.info(`Could not delete ${entry.key}: ${response.status}`);
      }
    } catch (err) {
      core.info(
        `Could not delete old build cache entries: ${(err as Error).message}`
      );
      if (err instanceof NotAllowed) {
        return;
      }
    }
  }
}
