"""Check what a user sees after a setup step.

Runs on the interpreter that was set up, after either this action or the
real actions/setup-python. Each check prints PASS or FAIL. The script exits
with 1 if any check failed.

Examples:

    python tests/e2e/check.py --python-version 3.15.3 --python-path /path/to/python
    python tests/e2e/check.py --python-version 3.16.0-alpha.3 \
        --python-path /path/to/python --commit <sha>

--commit adds the checks that only hold for this action.

--build-cache-hit with --expect-build-cache-hit checks that output.
--cache-hit with --expect-cache-hit checks the pip cache output.
--stale-key checks that the action deleted that build cache entry.
--freethreaded expects a free-threaded interpreter.
--pip-version checks that this pip version is installed.
--no-env is for update-environment: false. It checks
that PATH and the variables were left alone.
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import sysconfig
import tempfile
import traceback
from pathlib import Path

HERE = Path(__file__).resolve().parent
IS_WINDOWS = sys.platform == "win32"
IS_LINUX = sys.platform.startswith("linux")

CHECKS = []


def check(fn=None, *, ours=False, env=False, no_env=False):
    """Registers a check. ours: it only holds for this action, not for
    setup-python. env: it needs the environment that the setup step sets.
    no_env: it only runs with --no-env."""

    def register(fn):
        fn.ours = ours
        fn.env = env
        fn.no_env = no_env
        CHECKS.append(fn)
        return fn

    return register(fn) if fn else register


def same_file(a, b):
    return os.path.samefile(a, b)


def is_freethreaded():
    return bool(sysconfig.get_config_var("Py_GIL_DISABLED"))


def expected_version():
    """The version written the way setup-python writes it."""
    major, minor, micro, level, serial = sys.version_info
    version = f"{major}.{minor}.{micro}"
    if level != "final":
        name = {"alpha": "alpha", "beta": "beta", "candidate": "rc"}[level]
        version += f"-{name}.{serial}"
    if is_freethreaded():
        version += "t"
    return version


def python_location():
    location = os.environ.get("pythonLocation")
    assert location, "pythonLocation is not set"
    return Path(location)


def norm(path):
    return os.path.normcase(os.path.normpath(path))


def path_entries():
    return [norm(p) for p in os.environ.get("PATH", "").split(os.pathsep) if p]


def install_dirs():
    """Folders of the install that hold commands."""
    location = python_location()
    if IS_WINDOWS:
        return [location, location / "Scripts"]
    return [location, location / "bin"]


# @lat: [[tests#End-to-end checks#PATH has the install folders]]
@check(env=True)
def path_has_install(args):
    entries = path_entries()
    wanted = install_dirs()
    if IS_WINDOWS:
        # pip install --user puts commands here.
        wanted.append(Path(sysconfig.get_path("scripts", "nt_user")))
    for folder in wanted:
        assert norm(folder) in entries, f"{folder} is not on PATH"


# @lat: [[tests#End-to-end checks#Commands are on PATH]]
@check(env=True)
def commands_on_path(args):
    major, minor = sys.version_info[:2]
    names = ["python", "python3", "pip", "pip3", f"pip{major}.{minor}"]
    if args.freethreaded:
        names.append(f"python{major}.{minor}t")
    if not IS_WINDOWS:
        names.append(f"python{major}.{minor}")
    # Compare folders without following symlinks. On macOS, setup-python
    # links bin/ to a framework outside pythonLocation.
    folders = [norm(d) for d in install_dirs()]
    for name in names:
        found = shutil.which(name)
        assert found, f"{name} is not on PATH"
        assert norm(os.path.dirname(found)) in folders, (
            f"{name} is {found}, which is not in {python_location()}"
        )
        subprocess.run([found, "--version"], check=True)


# @lat: [[tests#End-to-end checks#Variables point at the install]]
@check(env=True)
def variables(args):
    location = python_location()
    if IS_WINDOWS:
        python = location / "python.exe"
    else:
        python = location / "bin" / "python"
    assert same_file(python, sys.executable), (
        f"{python} is not {sys.executable}"
    )
    for name in ["Python_ROOT_DIR", "Python2_ROOT_DIR", "Python3_ROOT_DIR"]:
        assert os.environ.get(name) == str(location), f"{name} is wrong"
    pkg_config = os.environ.get("PKG_CONFIG_PATH")
    assert pkg_config == f"{location}/lib/pkgconfig", (
        f"PKG_CONFIG_PATH is {pkg_config}"
    )
    if IS_LINUX:
        lib = str(location / "lib")
        paths = os.environ.get("LD_LIBRARY_PATH", "").split(os.pathsep)
        assert lib in paths, f"LD_LIBRARY_PATH does not have {lib}"


# @lat: [[tests#End-to-end checks#Leaves the environment alone]]
@check(no_env=True)
def environment_untouched(args):
    # The install folder is the one that holds bin/python.
    location = norm(Path(args.python_path).parent.parent)
    for name in [
        "pythonLocation",
        "Python_ROOT_DIR",
        "Python2_ROOT_DIR",
        "Python3_ROOT_DIR",
        "PKG_CONFIG_PATH",
        "LD_LIBRARY_PATH",
    ]:
        value = os.environ.get(name, "")
        assert location not in norm(value), f"{name} points at the install"
    entries = path_entries()
    for folder in [location, norm(os.path.join(location, "bin"))]:
        assert folder not in entries, f"{folder} is on PATH"


# @lat: [[tests#End-to-end checks#Outputs describe the interpreter]]
@check
def outputs(args):
    assert args.python_version == expected_version(), (
        f"python-version is {args.python_version}, "
        f"expected {expected_version()}"
    )
    assert args.python_path, "python-path is empty"
    assert Path(args.python_path).is_absolute(), "python-path is not absolute"
    assert same_file(args.python_path, sys.executable), (
        f"python-path {args.python_path} is not {sys.executable}"
    )


# @lat: [[tests#End-to-end checks#Built from the commit]]
@check(ours=True)
def built_from_commit(args):
    revision = sys._git[2]
    assert len(revision) >= 7, f"sys._git has no revision: {sys._git}"
    assert args.commit.startswith(revision), (
        f"built from {revision}, expected {args.commit}"
    )
    version = subprocess.run(
        [sys.executable, "-VV"], check=True, capture_output=True, text=True
    ).stdout
    print(version)
    assert f":{revision}" in version, "python -VV does not show the commit"


# @lat: [[tests#End-to-end checks#Dependency cache output]]
@check(ours=True)
def dependency_cache_output(args):
    if args.cache_hit is None:
        print("Not checked: --cache-hit was not given")
        return
    assert args.cache_hit == args.expect_cache_hit, (
        f"cache-hit is {args.cache_hit!r}, expected {args.expect_cache_hit}"
    )
    if args.cache_hit == "true":
        # The wheel from tests/e2e/requirements.txt, saved by the job that
        # missed. Its file names are plain text inside the zip.
        folder = subprocess.run(
            [args.python_path, "-I", "-m", "pip", "cache", "dir"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
        wheel = b"iniconfig-2.3.1.dist-info"
        assert any(
            wheel in f.read_bytes() for f in Path(folder).rglob("*") if f.is_file()
        ), f"{folder} does not hold the iniconfig wheel after a hit"


# @lat: [[tests#End-to-end checks#Install record]]
@check(ours=True)
def install_record(args):
    python = Path(args.python_path)
    # python.exe sits in the install folder on Windows, bin/python elsewhere.
    folder = python.parent if IS_WINDOWS else python.parent.parent
    record = json.loads((folder / "setup-python-main.json").read_text())
    print(record)
    assert record["commit"] == args.commit, f"the record is for {record['commit']}"
    assert record["version"] == args.python_version, (
        f"the record has version {record['version']}"
    )
    assert record["freethreaded"] == args.freethreaded, "freethreaded is wrong"


# @lat: [[tests#End-to-end checks#Build cache output]]
@check(ours=True)
def build_cache_output(args):
    if args.build_cache_hit is None:
        print("Not checked: --build-cache-hit was not given")
        return
    assert args.build_cache_hit in ("true", "false"), (
        f"build-cache-hit is {args.build_cache_hit!r}"
    )
    assert args.build_cache_hit == args.expect_build_cache_hit, (
        f"build-cache-hit is {args.build_cache_hit}, "
        f"expected {args.expect_build_cache_hit}"
    )


# @lat: [[tests#End-to-end checks#Cleanup deletes an older entry]]
@check(ours=True)
def stale_entry_gone(args):
    if not args.stale_key:
        print("Not checked: --stale-key was not given")
        return
    # gh reads GH_TOKEN and GH_REPO from the environment.
    keys = subprocess.run(
        ["gh", "cache", "list", "--key", args.stale_key, "--json", "key",
         "--jq", ".[].key"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    assert args.stale_key not in keys, f"{args.stale_key} is still there"


# @lat: [[tests#End-to-end checks#C decimal module]]
@check(ours=True)
def c_decimal(args):
    # Our builds have libmpdec, unlike the Linux builds of setup-python.
    import _decimal

    print("libmpdec", getattr(_decimal, "__libmpdec_version__", "?"))


# @lat: [[tests#End-to-end checks#Pip runs]]
@check
def pip_runs(args):
    out = subprocess.run(
        [sys.executable, "-m", "pip", "--version"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    print(out)
    assert out.startswith("pip "), f"unexpected output: {out!r}"


# @lat: [[tests#End-to-end checks#Pip version asked for]]
@check
def pip_version(args):
    if not args.pip_version:
        print("Not checked: --pip-version was not given")
        return
    from importlib.metadata import version

    installed = version("pip")
    assert installed == args.pip_version, (
        f"pip is {installed}, expected {args.pip_version}"
    )


# @lat: [[tests#End-to-end checks#Free-threaded when asked]]
@check
def free_threading(args):
    built_without_gil = is_freethreaded()
    assert built_without_gil == args.freethreaded, (
        f"Py_GIL_DISABLED is {built_without_gil}, "
        f"expected {args.freethreaded}"
    )
    if args.freethreaded:
        assert not sys._is_gil_enabled(), "the GIL is on"


# @lat: [[tests#End-to-end checks#Usual modules import]]
@check
def modules(args):
    # Import the C modules where the plain module has a pure Python
    # fallback, so a missing library is not hidden. Not _decimal: the
    # Linux builds of setup-python do not have it.
    names = [
        "_hashlib",
        "bz2",
        "ctypes",
        "lzma",
        "sqlite3",
        "ssl",
        "venv",
        "zlib",
    ]
    if not IS_WINDOWS:
        names += ["_uuid", "curses", "readline"]
    for name in names:
        __import__(name)
    import ssl

    print(ssl.OPENSSL_VERSION)
    # The library that runs must be the one the headers came from.
    assert ssl.OPENSSL_VERSION_INFO[:2] == ssl._OPENSSL_API_VERSION[:2], (
        f"ssl runs {ssl.OPENSSL_VERSION_INFO} but was built for "
        f"{ssl._OPENSSL_API_VERSION}"
    )


# @lat: [[tests#End-to-end checks#Tcl runs]]
@check
def tcl_runs(args):
    import tkinter

    # Tcl needs no display, unlike Tk.
    print("Tcl", tkinter.Tcl().eval("info patchlevel"))


# @lat: [[tests#End-to-end checks#Pip builds a C extension]]
@check
def c_extension(args):
    with tempfile.TemporaryDirectory() as tmp:
        venv = Path(tmp) / "venv"
        subprocess.run([sys.executable, "-m", "venv", str(venv)], check=True)
        bin_dir = venv / ("Scripts" if IS_WINDOWS else "bin")
        python = bin_dir / ("python.exe" if IS_WINDOWS else "python")
        # Build from a copy, so nothing is left behind in the checkout.
        source = Path(tmp) / "cext"
        shutil.copytree(HERE / "cext", source)
        subprocess.run([python, "-m", "pip", "install", str(source)], check=True)
        # Also prints whether the GIL is on after the import. An extension
        # built for the wrong ABI would turn it back on.
        code = (
            "import sys, spm_cext; print(spm_cext.add(2, 3), "
            "getattr(sys, '_is_gil_enabled', lambda: True)())"
        )
        out = subprocess.run(
            [python, "-c", code], check=True, capture_output=True, text=True
        ).stdout.split()
        assert out[0] == "5", f"the C extension returned {out[0]!r}"
        if args.freethreaded:
            assert out[1] == "False", "importing the C extension turned on the GIL"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--python-version", required=True)
    parser.add_argument("--python-path", required=True)
    parser.add_argument("--commit")
    parser.add_argument("--no-env", action="store_true")
    parser.add_argument("--freethreaded", action="store_true")
    parser.add_argument("--stale-key")
    parser.add_argument("--pip-version")
    parser.add_argument("--build-cache-hit")
    parser.add_argument("--expect-build-cache-hit", choices=["true", "false"])
    parser.add_argument("--cache-hit")
    parser.add_argument("--expect-cache-hit", choices=["true", "false"])
    args = parser.parse_args()
    if (args.build_cache_hit is None) != (args.expect_build_cache_hit is None):
        parser.error("give both --build-cache-hit and --expect-build-cache-hit")
    if (args.cache_hit is None) != (args.expect_cache_hit is None):
        parser.error("give both --cache-hit and --expect-cache-hit")

    checks = [
        fn
        for fn in CHECKS
        if (args.commit or not fn.ours)
        and not (fn.env and args.no_env)
        and (args.no_env or not fn.no_env)
    ]
    print(sys.version)
    failed = []
    for fn in checks:
        print(f"::group::{fn.__name__}", flush=True)
        try:
            fn(args)
        except Exception:
            traceback.print_exc()
            failed.append(fn.__name__)
            result = "FAIL"
        else:
            result = "PASS"
        print("::endgroup::", flush=True)
        print(f"{result} {fn.__name__}", flush=True)
    if failed:
        print(f"Failed: {', '.join(failed)}")
        sys.exit(1)


if __name__ == "__main__":
    main()
