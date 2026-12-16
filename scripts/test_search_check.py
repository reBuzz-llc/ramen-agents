"""search_check.py tests only the local SearXNG, says so in its alerts (the bots search with FreeSerp meanwhile), and
sends no other traffic. Every test redirects the state file to a temporary folder, replaces the probe with a canned
answer and the notification with a recorder: nothing here touches the network, the notification centre or the home folder."""
from __future__ import annotations

import datetime as dt
import importlib.util
import json
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("search_check", HERE / "search_check.py")
sc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sc)

DOWN_ERROR = "search service not answering (ConnectError)"
STATE_KEYS = {"checked_at", "ok", "results", "query", "attempts", "answered", "refused", "thin", "error",
              "down_since", "last_alert", "last_ok"}
TZ = dt.timezone.utc
OLD_WORDS = "dev" + " agent"    # the old alert sent the reader to someone else; written in two parts so this file stays clear of it


def _down(query: str = "q") -> dict:
    return {"query": query, "results": 0, "answered": {}, "refused": {}, "error": DOWN_ERROR}


def _up(query: str = "q") -> dict:
    return {"query": query, "results": 3, "answered": {"google": 2, "brave": 1}, "refused": {}, "error": ""}


class Rig:
    """One place to set the clock and the canned probe answer, and to read what was probed and notified."""

    def __init__(self, monkeypatch, tmp_path):
        self.monkeypatch = monkeypatch
        self.state = tmp_path / "shared-state" / "search-health.json"
        self.clock = dt.datetime(2030, 1, 5, 9, 30, tzinfo=TZ)
        self.answer = _down()
        self.probed: list[str] = []
        self.sent: list[tuple[str, str]] = []
        monkeypatch.setattr(sc, "now", lambda: self.clock)
        monkeypatch.setattr(sc, "probe", self._probe)
        monkeypatch.setattr(sc, "notify", lambda title, body: self.sent.append((title, body)))

    def _probe(self, client, base_url, query):
        self.probed.append(base_url)
        return dict(self.answer, query=query)

    def run(self, *extra: str) -> int:
        argv = ["search_check.py", "--state", str(self.state), "--retry-seconds", "0", *extra]
        self.monkeypatch.setattr("sys.argv", argv)
        return sc.main()

    def saved(self) -> dict:
        return json.loads(self.state.read_text(encoding="utf-8"))


@pytest.fixture()
def rig(monkeypatch, tmp_path):
    return Rig(monkeypatch, tmp_path)


def test_down_alert_names_the_local_search_and_the_fix(rig, capsys):
    assert rig.run() == 0
    expected = ("The local web search (SearXNG) returns nothing (search service not answering (ConnectError)). "
                "The bots search with FreeSerp meanwhile. To fix it: sh scripts/setup.sh")
    assert rig.sent == [("Bots: local web search is down", expected)]
    printed = capsys.readouterr().out
    assert f"alert={expected!r}" in printed
    assert " DOWN " in printed
    assert OLD_WORDS not in (printed + expected).lower()


def test_down_alert_gives_the_refusing_sources_as_the_reason(rig):
    rig.answer = {"query": "q", "results": 0, "answered": {}, "error": "",
                  "refused": {"google": "CAPTCHA", "brave": "too many requests"}}
    rig.run()
    (title, body), = rig.sent
    assert title == "Bots: local web search is down"
    assert body.startswith("The local web search (SearXNG) returns nothing (every source refused: brave (too many requests), google (CAPTCHA)). ")
    assert body.endswith("The bots search with FreeSerp meanwhile. To fix it: sh scripts/setup.sh")


def test_second_down_run_within_twelve_hours_gives_no_alert(rig, capsys):
    rig.run()
    first = rig.saved()
    rig.sent.clear()
    capsys.readouterr()
    rig.clock += dt.timedelta(hours=3)
    rig.run()
    assert rig.sent == []
    assert "alert=" not in capsys.readouterr().out
    second = rig.saved()
    assert second["down_since"] == first["down_since"]
    assert second["last_alert"] == first["last_alert"]
    assert second["ok"] is False


def test_down_run_after_twelve_hours_reminds_with_the_same_text(rig):
    rig.run()
    rig.sent.clear()
    rig.clock += dt.timedelta(hours=12)
    rig.run()
    (title, body), = rig.sent
    assert title == "Bots: local web search is down"
    assert body.startswith("The local web search (SearXNG) returns nothing (")
    assert "The bots search with FreeSerp meanwhile." in body
    assert rig.saved()["last_alert"] == rig.clock.isoformat()


def test_back_alert_says_the_local_search_with_count_and_since(rig, capsys):
    rig.run()
    down_at = rig.clock
    rig.sent.clear()
    capsys.readouterr()
    rig.clock += dt.timedelta(hours=5)
    rig.answer = _up()
    rig.run()
    expected = (f"The local web search (SearXNG) is back: 2 sources answering "
                f"(it was down since {down_at.isoformat()[11:16]} on {down_at.isoformat()[:10]}).")
    assert expected == "The local web search (SearXNG) is back: 2 sources answering (it was down since 09:30 on 2030-01-05)."
    assert rig.sent == [("Bots: local web search is back", expected)]
    assert f"alert={expected!r}" in capsys.readouterr().out


def test_state_file_keys_and_ok_down_since_behave_as_before(rig):
    rig.run()
    down = rig.saved()
    assert set(down) == STATE_KEYS
    assert down["ok"] is False and down["results"] == 0 and down["attempts"] == 2
    assert down["error"] == DOWN_ERROR and down["thin"] is False
    assert down["answered"] == {} and down["refused"] == {}
    assert down["down_since"] == rig.clock.isoformat() and down["last_alert"] == rig.clock.isoformat()
    assert down["last_ok"] == ""

    back_at = rig.clock + dt.timedelta(hours=1)
    rig.clock = back_at
    rig.answer = _up()
    rig.run()
    up = rig.saved()
    assert set(up) == STATE_KEYS
    assert up["ok"] is True and up["results"] == 3 and up["attempts"] == 1
    assert up["answered"] == {"google": 2, "brave": 1} and up["error"] == ""
    assert up["down_since"] == "" and up["last_alert"] == ""
    assert up["last_ok"] == back_at.isoformat() and up["thin"] is False


def test_healthy_run_with_no_earlier_state_gives_no_alert(rig, capsys):
    rig.answer = _up()
    rig.run()
    assert rig.sent == []
    assert "alert=" not in capsys.readouterr().out
    assert rig.saved()["ok"] is True


def test_no_notify_flag_still_prints_the_alert_but_sends_nothing(rig, capsys):
    rig.run("--no-notify")
    assert rig.sent == []
    assert "The local web search (SearXNG) returns nothing" in capsys.readouterr().out


def test_probe_only_ever_gets_the_searxng_address(rig):
    rig.run()                       # down: the first probe and its retry
    rig.answer = _up()
    rig.clock += dt.timedelta(hours=3)
    rig.run()                       # back: one probe
    assert rig.probed == [sc.SEARXNG] * 3
    assert sc.SEARXNG == "http://127.0.0.1:8888"
    assert not any("freeserp" in url.lower() for url in rig.probed)


def test_test_notify_posts_the_local_search_body_and_probes_nothing(rig):
    assert rig.run("--test-notify") == 0
    assert rig.sent == [("Search check (test)",
                         "This is what an alert looks like when the local web search (SearXNG) returns nothing.")]
    assert rig.probed == []
    assert not rig.state.exists()


def test_script_text_no_longer_says_dev_agent_or_the_old_wording():
    text = (HERE / "search_check.py").read_text(encoding="utf-8").lower()
    assert OLD_WORDS not in text
    assert "tell the dev" not in text
    assert "the bots' web search returns nothing" not in text
    assert "bots: web search is" not in text


def test_docstring_says_searxng_only_freeserp_meanwhile_and_nobody_told():
    doc = " ".join((sc.__doc__ or "").split())
    assert "tests the local SearXNG only" in doc
    assert "does not probe FreeSerp" in doc
    assert "the bots search with FreeSerp meanwhile" in doc
    assert "without this check nobody is told that the local search is down" in doc
