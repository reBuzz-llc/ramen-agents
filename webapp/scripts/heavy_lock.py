""""""
from __future__ import annotations

import os
import sys
from pathlib import Path


def hold(kind: str = "look", by: str | None = None) -> None:
    if os.environ.get("HEAVY_JOB_HELD") == "1":
        return
    hj = Path.home() / "bots" / "scripts" / "heavy-job"
    if not hj.exists():
        print("heavy-job not found: running without the one-heavy-job lock", file=sys.stderr)
        return
    who = by or os.environ.get("HEAVY_JOB_BY") or Path(sys.argv[0]).stem
    os.execv(str(hj), [str(hj), "run", "--kind", kind, "--by", who, "--", sys.executable, *sys.argv])
