# Plan

How we get from an empty repo to a working action. This file tracks the work and gets deleted when the last step is done. Lasting knowledge moves into the other `lat.md/` files along the way.

## Goal

A GitHub Action that feels like [actions/setup-python](https://github.com/actions/setup-python) but always gives you CPython built from the latest commit on its `main` branch.

```yaml
steps:
  - uses: fantix/setup-python-main@v1
  - run: python -VV
```

There is no `python-version` input. Everything else should work the way people know it from setup-python: `python` and `pip` on `PATH`, the same environment variables, the same outputs, the same dependency caching.

## How to use this plan

One step is one small commit. A new session picks up where the last one stopped.

- Take the first unchecked step in [[plan#Steps]] and do only that step.
- Follow [[conventions]].
- Tick the step in the same commit. If the work changed the design, fix the text here too.
- Once something is built, describe it in a regular `lat.md/` file and cut the matching text here down to a link.
- If a step turns out too big, split it here first, then start.
- Things only the repo owner can decide go to [[plan#Open questions]]. Ask; do not guess.
- After the last step, delete this file.

## What users get

The parts of setup-python we match and the parts we leave out. Checked against setup-python v7.1.0.

### Inputs

Same names and meaning as setup-python where it makes sense. Inputs that pick a version are gone.

| Input | Here |
| --- | --- |
| `python-version`, `python-version-file` | Not accepted. We always build `main`. A `.python-version` file is ignored. |
| `check-latest`, `allow-prereleases` | Not accepted. They mean nothing here. |
| `mirror`, `mirror-token` | Not accepted for now. |
| `architecture` | Accepted, but it must match the runner. No cross builds. |
| `freethreaded` | Same. Builds the free-threaded interpreter. |
| `cache`, `cache-dependency-path` | Same. Caches what pip, pipenv or poetry download. |
| `pip-version` | Same. |
| `update-environment` | Same. |
| `token` | Same default. Used to ask GitHub for the latest commit and to delete old cache entries. |

GitHub already prints a warning when a workflow passes an input that the action does not declare. So someone who leaves `python-version` in gets told, and we write no code for it.

### Outputs

The three outputs of setup-python, plus two of our own.

| Output | Here |
| --- | --- |
| `python-version` | Version of the interpreter we built, written the way setup-python writes pre-releases, for example `3.16.0-alpha.3`. Ends in `t` for a free-threaded build. |
| `python-path` | Full path to the `python` executable. |
| `cache-hit` | Same. Tells whether the dependency cache was hit. |
| `commit` | New. Full hash of the CPython commit that was built. |
| `build-cache-hit` | New. `true` when the interpreter came from the build cache. |

### Environment

With `update-environment` on, which is the default, a job sees the same things setup-python sets up.

- `PATH` gets the install folder and its `bin` folder. On Windows it gets `Scripts` and the per-user `Scripts` folder instead of `bin`.
- `pythonLocation`, `Python_ROOT_DIR`, `Python2_ROOT_DIR`, `Python3_ROOT_DIR` and `PKG_CONFIG_PATH` are set.
- On Linux, `LD_LIBRARY_PATH` gets the install `lib` folder.
- These commands work: `python`, `python3`, `python3.X`, `pip`, `pip3`, `pip3.X`.

The Python problem matcher is turned on in every case, as setup-python does.

### Platforms

GitHub-hosted runners come first: Ubuntu on x64 and arm64, macOS on arm64 and Intel, Windows on x64 and arm64.

We build Linux first, then macOS, then Windows. Self-hosted runners and jobs that run in a container should work when the build tools are there, but we do not test them.

## How it works

Each run finds the latest commit, looks for a cached build of exactly that commit, builds if there is none, and then sets up the environment.

### Finding the commit

Every run asks GitHub for the head of `main` in `python/cpython`, so it always knows the latest commit.

Use the GitHub API with the `token` input. If that fails, for example with no token or a rate limit, fall back to `git ls-remote`, which needs no token.

Our own tests need to pin a commit so they can be repeated. Read it from an environment variable such as `SETUP_PYTHON_MAIN_COMMIT`. This is for tests only and is not a documented input.

### Build cache

A finished build is stored in the GitHub Actions cache of the repo that runs the action, keyed by the exact commit.

The key is made of a fixed prefix, a recipe version, the OS, the architecture, the runner image version, the build options, the install path and the commit hash. We bump the recipe version when we change how we build.

- Only an exact match counts. We never use a build of an older commit.
- On a hit, unpack and go.
- On a miss, build, then save right away instead of at the end of the job. A later step that fails must not throw the build away.
- After a save, delete the entries that match the key up to the commit but have a different commit. One copy per platform and option set is enough.

Deleting needs a token with `actions: write`. When the token cannot do it, skip it without failing. GitHub drops entries that nobody used for 7 days anyway.

Things to keep in mind:

- `main` gets many commits a day, so the cache mostly helps jobs and re-runs that land on the same commit. Most other runs build.
- GitHub scopes caches by branch. A branch reads its own entries, those of its base branch and those of the default branch.
- A save can be refused, for example in a pull request from a fork. Treat that as normal and carry on.
- A restore can fail too. Then build as if it was a miss.

### Building

We build a normal release interpreter with no PGO and no LTO. Here a short build matters more than a fast interpreter.

- Fetch the source of the exact commit in a way that lets the build record it, so `python -VV` shows the commit.
- Linux: install the apt packages that are missing, then `./configure --prefix=<install folder> --enable-shared` with an rpath to the install `lib` folder, `make -j`, `make install`. Take the package list from `.github/workflows/posix-deps-apt.sh` in CPython and drop what is only needed for its tests.
- macOS: get OpenSSL, xz and the other libraries from Homebrew, then build the same way as on Linux.
- Windows: `PCbuild\build.bat`, then `PC\layout` to make an install folder.
- After the install, make sure the `python` and `pip` names exist and run `python -VV` as a check.

The interpreter links against the libraries we installed for the build. So the same package install has to run before a cached build is used.

### Install folder

The interpreter lives in the runner tool cache at `cpython-main/<arch>`, with `-freethreaded` added to the arch for a free-threaded build.

The path has no version and no commit in it. We know it before we know anything about the build, and it stays the same from one commit to the next. A self-hosted runner then keeps one copy, and a cached virtualenv keeps pointing at a real interpreter.

A small file in the folder records the commit, the version and the build options. If the folder is already there and the file matches, use it and skip the cache.

The build cannot be moved to another path, which is why the install path is part of the cache key.

### Dependency caching

`cache` and `cache-dependency-path` work as in setup-python. We port its code for pip, pipenv and poetry, and the post step that saves the cache.

The key uses the Python version without the commit, the same way setup-python does it for pre-releases. A wheel built on an older commit can then be reused on a newer one. That is the same risk people take today with `3.x-dev`.

### Code layout

A TypeScript action on Node 24, built like setup-python so its code is easy to port.

- `action.yml` declares the inputs, the outputs and the two entry points: the main step and the post step.
- `src/` holds the TypeScript. It is bundled into `dist/`, which is committed.
- Unit tests cover the logic that needs no build: inputs, cache keys, finding the commit.
- An end-to-end workflow runs the real action on every platform and checks the result.
- CI checks formatting, types, unit tests, that `dist/` is up to date, and `lat check`.

## Decisions

Choices already made, with the reason for each. Change them here first if they turn out wrong.

- **TypeScript, not a composite action.** We need a post step, we want to port setup-python's cache code, and we want unit tests.
- **`dist/` is committed.** Then `uses: fantix/setup-python-main@<any ref>` works, also for a branch under test. CI makes sure it matches `src/`.
- **Exact commit only.** The point of the action is the latest `main`. Reusing a build that is a few commits old would hide that.
- **One build flavor.** A release build with no PGO or LTO. More flavors mean more cache entries and more ways to break.
- **Actions cache of the calling repo.** Nothing to host and nothing to trust besides this action.
- **MIT license.** setup-python is MIT and we copy code from it.

## Open questions

Things the repo owner should decide. Each has a default that the steps assume until told otherwise.

- **Shared prebuilt builds.** With an exact-commit cache, most runs build. This repo could build `main` on a schedule and publish the result, and the action could download it when the commit matches. Default: not now, see [[plan#Later, maybe]].
- **When `main` does not compile.** Fail the step, or fall back to the last cached build with a warning? Default: fail.
- **`python-version` output.** Plain version such as `3.16.0-alpha.3`, or with the commit added so that it is different for every build? Default: plain, with the commit in its own output.
- **More build options.** Do we want inputs such as `debug` or `jit`? Default: no.
- **Marketplace.** List the action there at the first release? Default: no.

## Steps

One step is one small commit. Tick a step in the commit that finishes it.

- [x] 1. Set up `lat.md/`, the conventions and this plan.
- [ ] 2. Scaffold the project: MIT license, `package.json`, TypeScript, a formatter, a test runner, and an `action.yml` that runs a hello-world `dist/`.
- [ ] 3. Add CI for this repo: format, types, unit tests, `dist/` up to date, `lat check`.
- [ ] 4. Declare the inputs and outputs in `action.yml` and parse them. Fail when `architecture` differs from the runner.
- [ ] 5. Find the latest commit on `main`: API first, `git ls-remote` as fallback, the test-only pin. Set the `commit` output.
- [ ] 6. Linux build: fetch the source at that commit and build it into the install folder. Add an end-to-end workflow for Ubuntu x64 and arm64 that checks `python -VV`, `pip`, and that modules such as `ssl`, `sqlite3`, `ctypes` and `lzma` import.
- [ ] 7. Set up the environment: `PATH`, the variables, the `python-version` and `python-path` outputs, the problem matcher, `update-environment: false`.
- [ ] 8. Build cache: restore by exact key, save right after a build, set `build-cache-hit`. Test end to end that a second job on the same commit gets a hit.
- [ ] 9. Delete old build cache entries after a save. Skip without failing when the token may not delete.
- [ ] 10. macOS build on arm64 and Intel, with end-to-end tests.
- [ ] 11. Windows build on x64 and arm64, with end-to-end tests. This includes the Windows `PATH` entries.
- [ ] 12. `freethreaded` on all platforms.
- [ ] 13. `pip-version`.
- [ ] 14. Dependency cache for pip: `cache`, `cache-dependency-path`, `cache-hit`, the post step.
- [ ] 15. Dependency cache for pipenv.
- [ ] 16. Dependency cache for poetry.
- [ ] 17. Reuse an install folder that already holds the right commit, for self-hosted runners.
- [ ] 18. Write the README: usage, how it differs from setup-python, the `actions: write` permission, what build times to expect.
- [ ] 19. Release: a `v1` tag, a workflow that moves it on each release, Dependabot for npm and for actions.
- [ ] 20. Move what is still useful from this plan into the other `lat.md/` files. Then delete this file and the mentions of it in `AGENTS.md`, [[conventions]] and the index.

## Later, maybe

Ideas that are not part of the plan. Pick one up only after the owner says so.

- Prebuilt builds published from this repo on a schedule, so that most runs download instead of build.
- Falling back to the last cached build when `main` does not compile.
- `debug` and `jit` build options.
- `mirror`, for hosts that cannot reach github.com.
- Cross builds on Windows, so `architecture` can differ from the runner.
