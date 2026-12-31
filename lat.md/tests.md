---
lat:
  require-code-mention: true
---
# Tests

What the action promises, one spec per test. Each spec is pointed at by an `@lat:` comment in the test that covers it.

Unit tests live in `tests/unit/` and run with `npm test`.

## Main step

The entry point of the action, [[src/main.ts#run]].

### Succeeds with valid inputs

With the default inputs on a supported runner, the step does not fail.

### Sets the commit output

The commit that was found is set as the `commit` output.

### Builds the commit it found

The commit from [[src/commit.ts#findCommit]] is passed to [[src/build.ts#build]] with the inputs and the system.

### Sets the outputs and the environment

After the build, `python-version` and `python-path` are set, the environment is updated for the install folder, and the problem matcher is turned on.

### Leaves the environment alone when asked

With `update-environment: false`, the outputs are still set and the problem matcher is still turned on, but `PATH` and the variables are not touched.

### Fails early where no build is written

A system with no build code fails with a clear message that lists the systems the action builds on. The runner check in [[src/inputs.ts#checkPlatform]] already rejects such systems, so this is a second guard.

### Restores the pip cache when asked

With `cache: pip`, the dependency files are hashed before the build, so a missing file fails early. The cache is restored after the pip install, keyed on the version.

### Skips the pip cache without the cache service

When the Actions cache service is not there, the pip cache is skipped with a warning, as in setup-python, and the step still passes.

### Installs the pip version asked for

`pip-version` is passed on to install that pip into the interpreter, after the build or restore.

### Fails the step on an error

Any error, such as a bad input, marks the step as failed with the error message, instead of crashing the runner.

## Inputs

Reading the inputs and checking the runner, in [[src/inputs.ts]].

### Reads every input

Each input declared in `action.yml` is read into [[src/inputs.ts#Inputs]], with `true` and `false` turned into booleans.

### Defaults to the runner architecture

An empty `architecture` means the runner architecture. `freethreaded` defaults to off and `update-environment` to on.

### Rejects a bad boolean

`freethreaded` and `update-environment` take only `true` or `false`, in any of the cases that `@actions/core` accepts. Anything else fails with a message that names the input.

### Ignores the case of architecture

`architecture: ARM64` is the same as `arm64`.

### Matches action.yml

The test defaults are the names and defaults declared in [[action.yml]], so a typo in either place fails a test. The `token` default is an expression and is left out.

### Accepts the supported runners

Linux on x64 and arm64, macOS on arm64 and Windows on x64 pass, with or without a matching `architecture`.

### Rejects unsupported runners

macOS on Intel, Windows on arm64 and any other system fail with a message that names the system and lists the supported ones.

### Architecture must match the runner

An `architecture` that differs from the runner fails, because the action does no cross builds.

## Pip version

The `pip-version` input, in [[src/pip.ts]], as in setup-python. The interpreter is faked.

### Takes major, minor and patch

An empty value, or a version like `25`, `25.1` or `25.1.1`, is accepted.

### Rejects other forms

Anything else, such as `latest`, `25.*` or `>=25`, fails with a message that shows the accepted form.

### Fails before the build

A bad `pip-version` fails while the inputs are read, before a build that takes minutes.

### Leaves pip alone without a version

With no `pip-version`, nothing is run, and the pip that came with the build stays.

### Installs that pip

`python -m pip install --upgrade pip==<version>` runs with the interpreter that was set up, as setup-python does it.

## Dependency cache

The pip cache in [[src/pip-cache.ts]], ported from setup-python, and the post step in [[src/post.ts]]. The cache service, pip and the file hashing are faked.

### Only pip is supported

`cache` may be empty or `pip`. Anything else fails with a message that says only pip is cached.

### Fails on another cache before the build

A `cache` other than `pip` fails while the inputs are read, before a build that takes minutes.

### Hashes the dependency files

The files in `cache-dependency-path`, by default `**/requirements.txt`, are hashed. When none match, `**/pyproject.toml` is used, as in setup-python.

### Fails without dependency files

When neither the given files nor `pyproject.toml` match, the step fails and names the patterns it tried.

### Key has the version but no commit

The key has the system, the architecture, the Python version and the file hash. A free-threaded build and a default one never restore each other's entries.

### Asks the interpreter for the cache folder

The folder comes from `pip cache dir` run by the interpreter that was set up, not by whatever `pip` is on `PATH`. A leading `~` is expanded, and a pip failure fails the step.

### Restores and sets cache-hit

`cache-hit` is `true` only when the exact key was restored. A match on the restore key, or a miss, gives `false`. The keys are saved for the post step.

### A failed restore only warns

When the cache service fails, the step warns, sets `cache-hit` to `false` and goes on, so the post step does not save either.

### Saves unless the exact key was restored

The post step saves the pip folder under the primary key, unless that key was restored, the restore never ran, or the folder does not exist.

### A failed save only warns

When saving fails, the post step warns but does not fail a job that passed.

### Post step needs the cache input

The post step does nothing unless `cache` is set.

## Finding the commit

How [[src/commit.ts#findCommit]] gets the commit to build. The API and `git` are faked.

### Asks the GitHub API first

The head of `main` comes from the commits API of `python/cpython`, asked for just the hash, with the token as a bearer token.

### Works without a token

With an empty token, the API request has no `Authorization` header.

### Falls back to git ls-remote

An error status, a body that is not a hash, a network error or a timeout makes it ask `git ls-remote` instead.

### Times out a slow API

The API request has a timeout, so a server that never answers does not hang the step. A timeout falls back to `git ls-remote`.

### Keeps the token on its server

When the workflow runs on another server than github.com, such as GitHub Enterprise Server, the token is not sent to the github.com API.

### Fails when both ways fail

If `git ls-remote` then fails too, or does not list `main`, the step fails with a clear message that includes what git said.

### Shortens a bad answer

An answer that is not a hash is cut to 100 characters in the error, so a web page from a proxy does not fill the log.

### A pin skips the lookup

A full hash in `SETUP_PYTHON_MAIN_COMMIT` is used as is, in lower case, without asking the API or `git`.

### Rejects a bad pin

A pin that is not a full 40-character hash fails, so a test never builds something it did not mean to.

## Building

Fetching the source and building it, in [[src/build.ts]], [[src/source.ts]] and [[src/linux.ts]]. Commands are faked.

### Fetches one commit as branch main

The source folder is emptied, then gets only the wanted commit, checked out as a local branch named `main`. The build reads `.git`, so `python -VV` shows `heads/main:<short hash>`.

### Installs only missing packages

`dpkg-query` tells which apt packages are installed. Only the others are installed, with `sudo -n env` unless the job runs as root, and with `DEBIAN_FRONTEND=noninteractive`. When nothing is missing, apt does not run at all.

### Skips packages apt does not have

A package that apt does not know on this release, such as `libmpdec-dev` on some Ubuntu 24.04 runners, is left out with a warning. The others are still installed.

### Says when dpkg is missing

On a Linux system without `dpkg-query`, the step fails with a message that says the build needs dpkg and apt.

### Installs only missing formulae on macOS

`brew list` tells which formulae are installed. Only the others are installed, with Homebrew's auto update turned off. Without Homebrew, the step fails with a clear message.

### Configures macOS with Homebrew libraries

On macOS, `configure` gets the Homebrew OpenSSL from `brew --prefix` with `--with-openssl`, the gdbm flags, and `--disable-gil` for a free-threaded build.

### Builds on Windows with build.bat

On Windows, `build.bat` builds x64 in release mode and fetches the external libraries. The layout script then fills the install folder, and `ensurepip` installs pip into `Scripts`.

### Lays out the Windows install

The layout script gets the source, the build folder, the install folder, and the parts to include: what `make install` ships on Linux and macOS, and `python.exe` and `python3.exe`.

### Free-threaded Windows builds have their own folder

A free-threaded build runs `build.bat` with `--disable-gil`, which builds into `PCbuild\amd64t`, and the layout script adds the free-threaded binaries.

### Configures a shared build with an rpath

`configure` gets the install folder as prefix, `--enable-shared`, and an rpath to the install `lib` folder, so the interpreter finds `libpython` without `LD_LIBRARY_PATH`.

### Builds into the install folder

An older build in the install folder is removed first. The result has `bin/python` and `bin/python3` there.

### Adds python and pip

`make install` only makes `python3` and `pip3`. `python` and `pip` are added as links to them.

### Checks the interpreter

The check runs `python -VV` and imports the modules that need system libraries, such as `ssl` and `sqlite3`, and on macOS those that need Homebrew libraries. It runs after a build and after a restore from the cache.

### Checks that python -VV shows the commit

The short hash in the `python -VV` text must be the start of the commit we wanted.

### Fails when the build shows another commit

If `python -VV` shows another commit, the step fails.

### Install folder has no version in it

The install folder is `cpython-main/<arch>` in the runner tool cache, with `-freethreaded` added to the arch for a free-threaded build.

## Environment

Outputs, variables and `PATH`, in [[src/environment.ts]]. The runner commands are faked.

### Writes the version like setup-python

`python-version` is like `3.16.0`, `3.16.0-alpha.3`, `3.16.0-beta.1` or `3.16.0-rc.2`, with `t` added for a free-threaded build.

### Sets the variables setup-python sets

`pythonLocation`, `Python_ROOT_DIR`, `Python2_ROOT_DIR` and `Python3_ROOT_DIR` are the install folder, and `PKG_CONFIG_PATH` is its `lib/pkgconfig`. `PATH` gets the install folder and its `bin` folder, with `bin` first.

### Adds lib to LD_LIBRARY_PATH on Linux

On Linux the install `lib` folder goes first in `LD_LIBRARY_PATH`, unless it is already there. Other systems leave the variable alone.

### Windows gets Scripts on PATH

On Windows, `PATH` gets the install folder, its `Scripts` folder and the per-user `Scripts` folder, in setup-python's order, and `LD_LIBRARY_PATH` is left alone.

### Problem matcher is in the action

The matcher path, seen from the bundle in `dist/setup`, is `.github/python.json` in the action, and that file is a matcher for Python tracebacks.

## Build cache

Keys, restore and save in [[src/build-cache.ts]], and the order of steps in [[src/interpreter.ts#getInterpreter]]. The cache is faked.

### Key has a variant and a commit part

The key is the variant part, then the recipe version and the full commit hash. The variant part starts with `setup-python-main-build`.

### Variants get different keys

The OS release, the architecture, the free-threaded option and the install folder each change the variant part. The commit does not.

### Test runs add a name

`SETUP_PYTHON_MAIN_CACHE_NAME` adds a name right after the prefix, so test runs do not share entries.

### Only an exact key is a hit

The cache library matches keys by prefix. Only an entry with exactly our key counts as a hit.

### A failed restore is a miss

An error during the restore is logged as a warning and counts as a miss.

### A refused save is fine

A save that is refused or fails is logged and the step goes on.

### A hit skips the build

On a hit the install folder is emptied, restored and checked, and nothing is built. System packages are still installed first.

### A miss builds and saves at once

On a miss the commit is built, checked and saved right away, before the step ends.

### A broken cached build is a miss

If the restored build fails the check, it is built again and saved. A build that fails the check is never saved.

## Install folder reuse

Using a build that is already in the install folder, in [[src/install-record.ts]] and [[src/interpreter.ts#getInterpreter]]. Builds and the cache are faked.

### Record matches only the same build

The record matches only when the commit, the recipe version, the OS release, the architecture and the free-threaded option are all the same. A missing or broken record matches nothing.

### Records the build

After a build works, the record with the version and the time is in the install folder. It is written after the save, so the cache entry never has it.

### A failed record only warns

When the record cannot be written, a warning says so and the good build is still used. The cache entry is not taken for broken.

### Records a restored build

A restored build gets a record once it passed the check, so a later run can reuse it. A restored build that fails the check gets none.

### Uses a folder that holds the build

When the record matches and the build works, the folder is used as it is: nothing is restored, built or deleted, and `build-cache-hit` is `true`.

### Replaces a folder with another build

A record for another commit empties the folder and goes on to the cache as usual.

### Replaces a folder that does not work

When the record matches but the check fails, a warning says so, and the folder is replaced from the cache.

## Cache cleanup

Deleting old build cache entries, in [[src/cache-cleanup.ts]] and [[src/interpreter.ts#getInterpreter]]. The GitHub API is faked.

### Deletes only older entries of the variant

Only entries of our exact variant with another commit and the same or an older recipe version are picked. Our own key, newer recipe versions, other variants and keys of another shape are left alone.

### Lists every page

Entries are listed by key prefix with the repo's cache API, 100 at a time, until a page comes back short or after ten pages.

### Skips cleanup without permission

Without a token or a repository, on a 401, 403 or other error status, or on a network error, listing gives up quietly and nothing is deleted. The step does not fail.

### An entry already gone is fine

Entries are deleted by id. A 404 counts as done. A 403 stops the deleting, and a network error moves on to the next entry.

### Lists before the build and deletes after the save

On a miss, the list is made before the build, and the older entries are deleted only after our save worked.

### Deletes nothing without a saved copy

If the save is refused or the build fails, nothing is deleted.

### A pinned commit cleans nothing

With the test-only commit pin, nothing is listed or deleted, so a test on an old commit cannot delete newer builds.

### Replaces a broken entry

When the restored build fails the check, the entry with our own key is deleted before the build, so the new build can be saved under that key.

## Release

The script in [[.github/workflows/release.yml]] that moves the major tag, run with bash against a fake `gh` that logs its calls.

### Moves the major tag

For a release `v1.2.3`, the existing `v1` tag is moved to the commit of the release.

### Creates the major tag

On the first release of a major version, the major tag is created.

### Leaves the major tag on a newer release

A fix released for an older minor version, such as `v1.1.5` after `v1.2.0`, leaves `v1` where it is. Versions compare as numbers.

### Rejects other tags

A tag that is not like `v1.2.3`, such as `v1`, `v1.2` or `v1.2.3-rc1`, fails the job without touching any tag.

## End-to-end checks

What a user sees after the setup step, checked by [[tests/e2e/check.py]] on the interpreter that was set up. The workflow [[.github/workflows/e2e.yml]] runs it.

The checks also run after the real `actions/setup-python` with a released Python and a pre-release. If one fails there, the check is wrong.

Checks that only hold for this action run only when `--commit` is given.

### PATH has the install folders

`PATH` has `pythonLocation` and its `bin` folder. On Windows it has `pythonLocation`, its `Scripts` folder and the per-user `Scripts` folder that `pip install --user` uses.

### Commands are on PATH

`python`, `python3`, `pip`, `pip3` and `pip3.X` are found on `PATH` in the install folders, and they run. So is `python3.X`, except on Windows, and `python3.Xt` for a free-threaded build.

Symlinks are not followed, because on macOS setup-python links `bin` to a folder outside `pythonLocation`.

### Variables point at the install

The `python` executable in `pythonLocation` is the running interpreter. `Python_ROOT_DIR`, `Python2_ROOT_DIR` and `Python3_ROOT_DIR` equal it, and `PKG_CONFIG_PATH` is its `lib/pkgconfig`. On Linux, `LD_LIBRARY_PATH` has its `lib` folder.

### Leaves the environment alone

Only with `--no-env`, for `update-environment: false`. None of the variables setup-python sets points at the install folder, and neither it nor its `bin` folder is on `PATH`. The checks on `PATH` and the variables are skipped.

### Outputs describe the interpreter

`python-version` is written the way setup-python writes it, such as `3.16.0-alpha.3`, with `t` added for a free-threaded build. `python-path` is an absolute path to the running interpreter.

### Built from the commit

Only for this action. `sys._git` names a revision that is the start of the commit output, and `python -VV` shows it.

### Cleanup deletes an older entry

In the end-to-end workflow, the job that builds first saves a fake entry of its own variant for an older commit. After the action ran, that entry must be gone.

This checks the real cache API, which the unit tests fake. The check asks `gh` for the entry, so it needs a token with `actions: read`. It is skipped for pull requests from forks, which may not save or delete entries, and for runs that pin a commit, since a pin turns the cleanup off.

### Install record

Only for this action. The install folder has `setup-python-main.json` for the commit and the `python-version` output, with the right free-threaded option.

### Build cache output

Only for this action. `build-cache-hit` is `true` or `false`, as the test expects.

On every system, the end-to-end workflow deletes the install folder, runs the action a second time on the same commit and expects a hit. On Ubuntu it also expects a hit in a second job.

A third run on every system leaves the install folder in place. It must keep a file the workflow put into the folder, and report `build-cache-hit` as `true`.

### Dependency cache output

With `--cache-hit`, the `cache-hit` output is checked. The build job misses and saves the pip cache, and the build cache hit job finds it, with the wheel from the test requirements in the pip cache folder.

### Pip runs

`python -m pip --version` works on the interpreter that was set up.

### Pip version asked for

With `pip-version` set, that exact pip is installed. The run that hits the build cache asks for an older pip than the bundled one.

### Free-threaded when asked

With `--freethreaded`, the interpreter is a free-threaded build and runs without the GIL. Without it, the build has the GIL. This also runs after setup-python with `freethreaded: true`.

### C decimal module

Only for this action. The C `_decimal` module imports, so `decimal` is not the slow pure Python version. Our builds have libmpdec.

### Usual modules import

Modules that need system libraries import, such as `ssl`, `sqlite3`, `ctypes`, `lzma`, `bz2` and `zlib`. `ssl` runs the OpenSSL version its headers came from.

Where a module has a pure Python fallback, the C module itself must import, such as `_hashlib`. Not `_decimal`, which the Linux builds of setup-python lack. Outside Windows, `_uuid`, `curses` and `readline` import too.

### Tcl runs

`tkinter` imports and can start a Tcl interpreter, so the Tcl library and its scripts were installed.

### Pip builds a C extension

A virtualenv made with `venv` can `pip install` a tiny C extension from source, and the extension imports and runs. On a free-threaded build, importing it leaves the GIL off, so it was built for the right ABI.
