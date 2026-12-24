import argparse
import json
import socket
import threading
import urllib.error
import urllib.request

import pytest

from explorer.dashboard import DashboardApp, make_server, own_name
from explorer.model import FakeModel

from conftest import make_controller


@pytest.fixture
def dashboard(cfg):
    """A dashboard on a free port over a workspace that already has a few cycles of data."""
    make_controller(cfg).run(max_cycles=4)
    # The test controller logs to a bare logger; give the dashboard a log file to read like the real run has.
    cfg.log_path.write_text(
        '{"ts": "2026-09-12T10:00:00", "level": "INFO", "msg": "start", "kind": "start"}\n'
        '{"ts": "2026-09-12T10:00:30", "level": "INFO", "msg": "rejected", "kind": "rejected", "action": "open", "reason": "denylist"}\n'
        "not json at all\n",
        encoding="utf-8",
    )
    app = DashboardApp(cfg, FakeModel())
    server = make_server(app, "127.0.0.1", 0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_address[1]}"
    yield app, base
    server.shutdown()
    server.server_close()


def get(base: str, path: str):
    with urllib.request.urlopen(base + path, timeout=5) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8")) if "json" in resp.headers.get("Content-Type", "") else resp.read()


def post(base: str, path: str, body: dict, token: str | None = None, origin: str | None = None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["X-Token"] = token
    if origin:
        headers["Origin"] = origin
    req = urllib.request.Request(base + path, data=json.dumps(body).encode("utf-8"), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8") or "{}")


def test_page_and_read_endpoints(dashboard):
    app, base = dashboard
    status, html = get(base, "/")
    assert status == 200
    assert app.token.encode() in html and b"__TOKEN__" not in html
    status, state = get(base, "/api/state")
    assert status == 200
    assert state["running"] is False
    assert state["counts"]["actions"] == 4
    assert state["heartbeat"]["cycle"] == 4
    _, events = get(base, "/api/events?n=10")
    assert events and all("ts" in e for e in events)
    _, notes = get(base, "/api/notes")
    assert notes and {"id", "title", "body"} <= set(notes[0])
    _, questions = get(base, "/api/questions")
    assert set(questions) == {"open", "answered"}
    _, journal = get(base, "/api/journal")
    assert "Started" in journal["text"]
    status, _ = get(base, "/api/interests")
    assert status == 200


def test_reads_need_the_token_too_when_not_bound_to_loopback(dashboard):
    app, base = dashboard
    app.reads_need_token = True  # what make_server sets for any host but loopback
    with pytest.raises(urllib.error.HTTPError) as err:
        get(base, "/api/notes")
    assert err.value.code == 401
    status, page = get(base, "/")  # the page itself still loads, without the token: it asks for it
    assert status == 200 and app.token.encode() not in page and b'let token = "" ||' in page and b"__TOKEN__" not in page
    req = urllib.request.Request(base + "/api/notes", headers={"X-Token": app.token})
    with urllib.request.urlopen(req, timeout=5) as resp:
        assert resp.status == 200 and json.loads(resp.read())
    app.reads_need_token = False
    assert get(base, "/api/notes")[0] == 200


def test_writes_need_the_token_and_a_matching_origin(dashboard, cfg):
    app, base = dashboard
    status, body = post(base, "/api/control", {"op": "pause"})
    assert status == 403 and body["error"] == "forbidden"
    assert not cfg.pause_file.exists()
    status, _ = post(base, "/api/control", {"op": "pause"}, token=app.token, origin="http://evil.example")
    assert status == 403
    status, body = post(base, "/api/control", {"op": "pause"}, token=app.token, origin=base)
    assert status == 200 and cfg.pause_file.exists()
    status, _ = post(base, "/api/control", {"op": "resume"}, token=app.token)
    assert status == 200 and not cfg.pause_file.exists()
    status, body = post(base, "/api/control", {"op": "format-disk"}, token=app.token)
    assert status == 400 and "unknown op" in body["error"]


READS = ("/", "/api/state", "/api/events?n=5", "/api/notes", "/api/questions", "/api/interests", "/api/journal", "/api/chat",
         "/screenshot.png", "/nothing")


def ask(base: str, path: str, *headers: str, body: str | None = None, method: str = "GET") -> tuple[int, str]:
    """One request with exactly these header lines."""
    port = int(base.rsplit(":", 1)[1])
    lines = [f"{method} {path} HTTP/1.1", *headers, "Connection: close"] + ([f"Content-Length: {len(body)}"] if body else [])
    with socket.create_connection(("127.0.0.1", port), timeout=5) as sock:
        sock.sendall(("\r\n".join([*lines, "", ""]) + (body or "")).encode())
        head, _, rest = sock.makefile("rb").read().decode("utf-8", "replace").partition("\r\n\r\n")
    return int(head.split()[1]), head + "\n" + rest


def test_every_request_must_carry_this_servers_own_name(dashboard, cfg):
    app, base = dashboard
    port = base.rsplit(":", 1)[1]
    app.cfg.screenshot_dir.mkdir(parents=True, exist_ok=True)
    (app.cfg.screenshot_dir / "current.png").write_bytes(b"png")
    own, other = f"Host: 127.0.0.1:{port}", f"Host: other.example:{port}"
    for path in READS:
        assert ask(base, path, own)[0] == (404 if path == "/nothing" else 200), path
        status, text = ask(base, path, other)
        assert status == 403 and text.endswith('{"error": "forbidden"}') and app.token not in text, path
    token, origin = f"X-Token: {app.token}", f"Origin: http://other.example:{port}"
    for path, body in (("/api/control", '{"op": "pause"}'), ("/api/control", '{"op": "stop"}'), ("/api/chat", '{"text": "hello"}')):
        assert ask(base, path, other, token, origin, body=body, method="POST")[0] == 403
        assert ask(base, path, other, token, body=body, method="POST")[0] == 403
    assert ask(base, "/api/control", own, "X-Token: caf\u00e9", body='{"op": "pause"}', method="POST")[0] == 403  # an answer, not a crash
    assert not cfg.pause_file.exists() and not cfg.stop_file.exists() and get(base, "/api/chat")[1] == []
    assert ask(base, "/", other, method="OPTIONS")[0] == 403  # whatever the method
    assert ask(base, "/api/control", own, token, f"Origin: {base}", body='{"op": "pause"}', method="POST")[0] == 200
    assert cfg.pause_file.exists()


def test_one_host_header_and_every_passed_on_name_counts(dashboard):
    app, base = dashboard
    port = base.rsplit(":", 1)[1]
    own = f"Host: 127.0.0.1:{port}"
    for good in ([own], [f"Host: localhost:{port}"], [f"Host: LOCALHOST:{port}"], [f"Host: [::1]:{port}"], [f"Host: 192.168.1.20:{port}"],
                 [own, f"X-Forwarded-Host: localhost:{port}"]):
        assert ask(base, "/api/state", *good)[0] == 200, good
    for bad in ([], ["Host:"], [own, own], [own, f"Host: other.example:{port}"], ["Host: 127.0.0.1"], [f"Host: 127.0.0.1:{int(port) + 1}"],
                [f"Host: 127.0.0.1.other.example:{port}"], [f"Host: localhost.other.example:{port}"], [f"Host: office.example:{port}"],
                [own, f"X-Forwarded-Host: other.example:{port}"], [own, f"X-Forwarded-Host: localhost:{port}, other.example:{port}"],
                [own, "X-Forwarded-Host:"]):
        assert ask(base, "/api/state", *bad)[0] == 403, bad
    app.bound_to = "office.example"  # [dashboard] host, or --host
    assert ask(base, "/api/state", f"Host: Office.example:{port}")[0] == 200
    assert ask(base, "/api/state", f"Host: other.example:{port}")[0] == 403


def test_own_name():
    assert own_name("127.0.0.1", 80) and own_name("localhost:8787", 8787) and own_name(" [::1]:8787 ", 8787)
    for bad in ("", ":8787", "8787", "localhost:8787x", "localhost:", "127.0.0.1:87870", "a b:8787", "::1:8787", "[localhost]:8787"):
        assert not own_name(bad, 8787), bad


def test_our_own_dashboard_still_reaches_a_member(dashboard):
    """The web dashboard asks http://127.0.0.1:<port> for /api/state and /api/events with Node's fetch, which sends these."""
    _, base = dashboard
    sent = (f"Host: {base.removeprefix('http://')}", "accept: */*", "accept-language: *", "sec-fetch-mode: cors", "user-agent: node",
            "accept-encoding: gzip, deflate")
    assert ask(base, "/api/state", *sent)[0] == 200 and ask(base, "/api/events?n=200", *sent)[0] == 200


def test_no_other_page_can_show_this_one_in_a_frame(dashboard):
    _, base = dashboard
    assert "X-Frame-Options: DENY" in ask(base, "/", f"Host: {base.removeprefix('http://')}")[1]


def test_bound_to_a_network_the_page_asks_for_the_token_and_the_command_says_where_it_is(cfg, monkeypatch, capsys):
    from explorer import dashboard as d
    from explorer.cli import cmd_dashboard

    seen = {}

    class Server:  # listens nowhere: a test must not open a port to the network
        def __init__(self, address, handler):
            self.server_address, self.app = address, handler.app

        def serve_forever(self):
            seen.update(page=self.app.page(), token=self.app.token, file=cfg.dashboard_token_file.read_text(), bound=self.app.bound_to)
            raise KeyboardInterrupt

        def server_close(self):
            pass

    monkeypatch.setattr(d, "DashboardServer", Server)
    assert cmd_dashboard(cfg, argparse.Namespace(host="0.0.0.0", port=8787, open=False)) == 0
    out = capsys.readouterr().out
    assert seen["token"] == seen["file"] and seen["token"] not in seen["page"] and seen["token"] not in out
    assert f"the page asks for the token in {cfg.dashboard_token_file}" in out and seen["bound"] == "0.0.0.0"
    assert cmd_dashboard(cfg, argparse.Namespace(host=None, port=8787, open=False)) == 0
    out = capsys.readouterr().out
    assert seen["token"] in seen["page"] and "token" not in out and seen["bound"] == cfg.dashboard.host


def test_chat_replies_and_the_running_agent_sees_owner_messages(dashboard, cfg):
    app, base = dashboard
    status, body = post(base, "/api/chat", {"text": "What have you been reading?"}, token=app.token)
    assert status == 200 and body["kind"] == "model" and "Fake journal entry" in body["reply"]
    _, history = get(base, "/api/chat")
    assert [m["role"] for m in history] == ["owner", "bot"]

    # The plain message is left unseen for the agent; it appears once in the observation, then is marked seen.
    controller = make_controller(cfg)
    assert [r["text"] for r in controller.memory.unseen_owner_messages()] == ["What have you been reading?"]
    ep = controller._ensure_episode()
    obs = controller._observe(ep)
    assert "Owner says: What have you been reading?" in obs.render()
    controller.run(max_cycles=1)
    assert controller.memory.unseen_owner_messages() == []
    assert "Owner says" not in controller._observe(controller._ensure_episode()).render()


def test_chat_never_wakes_the_local_model_while_a_game_runs(cfg):
    from explorer.config import QuietConfig
    from explorer.common.fallback import FallbackModel
    from explorer.presence import QuietDetector

    class Local:
        calls = 0

        def complete(self, system, prompt):
            Local.calls += 1
            return "local reply"

    class Remote:
        label = "api.groq.com/x"
        unavailable_until = 0.0
        calls_per_day = 0

        def __init__(self, text):
            self.text = text

        def complete(self, system, prompt):
            return self.text

    gaming = QuietDetector(QuietConfig(apps=["Steam"]), idle_fn=lambda: 0.0, front_fn=lambda: "Steam", procs_fn=lambda n: [])
    typing = QuietDetector(QuietConfig(apps=["Steam"]), idle_fn=lambda: 0.0, front_fn=lambda: "Safari", procs_fn=lambda n: [])

    app = DashboardApp(cfg, FallbackModel([Remote("groq reply")], Local()), quiet=gaming)
    assert app.chat_message("hi")["reply"] == "groq reply" and Local.calls == 0

    app = DashboardApp(cfg, FallbackModel([Remote("")], Local()), quiet=gaming)
    reply = app.chat_message("hi")["reply"]
    assert "Steam is in front" in reply and "not using the local model" in reply and Local.calls == 0

    app = DashboardApp(cfg, Local(), quiet=gaming)  # local only: nothing is called at all
    assert "Steam is in front" in app.chat_message("hi")["reply"] and Local.calls == 0

    # Typing in the chat is owner activity, not a game: the local model answers as usual.
    app = DashboardApp(cfg, Local(), quiet=typing)
    assert app.chat_message("hi")["reply"] == "local reply" and Local.calls == 1


def test_slash_commands_are_handled_by_code_not_the_model(dashboard, cfg):
    app, base = dashboard
    status, body = post(base, "/api/chat", {"text": "/ask Why do tides have two highs a day?"}, token=app.token)
    assert status == 200 and body["kind"] == "command" and body["reply"].startswith("Added question #")
    assert any("two highs" in r["question"] for r in app.memory.open_questions(10))
    assert app.memory.unseen_owner_messages() == []  # commands never reach the agent as "Owner says"
    _, body = post(base, "/api/chat", {"text": "/interest moss 0.5"}, token=app.token)
    assert "moss" in body["reply"]
    _, body = post(base, "/api/chat", {"text": "/pause"}, token=app.token)
    assert cfg.pause_file.exists()
    _, body = post(base, "/api/chat", {"text": "/resume"}, token=app.token)
    assert not cfg.pause_file.exists()
    _, body = post(base, "/api/chat", {"text": "/dance"}, token=app.token)
    assert body["reply"].startswith("Unknown command")
    status, body = post(base, "/api/chat", {"text": "   "}, token=app.token)
    assert status == 400


def test_a_chat_reply_is_held_to_the_record_not_to_its_own_past_replies(cfg, tmp_path):
    """The CEO's chat once invented an engineer "Sam" and a Notion token it never made (owner, 2026-09-25): the
    reply prompt carries what the bot actually did, whom it actually asked, and the people who actually exist."""
    from explorer.fleet_requests import RequestLog

    team = tmp_path / "team.json"
    team.write_text(json.dumps({"version": 1, "members": [{"id": "u1", "name": "Jo", "role": "Marketing Lead"}]}))
    cfg.tasks.team_file = str(team)
    cfg.agent.name = "The CEO"
    cfg.messaging.peers = [{"name": "Lead Gen", "folder": str(tmp_path / "lead-gen")}]
    cfg.messaging.requests_file = str(tmp_path / "requests.jsonl")
    log = RequestLog(cfg.messaging.requests_path(cfg.root))
    log.record("r1", "The CEO", "Lead Gen", "Please fill the missing emails on the Leads board.")
    log.record("r2", "Lead Gen", "The CEO", "Which rows first?")
    log.answer("Lead Gen", "The CEO", "The Springfield biotech ones.")

    app = DashboardApp(cfg, FakeModel())
    app.memory.record_action(1, None, "search", {}, None, "allowed", "searched 'spf biotech founders'", True)
    app.memory.record_action(2, None, "message", {}, None, "rejected: you can only message a peer", None, False)
    app.memory.record_action(3, None, "notion", {}, None, "failed: 403 from Notion", None, False)
    app.memory.add_chat("bot", "I regenerated the Notion token and asked Sam to check it.", seen=True)

    system, prompt = app._build_prompt("who is Sam?")
    assert "never make up a colleague" in system and "the record is right" in system
    assert "search: done searched 'spf biotech founders'" in prompt
    assert "message: NOT done (rejected" in prompt and "notion: NOT done (failed: 403" in prompt
    assert "you asked Lead Gen: 'Please fill the missing emails" in prompt and "(still open)" in prompt
    assert "Lead Gen asked you: 'Which rows first?' (answered" in prompt
    assert "- Jo: Marketing Lead (team)" in prompt and "- Lead Gen (a bot in the fleet)" in prompt
    assert "Sam " not in prompt.split("## The conversation so far")[0]  # only the old reply mentions Sam
    assert "may be wrong" in prompt  # and the history is labelled as not a record


def test_a_chat_reply_with_nothing_on_record_says_so(cfg, tmp_path):
    cfg.tasks.team_file = str(tmp_path / "missing.json")
    cfg.messaging.requests_file = str(tmp_path / "none.jsonl")
    _, prompt = DashboardApp(cfg, FakeModel())._build_prompt("hello")
    assert "- (nothing yet)" in prompt and "- (no requests on record)" in prompt and "- (no team or fleet on record)" in prompt
