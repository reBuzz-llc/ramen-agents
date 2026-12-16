"""Local and private addresses: both browsers and the policy read a host the way a browser does and refuse the same set.

No test reaches beyond 127.0.0.1. A throwaway server on 127.0.0.1 counts the requests it gets; a refused address must leave the
count at 0, because the refusal comes before any request is made. Chromium is not started: its request handler is called
directly.
"""
from __future__ import annotations

import http.server
import logging
import threading

import httpx
import pytest

from explorer.browser import PlaywrightBrowser, ip_is_private, is_private_host, is_private_url, is_two_host_url
from explorer.config import PolicyConfig
from explorer.light_browser import LightBrowser
from explorer.policy import Denylist, Policy
from explorer.policy import is_private_host as policy_private_host

PRIVATE_REFUSAL = "private networks and localhost are off limits"
TWO_HOSTS_REFUSAL = "that is not a plain web address; copy it exactly from the page's link list"

# Hosts a browser reads as this machine or its network, in the spellings that differ from the usual dotted quad.
PRIVATE_HOSTS = [
    "127.0.0.1", "127.1", "127.0.1", "2130706433", "0x7f.1", "0x7f000001", "0177.0.0.1", "017700000001", "127.0.0.1.", "127.0.0.1..",
    "localhost", "localhost.", "LOCALHOST", "app.localhost", "printer.local", "nas.lan", "box.home", "svc.internal",
    "0", "0.0.0.0", "0x.0x.0x.0x", "010.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "224.0.0.1", "255.255.255.255",
    "100.64.0.1", "100.100.100.100", "100.127.255.255",
    "::1", "[::1]", "::", "::ffff:127.0.0.1", "[::ffff:127.0.0.1]", "::ffff:7f00:1", "::ffff:100.64.0.1", "::ffff:10.0.0.1",
    "64:ff9b::7f00:1", "2002:7f00:1::",
    "fd00::1", "[fd00::1]", "fc00::1", "fdff:ffff::1", "fe80::1", "[fe80::1]", "fe80::1%en0", "febf::1", "fec0::1",
    "mymac", "intranet", "nas", "MyMac", "mymac.",
    "127。0。0。1", "１２７.0.0.1", "%31%32%37.0.0.1", "127.0.0.1\u200b", "127.0\u00ad.0.1", "127.0.0.1\ufe0f", "127.0\u034f.0.1",
    "ⓛocalhost", "ＬＯＣＡＬＨＯＳＴ", "127.0.0.1%00", "mymac.localdomain", "router.home.arpa",
]
PUBLIC_HOSTS = [
    "example.org", "www.example.org", "good.com", "a.b", "8.8.8.8", "1.1.1.1", "100.63.255.255", "100.128.0.1", "172.32.0.1", "11.0.0.1",
    "2606:4700:4700::1111", "[2606:4700:4700::1111]", "::ffff:8.8.8.8", "fec0.example", "2a00:1450::1", "xn--bcher-kva.de", "1.2.3.4.5",
    "localhostx.com", "mylocal.com",
]


def _in_url(host: str) -> str:
    """The host as written in an address: a bare IPv6 address needs its brackets."""
    return f"[{host}]" if ":" in host and not host.startswith("[") else host


# ---- the throwaway server ---------------------------------------------------------------------------------------------------

class _Counter(http.server.BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        self.server.seen.append(self.path)
        self.send_response(200)
        self.send_header("content-type", "text/plain")
        self.end_headers()
        self.wfile.write(b"reached")

    def log_message(self, *args):  # silent
        pass


@pytest.fixture
def local_server():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Counter)
    server.seen = []
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield server
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


class _Routing(httpx.BaseTransport):
    """example.org answers from a function; every other host goes to the real network stack, which here is only ever 127.0.0.1."""

    def __init__(self, handler):
        self.handler = handler
        self.real = httpx.HTTPTransport()
        self.public_requests: list[str] = []

    def handle_request(self, request):
        if request.url.host == "example.org":
            self.public_requests.append(str(request.url))
            return self.handler(request)
        return self.real.handle_request(request)


def _light(transport=None, allow_url=None):
    return LightBrowser("test/1", lambda: None, transport=transport, allow_url=allow_url, timeout_seconds=5)


# ---- the one judgement ----------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("host", PRIVATE_HOSTS)
def test_every_spelling_of_a_local_host_is_private(host):
    assert is_private_host(host), host
    assert is_private_url(f"http://{_in_url(host)}/"), host


@pytest.mark.parametrize("host", PRIVATE_HOSTS)
def test_the_policy_judges_the_same_hosts_private(host):
    bare_v6 = ":" in host and not host.startswith("[")
    assert policy_private_host(host), host
    assert policy_private_host(f"[{host}]" if bare_v6 else host), host
    assert policy_private_host(f"[{host}]:8080" if bare_v6 else f"{host}:8080"), host
    assert policy_private_host(f"user@[{host}]" if bare_v6 else f"user@{host}"), host


@pytest.mark.parametrize("host", PUBLIC_HOSTS)
def test_public_hosts_stay_open(host):
    assert not is_private_host(host), host
    bare_v6 = ":" in host and not host.startswith("[")
    assert not policy_private_host(f"[{host}]" if bare_v6 else host), host
    assert not is_private_url(f"https://{_in_url(host)}/page"), host
    assert not is_two_host_url(f"https://{_in_url(host)}/page"), host


def test_one_helper_judges_the_addresses():
    import ipaddress

    for text in ("100.64.0.0", "100.127.255.255", "fd12::1", "fc00::", "fe80::abcd", "febf:ffff::1", "::ffff:100.100.0.1", "127.0.0.2"):
        assert ip_is_private(ipaddress.ip_address(text)), text
    for text in ("100.63.255.255", "100.128.0.0", "2606:4700::1111", "8.8.4.4", "::ffff:8.8.4.4"):
        assert not ip_is_private(ipaddress.ip_address(text)), text


def test_a_leading_zero_number_is_read_both_ways():
    # a browser reads 010 as octal 8; a decimal reader reads 10. The address is refused if either is private.
    assert is_private_host("010.0.0.1") and is_private_host("0127.0.0.1") and is_private_host("0100.64.1.1")
    assert not is_private_host("8.8.8.8") and not is_private_host("100.8.8.8")


def test_urls_are_read_as_python_and_as_a_browser_read_them():
    for url in ("http://127.0.0.1\\@good.com/", "http://localhost\\@good.com/", "http://10.0.0.1\\.good.com/", "http://127.0.0.1/@good.com/",
                "http://127.0.0.1\t/", "http://127.1/", "http://0x7f.0.0.1/", "http://0177.0.0.1/", "http://2130706433/", "http://[::1]/",
                "http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/", "http://169.254.169.254/", "http://user@127.0.0.1/",
                "http://127.0.0.1.:8080/x", "HTTP://LOCALHOST./", "http:127.0.0.1", "http:/127.0.0.1/", "http:///127.0.0.1/",
                "http:\\\\127.0.0.1\\", "  http://127.0.0.1/", "http://good.com\\@127.0.0.1/", "http://good.com:80@127.0.0.1/",
                "http://[fd00::1]/", "http://[fe80::1%25en0]/", "http://100.64.0.1/", "http://mymac/", "http://mymac:3000/",
                "http://[::1", "http://", "http:"):
        assert is_private_url(url), url
    for url in ("https://good.com/", "https://www.tiktok.com/@name", "https://1.1.1.1/", "https://example.com/a\\b", "https://[2606:4700:4700::1111]:8443/x",
                "https://good.com/?next=http://127.0.0.1/", "data:text/html,hello", "about:blank"):
        assert not is_private_url(url), url


def test_the_address_two_readers_disagree_on_is_flagged():
    for url in ("https://evil.test\\@good.com/", "http://127.0.0.1\\@good.com/", "https://user:pw@good.com/", "https://user@good.com/",
                "https://good.com/a\\b", "https://good.com\t/a", "https://good.com\n/a", "https://good.com\\", "http:\\\\good.com/"):
        assert is_two_host_url(url), url
    for url in ("https://good.com/", "https://www.tiktok.com/@name", "https://good.com:8443/a?x=1\\2", "https://good.com/#a\\b",
                "data:text/html,a\\b", "about:blank"):
        assert not is_two_host_url(url), url


# ---- the plain fetch: refused before any request ------------------------------------------------------------------------------

def _refused_spellings(port: int) -> list[str]:
    return [
        f"http://127.0.0.1:{port}/", f"http://127.1:{port}/", f"http://2130706433:{port}/", f"http://127.0.0.1.:{port}/",
        f"http://0x7f.1:{port}/", f"http://0x7f000001:{port}/", f"http://0177.0.0.1:{port}/", f"http://localhost:{port}/",
        f"http://localhost.:{port}/", f"http://0:{port}/", f"http://0.0.0.0:{port}/", f"http://[::ffff:127.0.0.1]:{port}/",
        f"http://[::ffff:7f00:1]:{port}/", f"http://[::1]:{port}/", f"http://%31%32%37.0.0.1:{port}/", f"http://127。0。0。1:{port}/",
        f"http://user@127.0.0.1:{port}/", f"http://127.0.0.1:{port}\\@good.com/", f"http://good.com\\@127.0.0.1:{port}/",
        f"http://127.0.0.1:{port}/\t", f"http:127.0.0.1:{port}/", f"http:/127.0.0.1:{port}/", f"http:///127.0.0.1:{port}/",
        f"http://mymac:{port}/", f"http://100.64.0.1:{port}/", f"http://[fd00::1]:{port}/", f"http://[fe80::1]:{port}/",
    ]


def test_the_test_server_does_see_a_request_that_is_made(local_server):
    """The control: the harness would notice a request, so a count of 0 below means the request was never made."""
    port = local_server.server_address[1]
    reply = httpx.Client(transport=httpx.HTTPTransport()).get(f"http://127.0.0.1:{port}/control")
    assert reply.text == "reached" and local_server.seen == ["/control"]


def test_the_plain_fetch_refuses_every_spelling_before_a_request(local_server):
    port = local_server.server_address[1]
    browser = _light(transport=_Routing(lambda r: httpx.Response(200, text="x")))
    for url in _refused_spellings(port):
        with pytest.raises(ValueError):
            browser._fetch(url)
        page = browser.open(url)
        assert not page.ok and page.text == "", url
    assert local_server.seen == []


def test_the_plain_fetch_messages_tell_private_from_two_readings(local_server):
    port = local_server.server_address[1]
    browser = _light(transport=_Routing(lambda r: httpx.Response(200, text="x")))
    with pytest.raises(ValueError, match="on this machine"):
        browser._fetch(f"http://127.1:{port}/")
    with pytest.raises(ValueError, match="plain web address"):
        browser._fetch("https://user@good.com/")
    assert local_server.seen == []


def test_a_redirect_from_a_public_looking_address_to_a_local_one_is_refused(local_server):
    port = local_server.server_address[1]
    for target in (f"http://127.0.0.1:{port}/", f"http://127.1:{port}/", f"http://2130706433:{port}/", f"http://127.0.0.1.:{port}/",
                   f"http://localhost.:{port}/", f"http://[::ffff:127.0.0.1]:{port}/", f"http://[::ffff:7f00:1]:{port}/", f"http://mymac:{port}/",
                   f"http://100.64.0.1:{port}/", f"http://[fd00::1]:{port}/", f"http://user@good.com@127.0.0.1:{port}/",
                   f"http://good.com\\@127.0.0.1:{port}/"):
        transport = _Routing(lambda r, target=target: httpx.Response(302, headers={"location": target}))
        browser = _light(transport=transport)
        with pytest.raises(ValueError):
            browser._fetch("http://example.org/start")
        assert transport.public_requests == ["http://example.org/start"], target       # the first hop was made, the second never
    assert local_server.seen == []


def test_a_redirect_chain_is_checked_on_every_hop(local_server):
    port = local_server.server_address[1]

    def handler(request):
        if request.url.path == "/start":
            return httpx.Response(302, headers={"location": "http://example.org/middle"})
        return httpx.Response(301, headers={"location": f"http://0x7f.1:{port}/final"})

    transport = _Routing(handler)
    with pytest.raises(ValueError, match="on this machine"):
        _light(transport=transport)._fetch("http://example.org/start")
    assert transport.public_requests == ["http://example.org/start", "http://example.org/middle"]
    assert local_server.seen == []


def test_robots_and_the_policy_hook_do_not_open_a_way_in(local_server):
    port = local_server.server_address[1]
    browser = _light(transport=_Routing(lambda r: httpx.Response(200, text="x")))
    assert browser.fetch_text(f"http://127.1:{port}/robots.txt") is None
    assert local_server.seen == []


def test_an_ordinary_public_page_still_opens():
    page_html = "<html><head><title>Hello</title></head><body><p>" + "A public page. " * 40 + "</p></body></html>"
    transport = _Routing(lambda r: httpx.Response(200, headers={"content-type": "text/html"}, text=page_html))
    page = _light(transport=transport).open("http://example.org/")
    assert page.ok and page.title == "Hello" and transport.public_requests == ["http://example.org/"]


# ---- Chromium: the route handler's own input (the address of a request it is given) -------------------------------------------

class _Request:
    def __init__(self, url, resource_type="document"):
        self.url, self.resource_type = url, resource_type


class _Route:
    def __init__(self, url, resource_type="document"):
        self.request, self.done = _Request(url, resource_type), None

    def abort(self):
        self.done = "abort"

    def continue_(self):
        self.done = "continue"


def _handled(url, resource_type="document"):
    route = _Route(url, resource_type)
    PlaywrightBrowser._route(route)
    return route.done


def test_chromium_aborts_every_local_spelling_and_lets_public_pages_through():
    for host in PRIVATE_HOSTS:
        assert _handled(f"http://{_in_url(host)}:8080/x") == "abort", host
    for url in ("http://127.0.0.1\\@good.com/", "http://good.com\\@127.0.0.1/", "https://user@good.com/", "http:127.0.0.1", "http:/127.0.0.1/",
                "http://[::ffff:7f00:1]/", "http://2130706433/", "http://127.0.0.1./"):
        assert _handled(url) == "abort", url
    for host in PUBLIC_HOSTS:
        assert _handled(f"https://{_in_url(host)}/page") == "continue", host
    assert _handled("https://www.tiktok.com/@name") == "continue"
    assert _handled("data:text/html,hello") == "continue" and _handled("about:blank") == "continue"
    assert _handled("https://example.org/logo.png", "image") == "abort"        # what it did before: pictures, media and fonts never load


# ---- the policy ----------------------------------------------------------------------------------------------------------------

def _policy(**overrides):
    return Policy(PolicyConfig(respect_robots=False, **overrides), Denylist())


def test_the_policy_refuses_each_private_case_with_the_one_existing_wording():
    policy = _policy()
    for url in ("http://127.1/", "http://2130706433/", "http://0x7f.1/", "http://0177.0.0.1/", "http://127.0.0.1./", "http://localhost./",
                "http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/", "http://[::1]:8080/", "http://100.64.0.1/", "http://100.100.100.100:3000/",
                "http://mymac/", "http://intranet/page", "http://[fd00::1]/", "http://[fc00::1]:80/", "http://[fe80::1]/", "http://[fe80::1%25en0]/",
                "http://192.168.1.1/", "http://printer.local/", "http://0/", "http://010.0.0.1/", "http://127。0。0。1/"):
        assert policy.static_reason(url, "web") == PRIVATE_REFUSAL, url
    for url in ("https://en.wikipedia.org/wiki/Tide", "https://1.1.1.1/", "https://100.128.0.1/", "https://[2606:4700:4700::1111]/",
                "https://www.tiktok.com/@name", "https://good.com:8443/a", "https://good.com/?next=http://127.0.0.1/"):
        assert policy.static_reason(url, "web") is None, url


def test_the_policy_refuses_an_address_two_readers_disagree_on_with_its_one_wording():
    for policy in (_policy(), _policy(allow_private_networks=True)):        # on whatever the private-networks setting says
        for url in ("https://evil.test\\@good.com/", "http://127.0.0.1\\@good.com/", "https://user:pw@good.com/", "https://user@good.com/",
                    "https://good.com/a\\b", "https://good.com/\ta", "https://good.com/\na", "https://good.com\\", "http://127.0.0.1:80@good.com/"):
            assert policy.static_reason(url, "web") == TWO_HOSTS_REFUSAL, url
        assert policy.static_reason("https://www.tiktok.com/@name", "web") is None
        assert policy.static_reason("https://good.com:8443/a", "web") is None


def test_allow_private_networks_turns_the_private_checks_off_in_the_policy_only():
    open_policy = _policy(allow_private_networks=True)
    for url in ("http://127.1/", "http://localhost./", "http://[::ffff:7f00:1]/", "http://100.64.0.1/", "http://mymac/", "http://[fd00::1]/",
                "http://[fe80::1]/", "http://192.168.1.1:8080/", "http://printer.local/"):
        assert open_policy.static_reason(url, "web") is None, url
    closed = _policy(allow_private_networks=False)
    assert closed.static_reason("http://mymac/", "web") == PRIVATE_REFUSAL
    # the browser-side checks (is_private_url, is_private_host) do not follow the policy's private-networks setting
    assert is_private_url("http://127.1/") and is_private_host("mymac")


def test_the_policy_check_gives_a_permanent_refusal_for_a_private_address():
    from explorer.actions import Open
    from explorer.policy import PolicyContext

    def ctx():
        return PolicyContext(mode="web", current_page=None, actions_in_episode=0, pages_last_hour=0, open_questions=0,
                             last_visit_by_domain={}, blocked_keys=set())

    verdict = _policy().check(Open(type="open", url="http://2130706433/"), ctx())
    assert not verdict.allowed and verdict.reason == PRIVATE_REFUSAL and verdict.permanent
    assert _policy(allow_private_networks=True).check(Open(type="open", url="http://2130706433/"), ctx()).allowed


# ---- the denylist ----------------------------------------------------------------------------------------------------------------

def test_a_missing_denylist_warns_loudly_and_is_not_fatal(tmp_path, caplog, capsys):
    from explorer import policy as policy_module

    path = tmp_path / "gone" / "denylist.txt"
    policy_module._DENYLIST_WARNED.discard(str(path))
    denylist = Denylist.load(path)
    assert len(denylist) == 0
    logger = logging.getLogger("denylisttest")
    with caplog.at_level(logging.WARNING, logger="denylisttest"):
        assert denylist.warn_if_empty(logger) is True
    assert any("denylist" in r.message and "is missing" in r.message and "no domains or path segments are blocked" in r.message
               and r.levelno == logging.WARNING for r in caplog.records)
    err = capsys.readouterr().err
    assert "WARNING" in err and str(path) in err and "is missing" in err
    # the screen is told once per file in a process; the log line is written at every start
    denylist.warn_if_empty(logger)
    assert capsys.readouterr().err == ""


def test_a_denylist_with_no_entries_warns_and_one_with_entries_does_not(tmp_path, caplog, capsys):
    from explorer import policy as policy_module

    empty = tmp_path / "empty.txt"
    empty.write_text("# only comments\n\n", encoding="utf-8")
    full = tmp_path / "full.txt"
    full.write_text("# one entry\ndomain:example.net\n", encoding="utf-8")
    for path in (empty, full):
        policy_module._DENYLIST_WARNED.discard(str(path))
    logger = logging.getLogger("denylisttest")
    with caplog.at_level(logging.WARNING, logger="denylisttest"):
        assert Denylist.load(empty).warn_if_empty(logger) is True
        assert "is empty" in capsys.readouterr().err
        caplog.clear()
        assert Denylist.load(full).warn_if_empty(logger) is False
    assert not caplog.records and capsys.readouterr().err == ""
    assert Denylist(["a.example"]).warn_if_empty(logger) is False and Denylist().warn_if_empty(logger) is False   # built by hand: not a file


def test_build_controller_starts_with_a_missing_denylist_and_says_so(cfg, tmp_path, capsys, caplog):
    from explorer import policy as policy_module
    from explorer.cli import build_controller

    missing = tmp_path / "no-such-denylist.txt"
    policy_module._DENYLIST_WARNED.discard(str(missing))
    cfg.policy.denylist_file = str(missing)
    cfg.agent.mode = "fake"
    cfg.model.provider = "fake"
    logger = logging.getLogger("denylisttest.start")
    with caplog.at_level(logging.WARNING, logger="denylisttest.start"):
        controller = build_controller(cfg, logger)
    assert controller is not None
    assert any("denylist" in r.message and "missing" in r.message for r in caplog.records)
    assert "denylist" in capsys.readouterr().err
