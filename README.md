# setup-python-main

A GitHub Action that works like [actions/setup-python](https://github.com/actions/setup-python), but gives you CPython built from the latest commit on its `main` branch.

```yaml
steps:
  - uses: actions/checkout@v7
  - uses: fantix/setup-python-main@v1
  - run: python -VV
```

Use it to test your project against the CPython that is being written right now, before even the next alpha comes out.

Unlike setup-python, which downloads a ready-made Python, this action builds CPython from source on the runner, and keeps the build in your repo's Actions cache so that later jobs on the same commit can skip the build.

## What you get

- `python`, `python3`, `pip`, `pip3` and `pip3.X` on `PATH`, plus `python3.X` everywhere but Windows, and `python3.Xt` for a free-threaded build.
- The same variables as setup-python: `pythonLocation`, `Python_ROOT_DIR`, `Python2_ROOT_DIR`, `Python3_ROOT_DIR`, `PKG_CONFIG_PATH`, and `LD_LIBRARY_PATH` on Linux.
- The same problem matcher for Python tracebacks.
- A release build with no PGO or LTO, and with the usual modules such as `ssl`, `sqlite3`, `ctypes`, `lzma`, `bz2`, `zlib` and `tkinter`.

## Runners

| Runner | Architecture |
| --- | --- |
| `ubuntu-latest` (Ubuntu 26.04) | x64 |
| `ubuntu-26.04-arm` | arm64 |
| `macos-latest` | arm64 |
| `windows-latest` | x64 |

These are the runners the end-to-end tests use. The action builds for the runner it runs on, so there are no cross builds and no 32-bit builds. On macOS on Intel and Windows on arm64 it fails with a clear message. PyPy and GraalPy are not offered.

Ubuntu 24.04 should work, but it has no `libmpdec-dev` package, so `decimal` may fall back to its slower pure Python version.

Self-hosted runners and job containers are not tested. They need what the action uses on GitHub's runners:

- On Linux, `apt` and `dpkg`, as on Ubuntu and Debian, and either root or `sudo` without a password. The action installs the build packages it needs.
- On macOS, Homebrew. The action installs the formulae it needs.
- On Windows, Visual Studio with the C++ build tools.

## Build times

The first run on a new commit builds CPython. A run that finds the build in the Actions cache skips the build. It still installs the system packages the interpreter needs, with apt on Linux or Homebrew on macOS.

How long the action's step took to build, in one run of the end-to-end tests on GitHub's runners in December 2026:

| Runner | Build |
| --- | --- |
| Ubuntu, x64 and arm64 | 2 to 3 minutes |
| macOS, arm64 | 2 to 3.5 minutes |
| Windows, x64 | 5 to 6 minutes |

Free-threaded builds took about as long. A cache hit on a fresh Ubuntu x64 runner took 16 seconds, most of it for apt. On macOS, a fresh runner also has to install `tcl-tk` with Homebrew, which took about 15 seconds. Windows installs nothing, and a restore there took under 10 seconds. Times change with CPython itself and with the runners.

How often you get a cache hit:

- `main` gets many commits a day, so expect most runs on a new day to build.
- GitHub scopes caches by branch. A run reads the entries of its own branch, of the base branch of its pull request, and of the default branch. A build saved on one feature branch is not seen by another.
- A pull request from a fork cannot save to the cache, so it builds every time, unless its base branch already has that commit.
- Jobs that start at the same time on the same commit each build, since none of them has saved yet. A matrix of many jobs on one system costs one build per job the first time.

## Inputs

| Input | Default | Meaning |
| --- | --- | --- |
| `architecture` | the runner's | `x64` or `arm64`. Must match the runner. |
| `freethreaded` | `false` | Build the free-threaded interpreter. |
| `cache` | | `pip` to cache pip's downloads, as in setup-python. Nothing else is supported. |
| `cache-dependency-path` | `**/requirements.txt` | Files to hash for the pip cache key. Wildcards and one path per line work. When nothing matches, `**/pyproject.toml` is used. |
| `pip-version` | | A pip version to install, such as `26.0`. |
| `update-environment` | `true` | Set `PATH` and the variables. With `false`, use the `python-path` output. |
| `token` | `github.token` on github.com | Used to find the latest commit and to delete old build cache entries. |

## Outputs

| Output | Meaning |
| --- | --- |
| `python-version` | The version, such as `3.16.0-alpha.3`. A `t` is added for a free-threaded build. |
| `python-path` | The absolute path to the `python` executable. |
| `commit` | The full hash of the CPython commit that was built. |
| `build-cache-hit` | `true` when nothing was built: the build came from the cache, or was already installed. |
| `cache-hit` | `true` when the pip cache was hit on the exact key. Only set with `cache: pip`. |

## How it differs from setup-python

- There is no `python-version` and no `python-version-file`. The action always builds the latest `main`. A `.python-version` file is ignored.
- `check-latest`, `allow-prereleases`, `mirror` and `mirror-token` are not there either. GitHub warns when a workflow passes an input the action does not have.
- `cache` supports only `pip`.
- `architecture` must match the runner.
- There are two more outputs, `commit` and `build-cache-hit`.
- The first run on each new commit takes minutes, see [Build times](#build-times).

## Cache keys of your own

The install folder is always the same, `cpython-main/<arch>` in the runner tool cache, with `-freethreaded` added for a free-threaded build. So `pythonLocation` does not change when the interpreter does, and neither does `python-version` until the next alpha.

If you cache something that depends on the exact interpreter, such as a virtualenv or built extensions, put the `commit` output in the key. Add the system, the architecture and `python-version`, which ends in `t` for a free-threaded build, so that different builds of the same commit do not share an entry:

```yaml
- uses: fantix/setup-python-main@v1
  id: python
- uses: actions/cache@v6
  with:
    path: .venv
    key: venv-${{ runner.os }}-${{ runner.arch }}-${{ steps.python.outputs.python-version }}-${{ steps.python.outputs.commit }}-${{ hashFiles('requirements.txt') }}
```

## The build cache

Each build is saved to the Actions cache of your repo, keyed by the exact commit, so other jobs and re-runs on that commit skip the build. A runner that keeps its tool cache, such as a self-hosted one, reuses the install folder when it already holds that build.

After a save, the action deletes the builds of older commits for the same system, architecture and build kind, so they do not crowd out your other entries. It does this across all branches of the repo, since only one build per kind is worth keeping. That needs the `actions: write` permission, for the whole workflow or for one job:

```yaml
permissions:
  # A permissions block turns off every permission it does not name, and
  # actions/checkout needs this one.
  contents: read
  actions: write
```

Without it, the action skips the cleanup and goes on. GitHub drops entries that nobody used for 7 days anyway.

## When `main` does not build

Now and then CPython `main` is broken. The action then fails, since that is something you should see. Run it again later.

## Not supported yet

Ideas that may come later:

- An input that accepts a cached build up to a given age, so a run can skip the build when `main` moved on only a little.
- An input that falls back to the last cached build when `main` does not compile.
- Inputs for other build options, such as a debug build or the JIT.
- macOS on Intel, Windows on arm64, and cross builds on Windows.
- A fast `decimal` on Ubuntu 24.04, by building mpdecimal from source.
- `cache: pipenv` and `cache: poetry`. For uv, use `astral-sh/setup-uv`, which does its own caching.
- `mirror`, for hosts that cannot reach github.com.
- Builds made on a schedule and published by this repo, so that most runs download instead of build.

## License

MIT. Parts of the code come from actions/setup-python, which is MIT too.
