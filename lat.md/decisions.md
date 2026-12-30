# Decisions

Choices already made, with the reason for each. Change them here first if they turn out wrong.

- **TypeScript, not a composite action.** We need a post step, we port setup-python's cache code, and we want unit tests. See [[development]].
- **`dist/` is committed.** Then `uses: fantix/setup-python-main@<any ref>` works, also for a branch under test. CI makes sure it matches `src/`.
- **Exact commit.** The point of the action is the latest `main`, so every run asks for it and builds it if the cache does not have it, see [[action#Finding the commit]].
- **Fail when `main` does not compile.** A broken `main` is something the user should see.
- **One build flavor.** A release build with no PGO or LTO. More flavors mean more cache entries and more ways to break.
- **Actions cache of the calling repo.** Nothing to host and nothing to trust besides this action, see [[action#Build cache]].
- **`python-version` is the plain version.** For example `3.16.0-alpha.3`. The commit has its own `commit` output. With the commit added, a cache keyed on `python-version` would get a new entry for every CPython commit.
- **No `cache: uv`.** setup-python has none either: its maintainers said no for now in pull request 818. People use `astral-sh/setup-uv`, which does its own caching.
- **MIT license.** setup-python is MIT and we copy code from it.
