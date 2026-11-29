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
import stat
import sys
import time
import tomllib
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
    """Write through a temp file next to it, keeping the file's mode; the temp file never stays behind."""
    tmp = path.with_name(path.name + f".tmp{os.getpid()}")
    try:
        tmp.write_text(text, encoding="utf-8")
        with contextlib.suppress(OSError):
            os.chmod(tmp, stat.S_IMODE(path.stat().st_mode))
        tmp.replace(path)
    except BaseException:
        with contextlib.suppress(OSError):
            tmp.unlink()
        raise


def _toml_str(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def _value(raw: str):
    """One TOML value, read by tomllib (so escapes and both quote kinds read as TOML reads them)."""
    return tomllib.loads(f"x = {raw}")["x"]


# a name line's whole value: a basic string with its escapes, or a literal string
NAME_LINE = re.compile(r'^(name\s*=\s*)("(?:[^"\\\n]|\\.)*"|\'[^\'\n]*\')', re.M)
SHORT_LINE = re.compile(r'^short\s*=\s*("(?:[^"\\\n]|\\.)*"|\'[^\'\n]*\')[^\n]*\n', re.M)
FOLDER_LINE = re.compile(r'^folder\s*=\s*("(?:[^"\\\n]|\\.)*"|\'[^\'\n]*\')', re.M)
ALIASES_LINE = re.compile(r"^aliases\s*=\s*(\[.*?\])\s*$", re.M)


def _blocks(text: str, header: str) -> list[tuple[int, int]]:
    """(start, end) of each `header` table in a TOML text: up to the next table header."""
    out = []
    for m in re.finditer(rf"^{re.escape(header)}\s*$", text, re.M):
        nxt = re.search(r"^\[", text[m.end():], re.M)
        out.append((m.start(), m.end() + (nxt.start() if nxt else len(text) - m.end())))
    return out


def _name_of(block: str):
    m = NAME_LINE.search(block)
    return _value(m.group(2)) if m else None


def _set_name(block: str, new: str, old: str, keep_old: bool = True) -> str:
    """The table's name becomes `new`; with keep_old, `old` joins its aliases and a short tab name of the old name goes.
    Every replacement is a function, so nothing in a name is read as a pattern."""
    block = NAME_LINE.sub(lambda m: m.group(1) + _toml_str(new), block, count=1)
    if not keep_old:
        return block
    block = SHORT_LINE.sub(lambda m: "", block)
    m = ALIASES_LINE.search(block)
    if m:
        aliases = list(_value(m.group(1)))
        if old not in aliases:
            aliases.append(old)
        return block[:m.start()] + f"aliases = {_toml_str_list(aliases)}" + block[m.end():]
    m = NAME_LINE.search(block)
    end = block.index("\n", m.end()) if "\n" in block[m.end():] else len(block)
    return block[:end] + f"\naliases = {_toml_str_list([old])}" + block[end:]


def _toml_str_list(xs: list) -> str:
    return "[" + ", ".join(_toml_str(str(x)) for x in xs) + "]"


def _check_name(new: str) -> None:
    if not new.strip():
        raise ValueError("the new name is empty")
    if any(c in new for c in '"\\') or any(ord(c) < 32 or ord(c) == 127 for c in new):
        raise ValueError("the new name holds a quote, a backslash, a line break or another control character")
    if len(new) > 80:
        raise ValueError("the new name is longer than 80 characters")


def _plan(bots: Path, slug: str, new: str) -> tuple[str, dict[Path, str], int, bool]:
    """Every file's new text, built and read back with tomllib before anything is written. Returns the old name, the new
    texts, the number of peer entries and whether the roster has the member."""
    own = bots / slug / "config.toml"
    try:
        cfg = tomllib.loads(own.read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError) as exc:
        raise ValueError(f"{slug}/config.toml cannot be read ({type(exc).__name__}); nothing changed") from None
    old = (cfg.get("agent") or {}).get("name")
    if not isinstance(old, str) or not old:
        raise ValueError(f"{slug}/config.toml has no [agent] name; nothing changed")
    if new == old:
        raise ValueError(f"{slug} is already called {new}; nothing changed")
    for other in sorted(bots.glob("*/config.toml")):
        if other == own:
            continue
        with contextlib.suppress(OSError, tomllib.TOMLDecodeError):
            if (tomllib.loads(other.read_text(encoding="utf-8")).get("agent") or {}).get("name") == new:
                raise ValueError(f"{new} is already the name of {other.parent.name}; nothing changed")
    texts: dict[Path, str] = {}
    ctext = own.read_text(encoding="utf-8")
    agent = _blocks(ctext, "[agent]")
    if not agent or _name_of(ctext[agent[0][0]:agent[0][1]]) != old:
        raise ValueError(f"{slug}/config.toml: the [agent] name line could not be found; nothing changed")
    a, b = agent[0]
    texts[own] = ctext[:a] + _set_name(ctext[a:b], new, old, keep_old=False) + ctext[b:]
    peers = 0
    for path in sorted(bots.glob("*/config.toml")):
        try:
            orig = path.read_text(encoding="utf-8")
            tomllib.loads(orig)
            t = texts.get(path, orig)
        except (OSError, tomllib.TOMLDecodeError) as exc:
            raise ValueError(f"{path.parent.name}/config.toml cannot be read ({type(exc).__name__}); nothing changed") from None
        for a, b in reversed(_blocks(t, "[[messaging.peers]]")):
            blk = t[a:b]
            m = FOLDER_LINE.search(blk)
            if m and str(_value(m.group(1))).rstrip("/").endswith("/" + slug) and _name_of(blk) == old:
                t = t[:a] + _set_name(blk, new, old) + t[b:]
                peers += 1
        if t != orig:
            texts[path] = t
    in_roster = False
    roster = bots / "common-data" / "family-roster.toml"
    if roster.exists():
        try:
            text = roster.read_text(encoding="utf-8")
            tomllib.loads(text)
        except (OSError, tomllib.TOMLDecodeError) as exc:
            raise ValueError(f"common-data/family-roster.toml cannot be read ({type(exc).__name__}); nothing changed") from None
        hit = next(((a, b) for a, b in _blocks(text, "[[member]]") if re.search(rf'^slug\s*=\s*"{re.escape(slug)}"', text[a:b], re.M)), None)
        if hit is not None:
            texts[roster] = text[:hit[0]] + _set_name(text[hit[0]:hit[1]], new, _name_of(text[hit[0]:hit[1]]) or old) + text[hit[1]:]
            in_roster = True
    for path, t in texts.items():        # every new text reads as TOML, and the member's name reads back as the new one
        try:
            data = tomllib.loads(t)
        except tomllib.TOMLDecodeError:
            raise ValueError(f"the new text of {path.relative_to(bots)} would not read as TOML; nothing changed") from None
        if path == own and (data.get("agent") or {}).get("name") != new:
            raise ValueError(f"{slug}/config.toml would not read back the new name; nothing changed")
    return old, texts, peers, in_roster


def rename(bots: Path, slug: str, new: str) -> str:
    """The member's config, the peers' entries and the roster when there is one, all or nothing; returns the result line."""
    if not re.fullmatch(r"[a-z0-9-]+", slug):
        raise ValueError(f"not a member folder: {slug!r}")
    _check_name(new)
    roster = bots / "common-data" / "family-roster.toml"
    with (locked(roster) if roster.exists() else contextlib.nullcontext()):
        old, texts, peers, in_roster = _plan(bots, slug, new)
        done: list[str] = []
        for path, t in texts.items():
            try:
                _write(path, t)
            except OSError as exc:
                raise OSError(f"{path.relative_to(bots)} could not be written ({exc.strerror or exc}); already changed: "
                              f"{', '.join(done) or 'nothing'}") from None
            done.append(str(path.relative_to(bots)))
    where = "the roster, its config" if in_roster else "its config"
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
    except ValueError as exc:
        result, status = str(exc), "failed"
    except Exception as exc:        # anything else still ends the record, never leaves it "approved"
        result, status = f"{type(exc).__name__}: {exc}", "failed"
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
