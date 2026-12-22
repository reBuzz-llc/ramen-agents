"""docs/_data/lastmod.json: the day each sitemap entry last changed in this repo (UTC), for docs/sitemap.xml.
GitHub Pages cannot read git, so run this after the last edit and before the commit of a change to the site:

    python3 scripts/lastmod.py

A file with uncommitted changes gets today's date.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
# the files, besides its own source, that carry a page's words
EXTRA = {"index.md": ["_layouts/home.html", "_data/free_apis.json"],
         "free-ai-apis.md": ["_layouts/apis.html", "_data/free_apis.json"],
         "set-up-for-you.md": ["_layouts/sales.html"]}


def git(*args: str) -> str:
    return subprocess.run(["git", "-C", str(ROOT), *args], check=True, capture_output=True, text=True,
                          env={**os.environ, "TZ": "UTC"}).stdout.strip()


def changed(path: str) -> str:
    if git("status", "--porcelain", "--", path):
        return dt.datetime.now(dt.timezone.utc).date().isoformat()
    return git("log", "-1", "--format=%cd", "--date=format-local:%Y-%m-%d", "--", path)


def main() -> None:
    names = sorted(p.name for p in DOCS.glob("*.md")) + ["llms.txt", "llms-full.txt", "brochure.pdf"]
    days = {n: max(changed(f"docs/{f}") for f in [n, *EXTRA.get(n, [])]) for n in names}
    (DOCS / "_data" / "lastmod.json").write_text(json.dumps(days, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {len(days)} dates")


if __name__ == "__main__":
    main()
