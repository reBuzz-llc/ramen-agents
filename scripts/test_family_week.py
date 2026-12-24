"""Tests for family_week.py: the week's numbers and where its count begins and ends, sections left out when their agent is
not installed, masking (no business, person or place), and a file of earlier weeks that cannot be read."""
import datetime as dt
import importlib.util
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest

spec = importlib.util.spec_from_file_location("fw", Path(__file__).with_name("family_week.py"))
fw = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fw)
START, END = dt.date(2026, 11, 2), dt.date(2026, 11, 8)
FROM, TO = dt.datetime(2026, 11, 2), dt.datetime(2026, 11, 9)  # the same week, as a span of time
LAST, NOW = dt.datetime(2026, 11, 1, 21, 0, 4), dt.datetime(2026, 11, 8, 21, 0, 5)  # the job's own two Sundays


def agent(root: Path, slug: str, name: str, rows: list[tuple]):
    (root / slug / "workspace").mkdir(parents=True, exist_ok=True)
    (root / slug / "config.toml").write_text(f'[agent]\nname = "{name}"\n')
    con = sqlite3.connect(root / slug / "workspace" / "explorer.sqlite3")
    con.execute("CREATE TABLE actions (id INTEGER PRIMARY KEY, ts TEXT, action_type TEXT, payload TEXT, verdict TEXT)")
    con.executemany("INSERT INTO actions (ts, action_type, payload, verdict) VALUES (?, ?, ?, ?)", [(t, a, json.dumps(p), v) for t, a, p, v in rows])
    con.commit()
    con.close()


def run(root: Path, *args: str) -> subprocess.CompletedProcess:
    """The script itself, copied into a made-up folder: the repository it reads and writes is then that folder."""
    (root / "scripts").mkdir(exist_ok=True)
    shutil.copy(Path(__file__).with_name("family_week.py"), root / "scripts")
    return subprocess.run([sys.executable, str(root / "scripts/family_week.py"), *args], capture_output=True, text=True)


def test_week_is_monday_to_sunday():
    assert fw.week_of(dt.date(2026, 11, 8)) == (START, END)
    assert fw.week_of(dt.date(2026, 11, 4)) == (START, END)


def test_counts_and_missing_agents(tmp_path):
    agent(tmp_path, "lead-gen", "Lead Gen", [("2026-11-03T10:00:00", "lead", {"website": "https://a.example"}, "allowed"),
                                             ("2026-11-04T10:00:00", "lead", {"website": ""}, "allowed"),
                                             ("2026-11-04T11:00:00", "lead", {"website": ""}, "rejected: no source"),
                                             ("2026-10-27T10:00:00", "search", {}, "allowed"), ("2026-10-27T10:01:00", "search", {}, "rejected: x")])
    assert fw.leads(tmp_path, FROM, TO) == {"listed": 2, "no_site": 1}
    assert fw.drafts(tmp_path, FROM, TO) is None  # no Outreach Writer here
    assert fw.roles(tmp_path, FROM, TO) is None
    assert fw.refused(tmp_path, FROM, TO) == [{"name": "Lead Gen", "actions": 3, "share": 33, "last": 50}]
    (tmp_path / "validator").mkdir()
    (tmp_path / "validator/config.toml").write_text("[agent]\nnot_a_bot_run_agent = true\n")
    assert fw.members(tmp_path) == [("lead-gen", "Lead Gen")]


def test_a_week_is_counted_from_the_last_count_to_this_one(tmp_path):
    """The job runs on Sunday at 21:00: what comes in later that evening is in the next post, and in no other."""
    agent(tmp_path, "lead-gen", "Lead Gen", [(ts, "lead", {"website": ""}, "allowed") for ts in (
        "2026-10-28T10:00:00", "2026-11-01T20:59:00", "2026-11-01T22:30:00", "2026-11-04T09:00:00", "2026-11-08T21:00:04",
        "2026-11-08T21:00:05", "2026-11-08T23:59:59", "2026-11-12T09:00:00", "2026-11-15T21:30:00")])
    posts: list[dict] = []

    def count(end: dt.date, now: dt.datetime) -> int:
        a, b = fw.count_span(*fw.week_of(end), posts, now)
        n = fw.leads(tmp_path, a, b)["listed"]
        posts[:] = [p for p in posts if p["to"] != end.isoformat()] + [{"to": end.isoformat(), "counted_from": fw._ts(a), "counted_to": fw._ts(b), "n": n}]
        return n

    assert count(dt.date(2026, 11, 1), LAST) == 2  # no post before it: from its Monday
    assert count(END, NOW) == 3  # with the lead of 1 November at 22:30, without the one of this very second
    assert count(dt.date(2026, 11, 15), dt.datetime(2026, 11, 15, 21, 0, 3)) == 3
    assert sum(p["n"] for p in posts) == 8, "all but the one that came in after the last count"
    # counted again later: a week ends where the next one began, and the newest one ends with its Sunday
    assert count(END, dt.datetime(2026, 11, 20, 9, 0)) == 3
    assert count(dt.date(2026, 11, 15), dt.datetime(2026, 11, 20, 9, 0)) == 4
    assert sum(p["n"] for p in posts) == 9


def test_a_week_after_a_post_without_its_times_or_after_none():
    old = {"to": "2026-11-01", "generated_at": "2026-11-01T21:00:04"}
    assert fw.count_span(START, END, [old], NOW) == (LAST, NOW)
    assert fw.count_span(START, END, [{**old, "generated_at": "2026-11-05T09:00:00"}], NOW) == (FROM, NOW), "written later: it held its whole week"
    assert fw.count_span(START, END, [], NOW) == (FROM, NOW)
    assert fw.count_span(START, END, [{"to": "2026-10-25", "generated_at": "2026-10-25T21:00:04"}], NOW) == (FROM, NOW), "the week before has no post"
    after = {"to": "2026-11-15", "generated_at": "2026-11-15T21:00:04"}
    assert fw.count_span(START, END, [after, old], dt.datetime(2026, 11, 20)) == (LAST, TO), "the next one had begun on its Monday"
    early = dt.datetime(2026, 10, 30, 9, 0)
    assert fw.count_span(START, END, [], early) == (early, early), "a week that has not begun holds nothing"


def test_last_week_is_the_same_span_a_week_earlier(tmp_path):
    agent(tmp_path, "scout", "Scout", [(ts, "search", {}, verdict) for ts, verdict in (
        ("2026-10-25T20:00:00", "rejected: x"), ("2026-10-25T22:00:00", "rejected: x"), ("2026-10-28T10:00:00", "allowed"), ("2026-11-01T20:00:00", "allowed"),
        ("2026-11-01T22:00:00", "rejected: x"), ("2026-11-04T10:00:00", "allowed"), ("2026-11-08T22:00:00", "rejected: x"))])
    assert fw.refused(tmp_path, LAST, NOW) == [{"name": "Scout", "actions": 2, "share": 50, "last": 33}]


def test_model_calls_are_counted_on_whole_days(tmp_path):
    """This Sunday's calls are not complete when the job runs: the next post has them, and this one has last Sunday's."""
    days = {"2026-10-31": 1, "2026-11-01": 10, "2026-11-05": 100, "2026-11-07": 1000, "2026-11-08": 10000}
    (tmp_path / "usage-history.json").write_text(json.dumps({"days": {d: {"hosts": {"groq": {"calls": n, "tokens": 2 * n}}} for d, n in days.items()}}))
    assert fw.drain(tmp_path, LAST, NOW) == {"days": ["2026-11-01", "2026-11-05", "2026-11-07"], "calls": 1110, "tokens": 2220, "providers": 1}
    assert fw.drain(tmp_path, FROM, TO)["days"] == ["2026-11-05", "2026-11-07", "2026-11-08"]


def test_a_commit_is_in_one_post_only(tmp_path):
    """git counts the second it is given at both ends of a span; the tables count it at the start alone."""
    def git(*args: str, at: str = "2026-11-01T12:00:00"):
        who = {f"GIT_{w}_{k}": v for w in ("AUTHOR", "COMMITTER") for k, v in (("NAME", "t"), ("EMAIL", "t@example.com"), ("DATE", at))}
        subprocess.run(["git", "-c", "core.hooksPath=/dev/null", *args], cwd=tmp_path, check=True, capture_output=True, env={**os.environ, **who})

    git("init", "-q")
    chain = tmp_path / fw.WEB_BOTS
    chain.parent.mkdir(parents=True)
    for at, names in (("2026-11-01T20:00:00", '"groq"'), ("2026-11-01T22:00:00", '"groq", "zai"')):
        chain.write_text(f"[model]\nprovider_chain = [{names}]\n")
        git("add", fw.WEB_BOTS)
        git("commit", "-q", "-m", "The chain", at=at)
    for at, what in (("2026-11-01T21:00:03", "first"), ("2026-11-01T21:00:04", "second"), ("2026-11-08T21:00:04", "third"), ("2026-11-08T21:00:05", "fourth")):
        git("commit", "-q", "--allow-empty", "-m", f"Fixed the {what}", at=at)
    assert fw.broke_and_fixed(tmp_path, LAST, NOW) == ["Fixed the third", "Fixed the second"]
    assert fw.broke_and_fixed(tmp_path, NOW, dt.datetime(2026, 11, 15, 21, 0, 3)) == ["Fixed the fourth"]
    assert fw.providers(tmp_path, LAST) == {"joined": ["zai"], "left": []}, "it joined after the last count"


def test_the_post_holds_the_evening_after_the_last_one_and_keeps_its_times(tmp_path):
    agent(tmp_path, "lead-gen", "Lead Gen", [(ts, "lead", {"website": ""}, "allowed") for ts in ("2026-11-01T20:00:00", "2026-11-01T22:30:00", "2026-11-04T10:00:00")])
    weeks, md = tmp_path / "common-data/family-weeks.json", tmp_path / "common-data/family-weeks/2026-11-08.md"
    weeks.parent.mkdir()
    old = {"slug": "2026-11-01", "to": "2026-11-01", "title": "The week before", "generated_at": "2026-11-01T21:00:04"}
    weeks.write_text(json.dumps([old]))
    r = run(tmp_path, "--end", "2026-11-08", "--print")
    assert r.returncode == 0 and "We listed 2 new leads." in r.stdout, r.stdout + r.stderr
    assert json.loads(weeks.read_text()) == [old] and [p.name for p in weeks.parent.iterdir()] == [weeks.name], "--print writes nothing"
    r = run(tmp_path, "--end", "2026-11-08")
    assert r.returncode == 0 and "We listed 2 new leads." in md.read_text(), r.stdout + r.stderr
    new, kept = json.loads(weeks.read_text())
    assert kept == old and (new["slug"], new["counted_from"], new["counted_to"]) == ("2026-11-08", "2026-11-01T21:00:04", "2026-11-09T00:00:00")


def test_a_file_of_weeks_that_cannot_be_read_is_left_alone(tmp_path):
    """Taken as empty, it was written again with this week alone in it: every earlier week was gone."""
    weeks = tmp_path / "common-data/family-weeks.json"
    weeks.parent.mkdir()
    good = json.dumps([{"slug": "2026-11-01", "to": "2026-11-01", "title": "The week before", "counted_to": "2026-11-01T21:00:04"}])
    cases = [(text, 0o644) for text in (good[:40], "", '{"weeks": []}', '["2026-11-01"]', '[{"slug": "2026-11-01"}]',
                                        good.replace("T21:00:04", " evening"), good.replace('"2026-11-01T21:00:04"', "21"))]
    cases += [(good, 0)] if os.geteuid() else []  # no permission; root reads it all the same
    for text, mode in cases:
        weeks.write_text(text)
        weeks.chmod(mode)
        for args in ((), ("--print",)):
            r = run(tmp_path, "--end", "2026-11-08", *args)
            assert r.returncode == 1 and "common-data/family-weeks.json could not be read" in r.stdout, (text, r.stdout + r.stderr)
            assert len(r.stdout.splitlines()) == 1 and not r.stderr, "one plain line"
        weeks.chmod(0o644)
        assert weeks.read_text() == text and [p.name for p in weeks.parent.iterdir()] == [weeks.name], "neither the JSON nor the Markdown"
    weeks.write_text(good[:40])
    with pytest.raises(ValueError):  # it broke after the count: the save does not write over it either
        fw.save({"slug": "2026-11-08", "to": "2026-11-08"}, tmp_path)
    assert weeks.read_text() == good[:40]
    weeks.rename(tmp_path / "moved-away.json")  # as the line says: the job then begins a new file
    r = run(tmp_path, "--end", "2026-11-08")
    assert r.returncode == 0, r.stdout + r.stderr
    assert [(p["slug"], p["counted_from"], p["counted_to"]) for p in json.loads(weeks.read_text())] == [("2026-11-08", "2026-11-02T00:00:00", "2026-11-09T00:00:00")]


def test_a_run_after_sunday_writes_the_week_that_is_over(tmp_path):
    assert [fw.last_sunday(dt.date(2026, 11, d)).day for d in (8, 9, 14, 15)] == [8, 8, 8, 15]
    (tmp_path / "scripts").mkdir()
    (tmp_path / "common-data").mkdir()
    script = shutil.copy(Path(__file__).with_name("family_week.py"), tmp_path / "scripts")
    monday = ("import datetime as d, runpy, sys\nclass D(d.date):\n    today = classmethod(lambda c: c(2026, 11, 9))\n"
              f"d.date = D\nsys.argv = ['family_week.py']\nrunpy.run_path({str(script)!r}, run_name='__main__')")
    r = subprocess.run([sys.executable, "-c", monday], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    assert [p["slug"] for p in json.loads((tmp_path / "common-data/family-weeks.json").read_text())] == ["2026-11-08"]


def test_a_missing_source_is_left_out_not_zero(tmp_path):
    post = fw.compose(START, END, {"leads": {"listed": 2, "no_site": 0}, "drafts": None, "roles": None, "refused": [], "drain": {"days": []},
                                   "providers": {"joined": [], "left": []}, "fixes": []}, fw.Masker({}))
    assert [s["heading"] for s in post["sections"]] == ["Leads"]
    assert post["sections"][0]["lines"] == ["We listed 2 new leads. Every one of them has a website of its own."]
    assert post["summary"] == "2 leads, on free tiers only."
    assert post["slug"] == "2026-11-08"


def test_masks_from_the_portal_cache_team_and_config(tmp_path):
    (tmp_path / "common-data/shared-state").mkdir(parents=True)
    (tmp_path / "common-data/configs").mkdir(parents=True)
    (tmp_path / "common-data/shared-state/portal-leads-cache-dashboard.json").write_text(json.dumps({"leads": {"1": {"business": "Maple Street Bakery", "website": "https://www.maplebakery.example/"}}}))
    (tmp_path / "common-data/shared-state/portal-leads-cache.json").write_text(json.dumps({"rows": {"2": {"business": "Corner Florist", "website": "https://cornerflorist.example"}}}))
    (tmp_path / "common-data/team.json").write_text(json.dumps({"members": [{"name": "Jane Roe"}, {"name": "FILL-ME: a person"}]}))
    (tmp_path / "common-data/configs/family-week.toml").write_text('places = ["Springfield"]\npeople = ["Sam Advisor"]\n[mask]\n"Project Falcon" = "an internal project"\n')
    m = fw.Masker(fw.mask_terms(tmp_path))
    out = m("Corner Florist and Maple Street Bakery (maplebakery.example) in Springfield: Jane told Sam Advisor about Project Falcon; jane@x.example, +1 212 555 0100, https://x.example/a")
    for bad in ("Corner Florist", "Maple", "maplebakery", "Springfield", "Jane", "Sam Advisor", "Falcon", "jane@", "555", "https://"):
        assert bad not in out, bad
    assert "FILL-ME" not in json.dumps(fw.mask_terms(tmp_path))


def test_plain_words_from_commit_subjects():
    p = fw.plain('Fix: the bot no longer hangs (#12; "it hangs") in scripts/restart-bot.sh, upstream 2fbf60d')
    assert p.startswith("Fix: the bot no longer hangs") and "#12" not in p and "it hangs" not in p and "scripts/" not in p and "2fbf60d" not in p


def test_save_writes_json_and_markdown(tmp_path):
    (tmp_path / "common-data").mkdir()
    post = fw.compose(START, END, {"leads": {"listed": 4, "no_site": 1}, "drafts": {"emails": 3, "whatsapp": 2}, "roles": fw.Counter({"Founder": 2}),
                                   "refused": [{"name": "Lead Gen", "actions": 10, "share": 20, "last": None}], "drain": {"days": ["2026-11-05"], "calls": 100, "tokens": 2_500_000, "providers": 3},
                                   "providers": {"joined": ["groq"], "left": []}, "fixes": ["Lead Gen no longer opens a page twice"]}, fw.Masker({}))
    md = fw.save(post, tmp_path)
    assert json.loads((tmp_path / "common-data/family-weeks.json").read_text())[0]["slug"] == "2026-11-08"
    text = md.read_text()
    assert text.startswith("# This week in the family: 2 November to 8 November 2026")
    assert "- Lead Gen: 20% of 10 actions refused (not running last week)." in text
    assert "2.5 million tokens" in text and "Joined our chain: groq." in text
