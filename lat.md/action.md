# Action

What the action does when a job runs it, step by step. The inputs and outputs are declared in [[action.yml]].

## Inputs and runner check

[[src/inputs.ts#readInputs]] reads the inputs first. It fails the step early when the action cannot run here.

The action builds on the runner it runs on, so [[src/inputs.ts#checkPlatform]] only accepts Linux on x64 and arm64, macOS on arm64 and Windows on x64. An `architecture` input must match the runner, since there are no cross builds. Leaving it empty means the runner architecture.

Inputs that pick a version, such as `python-version`, are not declared. GitHub warns about undeclared inputs, so we write no code for them.

## Finding the commit

[[src/commit.ts#findCommit]] finds the commit to build and sets the `commit` output. Every run asks again, so it always builds the latest commit.

It asks the GitHub API for the head of `main` in `python/cpython` first, with a 10-second timeout. It sends the `token` input only when the workflow runs on github.com. If the API fails, for example with a rate limit, it falls back to `git ls-remote`, which needs no token.

Tests can pin the commit with the `SETUP_PYTHON_MAIN_COMMIT` variable, see [[src/commit.ts#PIN_VARIABLE]]. It takes a full hash only. It is not a documented input. The end-to-end workflow sets it from its optional `commit` input, for days when `main` does not build.

## Building

[[src/build.ts#build]] builds the commit into the install folder. We build a normal release interpreter with no PGO and no LTO, because a short build matters more here than a fast interpreter.

1. [[src/source.ts#fetchSource]] fetches only that commit into the runner temp folder and checks it out as a branch named `main`. The build reads `.git`, so `python -VV` shows `heads/main:<short hash>`.
2. The install folder is emptied, since it may hold an older build.
3. The build for the system runs. Only Linux is written so far. On other systems [[src/build.ts#checkBuildWritten]] fails the step before anything else happens.
4. `python` and `pip` are added next to `python3` and `pip3`.
5. `python -VV` must show the commit, see [[src/build.ts#checkVersionText]].

The install folder comes from [[src/paths.ts#installDir]]: `cpython-main/<arch>` in the runner tool cache, with `-freethreaded` added for a free-threaded build. It has no version and no commit in it, so it is known before the build and stays the same from one commit to the next. The build cannot be moved to another path.

### Linux

[[src/linux.ts#buildLinux]] installs the apt packages in [[src/linux.ts#APT_PACKAGES]] that are missing, then runs `configure`, `make -j` and `make install`.

The package list comes from `.github/workflows/posix-deps-apt.sh` in CPython, without what only its tests need, and with the real names `libncurses-dev` and `libreadline-dev` in place of old aliases. A package that apt does not have on this release is skipped with a warning. Ubuntu 24.04 may lack `libmpdec-dev`. CPython no longer bundles mpdecimal, so `decimal` then falls back to pure Python. We test on Ubuntu 26.04, which is `ubuntu-latest`. `configure` gets `--enable-shared` and an rpath to the install `lib` folder, see [[src/linux.ts#configureArgs]]. `make install` also runs `ensurepip`, so `pip` comes with the build.

The interpreter links against the system libraries installed for the build, so the same packages must be there before a cached build is used.

## Outputs and environment

After the build, [[src/main.ts#run]] sets the outputs and, unless `update-environment` is `false`, the environment, the way setup-python does.

- `python-version` comes from the interpreter, written as setup-python writes pre-releases, such as `3.16.0-alpha.3`, see [[src/environment.ts#formatVersion]]. It has no commit in it, so a cache keyed on it does not change with every commit. The `commit` output is for that.
- `python-path` is `bin/python` in the install folder.
- [[src/environment.ts#updateEnvironment]] sets `pythonLocation`, `Python_ROOT_DIR`, `Python2_ROOT_DIR`, `Python3_ROOT_DIR` and `PKG_CONFIG_PATH`, adds the install folder and its `bin` folder to `PATH`, and on Linux puts the install `lib` folder first in `LD_LIBRARY_PATH`.
- The problem matcher for Python tracebacks, [[.github/python.json]], copied from setup-python, is turned on in every case.

Because the install folder is fixed, `pythonLocation` stays the same when the interpreter changes. Cache keys should use the `commit` output instead.
