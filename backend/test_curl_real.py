"""
test_curl_real.py — runs the REAL curl against a local server
=============================================================

Run:  python -m pytest backend/test_curl_real.py -q

Every other curl test replaces subprocess.run with a fake, which is how a missing
`--globoff` once got through: a fake cannot tell you what curl really does with
the arguments. These tests start a tiny http.server on 127.0.0.1 in a thread and
call _curl_fetch against it. They are skipped, with a reason, if curl is not
installed. No internet is touched.
"""

from __future__ import annotations

import shutil
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main  # noqa: E402

pytestmark = pytest.mark.skipif(
    shutil.which("curl") is None, reason="curl is not installed, so the real-curl tests cannot run"
)

POLICY = "<html><body><main>" + "<p>We keep your data for 30 days.</p>" * 50 + "</main></body></html>"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):  # keep test output quiet
        pass

    def _send(self, status, body=b"", content_type="text/html; charset=utf-8", headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):  # noqa: N802
        self.server.requests.append(self.path)
        route = self.path.split("?", 1)[0]
        if route == "/ok":
            self._send(200, POLICY.encode("utf-8"))
        elif route == "/forbidden":
            self._send(403, b"no")
        elif route == "/to-file":
            self._send(302, b"", headers={"Location": "file:///etc/passwd"})
        elif route == "/big":
            self._send(200, b"x" * 5000, content_type="text/plain")
        else:
            self._send(404, b"missing")


@pytest.fixture
def server():
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    httpd.requests = []
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield httpd
    finally:
        httpd.shutdown()
        httpd.server_close()
        thread.join(timeout=5)


def url(server, path: str) -> str:
    return f"http://127.0.0.1:{server.server_address[1]}{path}"


def test_a_normal_page_comes_back_with_status_type_and_text(server):
    got = main._curl_fetch(url(server, "/ok"))
    assert got is not None
    assert got.status == 200
    assert got.content_type.startswith("text/html")
    assert got.client == "curl"
    assert "We keep your data for 30 days." in got.text
    assert got.content == POLICY.encode("utf-8")
    assert server.requests == ["/ok"]


def test_braces_and_brackets_in_a_url_are_requested_once_and_literally(server):
    got = main._curl_fetch(url(server, "/ok?x={a,b}&y=[1]"))
    assert got is not None
    # One request, not one per expansion of {a,b} or [1], and the characters arrive as written.
    assert len(server.requests) == 1
    assert server.requests[0] == "/ok?x={a,b}&y=[1]"


def test_a_range_in_a_url_is_not_expanded_into_several_requests(server):
    main._curl_fetch(url(server, "/ok?n=[1-3]"))
    assert len(server.requests) == 1


def test_a_403_returns_none_and_says_why(server):
    assert main._curl_fetch(url(server, "/forbidden")) is None
    assert "403" in main.last_curl_failure()


def test_a_redirect_to_a_file_url_returns_none(server):
    assert main._curl_fetch(url(server, "/to-file")) is None


def test_a_response_larger_than_the_limit_returns_none(server, monkeypatch):
    monkeypatch.setattr(main, "CURL_MAX_BYTES", 1000)
    assert main._curl_fetch(url(server, "/big")) is None


def test_curl_sends_no_accept_encoding_so_the_size_limit_means_what_it_says(server):
    seen: dict[str, str] = {}
    original = Handler.do_GET

    def spy(self):
        seen.update({k.lower(): v for k, v in self.headers.items()})
        original(self)

    Handler.do_GET = spy
    try:
        main._curl_fetch(url(server, "/ok"))
    finally:
        Handler.do_GET = original
    assert "accept-encoding" not in seen
    assert seen["user-agent"] == main.SCRAPER_USER_AGENT
