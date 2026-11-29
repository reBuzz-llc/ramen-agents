"""The install, setup and add-key scripts stop on anything that is not macOS. Their tests also run on the Linux CI runner,
so a test that runs one of them puts a `uname` first on the script's PATH. That `uname` answers `-s` with the name the test
gives it and hands every other question to the real `uname`. It lives only in the test's own temporary folder (tmp_path /
"os-answer"): no setting or variable lets a person get past the stop."""
from __future__ import annotations

import shutil
import stat
from pathlib import Path

import pytest

REAL_UNAME = shutil.which("uname") or "/usr/bin/uname"


def _uname_answering(folder: Path, system: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    p = folder / "uname"
    p.write_text(f'#!/bin/sh\nif [ "$*" = "-s" ]; then echo {system}; exit 0; fi\nexec "{REAL_UNAME}" "$@"\n')
    p.chmod(p.stat().st_mode | stat.S_IEXEC)
    return folder


@pytest.fixture()
def macos_uname(tmp_path: Path) -> Path:
    """tmp_path / "os-answer", holding a `uname -s` that says Darwin: put it first on the script's PATH."""
    return _uname_answering(tmp_path / "os-answer", "Darwin")


@pytest.fixture()
def linux_uname(tmp_path: Path) -> Path:
    """tmp_path / "os-answer", holding a `uname -s` that says Linux: the stop's own test, on any runner."""
    return _uname_answering(tmp_path / "os-answer", "Linux")
