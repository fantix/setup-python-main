# Plan

How we get from an empty repo to a working action. This file tracks the work and gets deleted when the last step is done. Lasting knowledge moves into the other `lat.md/` files along the way.

## Goal

A GitHub Action that feels like [actions/setup-python](https://github.com/actions/setup-python) but always gives you CPython built from the latest commit on its `main` branch. setup-python has had an open request for this since 2019, in its issue 31.

```yaml
steps:
  - uses: fantix/setup-python-main@v1
  - run: python -VV
```

There is no `python-version` input. Everything else should work the way people know it from setup-python: `python` and `pip` on `PATH`, the same environment variables, the same outputs, the same dependency caching for pip.

## How to use this plan

One step ends up as one small commit on `main`. A new session picks up where the last one stopped.

- Take the first unchecked step in [[plan#Steps]] and do only that step.
- Follow [[conventions]]. That includes tests for what you build and an independent review before the change lands.
- A step can go through a pull request, see [[conventions#Pull requests]]. It is worth it when the step changes code and CI can check it before it lands on `main`.
- A step that adds behavior is done when that behavior has tests and CI is green on GitHub. Step 2 comes before CI, so the local checks are enough there.
- Tick the step in the same change. If the work changed the design, fix the text here too.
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
| `cache`, `cache-dependency-path` | Same, but only `pip` for now. Any other value fails with a clear message. |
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

The action builds for the runner it is called on. A job on `macos-latest` gets a macOS build, and a job on `windows-latest` gets a Windows build.

The goal is GitHub-hosted Ubuntu on x64 and arm64, macOS on arm64, and Windows on x64. Each of the three systems needs its own build code. We write that code for Linux first, then macOS, then Windows. On macOS on Intel, on Windows on arm64, and on a system whose build is not written yet, the action fails with a clear message.

Self-hosted runners and jobs that run in a container should work when the build tools are there, but we do not test them.

## How it works

Each run finds the latest commit, looks for a cached build of exactly that commit, builds if there is none, and then sets up the environment.

### Finding the commit

Every run asks GitHub for the head of `main` in `python/cpython`, so it always knows the latest commit.

Use the GitHub API with the `token` input. If that fails, for example with no token or a rate limit, fall back to `git ls-remote`, which needs no token.

Our own tests need to pin a commit so they can be repeated. Read it from an environment variable such as `SETUP_PYTHON_MAIN_COMMIT`. This is for tests only and is not a documented input.

### Build cache

A finished build is stored in the GitHub Actions cache of the repo that runs the action, keyed by the exact commit.

The key has two parts. The first part tells build variants apart: a fixed prefix, the OS release such as `ubuntu-24.04`, the architecture, the build options and the install path. The second part goes out of date: a recipe version and the commit hash. We bump the recipe version when we change how we build.

- Only an exact match counts. We never use a build of an older commit.
- On a hit, unpack, then check that the interpreter runs and that modules such as `ssl` and `sqlite3` import. If the check fails, treat it as a miss.
- On a miss, build, then save right away instead of at the end of the job. A later step that fails must not throw the build away.
- After a save, delete the older entries of the same variant, as described in [[plan#How it works#Cache cleanup]]. One copy per variant is enough.

The runner image version is left out of the key on purpose. GitHub rolls a new image out over several days, and jobs land on both versions during that time. With the image version in the key, the two would keep deleting each other's entry. The check after a restore covers the rare case where a system library changed.

Things to keep in mind:

- `main` gets many commits a day, so the cache mostly helps jobs and re-runs that land on the same commit. Most other runs build.
- GitHub scopes caches by branch. A branch reads its own entries, those of its base branch and those of the default branch.
- A save can be refused, for example in a pull request from a fork. Treat that as normal and carry on.
- A restore can fail too. Empty the install folder and build as if it was a miss.

### Cache cleanup

Deleting old entries has to be safe when many jobs run at once. A key never changes its content, so a race can cost an extra build but can never hand out the wrong interpreter.

The rules:

- On a miss, before the build starts, list the entries of the same variant whose second part differs from ours. These are the only entries we may delete.
- Delete them after our own save worked. If the build fails or the save is refused, delete nothing. We must not end up with no copy at all.
- An entry that is already gone when we try to delete it is fine.
- If we may not list or delete, skip the cleanup without failing. It needs a token with `actions: write`. GitHub drops entries that nobody used for 7 days anyway.

The list is made before the build because two jobs can be on different commits at the same time. Say job A starts on an older commit and finishes after job B, which is on a newer one. If A deleted every other entry after its save, it would delete the newer build of B. An entry that was already there when A started can only be for an older commit, because a build takes minutes. So deleting just those is safe.

What can still happen, and why it is fine:

- Two jobs build the same commit at once. GitHub lets one save and refuses the other. Both builds are the same.
- A job is downloading an entry while another job deletes it. The restore may fail, and then that job builds.
- A late job on an older commit saves its entry after a newer job cleaned up. That entry stays until the next build cleans up, or until GitHub drops it.

The cleanup covers all branches, not only the current one. An entry for an older commit is of no use to any branch.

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

A small file in the folder records the commit, the version, the build options and the build time. If the folder is already there and the file matches, use it and skip the cache.

Because the path is fixed, `pythonLocation` stays the same when the interpreter changes. Some workflows put `pythonLocation` in their own cache keys. The README has to tell them to use the `commit` output instead.

The build cannot be moved to another path, which is why the install path is part of the cache key.

### Dependency caching

`cache` and `cache-dependency-path` work as in setup-python, for pip only. We port its pip code and the post step that saves the cache.

The key uses the Python version without the commit, the same way setup-python does it for pre-releases. A wheel built on an older commit can then be reused on a newer one. That is the same risk people take today with `3.x-dev`.

### Testing

The test setup comes before any feature, and every step adds the tests for what it builds. Tests are the safety net: if some code turns out sloppy, the behavior still holds.

- **Unit tests** cover logic that needs no build: reading inputs, making cache keys, finding the commit, choosing which cache entries to delete. Calls to GitHub and to the cache are faked.
- **End-to-end tests** run the real action with `uses: ./` on every supported runner. A check script written in Python then runs on the interpreter that was set up. It checks what a user would see: the commands on `PATH`, the variables, the outputs, that the usual modules import, that a small C extension builds and imports.
- **The setup-python check.** The checks that should hold for setup-python too also run after the real `actions/setup-python` with a released Python. If a check fails there, the check is wrong. This keeps "works like setup-python" honest.

Each thing we test is written down as a test spec in `lat.md/tests.md`, which starts with the `require-code-mention` front matter. The test points back at its spec with an `@lat:` comment, and `lat check` then fails when a spec has no test. So the specs are the list of what the action promises.

lat reads these comments only in tracked source files such as `.ts` and `.py`, and not in workflow files or anywhere under a folder whose name starts with a dot. So every end-to-end check lives in the check script, outside `.github/`, and the workflow only calls it.

CI runs on every push to `main` and on every pull request. It checks formatting, types, unit tests, that `dist/` is up to date, `lat check`, and the end-to-end tests. The end-to-end jobs build CPython, so they take minutes. Where a test needs the same commit twice, it pins the commit.

End-to-end runs must not share build cache entries with each other or with real use. A test-only variable adds a name to the first part of the cache key. Each run sets it to something of its own, such as the run id. Then it builds for real, gets its own hits, and cleans up only its own entries.

The end-to-end jobs build whatever CPython `main` is at that moment. When a job fails because `main` itself does not build, that is not our bug. Run it again later, or pin the last good commit for that run. The end-to-end workflow takes an optional commit for days like that. Do not change our code to work around it.

### Code layout

A TypeScript action on Node 24, built like setup-python so its code is easy to port.

- `action.yml` declares the inputs, the outputs and the two entry points: the main step and the post step.
- `src/` holds the TypeScript. It is bundled into `dist/`, which is committed.
- Tests and CI are set up as described in [[plan#How it works#Testing]].

## Decisions

Choices already made, with the reason for each. Change them here first if they turn out wrong.

- **TypeScript, not a composite action.** We need a post step, we want to port setup-python's cache code, and we want unit tests.
- **`dist/` is committed.** Then `uses: fantix/setup-python-main@<any ref>` works, also for a branch under test. CI makes sure it matches `src/`.
- **Exact commit by default.** The point of the action is the latest `main`. An input that allows a slightly older cached build may come later, see [[plan#Later, maybe]].
- **Fail when `main` does not compile.** A broken `main` is something the user should see. An input that falls back to the last cached build may come later.
- **One build flavor.** A release build with no PGO or LTO. More flavors mean more cache entries and more ways to break.
- **Actions cache of the calling repo.** Nothing to host and nothing to trust besides this action.
- **`python-version` is the plain version.** For example `3.16.0-alpha.3`. The commit has its own `commit` output. With the commit added, a cache keyed on `python-version` would get a new entry for every CPython commit.
- **Tests first.** The test setup is built before the features, so every later step has something to check against.
- **MIT license.** setup-python is MIT and we copy code from it.

## Open questions

Things the repo owner should decide. Each gets a default that the steps assume until told otherwise.

Nothing is open right now.

## Steps

One step ends up as one small commit on `main`. Tick a step in the change that finishes it.

- [x] 1. Set up `lat.md/`, the conventions and this plan.
- [ ] 2. Scaffold the project: MIT license, `package.json`, TypeScript, a formatter, a test runner with a first unit test, `lat.md/tests.md` for the test specs with the `require-code-mention` front matter, and an `action.yml` that runs a hello-world `dist/`.
- [ ] 3. Add CI for this repo, on every push to `main` and every pull request: format, types, unit tests, `dist/` up to date, `lat check`.
- [ ] 4. End-to-end test setup: a workflow that runs the action with `uses: ./` on Ubuntu, macOS and Windows, and the check script from [[plan#How it works#Testing]]. Write the checks that setup-python has to pass too, and run them after the real `actions/setup-python` to prove them right. They do not run against our own action until step 8. Until then it only has to run.
- [ ] 5. Declare the inputs and outputs in `action.yml` and parse them. Fail when `architecture` differs from the runner, and on macOS on Intel and Windows on arm64.
- [ ] 6. Find the latest commit on `main`: API first, `git ls-remote` as fallback, the test-only pin. Set the `commit` output.
- [ ] 7. Linux build: fetch the source at that commit and build it into the install folder. End to end on Ubuntu x64 and arm64, call the interpreter by its path in the install folder and check that `python -VV` shows the commit, that `pip` works, and that modules such as `ssl`, `sqlite3`, `ctypes` and `lzma` import. On macOS and Windows, fail with a clear message for now and test for that message.
- [ ] 8. Set up the environment: `PATH`, the variables, the `python-version` and `python-path` outputs, the problem matcher, `update-environment: false`. The checks shared with setup-python now pass for our action on Linux.
- [ ] 9. Build cache: restore by exact key, check the restored build, save right after a build, set `build-cache-hit`. Test end to end that a second job on the same commit gets a hit, with a cache key name of its own for each run.
- [ ] 10. Cache cleanup, following the rules in [[plan#How it works#Cache cleanup]].
- [ ] 11. macOS build on arm64, passing the same end-to-end checks.
- [ ] 12. Windows build on x64, passing the same end-to-end checks. This includes the Windows `PATH` entries.
- [ ] 13. `freethreaded` on all platforms.
- [ ] 14. `pip-version`.
- [ ] 15. Dependency cache for pip: `cache`, `cache-dependency-path`, `cache-hit`, the post step. Fail with a clear message when `cache` is anything but `pip`.
- [ ] 16. Reuse an install folder that already holds the right commit, for self-hosted runners.
- [ ] 17. Write the README: usage, how it differs from setup-python, the `actions: write` permission, which output to use in cache keys, what build times to expect.
- [ ] 18. Release: a `v1` tag, a workflow that moves it on each release, Dependabot for npm and for actions.
- [ ] 19. Move what is still useful from this plan into the other `lat.md/` files. Then delete this file and the mentions of it in `AGENTS.md`, [[conventions]] and the index.

## Later, maybe

Ideas that are not part of the plan. Pick one up only after the owner says so.

- An input that allows a cached build up to a given age, for example six hours. Off by default, so the default stays the latest commit. With it, a run that finds a cached build young enough uses it and does not build. The fixed install path, the key layout and the build time in the install folder are there so this can be added.
- An input that allows falling back to the last cached build when `main` does not compile. Off by default.
- Inputs for more build options, such as `debug` and `jit`.
- macOS on Intel and Windows on arm64.
- Dependency cache for pipenv and poetry, ported from setup-python like the pip one.
- uv. setup-python has no `cache: uv`. Its maintainers said no for now in pull request 818, gave no reason, and said they may come back to it. The request in issue 822 was closed by its author. People use `astral-sh/setup-uv`, which does its own caching. We leave uv out too for now. Two things to look at when this comes up: whether uv picks up our interpreter from `PATH` without extra setup, and whether a `cache: uv` value is worth adding here.
- Prebuilt builds published from this repo on a schedule, so that most runs download instead of build.
- `mirror`, for hosts that cannot reach github.com.
- Cross builds on Windows, so `architecture` can differ from the runner.
