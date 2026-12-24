"""The commands in the docs work when pasted into a Mac's default shell. zsh does not ignore a comment typed or pasted at its
prompt: "sh scripts/setup.sh  # a few questions" hands setup.sh the words "#", "a", "few", "questions"."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

import pytest

from test_setup_peek_step import _root

ROOT = Path(__file__).resolve().parent.parent
ZSH = Path("/bin/zsh")
SHELLS = ("sh", "bash", "zsh", "shell")         # a block without a name shows output or an example, not commands
# every external command is noted with its exact words and runs nothing: PATH is empty, so zsh asks this function
NOTE = 'command_not_found_handler() { print -r -- "${(j:|:)@}" >> "$PASTE_LOG" }\n'


def _blocks() -> list[tuple[str, int, list[str]]]:
    """(file, line, lines) of every shell block in the tracked docs."""
    files = subprocess.run(["git", "-C", str(ROOT), "ls-files", "*.md"], capture_output=True, text=True, check=True).stdout.split()
    out: list[tuple[str, int, list[str]]] = []
    for f in files:
        at: tuple[str, int, list[str]] | None = None
        open_ = False
        for n, line in enumerate((ROOT / f).read_text(encoding="utf-8").split("\n"), 1):
            fence = re.match(r"\s*```(\w*)", line)
            if fence and open_:
                open_ = False
                if at:
                    out.append(at)
                at = None
            elif fence:
                open_ = True
                at = (f, n, []) if fence.group(1) in SHELLS else None
            elif at:
                at[2].append(line)
    return out


def _paste(text: str, home: Path) -> tuple[list[list[str]], str]:
    """What a stock zsh runs when `text` is pasted, and what it complains about."""
    (home / "bots" / "webapp").mkdir(parents=True, exist_ok=True)
    (home / "bots" / "common-data" / "keys").mkdir(parents=True, exist_ok=True)
    log = home / "ran.txt"
    log.unlink(missing_ok=True)
    env = {"HOME": str(home), "PATH": str(home / "no-commands"), "PASTE_LOG": str(log), "TERM": "dumb"}
    r = subprocess.run([str(ZSH), "-f", "-i"], input=f"{NOTE}{text}\nexit 0\n", capture_output=True, text=True, env=env, cwd=home, timeout=30)
    said = "\n".join(line for line in r.stderr.split("\n") if "zsh:" in line)
    return [line.split("|") for line in log.read_text().splitlines()] if log.exists() else [], said


def test_no_comment_in_a_command_block():
    found = []
    for f, n, lines in _blocks():
        for i, line in enumerate(lines, n + 1):
            if re.search(r"(^|\s)#", re.sub(r"'[^']*'|\"[^\"]*\"", "Q", line)):
                found.append(f"{f}:{i} {line}")
    assert found == [], "say it beside the block: a pasted comment reaches the command as words"


@pytest.mark.skipif(not ZSH.exists(), reason="no zsh here")
def test_every_block_pastes_into_a_stock_shell(tmp_path):
    tried = 0
    for f, n, lines in _blocks():
        text = "\n".join(lines)
        if re.search(r"<[a-z][^>\n]*>|\bcat <<|\$\(", text):       # a word to fill in, a file typed in, an answer of a command
            continue
        ran, said = _paste(text, tmp_path)
        assert said == "", f"{f}:{n} {said}"
        assert not [w for words in ran for w in words if w.startswith("#")], f"{f}:{n}"
        tried += 1
    assert tried >= 10
    # and this is what the comments did
    ran, _ = _paste("sh scripts/setup.sh       # a few questions, then it starts", tmp_path)
    assert ran == [["sh", "scripts/setup.sh", "#", "a", "few", "questions,", "then", "it", "starts"]]
    ran, said = _paste("npm run bots      # start the servers (they are not started at login)", tmp_path)
    assert ran == [] and "zsh:" in said


def test_setup_stops_reading_at_a_pasted_comment(tmp_path, macos_uname):
    root, env = _root(tmp_path, macos_uname, "exit 0")
    answers = str(tmp_path / "family.toml")

    def setup(*words: str) -> subprocess.CompletedProcess:
        return subprocess.run(["sh", "scripts/setup.sh", *words], cwd=root, env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=60)

    plain = setup("--no-start", "--answers", answers)
    for comment in (["#", "a", "few", "questions,", "then", "--help"], ["#the", "answers"]):
        r = setup("--no-start", "--answers", answers, *comment)
        assert (r.returncode, r.stdout) == (plain.returncode, plain.stdout) and plain.returncode == 0, r.stdout + r.stderr
    wrong = setup("--no-strat", "#", "a", "typing", "error")
    assert wrong.returncode == 2 and "unknown option: --no-strat" in wrong.stdout
    assert "Usage:" in setup("--help", "#", "the", "text").stdout
