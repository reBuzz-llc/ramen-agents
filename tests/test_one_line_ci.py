"""The starter's one-line quickstart, one text everywhere: CI runs the line exactly as the README prints it. A file of
the starter's own (the workflow lives only here), so a sync of the engine's tests never drops it."""
from __future__ import annotations

from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SCRIPT = REPO / "scripts" / "demo.sh"


def _clone_lines(text: str) -> list[str]:
    return [line.strip().lstrip("#").strip() for line in text.splitlines() if "git clone" in line and "scripts/demo.sh" in line]


def test_the_line_is_one_text_in_ci_script_and_docs():
    """CI runs the line exactly as the README prints it: the workflow's line, the script's header
    and every doc that shows it carry the same text, byte for byte."""
    workflow = [l for f in sorted((REPO / ".github" / "workflows").glob("*.y*ml")) for l in _clone_lines(f.read_text())]
    assert len(workflow) == 1
    line = workflow[0]
    assert line == "git clone -b engine https://github.com/reBuzz-llc/ramen-agents ramen-engine && sh ramen-engine/scripts/demo.sh"
    assert _clone_lines(SCRIPT.read_text()) == [line]
    for doc in [REPO / "README.md", *sorted((REPO / "docs").glob("*.md"))]:
        for shown in _clone_lines(doc.read_text()):
            assert shown.strip("`") == line, f"{doc.name} shows another line: {shown}"
