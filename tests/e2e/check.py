"""Check what a user sees after a setup step.

Runs on the interpreter that was set up, after either this action or the
real actions/setup-python. Each check prints PASS or FAIL. The script exits
with 1 if any check failed.

Examples:

    python tests/e2e/check.py --python-version 3.15.3 --python-path /path/to/python
    /path/to/python tests/e2e/check.py --build-only --commit <sha>

--build-only runs just the checks on the interpreter itself, not the ones
on PATH, the variables and the outputs. --commit adds the checks that only
hold for this action.
"""

import argparse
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


def check(fn=None, *, build=False, ours=False):
    """Registers a check. build: it only looks at the interpreter. ours: it
    only holds for this action, not for setup-python."""

    def register(fn):
        fn.build = build
        fn.ours = ours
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
@check
def path_has_install(args):
    entries = path_entries()
    wanted = install_dirs()
    if IS_WINDOWS:
        # pip install --user puts commands here.
        wanted.append(Path(sysconfig.get_path("scripts", "nt_user")))
    for folder in wanted:
        assert norm(folder) in entries, f"{folder} is not on PATH"


# @lat: [[tests#End-to-end checks#Commands are on PATH]]
@check
def commands_on_path(args):
    major, minor = sys.version_info[:2]
    names = ["python", "python3", "pip", "pip3", f"pip{major}.{minor}"]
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
@check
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
@check(build=True, ours=True)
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


# @lat: [[tests#End-to-end checks#C decimal module]]
@check(build=True, ours=True)
def c_decimal(args):
    # Our builds have libmpdec, unlike the Linux builds of setup-python.
    import _decimal

    print("libmpdec", getattr(_decimal, "__libmpdec_version__", "?"))


# @lat: [[tests#End-to-end checks#Pip runs]]
@check(build=True)
def pip_runs(args):
    out = subprocess.run(
        [sys.executable, "-m", "pip", "--version"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    print(out)
    assert out.startswith("pip "), f"unexpected output: {out!r}"


# @lat: [[tests#End-to-end checks#Usual modules import]]
@check(build=True)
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


# @lat: [[tests#End-to-end checks#Pip builds a C extension]]
@check(build=True)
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
        out = subprocess.run(
            [python, "-c", "import spm_cext; print(spm_cext.add(2, 3))"],
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
        assert out == "5", f"the C extension returned {out!r}"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--python-version")
    parser.add_argument("--python-path")
    parser.add_argument("--commit")
    parser.add_argument("--build-only", action="store_true")
    args = parser.parse_args()
    if not args.build_only and not (args.python_version and args.python_path):
        parser.error("--python-version and --python-path are needed")

    checks = [
        fn
        for fn in CHECKS
        if (fn.build or not args.build_only) and (args.commit or not fn.ours)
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
