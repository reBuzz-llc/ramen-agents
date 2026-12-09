"""setup-check.py counts a service as answering only when the answer is the starter's own; another program on the
same port is named, and nothing answering is not a conflict."""
from __future__ import annotations

import importlib.util
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("setup_check", HERE / "setup-check.py")
sc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sc)


def _serve(reply):
    """A fake service on a random free port; reply(path) returns (status, body bytes)."""
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            status, body = reply(self.path)
            self.send_response(status)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    srv = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def _free_port() -> int:
    srv = HTTPServer(("127.0.0.1", 0), BaseHTTPRequestHandler)
    port = srv.server_port
    srv.server_close()
    return port


def test_ours_answers_as_ours():
    srv = _serve(lambda p: (200, json.dumps({"answers": {}, "missing": []}).encode()))
    try:
        url = f"http://127.0.0.1:{srv.server_port}/api/family"
        assert sc.answers_as(url, ("answers", "missing"))
        assert sc.answer_state(url, ("answers", "missing")) == "ours"
    finally:
        srv.shutdown()


def test_another_program_is_not_ours():
    for status, body in ((200, b"<html>hello</html>"), (200, b'{"other": 1}'), (404, b"nope"), (500, b"{}")):
        srv = _serve(lambda p, s=status, b=body: (s, b))
        try:
            url = f"http://127.0.0.1:{srv.server_port}/api/family"
            assert not sc.answers_as(url, ("answers", "missing"))
            assert sc.answer_state(url, ("answers", "missing")) == "other"
        finally:
            srv.shutdown()


def test_nothing_answering_is_none():
    assert sc.answer_state(f"http://127.0.0.1:{_free_port()}/x") == "none"


def _table(port: int) -> dict:
    return {"dashboard": {"port": port, "path": "/api/family", "marker": ("answers", "missing"), "label": "the ramen-agents dashboard"}}


def test_port_conflicts_name_the_other_program(monkeypatch):
    srv = _serve(lambda p: (200, b"<html>not the dashboard</html>"))
    try:
        monkeypatch.setattr(sc, "PORTS", _table(srv.server_port))
        lines = sc.port_conflicts()
        assert len(lines) == 1
        assert f"something else answers on 127.0.0.1:{srv.server_port} (not the ramen-agents dashboard): stop that program" in lines[0]
        assert sc.main(["--ports"]) == 1
        assert sc.main(["--ours", "dashboard"]) == 1
    finally:
        srv.shutdown()


def test_port_conflicts_ignore_ours_and_nothing(monkeypatch):
    srv = _serve(lambda p: (200, b'{"answers": {}, "missing": []}'))
    try:
        monkeypatch.setattr(sc, "PORTS", _table(srv.server_port))
        assert sc.port_conflicts() == []
        assert sc.main(["--ports"]) == 0
        assert sc.main(["--ours", "dashboard"]) == 0
    finally:
        srv.shutdown()
    monkeypatch.setattr(sc, "PORTS", _table(_free_port()))
    assert sc.port_conflicts() == []
    assert sc.main(["--ours", "dashboard"]) == 1


def test_check_says_something_else_answers(monkeypatch):
    srv = _serve(lambda p: (200, b"<html></html>"))
    try:
        search = {"port": _free_port(), "path": "/config", "marker": ("instance_name",), "label": "the local search (SearXNG)"}
        monkeypatch.setattr(sc, "PORTS", {**_table(srv.server_port), "search": search})
        missing, _, _ = sc.checks()
        assert any("something else answers on 127.0.0.1:" in m and "not the ramen-agents dashboard" in m for m in missing)
    finally:
        srv.shutdown()


def test_a_service_with_its_keys_is_ours_even_when_it_answers_with_an_error():
    """Peek answers 503 with the same keys while its database is down: still Peek, not another program."""
    srv = _serve(lambda p: (503, b'{"ok": false, "db": "down"}'))
    try:
        url = f"http://127.0.0.1:{srv.server_port}/api/health"
        assert sc.answer_state(url, sc.PORTS["peek"]["marker"]) == "ours"
        assert sc.answer_state(url, ("answers", "missing")) == "other"
    finally:
        srv.shutdown()
