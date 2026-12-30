# Action

What the action does when a job runs it, step by step. The inputs and outputs are declared in [[action.yml]].

## Inputs and runner check

[[src/inputs.ts#readInputs]] reads the inputs first. It fails the step early when the action cannot run here.

The action builds on the runner it runs on, so [[src/inputs.ts#checkPlatform]] only accepts Linux on x64 and arm64, macOS on arm64 and Windows on x64. An `architecture` input must match the runner, since there are no cross builds. Leaving it empty means the runner architecture.

Inputs that pick a version, such as `python-version`, are not declared. GitHub warns about undeclared inputs, so we write no code for them. The other inputs keep their setup-python names and meaning, apart from the differences listed in [[README.md]].

The end-to-end tests run on Ubuntu 26.04 (`ubuntu-latest` and `ubuntu-26.04-arm`), `macos-latest` and `windows-latest`. Ubuntu 24.04 should work too, but without the C `decimal` module, see [[action#Building#Linux]]. Self-hosted runners and job containers should work when they have what the build needs, but are not tested.

## Finding the commit

[[src/commit.ts#findCommit]] finds the commit to build and sets the `commit` output. Every run asks again, so it always builds the latest commit.

It asks the GitHub API for the head of `main` in `python/cpython` first, with a 10-second timeout. It sends the `token` input only when the workflow runs on github.com. If the API fails, for example with a rate limit, it falls back to `git ls-remote`, which needs no token.

Tests can pin the commit with the `SETUP_PYTHON_MAIN_COMMIT` variable, see [[src/commit.ts#PIN_VARIABLE]]. It takes a full hash only. It is not a documented input. The end-to-end workflow sets it from its optional `commit` input, for days when `main` does not build.

## Building

[[src/build.ts#build]] builds the commit into the install folder. We build a normal release interpreter with no PGO and no LTO, because a short build matters more here than a fast interpreter.

Before a build or a restore from the cache, the system packages are installed, see [[src/build.ts#prepare]]. A cached build links against them too.

1. [[src/source.ts#fetchSource]] fetches only that commit into the runner temp folder and checks it out as a branch named `main`. The build reads `.git`, so `python -VV` shows `heads/main:<short hash>`.
2. The install folder is emptied, since it may hold an older build.
3. The build for the system runs. [[src/build.ts#checkBuildWritten]] guards against a system with no build, though the runner check rejects those first.
4. `python` and `pip` are added next to `python3` and `pip3`.
5. [[src/build.ts#verify]] checks the result: `python -VV` must show the commit, and the modules that need system libraries must import, see [[src/build.ts#checkModules]]. On macOS that includes the modules that use Homebrew libraries.

The build goes into the fixed install folder, see [[action#Install folder]].

### Linux

[[src/linux.ts#buildLinux]] installs the apt packages in [[src/linux.ts#APT_PACKAGES]] that are missing, then runs `configure`, `make -j` and `make install`.

The package list comes from `.github/workflows/posix-deps-apt.sh` in CPython, without what only its tests need, and with the real names `libncurses-dev` and `libreadline-dev` in place of old aliases. A package that apt does not have on this release is skipped with a warning. Ubuntu 24.04 has no `libmpdec-dev`. CPython no longer bundles mpdecimal, so `decimal` then falls back to pure Python. We test on Ubuntu 26.04, which is `ubuntu-latest`. `configure` gets `--enable-shared` and an rpath to the install `lib` folder, see [[src/linux.ts#configureArgs]]. `make install` also runs `ensurepip`, so `pip` comes with the build.

The interpreter links against the system libraries installed for the build, so the same packages must be there before a cached build is used.

### macOS

[[src/macos.ts#buildMacos]] builds the same way as on Linux, with libraries from Homebrew.

[[src/macos.ts#installBrewPackages]] installs the formulae in [[src/macos.ts#BREW_PACKAGES]] that are missing, without updating Homebrew first. The list has the canonical names of the formulae in `Misc/Brewfile` in CPython, since `brew list` prints those. The `make` that comes with Xcode is enough. `configure` gets the Homebrew OpenSSL and the gdbm paths, since gdbm has no pkg-config file, see [[src/macos.ts#configureArgs]]. It finds the other libraries through pkg-config. It does not get the whole Homebrew `include` and `lib` folders: Homebrew links a newer OpenSSL there, which would end up linked against the headers of the older one. A shared `libpython` on macOS records its full path, so no rpath is needed.

The cache key uses the macOS major version, such as `macos-26`.

### Windows

[[src/windows.ts#buildWindows]] runs `Platforms\Windows\build.bat` for x64 in release mode.

While it builds, it gets the external libraries: OpenSSL, libffi and Tcl/Tk as prebuilt binaries, and the others as source. So nothing is installed first. The runner already has Visual Studio. A free-threaded build goes to `PCbuild\amd64t` instead of `PCbuild\amd64`, see [[src/windows.ts#buildDir]].

Then `Platforms\Windows\layout` copies the build into the install folder with the parts in [[src/windows.ts#LAYOUT_OPTIONS]]: what `make install` ships on Linux and macOS, such as Tcl/Tk, IDLE, the tests, venv, the headers and the libraries, plus `python.exe` and `python3.exe`. Last, `ensurepip` installs pip, which puts `pip.exe`, `pip3.exe` and `pip3.X.exe` in `Scripts`.

The cache key uses `os.release()`, such as `win32-10.0.26100`. It stays the same through monthly updates and changes with a new Windows Server version.

### Free-threaded

With `freethreaded: true`, the build has no GIL. It is a variant of its own, with its own install folder from [[src/paths.ts#installDir]] and its own part in [[src/build-cache.ts#variantKey]], so the two never mix.

On Linux and macOS `configure` gets `--disable-gil`, see [[src/linux.ts#configureArgs]] and [[src/macos.ts#configureArgs]]. `make install` then makes `python3.Xt`, with `python3.X` and `python3` linked to it, and `pip3` and `pip3.X`. `python` and `pip` are added as for any build. On Windows `build.bat` gets `--disable-gil` and [[src/windows.ts#layoutArgs]] adds the free-threaded binaries, such as `python3.Xt.exe`. `python-version` ends in `t`, as in setup-python, see [[src/environment.ts#formatVersion]].

## Install folder

The interpreter lives in the runner tool cache at `cpython-main/<arch>`, with `-freethreaded` added to the arch for a free-threaded build, see [[src/paths.ts#installDir]].

The path has no version and no commit in it. It is known before anything about the build is, and it stays the same from one commit to the next. A self-hosted runner then keeps one copy, and a cached virtualenv keeps pointing at a real interpreter.

Because the path is fixed, `pythonLocation` stays the same when the interpreter changes. Workflows that put `pythonLocation` in their own cache keys should use the `commit` output instead, as [[README.md]] says. A build cannot be moved to another path, which is why the install path is part of the build cache key.

## Build cache

A finished build is stored in the GitHub Actions cache of the repo that runs the action, keyed by the exact commit. [[src/interpreter.ts#getInterpreter]] runs the steps.

1. Install the system packages.
2. If the install folder already holds this build and it works, use it as it is, see [[action#Build cache#Install folder reuse]].
3. Empty the install folder and restore the entry with exactly our key, see [[src/build-cache.ts#restoreBuild]]. A failed restore is a miss.
4. On a hit, check the build with [[src/build.ts#verify]]. If the check fails, treat it as a miss. The cache does not take a second entry with the same key, so the broken entry is deleted before the save, when the token allows it.
5. On a miss, build, check, and save right away with [[src/build-cache.ts#saveBuild]], not at the end of the job, so a later failing step does not throw the build away. A refused save, for example in a pull request from a fork, is fine.

The `build-cache-hit` output is `true` when nothing was built.

[[src/build-cache.ts#cacheKey]] makes the key from two parts. The first, [[src/build-cache.ts#variantKey]], tells build variants apart: the prefix `setup-python-main-build`, the OS release such as `ubuntu-26.04`, the architecture, `default` or `freethreaded`, and a short hash of the install folder. The second goes out of date: [[src/build-cache.ts#RECIPE_VERSION]] and the commit hash. Bump the recipe version when the way we build changes.

`main` gets many commits a day, so the cache mostly helps jobs and re-runs that land on the same commit. GitHub scopes caches by branch: a run reads the entries of its own branch, of the base branch of its pull request, and of the default branch.

The runner image version is left out of the key on purpose. GitHub rolls a new image out over several days, and jobs land on both versions during that time. With the image version in the key, the two would keep deleting each other's entry. The check after a restore covers the rare case where a system library changed.

Tests add a name to the first part with the `SETUP_PYTHON_MAIN_CACHE_NAME` variable, see [[src/build-cache.ts#CACHE_NAME_VARIABLE]]. It is not a documented input. Each end-to-end run sets it to something of its own, and its last job deletes the run's entries once every job passed. A pull request from a fork may not save to the cache, so the end-to-end test that expects a hit is skipped there.

### Install folder reuse

A runner that keeps its tool cache, like a self-hosted one, may already hold the build, so it is used without the cache or a build.

Once a build or a restore has passed [[src/build.ts#verify]], [[src/install-record.ts#writeRecord]] writes `setup-python-main.json` into the install folder. It records the commit, the recipe version, the OS release, the architecture, whether it is free-threaded, the version, whether it was built or restored, and when. The time is there so that an input accepting a build up to a given age can be added later.

The record is written after the save, so it never goes into the cache entry. A job killed halfway through a restore therefore leaves a folder with no record, which is never reused. Before a folder is emptied, the record is deleted first for the same reason. Failing to write the record is only a warning.

[[src/install-record.ts#sameBuild]] compares the record with the parts of the cache key. When they match and the check passes again, the folder is used as it is. Otherwise it is emptied and the cache is tried, as on any runner.

A reused folder keeps what earlier jobs put into it, such as packages or the pip that `pip-version` installed. setup-python behaves the same on self-hosted runners.

## Cache cleanup

After a save, the older entries of the same variant are deleted. One copy per variant is enough. [[src/cache-cleanup.ts]] does it with the GitHub API and the `token` input.

Deleting has to be safe when many jobs run at once. A key never changes its content, so a race can cost an extra build but can never hand out the wrong interpreter.

The rules:

- On a miss, before the build starts, [[src/cache-cleanup.ts#listEntries]] lists the entries whose key starts with our variant part. [[src/cache-cleanup.ts#staleEntries]] keeps those with another commit and the same or an older recipe version. These are the only entries we may delete. A newer recipe version belongs to a newer version of this action that may run in the same repo, so it is left alone.
- Delete them after our own save worked. If the build fails or the save is refused, delete nothing. We must not end up with no copy at all.
- An entry that is already gone when we try to delete it is fine.
- If we may not list or delete, skip the cleanup without failing. It needs a token with `actions: write`. GitHub drops entries that nobody used for 7 days anyway.
- A broken entry with our own key is deleted before the build, so the save can replace it. This deletes our key on every branch. If the check failed because of the runner and not the entry, that costs a rebuild, but nothing worse.
- With the test-only commit pin, nothing is cleaned up, so a test on an old commit cannot delete newer builds.

The list is made before the build because two jobs can be on different commits at the same time. Say job A starts on an older commit and finishes after job B, which is on a newer one. If A deleted every other entry after its save, it would delete the newer build of B. An entry that was already there when A started can only be for an older commit, because a build takes minutes. So deleting just those is safe.

What can still happen, and why it is fine:

- Two jobs build the same commit at once. GitHub lets one save and refuses the other. Both builds are the same.
- A job is downloading an entry while another job deletes it. The restore may fail, and then that job builds.
- A late job on an older commit saves its entry after a newer job cleaned up. That entry stays until the next build cleans up, or until GitHub drops it.

The cleanup covers all branches, not only the current one. An entry for an older commit is of no use to any branch.

## Pip version

With `pip-version`, [[src/pip.ts#installPip]] runs `python -m pip install --upgrade pip==<version>` after the environment is set up, as setup-python does. [[src/pip.ts#checkPipVersion]] checks the form `major[.minor][.patch]` while the inputs are read, so a typo fails before the build.

The build cache keeps the pip that came with the build, since the save happens before this step.

## Dependency cache

With `cache: pip`, the pip download and wheel cache is kept in the Actions cache, ported from setup-python. Only pip is supported; anything else fails when the inputs are read, see [[src/pip-cache.ts#checkCache]].

[[src/main.ts#run]] hashes the dependency files with [[src/pip-cache.ts#dependencyHash]] before the build, so a missing file fails early. After the pip install, [[src/pip-cache.ts#restorePipCache]] asks the interpreter for its pip cache folder and restores it. `cache-hit` is `true` only on the exact key.

The key from [[src/pip-cache.ts#pipCacheKeys]] has the OS release, the architecture, the `python-version` output and the file hash, but no commit. A wheel built on an older commit of the same version can then be reused, as with `3.x-dev` in setup-python. The `t` of a free-threaded version keeps the two builds apart.

The post step, [[src/post.ts#runPost]], runs only when the job succeeded. [[src/pip-cache.ts#savePipCache]] saves the folder unless the exact key was restored. Problems with the cache service are warnings, never failures.

When the cache service is not available, the pip cache is skipped with a warning.

## Outputs and environment

After the build, [[src/main.ts#run]] sets the outputs and, unless `update-environment` is `false`, the environment, the way setup-python does.

- `python-version` comes from the interpreter, written as setup-python writes pre-releases, such as `3.16.0-alpha.3`, see [[src/environment.ts#formatVersion]]. It has no commit in it, so a cache keyed on it does not change with every commit. The `commit` output is for that.
- `python-path` is `bin/python` in the install folder, or `python.exe` on Windows.
- [[src/environment.ts#updateEnvironment]] sets `pythonLocation`, `Python_ROOT_DIR`, `Python2_ROOT_DIR`, `Python3_ROOT_DIR` and `PKG_CONFIG_PATH`, adds the install folder and its `bin` folder to `PATH`, and on Linux puts the install `lib` folder first in `LD_LIBRARY_PATH`. On Windows `PATH` gets `Scripts` and the per-user `Scripts` folder that `pip install --user` uses instead of `bin`. The interpreter tells where that folder is.
- The problem matcher for Python tracebacks, [[.github/python.json]], copied from setup-python, is turned on in every case.
