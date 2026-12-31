---
lat:
  require-code-mention: true
---
# Tests

What the action promises, one spec per test. Each spec is pointed at by an `@lat:` comment in the test that covers it.

Unit tests live in `tests/unit/` and run with `npm test`.

## Main step

The entry point of the action, [[src/main.ts#run]].

### Runs and logs a greeting

The main step logs a greeting and does not mark the job as failed.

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
