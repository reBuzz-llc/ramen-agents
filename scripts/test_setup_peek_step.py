"""setup.sh's board step: Peek's setup asks for a typed yes, so with no terminal setup does not run it and says what to run;
at a terminal Peek's own lines (a STOP among them) are on screen, not only in common-data/logs/peek-setup.log."""
from __future__ import annotations

import os
import pty
import select
import shutil
import stat
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ANSWERS = '[company]\nname = "Cobalt Web"\nsells = "websites"\nbuyers = "shops"\n[target]\nmarket = "Springfield"\n'


def _tool(path: Path, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/bin/sh\n" + body)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


def _root(tmp_path: Path, macos_uname: Path, peek: str) -> tuple[Path, dict]:
    """A folder where everything around setup.sh is a stub; peek.sh does what `peek` says and notes that it ran."""
    root, engine, stub = tmp_path / "bots", tmp_path / "engine", tmp_path / "stub"
    for f in ("setup.sh", "read-only-guard.sh"):
        (root / "scripts").mkdir(parents=True, exist_ok=True)
        shutil.copy(HERE / f, root / "scripts" / f)
    _tool(root / "scripts" / "peek.sh", f'echo "peek.sh $*" >> "{tmp_path}/calls"\n{peek}\n')
    _tool(root / "scripts" / "install-launchd.sh", "exit 0\n")
    _tool(root / "scripts" / "check-setup.sh", "exit 0\n")
    (root / "scripts" / "setup-check.py").write_text("")                  # the port check: no conflict, the dashboard counts as the starter's own
    (root / "scripts" / "peek_setup.py").write_text("print(0)\n")          # local-rows: an empty local board
    (root / "common-data" / "keys").mkdir(parents=True)
    (root / "common-data" / "keys" / "zai.key").write_text("x\n")
    (root / "common-data" / "local").mkdir(parents=True)
    (root / "common-data" / "local" / "members.txt").write_text("the-ceo\n")
    (root / "common-data" / "logs").mkdir(parents=True)
    (tmp_path / "family.toml").write_text(ANSWERS)
    (engine / ".venv" / "bin").mkdir(parents=True)
    os.symlink(sys.executable, engine / ".venv" / "bin" / "python")
    _tool(engine / ".venv" / "bin" / "bot", "exit 0\n")
    for name in ("curl", "open", "sleep"):
        _tool(stub / name, "exit 0\n")
    env = {**os.environ, "HOME": str(tmp_path), "RAMEN_ENGINE": str(engine),
           "PATH": f"{stub}{os.pathsep}{macos_uname}{os.pathsep}{os.environ['PATH']}"}
    return root, env


def _at_terminal(root: Path, env: dict, answers: Path) -> str:
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(root)
        os.execvpe("sh", ["sh", "scripts/setup.sh", "--answers", str(answers)], env)
    out, end = "", time.time() + 30
    while time.time() < end:
        if select.select([fd], [], [], 0.2)[0]:
            try:
                chunk = os.read(fd, 4096).decode(errors="replace")
            except OSError:
                break
            if not chunk:
                break
            out += chunk
    os.waitpid(pid, 0)
    return out


def test_with_no_terminal_peek_setup_is_not_run_and_the_command_is_named(tmp_path, macos_uname):
    root, env = _root(tmp_path, macos_uname, "exit 0")
    r = subprocess.run(["sh", "scripts/setup.sh", "--answers", str(tmp_path / "family.toml")], cwd=root, env=env,
                       capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=60)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "it asks you to type yes, so in Terminal run:  sh scripts/peek.sh setup" in r.stdout
    assert not (tmp_path / "calls").exists()


def test_at_a_terminal_peeks_stop_line_is_on_screen_and_in_the_log(tmp_path, macos_uname):
    root, env = _root(tmp_path, macos_uname, 'echo "  STOP     the build failed: common-data/logs/peek-build.log; nothing else changed"\nexit 1')
    out = _at_terminal(root, env, tmp_path / "family.toml")
    assert "STOP     the build failed: common-data/logs/peek-build.log" in out
    assert "Peek is not set up (the lines above say why)" in out and "sh scripts/peek.sh setup" in out
    assert "the build failed" in (root / "common-data" / "logs" / "peek-setup.log").read_text()
    assert (tmp_path / "calls").read_text().strip() == "peek.sh setup"
    assert not (root / "common-data" / "logs" / "peek-setup.status").exists()


def test_at_a_terminal_a_peek_that_sets_up_says_ok(tmp_path, macos_uname):
    root, env = _root(tmp_path, macos_uname, 'echo "  done     your board is Peek"\nexit 0')
    out = _at_terminal(root, env, tmp_path / "family.toml")
    assert "done     your board is Peek" in out and "ok       the board: Peek (http://127.0.0.1:3100)" in out
    assert "Peek is not set up" not in out


def test_setup_stops_before_starting_when_another_program_holds_a_port(tmp_path, macos_uname):
    root, env = _root(tmp_path, macos_uname, "exit 0")
    _tool(root / "scripts" / "install-launchd.sh", f'echo started >> "{tmp_path}/started"\n')
    (root / "scripts" / "setup-check.py").write_text(
        'import sys\nif sys.argv[1:] == ["--ports"]:\n    print("something else answers on 127.0.0.1:3000 (not the ramen-agents dashboard): stop that program")\n    sys.exit(1)\n')
    r = subprocess.run(["sh", "scripts/setup.sh", "--answers", str(tmp_path / "family.toml")], cwd=root, env=env,
                       capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=60)
    assert r.returncode == 1
    assert "something else answers on 127.0.0.1:3000" in r.stdout
    assert not (tmp_path / "started").exists() and not (tmp_path / "calls").exists()


def test_help_prints_usage_and_changes_nothing(tmp_path, macos_uname):
    root, env = _root(tmp_path, macos_uname, "exit 0")
    shutil.rmtree(root / "common-data" / "local")
    before = sorted(str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*"))
    for flag in ("--help", "-h"):
        r = subprocess.run(["sh", "scripts/setup.sh", flag], cwd=root, env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=60)
        assert r.returncode == 0, r.stdout + r.stderr
        assert "Usage: sh scripts/setup.sh" in r.stdout and "--answers <file>" in r.stdout and "--no-start" in r.stdout
        assert "unknown option" not in r.stdout + r.stderr
    assert sorted(str(p.relative_to(tmp_path)) for p in tmp_path.rglob("*")) == before
    assert not (tmp_path / "calls").exists()
