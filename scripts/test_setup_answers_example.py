"""The example answers file in SETUP.md is taken out of the document and given to setup.sh --answers, so the example
cannot drift from what the script reads."""
from __future__ import annotations

import re
import subprocess
import tomllib
from pathlib import Path

from test_setup_peek_step import _root

HERE = Path(__file__).resolve().parent
SETUP_MD = HERE.parent / "SETUP.md"


def _example() -> str:
    text = SETUP_MD.read_text(encoding="utf-8")
    after = text[text.index("--answers <file>"):]
    return re.search(r"```toml\n(.*?)```", after, re.S).group(1)


def test_the_example_in_setup_md_is_accepted_and_written_as_given(tmp_path, macos_uname):
    root, env = _root(tmp_path, macos_uname, "exit 0")
    example = _example()
    answers = tmp_path / "answers.toml"
    answers.write_text(example, encoding="utf-8")
    r = subprocess.run(["sh", "scripts/setup.sh", "--answers", str(answers), "--no-start"], cwd=root, env=env,
                       capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=60)
    assert r.returncode == 0, r.stdout + r.stderr
    written = tomllib.loads((root / "common-data" / "local" / "family.toml").read_text(encoding="utf-8"))
    assert written == tomllib.loads(example)
    assert written["company"]["name"] == "Test Co" and written["target"]["market"] == "Testville"
    assert not (tmp_path / "calls").exists()
