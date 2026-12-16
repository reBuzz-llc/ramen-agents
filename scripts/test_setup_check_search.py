"""setup-check.py step 6 (search): the starter's own SearXNG counts as done, another program on its port is missing, and
nothing answering is only a warning, because the members that search the web also list the keyless engine FreeSerp.
Nothing here reads or writes the real home, the real keys or the network: every input of checks() is a temporary folder
or a fake, and the services are faked."""
from __future__ import annotations

import importlib.util
import os
import stat
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("setup_check_search", HERE / "setup-check.py")
sc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sc)

WARNING = ("the local search (SearXNG) does not answer on 127.0.0.1:8888; searches use FreeSerp until it does. "
           "To start it: sh scripts/setup.sh")


def _all_set_but_search(tmp_path, monkeypatch, search: str, dashboard: str = "ours") -> None:
    """A temporary Mac on which every check of checks() passes, with the given state for the search (and the dashboard)."""
    home, root, engine = tmp_path / "home", tmp_path / "root", tmp_path / "engine"
    keys = root / "common-data" / "keys"
    (engine / ".venv" / "bin").mkdir(parents=True)
    (engine / ".venv" / "bin" / "bot").write_text("")
    (home / "Library" / "Caches" / "ms-playwright" / "chromium-1").mkdir(parents=True)
    (home / ".config").mkdir(parents=True)
    (home / ".config" / "explorer").symlink_to(root)
    (home / "Library" / "LaunchAgents").mkdir(parents=True)
    (home / "Library" / "LaunchAgents" / "com.ramen-agents.test.plist").write_text("")
    (root / "webapp" / ".next").mkdir(parents=True)
    (root / "webapp" / ".next" / "BUILD_ID").write_text("x")
    keys.mkdir(parents=True)
    for name in ("zai", "portal-engine", "portal-validator", "portal-dashboard"):
        (keys / f"{name}.key").write_text("not-a-real-key\n")
        os.chmod(keys / f"{name}.key", stat.S_IRUSR | stat.S_IWUSR)
    monkeypatch.setattr(sc, "HOME", home)
    monkeypatch.setattr(sc, "ROOT", root)
    monkeypatch.setattr(sc, "ENGINE", engine)
    monkeypatch.setattr(sc, "KEYS", keys)
    monkeypatch.setattr(sc, "MODEL_KEYS", [("zai", "Z.ai", "https://example.invalid/zai")])
    monkeypatch.setattr(sc, "OPTIONAL_KEYS", [])
    monkeypatch.setattr(sc, "family_missing", lambda: [])
    monkeypatch.setattr(sc, "service_state", lambda name: {"search": search, "dashboard": dashboard}[name])


def test_the_starters_own_search_passes_and_counts(tmp_path, monkeypatch):
    _all_set_but_search(tmp_path, monkeypatch, "ours")
    missing, optional, done = sc.checks()
    assert missing == [] and optional == []
    assert done > 0


def test_a_search_that_does_not_answer_is_a_warning_not_a_missing_item(tmp_path, monkeypatch):
    _all_set_but_search(tmp_path, monkeypatch, "ours")
    _, _, done_when_ours = sc.checks()
    monkeypatch.setattr(sc, "service_state", lambda name: {"search": "none", "dashboard": "ours"}[name])
    missing, optional, done = sc.checks()
    assert missing == []
    assert optional == [WARNING]
    assert done == done_when_ours - 1          # the warning is not a passed check


def test_another_program_on_the_search_port_is_still_missing(tmp_path, monkeypatch):
    _all_set_but_search(tmp_path, monkeypatch, "ours")
    _, _, done_when_ours = sc.checks()
    monkeypatch.setattr(sc, "service_state", lambda name: {"search": "other", "dashboard": "ours"}[name])
    missing, optional, done = sc.checks()
    assert missing == [sc.not_ours_line("search")]
    assert missing[0].startswith("something else answers on 127.0.0.1:8888 (not the local search (SearXNG)): stop that program")
    assert optional == []
    assert done == done_when_ours - 1


def test_the_search_warning_does_not_hide_the_dashboard_being_missing(tmp_path, monkeypatch):
    _all_set_but_search(tmp_path, monkeypatch, "none", dashboard="none")
    missing, optional, _ = sc.checks()
    assert len(missing) == 1 and "the dashboard does not answer" in missing[0]
    assert optional == [WARNING]


def test_a_run_with_only_the_search_warning_says_nothing_is_missing_and_exits_0(monkeypatch, capsys):
    monkeypatch.setattr(sc, "checks", lambda: ([], [WARNING], 5))
    assert sc.main([]) == 0
    out = capsys.readouterr().out
    assert "Nothing is missing." in out
    assert "Still missing" not in out
    assert WARNING in out
    assert "5 checks passed." in out


def test_a_missing_item_exits_1(monkeypatch, capsys):
    monkeypatch.setattr(sc, "checks", lambda: (["something"], [WARNING], 5))
    assert sc.main([]) == 1
    out = capsys.readouterr().out
    assert "Still missing (1):" in out and "Nothing is missing." not in out


def test_the_whole_run_with_only_the_search_down_exits_0(tmp_path, monkeypatch, capsys):
    _all_set_but_search(tmp_path, monkeypatch, "none")
    assert sc.main([]) == 0
    out = capsys.readouterr().out
    assert "Nothing is missing." in out and WARNING in out


@pytest.mark.parametrize("state, own, ports", [("ours", 0, 0), ("other", 1, 1), ("none", 1, 0)])
def test_own_search_and_ports_behave_as_before(monkeypatch, capsys, state, own, ports):
    monkeypatch.setattr(sc, "PORTS", {"search": sc.PORTS["search"]})
    monkeypatch.setattr(sc, "service_state", lambda name: state)
    assert sc.main(["--own", "search"]) == own
    capsys.readouterr()
    assert sc.main(["--ports"]) == ports
    assert (sc.not_ours_line("search") in capsys.readouterr().out) == (state == "other")
