"""Homebrew installs and launch agents wait for a person's yes at a terminal; with no terminal they do not happen by themselves."""
from __future__ import annotations

import os
import pty
import select
import shutil
import signal
import stat
import subprocess
import time
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent


def _tool(folder: Path, name: str, body: str) -> None:
    p = folder / name
    p.write_text("#!/bin/sh\n" + body)
    p.chmod(p.stat().st_mode | stat.S_IEXEC)


def _home(tmp_path: Path, uname: Path) -> tuple[Path, Path, dict]:
    home, stub = tmp_path / "home", tmp_path / "stub"
    (home / "bots" / "scripts").mkdir(parents=True)
    stub.mkdir()
    for f in ("install.sh", "read-only-guard.sh"):
        shutil.copy(HERE / f, home / "bots" / "scripts" / f)
    _tool(stub, "brew", f'echo "brew $*" >> "{tmp_path}/calls"\nexit 1\n')
    _tool(stub, "xcode-select", "echo /Library/Developer\n")
    for name in ("python3", "python3.11", "python3.12", "python3.13", "node"):
        _tool(stub, name, "exit 1\n")
    env = {**os.environ, "HOME": str(home), "PATH": f"{uname}:{stub}:/usr/bin:/bin"}   # uname: conftest.py
    return home, tmp_path / "calls", env


def _at_terminal(cwd: Path, env: dict, answer: str) -> str:
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(cwd)
        os.execvpe("sh", ["sh", "scripts/install.sh"], env)
    out, end, sent = "", time.time() + 15, False
    while time.time() < end:
        if select.select([fd], [], [], 0.2)[0]:
            try:
                chunk = os.read(fd, 4096).decode(errors="replace")
            except OSError:
                break
            if not chunk:
                break
            out += chunk
            if "STOP" in out and "again" in out:
                break
        if not sent and out.rstrip().endswith("[Y/n]"):
            os.write(fd, (answer + "\n").encode())
            sent = True
    try:
        os.kill(pid, signal.SIGKILL)      # never left waiting at its prompt
    except ProcessLookupError:
        pass
    os.waitpid(pid, 0)
    return out


def test_with_no_terminal_it_names_the_command_and_installs_nothing(tmp_path, macos_uname):
    home, calls, env = _home(tmp_path, macos_uname)
    r = subprocess.run(["sh", "scripts/install.sh"], cwd=home / "bots", env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL)
    assert r.returncode == 1 and "brew install python@3.12" in r.stdout and not calls.exists()


def test_no_at_the_terminal_installs_nothing(tmp_path, macos_uname):
    home, calls, env = _home(tmp_path, macos_uname)
    out = _at_terminal(home / "bots", env, "n")
    assert "[Y/n]" in out and "when you are ready" in out and not calls.exists()


def test_yes_at_the_terminal_runs_brew(tmp_path, macos_uname):
    home, calls, env = _home(tmp_path, macos_uname)
    out = _at_terminal(home / "bots", env, "y")
    assert calls.read_text().strip() == "brew install python@3.12" and "brew install python@3.12 failed" in out      # a failed install stops here


@pytest.mark.parametrize("script, line", [
    ("install.sh", "ramen-agents installs on macOS only for now (this is Linux). Linux and Windows (WSL) come later."),
    ("setup.sh", "ramen-agents runs on macOS only for now (this is Linux)."),
    ("add-key.sh", "ramen-agents runs on macOS only for now (this is Linux)."),
    ("update.sh", "ramen-agents runs on macOS only for now (this is Linux)."),
])
def test_on_linux_each_script_says_it_is_macos_only_and_stops(tmp_path, linux_uname, script, line):
    home, calls, env = _home(tmp_path, linux_uname)
    shutil.copy(HERE / script, home / "bots" / "scripts" / script)
    r = subprocess.run(["sh", f"scripts/{script}", "zai"], cwd=home / "bots", env=env, capture_output=True, text=True,
                       stdin=subprocess.DEVNULL, timeout=30)
    assert (r.returncode, r.stdout, r.stderr) == (1, line + "\n", "") and not calls.exists()
    assert sorted(p.name for p in (home / "bots").iterdir()) == ["scripts"]      # nothing made beside the scripts


def _node(tmp_path: Path, uname: Path, version: str) -> tuple[Path, Path, dict]:
    """A Mac with Python 3.12 and the given Node.js: the run reaches step 2's Node line."""
    home, calls, env = _home(tmp_path, uname)
    stub = tmp_path / "stub"
    _tool(stub, "python3.12", 'case "$*" in *platform*) echo 3.12.0 ;; esac\nexit 0\n')
    major, minor = version.lstrip("v").split(".")[:2]
    ok = int(major) > 22 or (int(major) == 22 and int(minor) >= 12)       # what the real node -e check answers
    _tool(stub, "node", f'[ "$1" = --version ] && {{ echo {version}; exit 0; }}\nexit {0 if ok else 1}\n')
    return home, calls, {**env, "RAMEN_ENGINE": str(tmp_path / "no-engine")}


@pytest.mark.parametrize("version", ["v20.11.0", "v22.11.0"])
def test_a_node_older_than_peek_needs_is_named_and_with_no_terminal_nothing_is_installed(tmp_path, macos_uname, version):
    home, calls, env = _node(tmp_path, macos_uname, version)
    r = subprocess.run(["sh", "scripts/install.sh"], cwd=home / "bots", env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=30)
    assert r.returncode == 1 and not calls.exists()
    assert f"Node.js {version} is older than Peek needs (22.12 or newer)" in r.stdout and "brew install node" in r.stdout


@pytest.mark.parametrize("version", ["v22.12.0", "v24.1.0"])
def test_node_22_12_or_newer_is_enough(tmp_path, macos_uname, version):
    home, calls, env = _node(tmp_path, macos_uname, version)
    r = subprocess.run(["sh", "scripts/install.sh"], cwd=home / "bots", env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=30)
    assert f"ok       Node.js {version}" in r.stdout and "older than Peek needs" not in r.stdout and not calls.exists()


@pytest.mark.parametrize("version, ok", [("22.11.0", False), ("22.12.0", True), ("23.0.0", True), ("21.99.0", False)])
def test_the_node_check_itself_compares_major_and_minor(version, ok):
    import re
    check = re.search(r"NODE_OK='(.*)'", (HERE / "install.sh").read_text()).group(1).replace("process.versions.node", f'"{version}"')
    node = shutil.which("node")
    if node is None:
        pytest.skip("no node on this runner")
    assert (subprocess.run([node, "-e", check]).returncode == 0) is ok
