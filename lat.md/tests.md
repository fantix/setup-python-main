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

## End-to-end checks

What a user sees after the setup step, checked by [[tests/e2e/check.py]] on the interpreter that was set up. The workflow [[.github/workflows/e2e.yml]] runs it.

The checks also run after the real `actions/setup-python` with a released Python and a pre-release. If one fails there, the check is wrong.

### PATH has the install folders

`PATH` has `pythonLocation` and its `bin` folder. On Windows it has `pythonLocation`, its `Scripts` folder and the per-user `Scripts` folder that `pip install --user` uses.

### Commands are on PATH

`python`, `python3`, `pip`, `pip3` and `pip3.X` are found on `PATH` in the install folders, and they run. So is `python3.X`, except on Windows. Symlinks are not followed, because on macOS setup-python links `bin` to a folder outside `pythonLocation`.

### Variables point at the install

The `python` executable in `pythonLocation` is the running interpreter. `Python_ROOT_DIR`, `Python2_ROOT_DIR` and `Python3_ROOT_DIR` equal it, and `PKG_CONFIG_PATH` is its `lib/pkgconfig`. On Linux, `LD_LIBRARY_PATH` has its `lib` folder.

### Outputs describe the interpreter

`python-version` is written the way setup-python writes it, such as `3.16.0-alpha.3`, with `t` added for a free-threaded build. `python-path` is an absolute path to the running interpreter.

### Usual modules import

Modules that need system libraries import, such as `ssl`, `sqlite3`, `ctypes`, `lzma`, `bz2` and `zlib`.

Where a module has a pure Python fallback, the C module itself must import, such as `_hashlib`. Not `_decimal`, which the Linux builds of setup-python lack. Outside Windows, `_uuid`, `curses` and `readline` import too.

### Pip builds a C extension

A virtualenv made with `venv` can `pip install` a tiny C extension from source, and the extension imports and runs.
