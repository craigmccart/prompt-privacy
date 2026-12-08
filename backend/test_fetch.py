"""
test_fetch.py — proves the fetch path stays honest
==================================================

Run:  python -m pytest backend/test_fetch.py -q

Some sites allow bots in robots.txt but refuse the Python HTTP client's
connection fingerprint, so httpx gets a 403 where curl, sending the same name and
headers, gets the page. The scanner now asks once more with curl, under the same
name. These tests pin how narrow that is: only a 403, only once, the same
headers, an argument list and never a shell, and every way for curl to fail
leaves the original 403 in place. They also pin that robots.txt is read before
any page, once per host, and that a robots.txt request is asked once more only
when it got no answer at all.

No network and no real curl: subprocess.run is replaced by a fake.
"""

from __future__ import annotations

import socket
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main  # noqa: E402
from robots import ACCESS_ALLOWED, ACCESS_DISALLOWED, ACCESS_UNREACHABLE  # noqa: E402

URL = "https://example.com/privacy"
UA = "PromptPrivacyBot/1.0 (+https://prompt-privacy.vercel.app/methodology)"
POLICY_HTML = "<html><body><main><h1>Privacy</h1><p>" + "We keep data for 30 days. " * 80 + "</p></main></body></html>"


def status_error(code: int, url: str = URL) -> httpx.HTTPStatusError:
    request = httpx.Request("GET", url)
    return httpx.HTTPStatusError(f"HTTP {code}", request=request, response=httpx.Response(code, request=request))


def raw(text: str = POLICY_HTML, content_type: str = "text/html; charset=utf-8", client: str = "httpx") -> main.RawFetch:
    return main.RawFetch(url=URL, status=200, content_type=content_type, text=text, client=client)


class FakeCurl:
    """Stands in for subprocess.run. Writes the body where curl was told to."""

    def __init__(self, status=200, content_type="text/html; charset=utf-8", body=POLICY_HTML,
                 returncode=0, raises=None, final_url=URL):
        self.status, self.content_type, self.body = status, content_type, body
        self.returncode, self.raises, self.final_url = returncode, raises, final_url
        self.calls: list[tuple[list[str], dict]] = []

    def __call__(self, args, **kwargs):
        self.calls.append((list(args), kwargs))
        if self.raises:
            raise self.raises
        Path(args[args.index("-o") + 1]).write_bytes(self.body.encode("utf-8"))
        return subprocess.CompletedProcess(
            args, self.returncode, stdout=f"{self.status}\n{self.content_type}\n{self.final_url}", stderr="",
        )


@pytest.fixture
def curl(monkeypatch):
    fake = FakeCurl()
    monkeypatch.setattr(main.shutil, "which", lambda name: "/usr/bin/curl" if name == "curl" else None)
    monkeypatch.setattr(main.subprocess, "run", fake)
    return fake


def refused(_url):
    raise status_error(403)


# ------------------------------------------------------------------
# When curl runs, and when it does not
# ------------------------------------------------------------------

def test_a_200_from_httpx_never_runs_curl(curl):
    result = main.fetch_raw(URL, http_get=lambda _u: raw())
    assert result.client == "httpx"
    assert curl.calls == []


def test_a_403_runs_curl_exactly_once_with_the_expected_arguments(curl):
    main.fetch_raw(URL, http_get=refused)

    assert len(curl.calls) == 1
    args, kwargs = curl.calls[0]
    body_path = args[args.index("-o") + 1]
    assert args == [
        "/usr/bin/curl",
        "--disable",
        "--globoff",
        "--silent", "--show-error",
        "--location", "--max-redirs", "5",
        "--max-time", "30",
        "--max-filesize", "5000000",
        "--proto", "=http,https",
        "--proto-redir", "=http,https",
        "--user-agent", UA,
        "--header", "Accept: text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "--header", "Accept-Language: en-GB,en;q=0.9",
        "-o", body_path,
        "--write-out", "%{http_code}\n%{content_type}\n%{url_effective}",
        "--",
        URL,
    ]
    assert args[-1] == URL and args[-2] == "--"
    assert not kwargs.get("shell")
    assert kwargs["timeout"] > 30  # its own timeout, longer than curl's --max-time
    assert isinstance(args, list)


def test_curl_sends_the_same_name_and_headers_as_httpx(curl):
    main.fetch_raw(URL, http_get=refused)
    args = curl.calls[0][0]
    sent = {args[i + 1] for i, a in enumerate(args) if a in ("--user-agent", "--header")}
    expected = {f"{k}: {v}" for k, v in main.SCRAPER_HEADERS.items() if k != "User-Agent"} | {main.SCRAPER_USER_AGENT}
    assert sent == expected


def test_no_browser_like_headers_ever_appear_in_the_headers():
    names = {k.lower() for k in main.SCRAPER_HEADERS}
    assert names == {"user-agent", "accept", "accept-language"}
    assert main.SCRAPER_HEADERS["User-Agent"] == UA


def test_a_403_then_curl_200_returns_the_curl_body_and_says_curl_fetched_it(curl):
    result = main.fetch_raw(URL, http_get=refused)
    assert result.client == "curl"
    assert result.status == 200
    assert "We keep data for 30 days." in result.text
    assert result.content_type.startswith("text/html")


@pytest.mark.parametrize("error", [
    status_error(429), status_error(404), status_error(500), status_error(503),
    httpx.ConnectError("no route"), httpx.ReadTimeout("slow"),
])
def test_only_a_403_ever_runs_curl(curl, error):
    def fail(_url):
        raise error

    with pytest.raises(type(error)) as caught:
        main.fetch_raw(URL, http_get=fail)
    assert caught.value is error
    assert curl.calls == []


def test_curl_not_installed_reraises_the_original_403(monkeypatch):
    run = FakeCurl()
    monkeypatch.setattr(main.shutil, "which", lambda _n: None)
    monkeypatch.setattr(main.subprocess, "run", run)
    with pytest.raises(httpx.HTTPStatusError) as caught:
        main.fetch_raw(URL, http_get=refused)
    assert caught.value.response.status_code == 403
    assert run.calls == []


@pytest.mark.parametrize("fake", [
    FakeCurl(raises=subprocess.TimeoutExpired("curl", 45)),
    FakeCurl(raises=FileNotFoundError("curl")),
    FakeCurl(raises=PermissionError("curl")),
    FakeCurl(returncode=22),
    FakeCurl(returncode=63),             # --max-filesize exceeded
    FakeCurl(status=403),
    FakeCurl(status=404),
    FakeCurl(status=500),
    FakeCurl(status=0),
], ids=["timeout", "missing-binary", "permission", "exit-22", "too-big", "403", "404", "500", "no-status"])
def test_every_way_curl_can_fail_reraises_the_original_403(monkeypatch, fake):
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    original = status_error(403)

    def fail(_url):
        raise original

    with pytest.raises(httpx.HTTPStatusError) as caught:
        main.fetch_raw(URL, http_get=fail)
    assert caught.value is original
    assert len(fake.calls) <= 1


def test_a_challenge_page_from_curl_is_a_refusal_not_a_policy(monkeypatch):
    fake = FakeCurl(body="<html><title>Just a moment...</title><body>Verifying you are human</body></html>")
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    with pytest.raises(httpx.HTTPStatusError) as caught:
        main.fetch_raw(URL, http_get=refused)
    assert caught.value.response.status_code == 403
    assert len(fake.calls) == 1


def test_the_fallback_is_logged_once_with_the_outcome(curl):
    from loguru import logger

    lines: list[str] = []
    sink = logger.add(lambda m: lines.append(str(m)), level="INFO")
    try:
        main.fetch_raw(URL, http_get=refused)
    finally:
        logger.remove(sink)
    assert len([line for line in lines if "curl fallback" in line.lower()]) == 1
    assert any("curl" in line.lower() and "worked" in line.lower() for line in lines)


# ------------------------------------------------------------------
# The same processing, whichever client fetched the text
# ------------------------------------------------------------------

def test_curl_text_gets_the_same_processing_as_httpx_text(monkeypatch):
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", lambda _u: raw())
    expected = main.scrape_url(URL, None, 60000)

    fake = FakeCurl()
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", refused)
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    assert main.scrape_url(URL, None, 60000) == expected
    assert len(fake.calls) == 1
    assert expected and expected.startswith("# Privacy")


def test_curl_json_bodies_are_unwrapped_like_httpx_ones(monkeypatch):
    body = '{"article": {"body": "' + ("<p>Retention is 30 days.</p>" * 40).replace('"', '\\"') + '"}}'
    fake = FakeCurl(content_type="application/json", body=body)
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", refused)
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    text = main.scrape_url(URL, None, 60000)
    assert text and "Retention is 30 days." in text

    monkeypatch.setattr(main, "_httpx_fetch_with_retries", lambda _u: raw(text=body, content_type="application/json", client="httpx"))
    assert main.scrape_url(URL, None, 60000) == text


def test_curl_text_is_capped_to_the_length_limit(monkeypatch):
    fake = FakeCurl()
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", refused)
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    assert len(main.scrape_url(URL, None, 100)) == 100


def test_an_unsupported_content_type_from_curl_is_skipped_like_httpx(monkeypatch):
    fake = FakeCurl(content_type="application/pdf", body="%PDF-1.7")
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", refused)
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    assert main.scrape_url(URL, None, 60000) is None


# ------------------------------------------------------------------
# robots.txt: once per host, and before any page
# ------------------------------------------------------------------

class FakeRobotsFetch:
    def __init__(self, files: dict[str, tuple[int, str]] | None = None, default=(404, "")):
        self.files, self.default = files or {}, default
        self.requested: list[str] = []

    def __call__(self, url: str):
        self.requested.append(url)
        status, text = self.files.get(url, self.default)
        if status is None:
            raise httpx.ConnectError("no route")
        if status >= 400:
            raise status_error(status, url)
        return main.RawFetch(url=url, status=status, content_type="text/plain", text=text, client="httpx")


def test_robots_txt_is_fetched_once_per_host_per_run():
    fetch = FakeRobotsFetch({"https://example.com/robots.txt": (200, "User-agent: *\nDisallow: /tools/\n")})
    cache = main.RobotsCache(fetch=fetch)

    assert cache.access("https://example.com/privacy") == ACCESS_ALLOWED
    assert cache.access("https://example.com/legal/terms") == ACCESS_ALLOWED
    assert cache.access("https://example.com/tools/x") == ACCESS_DISALLOWED
    assert cache.access("https://other.example.org/privacy") == ACCESS_ALLOWED
    assert fetch.requested == ["https://example.com/robots.txt", "https://other.example.org/robots.txt"]


def test_a_different_scheme_or_port_is_a_different_host():
    fetch = FakeRobotsFetch()
    cache = main.RobotsCache(fetch=fetch)
    cache.access("https://example.com/a")
    cache.access("http://example.com/a")
    cache.access("https://example.com:8443/a")
    assert len(fetch.requested) == 3


def test_a_missing_robots_txt_allows_and_a_server_error_does_not():
    cache = main.RobotsCache(fetch=FakeRobotsFetch(default=(404, "")))
    assert cache.access("https://a.example/p") == ACCESS_ALLOWED
    cache = main.RobotsCache(fetch=FakeRobotsFetch(default=(503, "")))
    assert cache.access("https://a.example/p") == ACCESS_UNREACHABLE
    cache = main.RobotsCache(fetch=FakeRobotsFetch(default=(None, "")))
    assert cache.access("https://a.example/p") == ACCESS_UNREACHABLE


def test_the_unreachable_answer_is_cached_too():
    fetch = FakeRobotsFetch(default=(503, ""))
    cache = main.RobotsCache(fetch=fetch)
    cache.access("https://a.example/p")
    cache.access("https://a.example/q")
    assert len(fetch.requested) == 1


def test_robots_txt_uses_the_same_client_order_as_pages(monkeypatch, curl):
    # robots.txt refused with a 403 by httpx is asked for once more with curl.
    seen: list[str] = []

    def httpx_get(url):
        seen.append(url)
        raise status_error(403, url)

    monkeypatch.setattr(main, "_httpx_fetch", httpx_get)
    curl.body = "User-agent: *\nDisallow: /privacy\n"
    curl.content_type = "text/plain"
    cache = main.RobotsCache()
    assert cache.access("https://example.com/privacy") == ACCESS_DISALLOWED
    assert seen == ["https://example.com/robots.txt"]
    assert len(curl.calls) == 1 and curl.calls[0][0][-1] == "https://example.com/robots.txt"


def test_a_robots_txt_request_does_not_use_the_retry_wrapper(monkeypatch):
    # A missing robots.txt is normal. It must not cost three attempts and six
    # seconds of backoff on every host.
    def boom(_url):
        raise AssertionError("robots.txt must not go through the retrying wrapper")

    monkeypatch.setattr(main, "_httpx_fetch_with_retries", boom)
    monkeypatch.setattr(main, "_httpx_fetch", lambda url: (_ for _ in ()).throw(status_error(404, url)))
    assert main.RobotsCache().access("https://example.com/privacy") == ACCESS_ALLOWED


def target(url=URL, supporting=()):
    docs = [SimpleNamespace(url=u, label=f"doc {i}") for i, u in enumerate(supporting)]
    return SimpleNamespace(model_name="Acme", url=url, supporting_documents=docs)


def test_a_disallowed_primary_means_the_target_is_not_fetched():
    fetch = FakeRobotsFetch({"https://example.com/robots.txt": (200, "User-agent: *\nDisallow: /privacy\n")})
    verdict, url = main.robots_gate(target(), main.RobotsCache(fetch=fetch))
    assert (verdict, url) == (ACCESS_DISALLOWED, URL)


def test_a_disallowed_supporting_document_blocks_the_whole_target():
    fetch = FakeRobotsFetch({"https://docs.example.org/robots.txt": (200, "User-agent: *\nDisallow: /dpa\n")})
    verdict, url = main.robots_gate(target(supporting=["https://docs.example.org/dpa"]), main.RobotsCache(fetch=fetch))
    assert verdict == ACCESS_DISALLOWED
    assert url == "https://docs.example.org/dpa"


def test_disallowed_outranks_unreachable_and_both_outrank_allowed():
    fetch = FakeRobotsFetch(
        {"https://b.example/robots.txt": (200, "User-agent: *\nDisallow: /\n")},
        default=(404, ""),
    )
    fetch.files["https://a.example/robots.txt"] = (503, "")
    t = target("https://a.example/p", supporting=["https://b.example/q", "https://c.example/r"])
    assert main.robots_gate(t, main.RobotsCache(fetch=fetch))[0] == ACCESS_DISALLOWED

    t = target("https://a.example/p", supporting=["https://c.example/r"])
    assert main.robots_gate(t, main.RobotsCache(fetch=fetch))[0] == ACCESS_UNREACHABLE

    t = target("https://c.example/p")
    assert main.robots_gate(t, main.RobotsCache(fetch=fetch)) == (ACCESS_ALLOWED, "")


@pytest.mark.parametrize("header", [
    "text/html; charset=idna", "text/html; charset=hex", "text/html; charset=nonsense", "text/html; charset=rot13",
])
def test_a_hostile_charset_name_never_breaks_decoding(header):
    assert main._decode_body("caf\u00e9".encode("utf-8"), header) is not None


# ------------------------------------------------------------------
# A 403 is never retried with httpx
# ------------------------------------------------------------------

@pytest.fixture
def no_backoff(monkeypatch):
    """The real retry wrapper, without its sleeping."""
    monkeypatch.setattr(main._httpx_fetch_with_retries.retry, "sleep", lambda _s: None)


def test_a_403_means_one_httpx_call_and_one_curl_call(monkeypatch, curl, no_backoff):
    calls: list[str] = []

    def httpx_once(url):
        calls.append(url)
        raise status_error(403, url)

    monkeypatch.setattr(main, "_httpx_fetch", httpx_once)
    result = main.fetch_raw(URL)
    assert result.client == "curl"
    assert len(calls) == 1
    assert len(curl.calls) == 1


@pytest.mark.parametrize("error", [
    status_error(500), status_error(503), status_error(429), status_error(404),
    httpx.ConnectError("no route"), httpx.ReadTimeout("slow"),
], ids=["500", "503", "429", "404", "connect", "timeout"])
def test_every_other_failure_keeps_its_three_httpx_attempts_and_never_runs_curl(monkeypatch, curl, no_backoff, error):
    calls: list[str] = []

    def failing(url):
        calls.append(url)
        raise error

    monkeypatch.setattr(main, "_httpx_fetch", failing)
    with pytest.raises(type(error)):
        main.fetch_raw(URL)
    assert len(calls) == 3
    assert curl.calls == []


def test_a_500_that_then_recovers_is_still_retried(monkeypatch, curl, no_backoff):
    outcomes = [status_error(500), raw()]

    def flaky(_url):
        outcome = outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    monkeypatch.setattr(main, "_httpx_fetch", flaky)
    assert main.fetch_raw(URL).client == "httpx"
    assert curl.calls == []


# ------------------------------------------------------------------
# A host that refused httpx and then served curl goes straight to curl
# ------------------------------------------------------------------

@pytest.fixture(autouse=True)
def fresh_curl_memory():
    main.reset_curl_memory()
    yield
    main.reset_curl_memory()


class CountingHttpx:
    def __init__(self, error=None):
        self.error, self.calls = error, []

    def __call__(self, url):
        self.calls.append(url)
        if self.error:
            raise self.error
        return raw()


def test_after_a_403_then_curl_success_later_urls_on_that_host_go_straight_to_curl(curl):
    httpx_get = CountingHttpx(status_error(403))
    main.fetch_raw("https://example.com/one", http_get=httpx_get)
    result = main.fetch_raw("https://example.com/two", http_get=httpx_get)

    assert result.client == "curl"
    assert httpx_get.calls == ["https://example.com/one"]  # the second URL never asked httpx
    assert [call[0][-1] for call in curl.calls] == ["https://example.com/one", "https://example.com/two"]


def test_the_memory_is_logged_once(curl):
    from loguru import logger

    lines: list[str] = []
    sink = logger.add(lambda m: lines.append(str(m)), level="INFO")
    try:
        httpx_get = CountingHttpx(status_error(403))
        for name in ("one", "two", "three"):
            main.fetch_raw(f"https://example.com/{name}", http_get=httpx_get)
    finally:
        logger.remove(sink)
    remembered = [line for line in lines if "straight to curl" in line]
    assert len(remembered) == 1
    assert "example.com" in remembered[0]


def test_another_host_still_tries_httpx_first(curl):
    httpx_get = CountingHttpx(status_error(403))
    main.fetch_raw("https://example.com/one", http_get=httpx_get)
    other = CountingHttpx()
    assert main.fetch_raw("https://other.example.org/one", http_get=other).client == "httpx"
    assert other.calls == ["https://other.example.org/one"]


def test_the_memory_keys_on_scheme_and_host(curl):
    httpx_get = CountingHttpx(status_error(403))
    main.fetch_raw("https://example.com/one", http_get=httpx_get)
    for url in ("http://example.com/one", "https://example.com:8443/one", "https://www.example.com/one"):
        other = CountingHttpx()
        assert main.fetch_raw(url, http_get=other).client == "httpx"
        assert other.calls == [url]


def test_a_host_where_curl_failed_is_not_remembered(monkeypatch):
    fake = FakeCurl(status=403)
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    httpx_get = CountingHttpx(status_error(403))
    with pytest.raises(httpx.HTTPStatusError):
        main.fetch_raw("https://example.com/one", http_get=httpx_get)
    with pytest.raises(httpx.HTTPStatusError):
        main.fetch_raw("https://example.com/two", http_get=httpx_get)

    # Both URLs asked httpx first: nothing was remembered from the failure.
    assert httpx_get.calls == ["https://example.com/one", "https://example.com/two"]


def test_a_host_that_stops_refusing_goes_back_to_the_normal_path_on_reset(curl):
    main.fetch_raw("https://example.com/one", http_get=CountingHttpx(status_error(403)))
    main.reset_curl_memory()  # what a new process starts with
    healthy = CountingHttpx()
    assert main.fetch_raw("https://example.com/two", http_get=healthy).client == "httpx"
    assert healthy.calls == ["https://example.com/two"]


def test_the_memory_is_per_process_and_not_written_anywhere():
    # A plain in-memory set: no file, no environment variable, nothing a new run could read.
    assert isinstance(main._CURL_FIRST_HOSTS, set)


def test_if_curl_fails_on_a_remembered_host_it_is_forgotten_and_there_is_no_second_curl(monkeypatch, curl):
    main.fetch_raw("https://example.com/one", http_get=CountingHttpx(status_error(403)))
    curl.status = 500  # curl stops working
    httpx_get = CountingHttpx()
    result = main.fetch_raw("https://example.com/two", http_get=httpx_get)

    assert result.client == "httpx"  # fell back to the normal path, which worked
    assert httpx_get.calls == ["https://example.com/two"]
    assert len(curl.calls) == 2  # one for /one, one failed attempt for /two, and no more
    assert "https://example.com" not in main._CURL_FIRST_HOSTS


def test_a_remembered_host_that_then_refuses_httpx_too_raises_without_another_curl(curl):
    main.fetch_raw("https://example.com/one", http_get=CountingHttpx(status_error(403)))
    curl.status = 500
    with pytest.raises(httpx.HTTPStatusError):
        main.fetch_raw("https://example.com/two", http_get=CountingHttpx(status_error(403)))
    assert len(curl.calls) == 2


def test_robots_txt_on_a_remembered_host_goes_straight_to_curl(monkeypatch, curl):
    main.fetch_raw("https://example.com/one", http_get=CountingHttpx(status_error(403)))
    seen: list[str] = []
    monkeypatch.setattr(main, "_httpx_fetch", lambda url: seen.append(url))
    curl.body, curl.content_type = "User-agent: *\nAllow: /\n", "text/plain"
    cache = main.RobotsCache()
    assert cache.access("https://example.com/privacy") == ACCESS_ALLOWED
    assert seen == []


# ------------------------------------------------------------------
# curl's body is size-checked before it is read
# ------------------------------------------------------------------

def test_a_body_file_over_the_limit_is_refused_without_being_read(monkeypatch):
    monkeypatch.setattr(main, "CURL_MAX_BYTES", 100)
    fake = FakeCurl(body="x" * 101)

    def must_not_read(self):
        raise AssertionError("an over-size body must not be read")

    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    monkeypatch.setattr(main.Path, "read_bytes", must_not_read)
    original = status_error(403)

    def refused_once(_url):
        raise original

    with pytest.raises(httpx.HTTPStatusError) as caught:
        main.fetch_raw(URL, http_get=refused_once)
    assert caught.value is original
    assert main._CURL_FIRST_HOSTS == set()


def test_a_body_file_exactly_at_the_limit_is_accepted(monkeypatch):
    body = "<html><body><main>" + "a" * 60 + "</main></body></html>"
    monkeypatch.setattr(main, "CURL_MAX_BYTES", len(body.encode("utf-8")))
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", FakeCurl(body=body))
    assert main.fetch_raw(URL, http_get=refused).client == "curl"


# ------------------------------------------------------------------
# The fetch layer enforces robots.txt too
# ------------------------------------------------------------------

DISALLOW_ALL = (200, "User-agent: *\nDisallow: /\n")


@pytest.fixture
def page_requests(monkeypatch):
    """Every way a page could be requested, recorded. None is allowed to run unless a test lets it."""
    log: list[str] = []

    def http(url):
        log.append(f"httpx {url}")
        return raw()

    def browser(url, _max_length):
        log.append(f"playwright {url}")
        return "rendered " * 300

    monkeypatch.setattr(main, "_httpx_fetch_with_retries", http)
    monkeypatch.setattr(main, "scrape_url_playwright", browser)
    return log


def use_robots(monkeypatch, fetch):
    cache = main.RobotsCache(fetch=fetch)
    monkeypatch.setattr(main, "ROBOTS", cache)
    return cache


@pytest.mark.parametrize("method", ["httpx", "playwright"])
def test_scrape_document_makes_no_page_request_when_robots_disallows(monkeypatch, page_requests, method):
    use_robots(monkeypatch, FakeRobotsFetch({"https://example.com/robots.txt": DISALLOW_ALL}))
    assert main.scrape_document(URL, method, 60000) is None
    assert page_requests == []


@pytest.mark.parametrize("method", ["httpx", "playwright"])
def test_scrape_document_makes_no_page_request_when_robots_is_unreachable(monkeypatch, page_requests, method):
    use_robots(monkeypatch, FakeRobotsFetch(default=(503, "")))
    assert main.scrape_document(URL, method, 60000) is None
    assert page_requests == []


def test_scrape_document_warns_clearly_when_it_refuses(monkeypatch, page_requests):
    from loguru import logger

    use_robots(monkeypatch, FakeRobotsFetch({"https://example.com/robots.txt": DISALLOW_ALL}))
    lines: list[str] = []
    sink = logger.add(lambda m: lines.append(str(m)), level="WARNING")
    try:
        main.scrape_document(URL, "httpx", 60000)
    finally:
        logger.remove(sink)
    assert any("robots.txt" in line and URL in line for line in lines)


def test_scrape_document_behaves_as_before_when_robots_allows(monkeypatch, page_requests):
    use_robots(monkeypatch, FakeRobotsFetch(default=(404, "")))
    text = main.scrape_document(URL, "httpx", 60000)
    assert text and text.startswith("# Privacy")
    assert page_requests == [f"httpx {URL}"]
    assert main.scrape_document("https://example.com/other", "playwright", 60000)
    assert page_requests[-1] == "playwright https://example.com/other"


def test_scrape_document_and_the_gate_share_one_cache_so_nothing_is_fetched_twice(monkeypatch, page_requests):
    fetch = FakeRobotsFetch(default=(404, ""))
    cache = use_robots(monkeypatch, fetch)
    assert main.robots_gate(target(), cache) == (ACCESS_ALLOWED, "")
    main.scrape_document(URL, "httpx", 60000)
    assert fetch.requested == ["https://example.com/robots.txt"]


def test_main_uses_the_module_level_cache():
    import inspect

    assert isinstance(main.ROBOTS, main.RobotsCache)
    assert "ROBOTS" in inspect.getsource(main.main)


def test_supporting_documents_inherit_the_check(monkeypatch, page_requests):
    use_robots(monkeypatch, FakeRobotsFetch({"https://docs.example.org/robots.txt": DISALLOW_ALL}))
    t = SimpleNamespace(
        model_name="Acme", url=URL,
        supporting_documents=[SimpleNamespace(url="https://docs.example.org/dpa", label="DPA",
                                              scrape_method="httpx", content_must_contain=None)],
    )
    documents, reason = main.retrieve_supporting_documents(t, "primary text " * 200, 60000)
    assert documents is None
    assert "DPA" in reason
    assert page_requests == []


# ------------------------------------------------------------------
# Challenge pages are judged on what a reader would see, not on markup
# ------------------------------------------------------------------

CF_SCRIPT = '<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>'


def long_policy(extra: str = "") -> str:
    paragraphs = "".join(f"<p>Section {i}: we keep your data for 30 days and never sell it.</p>" for i in range(300))
    return f"<html><head>{CF_SCRIPT}</head><body><main><h1>Privacy</h1>{extra}{paragraphs}</main></body></html>"


def with_curl(monkeypatch, body, content_type="text/html; charset=utf-8", status=200):
    fake = FakeCurl(body=body, content_type=content_type, status=status)
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", fake)
    return fake


def test_a_real_policy_with_cloudflares_injected_script_is_accepted_and_the_host_remembered(monkeypatch):
    body = long_policy()
    assert len(body) > 20_000 and "/cdn-cgi/challenge-platform" in body
    with_curl(monkeypatch, body)

    result = main.fetch_raw(URL, http_get=refused)

    assert result.client == "curl"
    assert "we keep your data for 30 days" in result.text
    assert "https://example.com" in main._CURL_FIRST_HOSTS
    text = main.extract_policy_text(result, 60000)
    assert text and len(text) > 10_000


def test_a_short_just_a_moment_page_is_refused_and_not_remembered(monkeypatch):
    with_curl(monkeypatch, "<html><body><h1>Just a moment...</h1><p>Checking your browser before accessing the site.</p></body></html>")
    with pytest.raises(httpx.HTTPStatusError) as caught:
        main.fetch_raw(URL, http_get=refused)
    assert caught.value.response.status_code == 403
    assert main._CURL_FIRST_HOSTS == set()


def test_a_short_request_blocked_page_is_refused(monkeypatch):
    with_curl(monkeypatch, "<html><body><h1>Request blocked</h1></body></html>")
    with pytest.raises(httpx.HTTPStatusError):
        main.fetch_raw(URL, http_get=refused)
    assert main._CURL_FIRST_HOSTS == set()


def test_a_long_policy_that_mentions_access_denied_in_a_sentence_is_accepted(monkeypatch):
    with_curl(monkeypatch, long_policy("<p>If access denied errors continue, contact support.</p>"))
    assert main.fetch_raw(URL, http_get=refused).client == "curl"


def test_a_marker_only_in_a_script_or_an_attribute_does_not_matter(monkeypatch):
    body = (
        '<html><head><script>var s = "Just a moment... access denied";</script></head>'
        '<body data-note="you have been blocked" title="attention required"><main>'
        + "<p>We keep your data for 30 days and never sell it.</p>" * 120
        + "</main></body></html>"
    )
    with_curl(monkeypatch, body)
    assert main.fetch_raw(URL, http_get=refused).client == "curl"


def test_a_short_page_that_is_merely_short_is_not_refused_here(monkeypatch):
    # The existing length check downstream handles thin pages. Only a challenge is refused.
    with_curl(monkeypatch, "<html><body><main><p>Hello. This is a small page.</p></main></body></html>")
    assert main.fetch_raw(URL, http_get=refused).client == "curl"


def test_json_bodies_skip_the_challenge_check(monkeypatch):
    with_curl(monkeypatch, '{"article": {"body": "<p>Access denied</p>"}}', content_type="application/json")
    assert main.fetch_raw(URL, http_get=refused).client == "curl"


@pytest.mark.parametrize("text, expected", [
    ("", False),
    ("Just a moment...", True),
    ("JUST A MOMENT", True),
    ("Verifying You Are Human", True),
    ("Please enable JavaScript and cookies to continue", True),
    ("Performing security verification", True),
    ("Attention Required! | Cloudflare", True),
    ("Access Denied", True),
    ("You have been blocked", True),
    ("Request blocked", True),
    ("Security checkpoint", True),
    ("A perfectly ordinary short note.", False),
    ("x" * (main.CHALLENGE_TEXT_MAX_CHARS - 1 - len("access denied")) + "access denied", True),
    ("x" * (main.CHALLENGE_TEXT_MAX_CHARS + 1 - len("access denied")) + "access denied", False),
])
def test_looks_like_challenge_text(text, expected):
    assert main.looks_like_challenge_text(text) is expected


def test_the_boundaries_are_exact():
    marker = "access denied"
    assert len("a" * (2999 - len(marker)) + marker) == 2999
    assert main.looks_like_challenge_text("a" * (2999 - len(marker)) + marker) is True
    assert main.looks_like_challenge_text("a" * (3001 - len(marker)) + marker) is False
    assert main.CHALLENGE_TEXT_MAX_CHARS == 3000


def test_the_challenge_phrases_are_things_a_person_would_see_not_markup():
    assert all("/" not in p and "<" not in p and "-" not in p.replace(" ", "") for p in main._CHALLENGE_TEXT_PHRASES)


def test_the_playwright_check_and_its_markers_are_unchanged():
    assert main._looks_like_block_page(CF_SCRIPT) is True
    assert main._looks_like_block_page("<html>Just a moment...</html>") is True
    assert main._looks_like_block_page("<p>An ordinary page</p>") is False
    assert "/cdn-cgi/challenge-platform" in main._BLOCK_PAGE_MARKERS
    assert len(main._BLOCK_PAGE_MARKERS) == 9


# ------------------------------------------------------------------
# B. A robots problem never crashes a scan
# ------------------------------------------------------------------

def test_a_parser_that_raises_is_answered_as_unreachable_not_a_crash(monkeypatch):
    def boom(*_a, **_k):
        raise RuntimeError("parser blew up")

    monkeypatch.setattr(main, "access_for", boom)
    cache = main.RobotsCache(fetch=FakeRobotsFetch(default=(200, "User-agent: *\nDisallow: /\n")))
    assert cache.access("https://example.com/p") == ACCESS_UNREACHABLE


def test_a_memory_error_is_not_swallowed(monkeypatch):
    def boom(*_a, **_k):
        raise MemoryError

    monkeypatch.setattr(main, "access_for", boom)
    cache = main.RobotsCache(fetch=FakeRobotsFetch(default=(200, "")))
    with pytest.raises(MemoryError):
        cache.access("https://example.com/p")


# ------------------------------------------------------------------
# C. A UTF-8 BOM in a JSON body, as httpx's own .json() tolerated
# ------------------------------------------------------------------

def test_a_json_policy_with_a_bom_is_still_read(monkeypatch):
    body = '﻿{"article": {"body": "' + ("<p>Retention is 30 days.</p>" * 40) + '"}}'
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", lambda _u: raw(text=body, content_type="application/json"))
    text = main.scrape_url(URL, None, 60000)
    assert text and "Retention is 30 days." in text


# ------------------------------------------------------------------
# D. The curl command line, run against nothing here (see test_curl_real.py)
# ------------------------------------------------------------------

def test_the_curl_command_has_globoff_and_no_compression(curl):
    main.fetch_raw(URL, http_get=refused)
    args = curl.calls[0][0]
    assert "--globoff" in args
    assert "--compressed" not in args
    assert not any("accept-encoding" in a.lower() for a in args)


def test_a_url_that_makes_subprocess_raise_value_error_is_a_failed_curl_not_a_crash(monkeypatch):
    monkeypatch.setattr(main.shutil, "which", lambda _n: "/usr/bin/curl")
    monkeypatch.setattr(main.subprocess, "run", FakeCurl(raises=ValueError("embedded null byte")))
    with pytest.raises(httpx.HTTPStatusError):
        main.fetch_raw(URL, http_get=refused)


# ------------------------------------------------------------------
# E. robots.txt is UTF-8 whatever charset the server announces
# ------------------------------------------------------------------

def test_a_bom_file_served_as_latin1_is_still_read_as_utf8():
    body = b"\xef\xbb\xbfUser-agent: *\nDisallow: /\n"
    mis_decoded = body.decode("iso-8859-1")
    assert mis_decoded.startswith("ï»¿")

    def fetch(url):
        return main.RawFetch(url=url, status=200, content_type="text/plain; charset=iso-8859-1",
                             text=mis_decoded, client="httpx", content=body)

    assert main.RobotsCache(fetch=fetch).access("https://example.com/privacy") == ACCESS_DISALLOWED


def test_httpx_and_curl_both_carry_the_raw_bytes(monkeypatch, curl):
    page = "<html><body>café</body></html>"
    handler = lambda request: httpx.Response(200, content=page.encode("utf-8"), headers={"content-type": "text/html; charset=iso-8859-1"})  # noqa: E731
    real_client = httpx.Client
    monkeypatch.setattr(main.httpx, "Client", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    got = main._httpx_fetch("https://example.com/p")
    assert got.content == page.encode("utf-8")

    curl.body = page
    assert main.fetch_raw(URL, http_get=refused).content == page.encode("utf-8")


# ------------------------------------------------------------------
# F. Only a page fetch writes the curl-first memory
# ------------------------------------------------------------------

def test_a_robots_txt_fetch_never_writes_the_memory(curl):
    result = main.fetch_raw("https://example.com/robots.txt", http_get=CountingHttpx(status_error(403)), remember=False)
    assert result.client == "curl"
    assert main._CURL_FIRST_HOSTS == set()

    page = CountingHttpx()
    assert main.fetch_raw("https://example.com/privacy", http_get=page).client == "httpx"
    assert page.calls == ["https://example.com/privacy"]


def test_the_robots_cache_does_not_write_the_memory(monkeypatch, curl):
    monkeypatch.setattr(main, "_httpx_fetch", lambda url: (_ for _ in ()).throw(status_error(403, url)))
    curl.body, curl.content_type = "User-agent: *\nAllow: /\n", "text/plain"
    assert main.RobotsCache().access("https://example.com/privacy") == ACCESS_ALLOWED
    assert main._CURL_FIRST_HOSTS == set()


def test_a_robots_txt_fetch_still_reads_the_memory(curl):
    main.fetch_raw("https://example.com/privacy", http_get=CountingHttpx(status_error(403)))
    httpx_get = CountingHttpx()
    result = main.fetch_raw("https://example.com/robots.txt", http_get=httpx_get, remember=False)
    assert result.client == "curl" and httpx_get.calls == []


def test_a_failing_curl_on_a_remembered_host_is_not_forgotten_by_a_robots_fetch(curl):
    main.fetch_raw("https://example.com/privacy", http_get=CountingHttpx(status_error(403)))
    curl.status = 500
    main.fetch_raw("https://example.com/robots.txt", http_get=CountingHttpx(), remember=False)
    assert "https://example.com" in main._CURL_FIRST_HOSTS


# ------------------------------------------------------------------
# G. A redirect is checked against robots.txt too
# ------------------------------------------------------------------

def served_from(final_url):
    return lambda _u: main.RawFetch(url=final_url, status=200, content_type="text/html", text=POLICY_HTML, client="httpx")


def test_a_redirect_to_an_allowed_url_on_the_same_host_is_fine(monkeypatch):
    use_robots(monkeypatch, FakeRobotsFetch(default=(404, "")))
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", served_from("https://example.com/legal/privacy"))
    assert main.scrape_url(URL, None, 60000)


def test_a_redirect_to_a_disallowed_path_is_discarded_and_both_urls_are_named(monkeypatch):
    from loguru import logger

    use_robots(monkeypatch, FakeRobotsFetch({"https://example.com/robots.txt": (200, "User-agent: *\nDisallow: /private/\n")}))
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", served_from("https://example.com/private/policy"))
    lines: list[str] = []
    sink = logger.add(lambda m: lines.append(str(m)), level="WARNING")
    try:
        assert main.scrape_url(URL, None, 60000) is None
    finally:
        logger.remove(sink)
    assert any(URL in line and "https://example.com/private/policy" in line for line in lines)


def test_a_redirect_to_another_host_whose_robots_disallows_it_is_discarded(monkeypatch):
    fetch = FakeRobotsFetch({"https://elsewhere.example.org/robots.txt": DISALLOW_ALL})
    use_robots(monkeypatch, fetch)
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", served_from("https://elsewhere.example.org/policy"))
    assert main.scrape_url(URL, None, 60000) is None
    assert fetch.requested == ["https://elsewhere.example.org/robots.txt"]


def test_no_redirect_means_no_second_robots_lookup(monkeypatch):
    fetch = FakeRobotsFetch(default=(404, ""))
    use_robots(monkeypatch, fetch)
    monkeypatch.setattr(main, "_httpx_fetch_with_retries", served_from(URL))
    assert main.scrape_url(URL, None, 60000)
    assert fetch.requested == []


def test_httpx_records_the_final_url_after_redirects(monkeypatch):
    def handler(request):
        if request.url.path == "/a":
            return httpx.Response(302, headers={"location": "/b"})
        return httpx.Response(200, text="ok", headers={"content-type": "text/html"})

    real_client = httpx.Client
    monkeypatch.setattr(main.httpx, "Client", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))
    assert main._httpx_fetch("https://example.com/a").url == "https://example.com/b"


# ------------------------------------------------------------------
# H. A robots.txt request that gets no answer is asked once more
# ------------------------------------------------------------------
#
# On 21 Nov 2026 one ConnectTimeout on duckduckgo.com/robots.txt marked DuckDuckGo
# AI Chat "failing", a day after two clean reads. The scan is weekly, so one blip
# was a public mark for a week. Only "no answer at all" earns the second attempt.
# Any HTTP status is an answer and keeps the meaning robots.py gives it.

ROBOTS_URL = "https://example.com/robots.txt"
ALLOW_ALL = "User-agent: *\nAllow: /\n"
DISALLOW_PRIVACY = "User-agent: *\nDisallow: /privacy\n"


def timed_out() -> httpx.ConnectTimeout:
    return httpx.ConnectTimeout("timed out")


class ScriptedHttpx:
    """
    Stands in for one httpx attempt. Plays back one outcome per attempt, in order:
    an exception is raised, a number is that HTTP status, text is a 200 with that
    body. Records the URL and the timeout of every attempt (None is httpx's usual one).
    """

    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.attempts: list[tuple[str, float | None]] = []

    def __call__(self, url, timeout=None):
        self.attempts.append((url, timeout))
        # Past the end of the script the host is silent. Every test counts attempts.
        outcome = self.outcomes.pop(0) if self.outcomes else timed_out()
        if isinstance(outcome, BaseException):
            raise outcome
        if isinstance(outcome, int):
            raise status_error(outcome, url)
        return main.RawFetch(url=url, status=200, content_type="text/plain", text=outcome, client="httpx")


def robots_cache(http: ScriptedHttpx, waits: list[float]) -> main.RobotsCache:
    """A cache on the real robots.txt fetch. Only httpx itself and the waiting are replaced."""
    return main.RobotsCache(fetch=lambda url: main._robots_fetch(url, http_get=http, sleep=waits.append))


def test_one_timeout_then_an_answer_means_the_page_is_fetched(monkeypatch, page_requests):
    http, waits = ScriptedHttpx(timed_out(), ALLOW_ALL), []
    monkeypatch.setattr(main, "ROBOTS", robots_cache(http, waits))

    text = main.scrape_document(URL, "httpx", 60000)

    assert text and text.startswith("# Privacy")
    assert page_requests == [f"httpx {URL}"]
    assert [url for url, _timeout in http.attempts] == [ROBOTS_URL, ROBOTS_URL]
    assert len(waits) == 1 and waits[0] > 0  # it waits before it asks again


def test_the_answer_to_the_second_attempt_is_obeyed_like_any_other(monkeypatch, page_requests):
    # A timeout is never permission: what the site says next still decides.
    http = ScriptedHttpx(timed_out(), DISALLOW_PRIVACY)
    cache = robots_cache(http, [])
    monkeypatch.setattr(main, "ROBOTS", cache)

    assert main.robots_gate(target(), cache) == (ACCESS_DISALLOWED, URL)
    assert main.scrape_document(URL, "httpx", 60000) is None
    assert page_requests == []
    assert len(http.attempts) == 2


def test_no_answer_on_either_attempt_is_still_unreachable_and_nothing_is_fetched(monkeypatch, page_requests):
    http, waits = ScriptedHttpx(timed_out(), timed_out()), []
    cache = robots_cache(http, waits)
    monkeypatch.setattr(main, "ROBOTS", cache)

    assert main.robots_gate(target(), cache) == (ACCESS_UNREACHABLE, URL)
    assert main.scrape_document(URL, "httpx", 60000) is None
    assert page_requests == []
    assert len(http.attempts) == 2  # the second attempt is the last one
    assert len(waits) == 1


@pytest.mark.parametrize("error", [
    httpx.ConnectTimeout("timed out"), httpx.ReadTimeout("slow"), httpx.ConnectError("refused"),
    httpx.ReadError("connection reset"), httpx.RemoteProtocolError("server disconnected without a response"),
], ids=["connect-timeout", "read-timeout", "connect-error", "read-error", "dropped"])
def test_every_kind_of_no_answer_is_asked_once_more(error):
    http = ScriptedHttpx(error, DISALLOW_PRIVACY)
    # Disallowed can only come from reading the second answer.
    assert robots_cache(http, []).access(URL) == ACCESS_DISALLOWED
    assert len(http.attempts) == 2


@pytest.mark.parametrize("status, verdict", [
    (400, ACCESS_ALLOWED), (401, ACCESS_ALLOWED), (404, ACCESS_ALLOWED), (410, ACCESS_ALLOWED), (429, ACCESS_ALLOWED),
    (500, ACCESS_UNREACHABLE), (502, ACCESS_UNREACHABLE), (503, ACCESS_UNREACHABLE), (504, ACCESS_UNREACHABLE),
])
def test_any_http_status_is_an_answer_and_is_never_asked_again(curl, status, verdict):
    http, waits = ScriptedHttpx(status, ALLOW_ALL), []
    assert robots_cache(http, waits).access(URL) == verdict
    assert len(http.attempts) == 1
    assert waits == []
    assert curl.calls == []


@pytest.mark.parametrize("error", [
    httpx.TooManyRedirects("redirect loop"), httpx.DecodingError("bad gzip"),
    httpx.UnsupportedProtocol("not http"), httpx.LocalProtocolError("our own mistake"), RuntimeError("anything else"),
], ids=["redirect-loop", "undecodable", "not-http", "our-mistake", "other"])
def test_an_error_that_is_not_silence_is_unreachable_at_once_as_before(error):
    http, waits = ScriptedHttpx(error, ALLOW_ALL), []
    assert robots_cache(http, waits).access(URL) == ACCESS_UNREACHABLE
    assert len(http.attempts) == 1
    assert waits == []


# What the second attempt brings, after a first that timed out. Nothing about it
# is special: a 5xx or more silence is never permission, and a 4xx means what it
# always meant.
SECOND_ATTEMPTS = [
    (timed_out(), ACCESS_UNREACHABLE),
    (httpx.ReadTimeout("slow"), ACCESS_UNREACHABLE),
    (httpx.ConnectError("refused"), ACCESS_UNREACHABLE),
    (httpx.RemoteProtocolError("server disconnected without a response"), ACCESS_UNREACHABLE),
    (RuntimeError("anything else"), ACCESS_UNREACHABLE),
    (500, ACCESS_UNREACHABLE),
    (503, ACCESS_UNREACHABLE),
    (404, ACCESS_ALLOWED),
    (429, ACCESS_ALLOWED),
    (ALLOW_ALL, ACCESS_ALLOWED),
    (DISALLOW_PRIVACY, ACCESS_DISALLOWED),
]
SECOND_ATTEMPT_IDS = ["timeout", "read-timeout", "refused", "dropped", "other-error", "500", "503", "404", "429",
                      "allows", "disallows"]


@pytest.mark.parametrize("second, verdict", SECOND_ATTEMPTS, ids=SECOND_ATTEMPT_IDS)
def test_the_second_attempt_means_what_a_first_one_would(second, verdict):
    http = ScriptedHttpx(timed_out(), second)
    assert robots_cache(http, []).access(URL) == verdict
    assert len(http.attempts) == 2  # never a third


@pytest.mark.parametrize("second, _verdict", SECOND_ATTEMPTS, ids=SECOND_ATTEMPT_IDS)
def test_a_timeout_never_runs_curl(curl, second, _verdict):
    http = ScriptedHttpx(timed_out(), second)
    robots_cache(http, []).access(URL)
    assert len(http.attempts) == 2
    assert curl.calls == []


def test_the_wait_comes_between_the_two_attempts():
    order: list[str] = []
    http = ScriptedHttpx(timed_out(), ALLOW_ALL)

    def attempt(url, timeout=None):
        order.append("ask")
        return http(url, timeout)

    main._robots_fetch(ROBOTS_URL, http_get=attempt, sleep=lambda _seconds: order.append("wait"))
    assert order == ["ask", "wait", "ask"]


def test_curl_runs_once_at_most_even_on_a_host_where_it_goes_first(curl):
    # A host that refused httpx and served curl is tried with curl first for the
    # rest of the run. The second attempt is httpx alone: curl is not run again.
    main.fetch_raw("https://example.com/one", http_get=CountingHttpx(status_error(403)))
    assert "https://example.com" in main._CURL_FIRST_HOSTS
    curl.status = 500  # curl stops working on that host
    already = len(curl.calls)

    http = ScriptedHttpx(timed_out(), timed_out())
    assert robots_cache(http, []).access(URL) == ACCESS_UNREACHABLE
    assert len(curl.calls) - already == 1
    assert len(http.attempts) == 2


def test_a_403_on_the_second_attempt_still_gets_its_one_curl_attempt(curl):
    # curl runs because of the 403, as for any robots.txt, never because of the timeout.
    http = ScriptedHttpx(timed_out(), 403)
    curl.body, curl.content_type = DISALLOW_PRIVACY, "text/plain"
    assert robots_cache(http, []).access(URL) == ACCESS_DISALLOWED
    assert len(http.attempts) == 2
    assert [call[0][-1] for call in curl.calls] == [ROBOTS_URL]


def test_a_host_that_recovered_is_still_looked_up_once_per_run():
    http = ScriptedHttpx(timed_out(), "User-agent: *\nDisallow: /tools/\n")
    cache = robots_cache(http, [])
    assert cache.access("https://example.com/privacy") == ACCESS_ALLOWED
    assert cache.access("https://example.com/tools/x") == ACCESS_DISALLOWED
    assert cache.access("https://example.com/legal/terms") == ACCESS_ALLOWED
    assert len(http.attempts) == 2  # one lookup: the timeout, then the answer


def test_a_host_that_never_answered_is_not_asked_or_waited_for_again():
    http, waits = ScriptedHttpx(timed_out(), timed_out()), []
    cache = robots_cache(http, waits)
    for path in ("privacy", "legal/terms", "dpa"):
        assert cache.access(f"https://example.com/{path}") == ACCESS_UNREACHABLE
    assert len(http.attempts) == 2
    assert len(waits) == 1


def test_only_the_second_attempt_is_given_a_timeout_of_its_own():
    http = ScriptedHttpx(timed_out(), timed_out())
    robots_cache(http, []).access(URL)

    (_, first_timeout), (_, second_timeout) = http.attempts
    assert first_timeout is None  # the first attempt is the one the scanner always made
    assert 0 < second_timeout < 30


def test_a_silent_host_with_two_addresses_adds_under_fifteen_seconds(monkeypatch):
    # httpx gives its connect timeout to every address a name resolves to, one
    # after another, so what a host that never answers costs grows with its
    # addresses. Most hosts we scan have one or two (58 of 80, counted on 23 Nov 2026).
    # The real client, down to a fake socket that never connects: no network.
    connect_timeouts: list[float] = []

    class SilentSocket:
        def __init__(self, *_args, **_kwargs):
            self.timeout = None

        def settimeout(self, seconds):
            self.timeout = seconds

        def connect(self, _address):
            connect_timeouts.append(self.timeout)
            raise TimeoutError("timed out")

        def close(self):
            pass

    two_addresses = [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 443)) for ip in ("192.0.2.1", "192.0.2.2")
    ]
    monkeypatch.setattr(socket, "getaddrinfo", lambda *_args, **_kwargs: two_addresses)
    monkeypatch.setattr(socket, "socket", SilentSocket)
    waits: list[float] = []
    monkeypatch.setattr(main.time, "sleep", waits.append)

    assert main.RobotsCache().access(URL) == ACCESS_UNREACHABLE

    assert connect_timeouts[:2] == [30, 30]  # the first attempt, as it always was
    assert len(connect_timeouts) == 4  # and one more attempt, at both addresses
    assert sum(waits) + sum(connect_timeouts[2:]) <= 15


def httpx_client_recording_timeouts(monkeypatch, handler) -> list[float]:
    """The real httpx client on a fake transport. Returns the timeout of each client built."""
    timeouts: list[float] = []
    real_client = httpx.Client

    def client(**kw):
        timeouts.append(kw["timeout"])
        return real_client(transport=httpx.MockTransport(handler), **kw)

    monkeypatch.setattr(main.httpx, "Client", client)
    return timeouts


def test_a_page_request_keeps_its_thirty_second_timeout(monkeypatch):
    ok = lambda request: httpx.Response(200, text="ok", headers={"content-type": "text/html"})  # noqa: E731
    timeouts = httpx_client_recording_timeouts(monkeypatch, ok)
    main._httpx_fetch("https://example.com/p")
    main._httpx_fetch_with_retries("https://example.com/p")
    assert timeouts == [30, 30]


def test_with_nothing_injected_the_scanner_still_waits_and_asks_again_under_the_same_name(monkeypatch):
    # The scanner's own wiring, down to the httpx client it builds.
    answers = [timed_out(), httpx.Response(200, text=DISALLOW_PRIVACY, headers={"content-type": "text/plain"})]

    def handler(request):
        assert request.headers["user-agent"] == UA  # the same name on both attempts
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    timeouts = httpx_client_recording_timeouts(monkeypatch, handler)
    waits: list[float] = []
    monkeypatch.setattr(main.time, "sleep", waits.append)

    assert main.RobotsCache().access(URL) == ACCESS_DISALLOWED
    assert len(timeouts) == 2 and timeouts[0] == 30
    assert 0 < timeouts[1] < 30
    # time.sleep is looked up when the wait happens, so a test that replaces it never really waits.
    assert len(waits) == 1
