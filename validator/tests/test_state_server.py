"""The Validator's small read-only server answers only when it is asked by this Mac's own names."""
from __future__ import annotations

import socket
import threading
from http.server import ThreadingHTTPServer

import pytest

import state_server


@pytest.fixture()
def port():
    server = ThreadingHTTPServer(("127.0.0.1", 0), state_server.Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield server.server_address[1]
    server.shutdown()
    server.server_close()


def _status(port: int, path: str, *headers: str) -> int:
    with socket.create_connection(("127.0.0.1", port), timeout=10) as s:
        s.sendall("\r\n".join([f"GET {path} HTTP/1.1", *headers, "Connection: close", "", ""]).encode())
        return int(s.makefile("rb").readline().split()[1])


def test_the_webapp_and_this_mac_are_answered(port):
    for host in (f"127.0.0.1:{port}", f"localhost:{port}", f"LocalHost:{port}", f"[::1]:{port}"):
        assert _status(port, "/", f"Host: {host}") == 200, host
    assert _status(port, "/", f"Host: 127.0.0.1:{port}", f"X-Forwarded-Host: localhost:{port}") == 200


def test_any_other_name_is_refused_on_every_path(port):
    for path in ("/", "/api/state", "/api/events", "/api/notes", "/api/questions", "/api/interests", "/api/journal", "/nothing"):
        assert _status(port, path, f"Host: other.example:{port}") == 403, path
    own = f"Host: 127.0.0.1:{port}"
    for headers in ([], ["Host:"], [f"Host: 127.0.0.1:{port + 1}"], ["Host: 127.0.0.1"], [own, own], [f"Host: 127.0.0.1.other.example:{port}"],
                    [own, f"X-Forwarded-Host: other.example:{port}"], [own, f"X-Forwarded-Host: localhost:{port}, other.example:{port}"]):
        assert _status(port, "/", *headers) == 403, headers
