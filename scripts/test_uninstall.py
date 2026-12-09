"""scripts/uninstall.sh removes what the install made, after a typed yes at a terminal, and nothing else: another program's
launch agents, a folder that is not a ramen-agents clone and the browser cache stay; the keys go only on a second yes."""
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

HERE = Path(__file__).resolve().parent
CACHES = (".npm/_cacache", "Library/Caches/pip", "Library/Preferences/nextjs-nodejs")
OURS = "https://github.com/reBuzz-llc/ramen-agents"


def _tool(folder: Path, name: str, body: str) -> None:
    p = folder / name
    p.write_text("#!/bin/sh\n" + body)
    p.chmod(p.stat().st_mode | stat.S_IEXEC)


def _clone(folder: Path, url: str) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-q", str(folder)], check=True)
    subprocess.run(["git", "-C", str(folder), "remote", "add", "starter", url], check=True)


def _install(tmp_path: Path, uname: Path, engine_url: str = OURS, home_name: str = "home") -> tuple[Path, Path, dict]:
    """A HOME as install.sh and setup.sh leave it, plus things the install did not make."""
    home = tmp_path / home_name
    bots = home / "bots"
    _clone(bots, OURS)
    (bots / "scripts").mkdir()
    for f in ("uninstall.sh", "read-only-guard.sh"):
        shutil.copy(HERE / f, bots / "scripts" / f)
    (bots / "common-data" / "keys").mkdir(parents=True)
    (bots / "common-data" / "keys" / "zai.key").write_text("k")
    (bots / "common-data" / "shared-state").mkdir()
    (bots / "the-ceo").mkdir()
    (bots / ".githooks").mkdir()
    _clone(home / "Projects" / "bot", engine_url)
    _clone(home / "Projects" / "portal", OURS)
    (home / "Projects" / "portal" / ".data" / "pglite").mkdir(parents=True)
    (home / "Projects" / "mine").mkdir()
    for d in ("opt/searxng/src", "etc/searxng", "var/searxng"):
        (home / ".local" / d).mkdir(parents=True)
    (home / ".config").mkdir()
    (home / ".config" / "explorer").symlink_to(bots / "common-data" / "shared-state")
    agents = home / "Library" / "LaunchAgents"
    agents.mkdir(parents=True)
    for label in ("com.ramen-agents.bot-dashboard", "com.ramen-agents.bot.the-ceo", "com.example.other"):
        (agents / f"{label}.plist").write_text("<plist/>")
    (home / "Library" / "Caches" / "ms-playwright" / "chromium-1").mkdir(parents=True)
    for cache in CACHES:
        (home / cache).mkdir(parents=True)
    stub = tmp_path / "stub"
    stub.mkdir()
    calls = tmp_path / "calls"
    for name in ("launchctl", "sudo", "brew"):
        _tool(stub, name, f'echo "{name} $*" >> "{calls}"\nexit 0\n')
    env = {**os.environ, "HOME": str(home), "PATH": f"{uname}:{stub}:/usr/bin:/bin"}   # uname: conftest.py
    return home, calls, env


def _tree(home: Path) -> list[str]:
    return sorted(str(p.relative_to(home)) for p in home.rglob("*"))


def _at_terminal(cwd: Path, env: dict, answers: list[str], args: tuple[str, ...] = ()) -> str:
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(cwd)
        os.execvpe("sh", ["sh", "scripts/uninstall.sh", *args], env)
    out, end, left = "", time.time() + 20, list(answers)
    while time.time() < end:
        if select.select([fd], [], [], 0.2)[0]:
            try:
                chunk = os.read(fd, 4096).decode(errors="replace")
            except OSError:
                break
            if not chunk:
                break
            out += chunk
        if left and out.rstrip().endswith(":") and out.count("Type yes") > len(answers) - len(left):
            os.write(fd, (left.pop(0) + "\n").encode())
    try:
        os.kill(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    os.waitpid(pid, 0)
    return out


def test_dry_run_lists_everything_and_changes_nothing(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    before = _tree(home)
    r = subprocess.run(["sh", "scripts/uninstall.sh", "--dry-run"], cwd=home / "bots", env=env, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    for shown in ("com.ramen-agents.bot-dashboard", "com.ramen-agents.bot.the-ceo", "Projects/bot", "Projects/portal",
                  ".local/opt/searxng", ".config/explorer", "1 file(s)", "ms-playwright", "Peek's boards in .data",
                  "Dry run: nothing was changed"):
        assert shown in r.stdout, shown
    assert "com.example.other" not in r.stdout and "Projects/mine" not in r.stdout
    for cache in (".npm", "Library/Caches/pip", "Library/Preferences/nextjs-nodejs"):
        assert f"{home}/{cache}  (a download cache other programs may use; remove it by hand if you want it back: rm -rf" in r.stdout, cache
    assert _tree(home) == before and not calls.exists()


def test_with_no_terminal_it_removes_nothing(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    before = _tree(home)
    r = subprocess.run(["sh", "scripts/uninstall.sh"], cwd=home / "bots", env=env, capture_output=True, text=True,
                       stdin=subprocess.DEVNULL)
    assert r.returncode == 1 and "Nothing removed" in r.stderr
    assert _tree(home) == before and not calls.exists()


def test_anything_but_yes_removes_nothing(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    before = _tree(home)
    out = _at_terminal(home / "bots", env, ["y"])
    assert "Nothing removed." in out
    assert _tree(home) == before and not calls.exists()


def test_yes_removes_ours_and_keeps_the_keys_on_a_no(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    out = _at_terminal(home / "bots", env, ["yes", "no"])
    assert "kept" in out and "Done." in out
    left = _tree(home)
    for gone in ("Projects/bot", "Projects/portal", ".local/opt/searxng", ".local/etc/searxng", ".local/var/searxng",
                 ".config/explorer", "Library/LaunchAgents/com.ramen-agents.bot-dashboard.plist",
                 "Library/LaunchAgents/com.ramen-agents.bot.the-ceo.plist", "bots/the-ceo", "bots/scripts", "bots/.git",
                 "bots/.githooks", "bots/common-data/shared-state"):
        assert gone not in left, gone
    for stays in (*CACHES, "bots/common-data/keys/zai.key", "Projects/mine", "Library/LaunchAgents/com.example.other.plist",
                  "Library/Caches/ms-playwright/chromium-1"):
        assert stays in left, stays
    uid = os.getuid()
    assert sorted(calls.read_text().splitlines()) == [
        f"launchctl bootout gui/{uid}/com.ramen-agents.bot-dashboard",
        f"launchctl bootout gui/{uid}/com.ramen-agents.bot.the-ceo",
    ]


def test_a_second_yes_removes_the_keys_and_the_folder(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    _at_terminal(home / "bots", env, ["yes", "yes"])
    assert not (home / "bots").exists()
    assert (home / "Projects" / "mine").exists() and (home / "Library" / "LaunchAgents" / "com.example.other.plist").exists()


def test_an_engine_folder_that_is_not_ours_stays(tmp_path, macos_uname):
    """A ~/Projects/bot cloned from another repository is not the install's: listed as left alone, never removed."""
    home, calls, env = _install(tmp_path, macos_uname, engine_url="git@github.com:someone/ramen.git")
    r = subprocess.run(["sh", "scripts/uninstall.sh", "--dry-run"], cwd=home / "bots", env=env, capture_output=True, text=True)
    assert "Projects/bot  (not a clone of ramen-agents)" in r.stdout
    _at_terminal(home / "bots", env, ["yes", "no"])
    assert (home / "Projects" / "bot" / ".git").exists() and not (home / "Projects" / "portal").exists()


def test_it_refuses_a_folder_that_is_not_a_ramen_agents_clone(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    subprocess.run(["git", "-C", str(home / "bots"), "remote", "set-url", "starter", "git@github.com:someone/fleet.git"], check=True)
    before = _tree(home)
    r = subprocess.run(["sh", "scripts/uninstall.sh", "--dry-run"], cwd=home / "bots", env=env, capture_output=True, text=True)
    assert r.returncode == 1 and "not a clone of ramen-agents" in r.stderr
    assert _tree(home) == before


def test_it_refuses_to_run_anywhere_but_home_bots(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    elsewhere = home / "Projects" / "copy"
    shutil.copytree(home / "bots", elsewhere, symlinks=True)
    r = subprocess.run(["sh", "scripts/uninstall.sh", "--dry-run"], cwd=elsewhere, env=env, capture_output=True, text=True)
    assert r.returncode == 1 and "Run it from ~/bots" in r.stderr


def test_the_script_has_no_sudo_or_brew():
    code = [line for line in (HERE / "uninstall.sh").read_text().splitlines() if not line.lstrip().startswith("#")]
    assert not any("sudo" in line or "brew " in line.replace("Homebrew", "") for line in code)


def test_a_home_folder_with_a_space_stays_whole(tmp_path, macos_uname):
    """Paths are never split on a space: with a home folder named Jo Smith, a split would remove the folder Jo beside it."""
    home, calls, env = _install(tmp_path, macos_uname, home_name="Jo Smith")
    canary = tmp_path / "Jo" / "keep.txt"
    canary.parent.mkdir()
    canary.write_text("not the install's")
    r = subprocess.run(["sh", "scripts/uninstall.sh", "--dry-run"], cwd=home / "bots", env=env, capture_output=True, text=True)
    assert f"folder        {home}/Projects/bot\n" in r.stdout and f"folder        {home}/.local/opt/searxng\n" in r.stdout
    _at_terminal(home / "bots", env, ["yes", "no"])
    assert canary.exists()
    assert not (home / "Projects" / "bot").exists() and not (home / "Projects" / "portal").exists()
    assert not (home / "Library" / "LaunchAgents" / "com.ramen-agents.bot-dashboard.plist").exists()
    assert (home / "bots" / "common-data" / "keys" / "zai.key").exists() and (home / "Projects" / "mine").exists()


def test_without_its_remote_it_points_to_the_steps_by_hand(tmp_path, macos_uname):
    home, calls, env = _install(tmp_path, macos_uname)
    subprocess.run(["git", "-C", str(home / "bots"), "remote", "remove", "starter"], check=True)
    r = subprocess.run(["sh", "scripts/uninstall.sh", "--dry-run"], cwd=home / "bots", env=env, capture_output=True, text=True)
    assert r.returncode == 1 and "Removing it" in r.stderr and "by hand" in r.stderr
