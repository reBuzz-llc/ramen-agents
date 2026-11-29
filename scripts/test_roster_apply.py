"""roster_apply.py: an approved rename reaches the member's config, its peers' entries and the roster when there is one,
the old name kept; create and retire are recorded as not applied, with nothing changed; only an approved roster record runs."""
from __future__ import annotations

import json
import sys
import tomllib
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import roster_apply  # noqa: E402

ROSTER = '''[[member]]
name = "The CEO"
slug = "the-ceo"

[[member]]
name = "Lead Gen"
slug = "lead-gen"
short = "Leads"
role = "leads"
'''


def _fleet(root: Path, status: str = "approved", action: str = "rename", roster: bool = True) -> Path:
    (root / "common-data" / "shared-state").mkdir(parents=True)
    if roster:
        (root / "common-data" / "family-roster.toml").write_text(ROSTER)
    (root / "lead-gen").mkdir()
    (root / "lead-gen" / "config.toml").write_text('[agent]\nname = "Lead Gen"\nmode = "web"\n\n[policy]\nname = "x"\n')
    (root / "the-ceo").mkdir()
    (root / "the-ceo" / "config.toml").write_text(
        '[agent]\nname = "The CEO"\n\n[[messaging.peers]]\nname = "Lead Gen"\nfolder = "~/bots/lead-gen"\n\n'
        '[[messaging.peers]]\nname = "Scout"\nfolder = "~/bots/scout"\n')
    rec = {"id": "p-1", "bot": "lead-gen", "change": {"kind": "roster", "action": action, "new_name": "Lead Finder"}, "status": status}
    path = root / "common-data" / "shared-state" / "ceo-proposals.json"
    path.write_text(json.dumps({"version": 1, "proposals": [rec]}))
    return path


def test_an_approved_rename_reaches_the_config_the_peers_and_the_roster(tmp_path):
    _fleet(tmp_path)
    rec = roster_apply.apply("p-1", bots=tmp_path)
    assert rec["status"] == "applied" and rec["apply_result"].startswith("renamed 'Lead Gen' to 'Lead Finder' in the roster, its config and 1 peer entry")
    lg = next(m for m in tomllib.loads((tmp_path / "common-data" / "family-roster.toml").read_text())["member"] if m["slug"] == "lead-gen")
    assert lg["name"] == "Lead Finder" and lg["aliases"] == ["Lead Gen"] and lg["role"] == "leads" and "short" not in lg
    cfg = tomllib.loads((tmp_path / "lead-gen" / "config.toml").read_text())
    assert cfg["agent"]["name"] == "Lead Finder" and cfg["policy"]["name"] == "x"
    peers = tomllib.loads((tmp_path / "the-ceo" / "config.toml").read_text())["messaging"]["peers"]
    assert peers[0] == {"name": "Lead Finder", "aliases": ["Lead Gen"], "folder": "~/bots/lead-gen"} and peers[1]["name"] == "Scout"
    assert not list(tmp_path.rglob("*.lock")) and not list(tmp_path.rglob("*.tmp*"))


def test_with_no_roster_file_the_rename_still_reaches_the_config_and_the_peers(tmp_path):
    _fleet(tmp_path, roster=False)
    rec = roster_apply.apply("p-1", bots=tmp_path)
    assert rec["status"] == "applied" and rec["apply_result"].startswith("renamed 'Lead Gen' to 'Lead Finder' in its config and 1 peer entry")
    assert not (tmp_path / "common-data" / "family-roster.toml").exists()
    assert tomllib.loads((tmp_path / "lead-gen" / "config.toml").read_text())["agent"]["name"] == "Lead Finder"


@pytest.mark.parametrize("action", ["create", "retire"])
def test_create_and_retire_are_recorded_as_not_applied_and_nothing_changes(tmp_path, action):
    path = _fleet(tmp_path, action=action)
    before = {p: p.read_text() for p in tmp_path.rglob("*.toml")}
    rec = roster_apply.apply("p-1", bots=tmp_path)
    assert rec["status"] == "failed" and f"{action} is not applied automatically yet; nothing changed" in rec["apply_result"]
    assert {p: p.read_text() for p in tmp_path.rglob("*.toml")} == before
    assert json.loads(path.read_text())["proposals"][0]["status"] == "failed"


def test_only_an_approved_roster_record_runs(tmp_path):
    _fleet(tmp_path, status="open")
    with pytest.raises(SystemExit):
        roster_apply.apply("p-1", bots=tmp_path)
    _fleet(tmp_path / "b", action="start")
    with pytest.raises(SystemExit, match="dashboard"):
        roster_apply.apply("p-1", bots=tmp_path / "b")


def test_a_name_with_a_quote_is_refused(tmp_path):
    path = _fleet(tmp_path)
    data = json.loads(path.read_text())
    data["proposals"][0]["change"]["new_name"] = 'Lead "X"'
    path.write_text(json.dumps(data))
    rec = roster_apply.apply("p-1", bots=tmp_path)
    assert rec["status"] == "failed" and "quote" in rec["apply_result"]
    assert tomllib.loads((tmp_path / "lead-gen" / "config.toml").read_text())["agent"]["name"] == "Lead Gen"


def test_the_command_line_prints_the_id_the_status_and_the_result(tmp_path, monkeypatch):
    import subprocess
    _fleet(tmp_path)
    r = subprocess.run([sys.executable, str(Path(roster_apply.__file__)), "p-1"], capture_output=True, text=True,
                       env={"BOTS_DIR": str(tmp_path), "PATH": "/usr/bin:/bin"}, timeout=30)
    assert r.returncode == 0 and r.stdout.startswith("p-1: applied: renamed 'Lead Gen' to 'Lead Finder'")
