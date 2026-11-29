"""Apply one approved roster proposal. The dashboard's Decisions box runs `python3 scripts/roster_apply.py <proposal id>`
after your Approve has set the record's status to "approved" (common-data/shared-state/ceo-proposals.json).

A rename is applied: the member's own [agent] name, every [[messaging.peers]] entry for its folder in the other members'
configs (the old name kept in `aliases`, so a message to it still arrives) and, when you keep one, its entry in
common-data/family-roster.toml. The folder (the slug) never changes. Start and stop go through the dashboard's own
start/stop path, not here. Create and retire are not applied by this script yet: the record says so, with the steps
by hand, and nothing changes. The record gets status "applied" or "failed", applied_at and apply_result.
A rename needs a restart of the running members; apply_result says so.
"""
from __future__ import annotations

import contextlib
import datetime as dt
import json
import os
import re
import sys
import time
from pathlib import Path

BOTS = Path(os.environ.get("BOTS_DIR") or Path.home() / "bots")
BY_HAND = {"create": "A new member is set up by hand for now: copy a member's folder and edit its config.toml and persona.md.",
           "retire": "To retire a member by hand: Stop it on the dashboard, then sh scripts/disable-bot.sh <slug> (docs/staying-healthy.md)."}


@contextlib.contextmanager
def locked(path: Path, stale_seconds: float = 30.0, wait: float = 0.1):
    """The same lock as the dashboard's: a folder next to the file, broken when older than 30 s."""
    lock = path.with_name(path.name + ".lock")
    path.parent.mkdir(parents=True, exist_ok=True)
    while True:
        try:
            os.mkdir(lock)
            break
        except FileExistsError:
            try:
                if time.time() - lock.stat().st_mtime > stale_seconds:
                    os.rmdir(lock)
                    continue
            except OSError:
                pass
            time.sleep(wait)
    try:
        yield
    finally:
        with contextlib.suppress(OSError):
            os.rmdir(lock)


def load(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"version": 1, "proposals": []}
    return data if isinstance(data, dict) and isinstance(data.get("proposals"), list) else {"version": 1, "proposals": []}


def _write(path: Path, text: str) -> None:
    tmp = path.with_name(path.name + f".tmp{os.getpid()}")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(path)


def _toml_str(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def _blocks(text: str, header: str) -> list[tuple[int, int]]:
    """(start, end) of each `header` table in a TOML text: up to the next table header."""
    out = []
    for m in re.finditer(rf"^{re.escape(header)}\s*$", text, re.M):
        nxt = re.search(r"^\[", text[m.end():], re.M)
        out.append((m.start(), m.end() + (nxt.start() if nxt else len(text) - m.end())))
    return out


def _set_name(block: str, new: str, old: str) -> str:
    """The table's name becomes `new`; `old` joins its aliases; a short tab name that belonged to the old name goes."""
    block = re.sub(r'^name\s*=\s*".*?"', f"name = {_toml_str(new)}", block, count=1, flags=re.M)
    block = re.sub(r'^short\s*=\s*".*?"[^\n]*\n', "", block, flags=re.M)
    m = re.search(r"^aliases\s*=\s*(\[.*?\])\s*$", block, re.M)
    if m:
        aliases = json.loads(m.group(1))
        if old not in aliases:
            aliases.append(old)
        return block[:m.start()] + f"aliases = {json.dumps(aliases, ensure_ascii=False)}" + block[m.end():]
    return re.sub(r'^(name\s*=\s*".*?".*)$', lambda x: x.group(1) + f"\naliases = {json.dumps([old], ensure_ascii=False)}", block, count=1, flags=re.M)


def rename(bots: Path, slug: str, new: str) -> str:
    """The member's config, the peers' entries and the roster when there is one; returns the result line."""
    if not re.fullmatch(r"[a-z0-9-]+", slug):
        raise ValueError(f"not a member folder: {slug!r}")
    if not new or '"' in new or "\n" in new:
        raise ValueError("the new name is empty or holds a quote or a line break")
    own = bots / slug / "config.toml"
    ctext = own.read_text(encoding="utf-8")
    agent = _blocks(ctext, "[agent]")
    m = re.search(r'^name\s*=\s*"(.*?)"', ctext[agent[0][0]:agent[0][1]], re.M) if agent else None
    if m is None:
        raise ValueError(f"{slug}/config.toml has no [agent] name")
    old = m.group(1)
    a, b = agent[0]
    _write(own, ctext[:a] + re.sub(r'^name\s*=\s*".*?"', f"name = {_toml_str(new)}", ctext[a:b], count=1, flags=re.M) + ctext[b:])
    peers = 0
    for cfg in sorted(bots.glob("*/config.toml")):
        t = cfg.read_text(encoding="utf-8")
        changed = False
        for a, b in reversed(_blocks(t, "[[messaging.peers]]")):
            blk = t[a:b]
            if re.search(rf'^folder\s*=\s*".*/{re.escape(slug)}/?"', blk, re.M) and re.search(rf'^name\s*=\s*{re.escape(_toml_str(old))}', blk, re.M):
                t = t[:a] + _set_name(blk, new, old) + t[b:]
                changed, peers = True, peers + 1
        if changed:
            _write(cfg, t)
    where = "its config"
    roster = bots / "common-data" / "family-roster.toml"
    if roster.exists():
        with locked(roster):
            text = roster.read_text(encoding="utf-8")
            hit = next(((a, b) for a, b in _blocks(text, "[[member]]") if re.search(rf'^slug\s*=\s*"{re.escape(slug)}"', text[a:b], re.M)), None)
            if hit is not None:
                _write(roster, text[:hit[0]] + _set_name(text[hit[0]:hit[1]], new, old) + text[hit[1]:])
                where = "the roster, its config"
    return f"renamed '{old}' to '{new}' in {where} and {peers} peer entr{'y' if peers == 1 else 'ies'}; restart the running members"


def apply(pid: str, bots: Path = BOTS, now: dt.datetime | None = None) -> dict:
    now = now or dt.datetime.now()
    path = bots / "common-data" / "shared-state" / "ceo-proposals.json"
    with locked(path):
        rec = next((p for p in load(path)["proposals"] if str(p.get("id")) == pid), None)
    if rec is None:
        raise SystemExit(f"no proposal {pid}")
    ch = rec.get("change") or {}
    if ch.get("kind") != "roster" or rec.get("status") != "approved":
        raise SystemExit(f"{pid} is not an approved roster proposal (status {rec.get('status')})")
    if ch.get("action") in ("start", "stop"):
        raise SystemExit(f"{pid}: start and stop go through the dashboard's own start/stop path")
    try:
        if ch.get("action") in ("create", "retire"):
            raise ValueError(f"{ch.get('action')} is not applied automatically yet; nothing changed. {BY_HAND[ch['action']]}")
        if ch.get("action") != "rename":
            raise ValueError(f"{ch.get('action')} is not a roster change this script applies")
        result, status = rename(bots, str(rec.get("bot") or ""), str(ch.get("new_name") or "").strip()), "applied"
    except (OSError, ValueError) as exc:
        result, status = f"{type(exc).__name__}: {exc}" if isinstance(exc, OSError) else str(exc), "failed"
    with locked(path):
        data = load(path)
        for p in data["proposals"]:
            if str(p.get("id")) == pid:
                p.update(status=status, applied_at=now.isoformat(timespec="seconds"), apply_result=result)
                rec = p
        _write(path, json.dumps(data, indent=1, ensure_ascii=False))
    return rec


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: roster_apply.py <proposal id>")
    out = apply(sys.argv[1])
    print(f"{out['id']}: {out['status']}: {out.get('apply_result', '')}")
