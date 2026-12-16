"""review.py counts a search under the engine that answered it: a FreeSerp answer is named by the tail the engine adds
to the action's summary (its page heading reads the same as SearXNG's), an older row without a tail stays with its
heading, and a tail counts only at the end of the result."""
from __future__ import annotations

import importlib.util
import json
import sqlite3
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("review", HERE / "review.py")
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)

SEARXNG = "searxng (Google, Brave, DDG...)"
FREESERP = "freeserp (FreeSerp)"
HN = "hn (Hacker News)"

BASE = "searched 'maple diner': 'Web search results for 'maple diner' (freeserp web)' (1200 chars, 10 links)"
PLAIN = "searched 'maple diner': 'Web search results for 'maple diner'' (1200 chars, 10 links)"


def test_tail_the_first_engine_is_down_names_freeserp():
    assert review.engine_of(BASE + " (from freeserp; the usual engine is paused)") == FREESERP


def test_tail_one_engine_had_no_results_names_freeserp():
    assert review.engine_of(BASE + " (from freeserp; searxng had no results)") == FREESERP


def test_tail_two_engines_had_no_results_names_freeserp():
    assert review.engine_of(BASE + " (from freeserp; searxng, hn had no results)") == FREESERP


def test_tail_after_a_rate_limit_names_freeserp():
    result = BASE + "; searxng is paused for 15 minutes (rate limit), so these results come from freeserp"
    assert review.engine_of(result) == FREESERP


def test_sites_variant_counts_under_the_same_label():
    assert review.engine_of(BASE + " (from freeserp-sites; the usual engine is paused)") == FREESERP
    assert review.engine_of(BASE + " (from freeserp-sites; searxng had no results)") == FREESERP
    result = BASE + "; searxng is paused for 15 minutes (bot check), so these results come from freeserp-sites"
    assert review.engine_of(result) == FREESERP


def test_a_long_query_that_cut_the_title_suffix_still_counts_by_its_tail():
    long_query = "best family run italian restaurants with outdoor seating near the harbour"
    result = (f"searched '{long_query}': 'Web search results for '{long_query[:35]}' (1200 chars, 10 links) "
              "(from freeserp; searxng had no results)")
    assert review.engine_of(result) == FREESERP


def test_old_row_with_a_freeserp_title_and_no_tail_stays_with_searxng():
    assert review.engine_of(BASE) == SEARXNG


def test_searxng_answer_without_a_tail_is_searxng():
    assert review.engine_of(PLAIN) == SEARXNG


def test_tail_naming_another_engine_leaves_the_heading_in_charge():
    hn = "searched 'x': 'Hacker News results for 'x'' (800 chars, 5 links) (from hn; searxng had no results)"
    assert review.engine_of(hn) == HN
    ddg = BASE + " (from duckduckgo-mcp; searxng had no results)"
    assert review.engine_of(ddg) == SEARXNG
    paused = PLAIN + "; searxng is paused for 15 minutes (rate limit), so these results come from tavily"
    assert review.engine_of(paused) == SEARXNG


def test_freeserp_listed_as_an_empty_engine_is_not_the_answering_engine():
    result = "searched 'x': 'Hacker News results for 'x'' (800 chars, 5 links) (from hn; freeserp had no results)"
    assert review.engine_of(result) == HN


def test_query_text_with_the_tail_words_in_the_middle_does_not_count():
    query = "what does (from freeserp; the usual engine is paused) mean"
    title = f"Web search results for '{query}'"[:60]
    middle = f"searched '{query}': '{title}' (1200 chars, 10 links)"
    assert review.engine_of(middle) == SEARXNG
    assert review.engine_of(middle + " (from hn; searxng had no results)") == SEARXNG
    paused = middle + "; searxng is paused for 15 minutes (rate limit), so these results come from tavily"
    assert review.engine_of(paused) == SEARXNG
    both = middle + " (from freeserp; searxng had no results)"
    assert review.engine_of(both) == FREESERP


def test_query_text_with_the_paused_words_in_the_middle_does_not_count():
    query = "so these results come from freeserp today"
    result = f"searched '{query}': 'Web search results for '{query}'' (1200 chars, 10 links)"
    assert review.engine_of(result) == SEARXNG


def test_another_engine_name_that_starts_like_freeserp_does_not_count():
    assert review.engine_of(BASE + " (from freeserp-x; the usual engine is paused)") == SEARXNG
    assert review.engine_of(BASE + " (from freeserpx; the usual engine is paused)") == SEARXNG
    paused = PLAIN + "; searxng is paused for 15 minutes (rate limit), so these results come from freeserp-x"
    assert review.engine_of(paused) == SEARXNG


def test_other_headings_and_the_default_are_unchanged():
    assert review.engine_of("searched 'x': 'Own files: x' (10 chars, 1 links)") == "corpus (own files)"
    assert review.engine_of("searched 'x': 'YC Library: x' (10 chars, 1 links)") == "yc (YC library)"
    assert review.engine_of("searched 'x': 'Wikipedia search results for 'x'' (10 chars, 1 links)") == "wikipedia"
    assert review.engine_of("searched 'x': 'Marginalia x' (10 chars, 1 links)") == "marginalia"
    assert review.engine_of("searched 'x': 'something else' (10 chars, 1 links)") == "browser / other"


def _make_bot(root: Path, rows: list[dict]) -> None:
    """A bot folder with only what review_bot reads: its log and the four tables it counts."""
    ws = root / "mybot" / "workspace"
    (ws / "logs").mkdir(parents=True)
    (ws / "logs" / "explorer.jsonl").write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
    db = sqlite3.connect(ws / "explorer.sqlite3")
    db.executescript(
        "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, created_at TEXT);"
        "CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT, priority TEXT, url TEXT, created_at TEXT);"
        "CREATE TABLE actions (id INTEGER PRIMARY KEY, ts TEXT, payload TEXT, action_type TEXT, verdict TEXT);"
        "CREATE TABLE episodes (id INTEGER PRIMARY KEY, started_at TEXT);"
    )
    db.commit()
    db.close()


def test_printed_line_counts_freeserp_apart_from_searxng(tmp_path, monkeypatch, capsys):
    def search(ts: str, result: str, ok: bool = True) -> dict:
        return {"ts": ts, "kind": "action", "action": "search", "ok": ok, "result": result}

    rows = [
        search("2026-01-05T09:00:00", PLAIN),
        search("2026-01-05T09:05:00", PLAIN),
        search("2026-01-05T09:10:00", BASE),  # an older row: a freeserp title and no tail
        search("2026-01-05T09:15:00", BASE + " (from freeserp; the usual engine is paused)"),
        search("2026-01-05T09:20:00", BASE + " (from freeserp; searxng had no results)"),
        search("2026-01-05T09:25:00", BASE + "; searxng is paused for 15 minutes (rate limit), so these results come from freeserp"),
        search("2026-01-05T09:30:00", BASE + " (from freeserp-sites; the usual engine is paused)"),
        search("2026-01-05T09:35:00", "searched 'x': failed, no answer", ok=False),  # not an answer: not counted
        search("2026-01-04T23:59:00", BASE + " (from freeserp; the usual engine is paused)"),  # before the window
    ]
    _make_bot(tmp_path, rows)
    monkeypatch.setattr(review, "BOTS", tmp_path)

    out = review.review_bot("mybot", "2026-01-05T00:00:00", "2026-01-06T00:00:00")

    text = capsys.readouterr().out
    line = next(ln for ln in text.splitlines() if "searches answered by" in ln)
    assert line.startswith("  searches answered by (7):")
    assert "freeserp (FreeSerp) 4 (57%)" in line
    assert "searxng (Google, Brave, DDG...) 3 (42%)" in line
    assert out["slug"] == "mybot"
