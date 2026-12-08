"""
test_check_target.py — proves the "can the scanner read this page?" tool
=========================================================================

Run:  python -m pytest backend/test_check_target.py -q

check_target.py answers with the scanner's own robots check, fetch and text
extraction. These tests cover how it reads its input and how it exits. The fetch
is injected, so there is no network, no curl, no database and no model.
"""

from __future__ import annotations

import sys
from pathlib import Path

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_target  # noqa: E402
import main  # noqa: E402

PAGE = "<html><body><main><h1>Privacy</h1><p>" + "We keep prompts for 30 days. " * 80 + "</p></main></body></html>"


def status_error(code: int, url: str) -> httpx.HTTPStatusError:
    request = httpx.Request("GET", url)
    return httpx.HTTPStatusError(f"HTTP {code}", request=request, response=httpx.Response(code, request=request))


class FakeWeb:
    """Serves pages and robots.txt files from a dict. Records every request."""

    def __init__(self, pages=None, robots=None, client="httpx"):
        self.pages, self.robots, self.client = pages or {}, robots or {}, client
        self.requested: list[str] = []

    def __call__(self, url: str) -> main.RawFetch:
        self.requested.append(url)
        table = self.robots if url.endswith("/robots.txt") else self.pages
        entry = table.get(url, (404, "", "text/html"))
        status, text, content_type = entry
        if status is None:
            raise httpx.ConnectError("no route")
        if status >= 400:
            raise status_error(status, url)
        return main.RawFetch(url=url, status=status, content_type=content_type, text=text, client=self.client)


def run(probes, web, sleeps=None, lines=None):
    out = [] if lines is None else lines
    code = check_target.run(
        probes, fetch=web, sleep=(sleeps.append if sleeps is not None else (lambda _s: None)), out=out.append,
    )
    return code, "\n".join(out)


# ------------------------------------------------------------------
# Reading the input
# ------------------------------------------------------------------

def test_url_and_guard_pairs_are_read_in_order():
    probes = check_target.parse_args([
        "--url", "https://a.example/p", "--guard", "Acme",
        "--url", "https://b.example/p",
        "--url=https://c.example/p", "--guard=Gamma",
    ])
    assert [(p.url, p.guard) for p in probes] == [
        ("https://a.example/p", "Acme"),
        ("https://b.example/p", None),
        ("https://c.example/p", "Gamma"),
    ]


def test_a_guard_with_no_url_before_it_is_an_error():
    with pytest.raises(SystemExit):
        check_target.parse_args(["--guard", "Acme", "--url", "https://a.example/p"])


def test_two_guards_for_one_url_is_an_error():
    with pytest.raises(SystemExit):
        check_target.parse_args(["--url", "https://a.example/p", "--guard", "A", "--guard", "B"])


def test_probe_urls_one_per_line_with_an_optional_guard():
    text = (
        "https://a.example/p\n"
        "\n"
        "# a comment\n"
        "https://b.example/p\tAcme Corp\n"
        "https://c.example/p | Gamma\r\n"
        "  https://d.example/p  \n"
    )
    probes = check_target.parse_probe_urls(text)
    assert [(p.url, p.guard) for p in probes] == [
        ("https://a.example/p", None),
        ("https://b.example/p", "Acme Corp"),
        ("https://c.example/p", "Gamma"),
        ("https://d.example/p", None),
    ]


def test_the_environment_variable_is_used_when_no_urls_are_given(monkeypatch):
    monkeypatch.setenv("PROBE_URLS", "https://a.example/p | Acme\nhttps://b.example/p")
    probes = check_target.collect_probes([])
    assert [(p.url, p.guard) for p in probes] == [("https://a.example/p", "Acme"), ("https://b.example/p", None)]


def test_arguments_and_the_environment_variable_are_both_used(monkeypatch):
    monkeypatch.setenv("PROBE_URLS", "https://b.example/p")
    probes = check_target.collect_probes(["--url", "https://a.example/p"])
    assert [p.url for p in probes] == ["https://a.example/p", "https://b.example/p"]


def test_no_urls_at_all_is_an_error(monkeypatch):
    monkeypatch.delenv("PROBE_URLS", raising=False)
    with pytest.raises(SystemExit):
        check_target.collect_probes([])


def test_the_number_of_urls_is_capped(monkeypatch):
    monkeypatch.setenv("PROBE_URLS", "\n".join(f"https://h{i}.example/p" for i in range(check_target.MAX_PROBES + 5)))
    assert len(check_target.collect_probes([])) == check_target.MAX_PROBES


# ------------------------------------------------------------------
# Answers and exit codes
# ------------------------------------------------------------------

def test_a_readable_page_exits_zero_and_reports_the_facts():
    url = "https://a.example/privacy"
    web = FakeWeb(pages={url: (200, PAGE, "text/html")})
    code, text = run([check_target.Probe(url, "prompts")], web)

    assert code == 0
    assert "robots.txt: allowed" in text
    assert "fetched by: httpx" in text
    assert "status: 200" in text
    assert "extracted: " in text and " chars" in text
    assert "guard" in text and "present" in text
    assert "READABLE" in text


def test_a_page_fetched_by_curl_says_so():
    url = "https://a.example/privacy"
    web = FakeWeb(pages={url: (200, PAGE, "text/html")}, client="curl")
    code, text = run([check_target.Probe(url, None)], web)
    assert code == 0
    assert "fetched by: curl" in text


def test_a_missing_guard_phrase_is_not_readable():
    url = "https://a.example/privacy"
    web = FakeWeb(pages={url: (200, PAGE, "text/html")})
    code, text = run([check_target.Probe(url, "no such phrase")], web)
    assert code == 1
    assert "MISSING" in text and "NOT READABLE" in text


def test_a_refusal_exits_one_and_says_what_the_server_said():
    url = "https://a.example/privacy"
    web = FakeWeb(pages={url: (403, "", "text/html")})
    code, text = run([check_target.Probe(url, None)], web)
    assert code == 1
    assert "refused" in text and "403" in text


def test_a_robots_disallow_means_the_page_is_never_requested():
    url = "https://a.example/privacy"
    web = FakeWeb(pages={url: (200, PAGE, "text/html")}, robots={"https://a.example/robots.txt": (200, "User-agent: *\nDisallow: /\n", "text/plain")})
    code, text = run([check_target.Probe(url, None)], web)
    assert code == 1
    assert "robots.txt: disallowed" in text
    assert url not in web.requested


def test_an_unreadable_robots_txt_means_the_page_is_never_requested():
    url = "https://a.example/privacy"
    web = FakeWeb(pages={url: (200, PAGE, "text/html")}, robots={"https://a.example/robots.txt": (503, "", "text/plain")})
    code, text = run([check_target.Probe(url, None)], web)
    assert code == 1
    assert "robots.txt: unreachable" in text
    assert url not in web.requested


def test_a_thin_page_is_not_readable_because_the_scanner_would_skip_it():
    url = "https://a.example/privacy"
    web = FakeWeb(pages={url: (200, "<html><body><main>Loading...</main></body></html>", "text/html")})
    code, text = run([check_target.Probe(url, None)], web)
    assert code == 1
    assert "too short" in text.lower()


def test_an_invalid_url_is_reported_and_never_fetched():
    web = FakeWeb()
    code, text = run([check_target.Probe("javascript:alert(1)", None), check_target.Probe("file:///etc/passwd", None)], web)
    assert code == 1
    assert web.requested == []
    assert text.count("NOT READABLE") == 2


def test_exit_is_one_if_any_url_fails_and_every_url_is_still_tried():
    good, bad = "https://a.example/privacy", "https://b.example/privacy"
    web = FakeWeb(pages={good: (200, PAGE, "text/html"), bad: (404, "", "text/html")})
    code, text = run([check_target.Probe(bad, None), check_target.Probe(good, None)], web)
    assert code == 1
    assert text.count("READABLE") == 2  # one READABLE and one NOT READABLE


def test_output_lines_cannot_forge_a_workflow_command():
    web = FakeWeb()
    _code, text = run([check_target.Probe("::error::boom\nhttps://x.example", None)], web)
    assert not any(line.startswith("::") for line in text.splitlines())


# ------------------------------------------------------------------
# Politeness
# ------------------------------------------------------------------

def test_it_waits_five_seconds_between_requests_to_the_same_host():
    one, two = "https://a.example/one", "https://a.example/two"
    web = FakeWeb(pages={one: (200, PAGE, "text/html"), two: (200, PAGE, "text/html")})
    sleeps: list[float] = []
    run([check_target.Probe(one, None), check_target.Probe(two, None)], web, sleeps)

    # robots.txt, page one, page two: three requests to one host, two waits.
    assert web.requested == ["https://a.example/robots.txt", one, two]
    assert sleeps == [5, 5]


def test_it_does_not_wait_for_a_different_host():
    one, two = "https://a.example/one", "https://b.example/two"
    web = FakeWeb(pages={one: (200, PAGE, "text/html"), two: (200, PAGE, "text/html")})
    sleeps: list[float] = []
    run([check_target.Probe(one, None), check_target.Probe(two, None)], web, sleeps)
    # One wait per host (between its robots.txt and its page), none when moving to the other host.
    assert web.requested == ["https://a.example/robots.txt", one, "https://b.example/robots.txt", two]
    assert sleeps == [5, 5]


def test_a_403_says_why_the_curl_retry_did_not_help():
    url = "https://a.example/privacy"

    def fetch(target_url):
        if target_url.endswith("/robots.txt"):
            raise status_error(404, target_url)
        main._LAST_CURL_FAILURE = "curl got a challenge page, not the policy"
        raise status_error(403, target_url)

    code, text = run([check_target.Probe(url, None)], fetch)
    assert code == 1
    assert "challenge page" in text

    def fetch_status(target_url):
        if target_url.endswith("/robots.txt"):
            raise status_error(404, target_url)
        main._LAST_CURL_FAILURE = "curl was refused with HTTP 403"
        raise status_error(403, target_url)

    _code, text = run([check_target.Probe(url, None)], fetch_status)
    assert "refused with HTTP 403" in text and "challenge" not in text


def test_a_redirect_to_a_disallowed_url_is_not_readable_just_as_in_the_scanner():
    url, final = "https://a.example/privacy", "https://b.example/private/policy"

    def fetch(target_url):
        if target_url == "https://b.example/robots.txt":
            return main.RawFetch(url=target_url, status=200, content_type="text/plain",
                                 text="User-agent: *\nDisallow: /private/\n", client="httpx")
        if target_url.endswith("/robots.txt"):
            raise status_error(404, target_url)
        return main.RawFetch(url=final, status=200, content_type="text/html", text=PAGE, client="httpx")

    code, text = run([check_target.Probe(url, None)], fetch)
    assert code == 1
    assert "redirected to" in text and "NOT READABLE" in text


def test_a_redirect_to_an_allowed_url_is_readable():
    url, final = "https://a.example/privacy", "https://a.example/legal/privacy"

    def fetch(target_url):
        if target_url.endswith("/robots.txt"):
            raise status_error(404, target_url)
        return main.RawFetch(url=final, status=200, content_type="text/html", text=PAGE, client="httpx")

    code, _text = run([check_target.Probe(url, None)], fetch)
    assert code == 0


# ------------------------------------------------------------------
# Comparing two networks: the content hash and the saved text
# ------------------------------------------------------------------

def extracted_text(url: str) -> str:
    page = main.RawFetch(url=url, status=200, content_type="text/html", text=PAGE, client="httpx")
    return main.extract_policy_text(page, check_target.MAX_LENGTH)


def test_the_content_hash_printed_is_the_one_the_scan_stores():
    url = "https://a.example/privacy"
    _code, text = run([check_target.Probe(url, None)], FakeWeb(pages={url: (200, PAGE, "text/html")}))
    assert f"content hash: {main._content_hash(extracted_text(url))}" in text


def test_nothing_is_saved_unless_a_folder_is_given(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    url = "https://a.example/privacy"
    code, text = run([check_target.Probe(url, None)], FakeWeb(pages={url: (200, PAGE, "text/html")}))
    assert code == 0
    assert "saved as" not in text
    assert list(tmp_path.iterdir()) == []


def test_the_extracted_text_is_saved_one_file_per_probe(tmp_path):
    first, second = "https://a.example/privacy", "https://b.example/privacy"
    web = FakeWeb(pages={first: (200, PAGE, "text/html"), second: (200, PAGE, "text/html")})
    folder = tmp_path / "text"
    lines: list[str] = []
    code = check_target.run(
        [check_target.Probe(first, None), check_target.Probe(second, None)],
        fetch=web, sleep=lambda _s: None, out=lines.append, save_dir=str(folder),
    )
    assert code == 0
    assert sorted(p.name for p in folder.iterdir()) == ["01-a.example.txt", "02-b.example.txt"]
    assert (folder / "01-a.example.txt").read_text(encoding="utf-8") == extracted_text(first)
    assert "saved as: 01-a.example.txt" in "\n".join(lines)


def test_a_page_that_fails_its_guard_is_still_saved_so_it_can_be_read(tmp_path):
    url = "https://a.example/privacy"
    lines: list[str] = []
    code = check_target.run(
        [check_target.Probe(url, "a phrase that is not there")],
        fetch=FakeWeb(pages={url: (200, PAGE, "text/html")}), sleep=lambda _s: None, out=lines.append,
        save_dir=str(tmp_path),
    )
    assert code == 1
    assert "MISSING" in "\n".join(lines)
    assert [p.name for p in tmp_path.iterdir()] == ["01-a.example.txt"]


def test_a_refused_page_saves_nothing(tmp_path):
    url = "https://a.example/privacy"
    code = check_target.run(
        [check_target.Probe(url, None)],
        fetch=FakeWeb(pages={url: (403, "", "text/html")}), sleep=lambda _s: None, out=lambda _line: None,
        save_dir=str(tmp_path),
    )
    assert code == 1
    assert list(tmp_path.iterdir()) == []


def test_a_saved_file_is_named_after_its_position_and_host():
    assert check_target.saved_name(3, "https://Example.COM/privacy?x=1") == "03-example.com.txt"
    assert check_target.saved_name(12, "https://www.plaud.ai/pages/policy") == "12-www.plaud.ai.txt"
    assert check_target.saved_name(1, "not a url") == "01-page.txt"


def test_a_saved_file_name_leaves_out_credentials_and_the_port():
    assert check_target.saved_name(4, "https://user:pw@a.example:8443/x") == "04-a.example.txt"
    assert check_target.saved_name(5, "https://[not-an-address/x") == "05-page.txt"


@pytest.mark.parametrize("url", [
    "https://a.example/../../etc/passwd",
    "https://..%2f..%2fetc/passwd",
    "https://user:pw@a.example:8443/x",
    r"https://a.example\..\..\windows/x",
    "https://" + "a" * 300 + ".example/x",
    "https://\x00evil.example/x",
])
def test_a_saved_file_name_takes_nothing_from_the_url_that_could_leave_the_folder(url):
    name = check_target.saved_name(7, url)
    assert name.startswith("07-") and name.endswith(".txt")
    assert set(name) <= set("abcdefghijklmnopqrstuvwxyz0123456789.-")
    assert len(name) <= 3 + 60 + 4
