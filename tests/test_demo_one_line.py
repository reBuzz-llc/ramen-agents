"""The one-line quickstart: `bot demo` with no --config runs a throwaway fake bot from the demo kit and
never touches a real config or workspace; scripts/demo.sh finds a Python 3.11+, makes .venv in the clone, installs
once and runs it, and stops with one plain line (no sudo, no install of its own) when it cannot."""
from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

from explorer import cli
from explorer.cli import main

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts" / "demo.sh"


def _tree(folder: Path) -> dict[str, bytes]:
    return {str(p.relative_to(folder)): p.read_bytes() for p in sorted(folder.rglob("*")) if p.is_file()}


def _steps(out: str) -> list[str]:
    return [line for line in out.splitlines() if line.startswith("step ")]


# ---- bot demo with no --config ------------------------------------------------------------------------------------

def test_demo_without_config_runs_a_whole_session(tmp_path: Path, monkeypatch, capsys):
    here = tmp_path / "anywhere"  # not tmp_path itself: conftest keeps its own shared-state there
    here.mkdir()
    home = tmp_path / "home"
    home.mkdir()
    monkeypatch.chdir(here)
    monkeypatch.setenv("HOME", str(home))
    assert main(["demo"]) == 0
    out = capsys.readouterr().out
    assert any("summarize -> allowed" in s for s in _steps(out))
    assert any("login.html -> refused" in s for s in _steps(out))  # the fence shows itself
    assert "journal (" in out and "Episode 1" in out
    assert list(here.iterdir()) == [] and list(home.iterdir()) == []  # nothing in the folder it ran from, nor in ~


def test_demo_without_config_never_touches_a_real_bot(tmp_path: Path, monkeypatch, capsys):
    """A real bot's config in the current folder and in $EXPLORER_CONFIG is neither read nor written: its own
    STOP file would stop a demo that read it, and its files stay byte-for-byte; the temp folders are removed."""
    real = tmp_path / "real"
    real.mkdir()
    (real / "config.toml").write_text('[agent]\nname = "Real"\nmode = "web"\n')
    (real / "workspace").mkdir()
    (real / "workspace" / "STOP").write_text("stopped by the owner")
    (real / "workspace" / "day-blocks.json").write_text('{"kept": true}')
    before = _tree(real)
    monkeypatch.chdir(real)
    monkeypatch.setenv("EXPLORER_CONFIG", str(real / "config.toml"))
    made: list[str] = []
    real_mkdtemp = tempfile.mkdtemp

    def recording_mkdtemp(*args, **kwargs):
        made.append(real_mkdtemp(*args, **kwargs))
        return made[-1]

    monkeypatch.setattr(tempfile, "mkdtemp", recording_mkdtemp)
    for _ in range(2):  # and a second run works the same (the old `bot new` route failed: folder exists)
        assert main(["demo", "--steps", "4"]) == 0
        assert len(_steps(capsys.readouterr().out)) == 4
    assert _tree(real) == before
    assert made and not any(Path(p).exists() for p in made)


def test_demo_with_config_is_unchanged(tmp_path: Path, capsys):
    """--config still runs that bot's own config, as the README's longer route and every bot folder do."""
    main(["new", "My Explorer", "--fake", "--dir", str(tmp_path)])
    capsys.readouterr()
    config = tmp_path / "my-explorer" / "config.toml"
    config.write_text(config.read_text() + "\n# STOP check\n")
    (tmp_path / "my-explorer" / "workspace" / "STOP").write_text("x")
    assert main(["--config", str(config), "demo"]) == 2  # its own STOP holds: proof the config was the one read


def test_demo_kit_files_are_package_data():
    """The kit is two links into the repo; pyproject's globs must match real files through them, or a wheel
    (`uvx --from git+...`) would ship a demo with no fake web."""
    data = tomllib.loads((REPO / "pyproject.toml").read_text())
    globs = [g for g in data["tool"]["setuptools"]["package-data"]["explorer"] if g.startswith("demo_kit/")]
    assert len(globs) == 3
    pkg = REPO / "src" / "explorer"
    for pattern in globs:
        assert list(pkg.glob(pattern)), pattern
    assert (cli.DEMO_KIT / "workspace" / "fake_web" / "index.html").is_file()
    assert (cli.DEMO_KIT / "personas" / "explorer.md").is_file()


# ---- scripts/demo.sh, with stand-in pythons on a bare PATH ----------------------------------------------------------

STUB = """#!{python}
import os, sys
from pathlib import Path
args = sys.argv[1:]
log = os.environ["STUB_LOG"]
with open(log, "a") as f:
    f.write(Path(sys.argv[0]).name + " " + " ".join(args) + "\\n")
version = tuple(int(x) for x in os.environ.get("STUB_VERSION", "3.12").split("."))
if args[:1] == ["-c"]:
    code = args[1]
    if "version_info >=" in code:
        sys.exit(0 if version >= (3, 11) else 1)
    if "print(" in code:
        print("%d.%d" % version)
        sys.exit(0)
if args[:2] == ["-m", "venv"]:
    if os.environ.get("STUB_VENV") == "fail":
        print("ensurepip is not available", file=sys.stderr)
        sys.exit(1)
    target = Path(args[-1]) / "bin"
    target.mkdir(parents=True, exist_ok=True)
    (target / "python").write_text(Path(sys.argv[0]).read_text())
    (target / "python").chmod(0o755)
    sys.exit(0)
if args[:2] == ["-m", "pip"]:
    if os.environ.get("STUB_PIP") == "fail":
        print("ERROR: Could not find a version that satisfies the requirement setuptools>=77", file=sys.stderr)
        sys.exit(1)
    bot = Path(".venv/bin/bot")
    bot.write_text("#!/bin/sh\\n[ \\"$1\\" = --version ] && exit 0\\necho \\"step 13: summarize -> allowed\\"\\n")
    bot.chmod(0o755)
    sys.exit(0)
sys.exit(3)
"""


def _clone(tmp_path: Path) -> Path:
    repo = tmp_path / "ramen-engine"
    (repo / "scripts").mkdir(parents=True)
    (repo / "scripts" / "demo.sh").write_text(SCRIPT.read_text())
    return repo


def _bin(tmp_path: Path, *pythons: str) -> Path:
    """A bare PATH: dirname and rm (all the script needs besides sh's builtins) and the named stand-in pythons."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    for tool in ("dirname", "rm"):
        found = next(Path(d) / tool for d in ("/usr/bin", "/bin") if (Path(d) / tool).exists())
        (bin_dir / tool).symlink_to(found)
    for name in pythons:
        (bin_dir / name).write_text(STUB.format(python=sys.executable))
        (bin_dir / name).chmod(0o755)
    return bin_dir


def _run(tmp_path: Path, bin_dir: Path, **env: str) -> subprocess.CompletedProcess:
    log = tmp_path / "calls.log"
    full = {"PATH": str(bin_dir), "HOME": str(tmp_path / "home"), "STUB_LOG": str(log), **env}
    return subprocess.run(["/bin/sh", str(tmp_path / "ramen-engine" / "scripts" / "demo.sh")], cwd=tmp_path,
                          env=full, capture_output=True, text=True, timeout=60)


def test_script_stops_on_an_old_python_and_names_it(tmp_path: Path):
    repo = _clone(tmp_path)
    result = _run(tmp_path, _bin(tmp_path, "python3"), STUB_VERSION="3.9")
    assert result.returncode == 1
    assert "needs Python 3.11 or newer (python3 here is 3.9)" in result.stderr
    assert len(result.stderr.strip().splitlines()) == 1
    assert not (repo / ".venv").exists()


def test_script_picks_the_newest_python_that_is_new_enough(tmp_path: Path):
    repo = _clone(tmp_path)
    result = _run(tmp_path, _bin(tmp_path, "python3", "python3.12"), STUB_VERSION="3.12")
    assert result.returncode == 0, result.stderr
    assert "with python3.12" in result.stdout
    assert (repo / ".venv" / "bin" / "bot").exists()


def test_script_stops_when_python_cannot_make_a_venv(tmp_path: Path):
    repo = _clone(tmp_path)
    result = _run(tmp_path, _bin(tmp_path, "python3"), STUB_VENV="fail")
    assert result.returncode == 1
    assert "python3-venv" in result.stderr and "sudo apt" in result.stderr
    assert len(result.stderr.strip().splitlines()) == 1
    assert not (repo / ".venv").exists()


def test_script_says_plainly_when_pip_cannot_install(tmp_path: Path):
    _clone(tmp_path)
    result = _run(tmp_path, _bin(tmp_path, "python3"), STUB_PIP="fail")
    assert result.returncode == 1
    ours = [line for line in result.stderr.splitlines() if line.startswith("ramen demo:")]
    assert ours == [line for line in ours if "pip needs the internet the first time" in line] and len(ours) == 1


def test_script_runs_the_demo_and_installs_only_once(tmp_path: Path):
    _clone(tmp_path)
    bin_dir = _bin(tmp_path, "python3")
    first = _run(tmp_path, bin_dir)
    assert first.returncode == 0, first.stderr
    assert "summarize -> allowed" in first.stdout and "Run it again" in first.stdout
    calls = (tmp_path / "calls.log").read_text()
    assert calls.count("-m pip install") == 1
    second = _run(tmp_path, bin_dir)
    assert second.returncode == 0 and "summarize -> allowed" in second.stdout
    assert (tmp_path / "calls.log").read_text().count("-m pip install") == 1  # no second install
    assert "making .venv" not in second.stdout
    assert not (tmp_path / "home").exists()  # nothing under ~


def test_the_lines_to_paste_hold_in_a_folder_with_a_space_or_an_apostrophe(tmp_path: Path):
    """They are pasted into a shell: `rm -rf /Users/jo/my agents/ramen-engine/.venv` removed the person's own folder "my"."""
    home = tmp_path / "home"
    parent = home / "my agents of Jo's"
    parent.mkdir(parents=True)
    repo = _clone(parent)
    own = home / "my"      # what the line without quotes would hit
    own.mkdir()
    (own / "letter.txt").write_text("mine")
    env = {"PATH": f"{_bin(tmp_path, 'python3')}:/usr/bin:/bin", "HOME": str(home), "STUB_LOG": str(tmp_path / "calls.log")}

    def sh(line: str) -> subprocess.CompletedProcess:
        return subprocess.run(["/bin/sh", "-c", line], cwd=home, env=env, capture_output=True, text=True, timeout=60)

    first = subprocess.run(["/bin/sh", str(repo / "scripts" / "demo.sh")], cwd=home, env=env, capture_output=True, text=True, timeout=60)
    assert first.returncode == 0, first.stderr
    again = next(line for line in first.stdout.splitlines() if line.startswith("Run it again: ")).removeprefix("Run it again: ")
    assert "summarize -> allowed" in sh(again).stdout
    remove = next(line for line in first.stdout.splitlines() if line.startswith("Remove what it installed: "))
    assert (repo / ".venv").exists()
    assert sh(remove.removeprefix("Remove what it installed: ").split(" (and the folder")[0]).returncode == 0
    assert not (repo / ".venv").exists() and (repo / "scripts" / "demo.sh").exists()
    assert (own / "letter.txt").read_text() == "mine"


def test_every_line_to_paste_names_the_folder_in_quotes():
    said = [line for line in SCRIPT.read_text().splitlines() if "then run: sh " in line or line.startswith("say \"R")]
    assert len(said) == 6 and all("$quoted/" in line and "$here/" not in line for line in said)


def test_script_has_no_sudo_curl_or_profile_edit():
    text = "\n".join(line for line in SCRIPT.read_text().splitlines() if not line.lstrip().startswith("#"))
    code = "\n".join(line.split('stop "')[0] for line in text.splitlines())  # the hints may name sudo; the code not
    for word in ("sudo ", "curl", "wget", ".zshrc", ".bashrc", ".profile", "export PATH", "brew "):
        assert word not in code, word


def test_script_is_posix_sh():
    if not Path("/bin/sh").exists():
        return
    assert subprocess.run(["/bin/sh", "-n", str(SCRIPT)], capture_output=True).returncode == 0
    assert os.access(SCRIPT, os.R_OK)
