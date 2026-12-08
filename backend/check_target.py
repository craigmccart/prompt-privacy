"""
check_target.py — can the scanner read this page?
=================================================

Answers that question without a model call or a database. For each URL it prints
the robots.txt verdict, which client fetched the page (httpx, or curl after a
403) or how it was refused, the HTTP status, how many characters of text the
scanner extracted, and whether an optional guard phrase is present.

It uses the scanner's own code (ScrapeTarget validation, the robots check, the
raw fetch and the text extraction in main.py), so its answer is the scanner's
answer. It holds no secrets and needs none.

USAGE
-----
    python backend/check_target.py --url URL [--guard TEXT] [--url URL [--guard TEXT]] ...

URLs can also come from the environment variable PROBE_URLS, one per line, with
an optional guard after a tab or " | ". That is how the manual workflow
.github/workflows/scanner-probe.yml passes them in, so that what someone types
into a form is never pasted into a shell script.

Exit code 0 if every URL was readable, 1 otherwise. It waits 5 seconds between
requests to the same host (the scanner's own second attempt at a robots.txt that
gave no answer comes after 3).

COMPARING TWO NETWORKS
----------------------
A vendor can serve different text to different places. For each page it reads,
the tool prints the content hash the weekly scan would store. Run it from two
networks: the same hash means the same text.

If the environment variable PROBE_SAVE_DIR names a folder, the extracted text of
each page is also written there, as NN-host.txt, so a difference can be read
line by line. The manual workflow uploads that folder as an artifact.
"""

from __future__ import annotations

import argparse
import os
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx
from pydantic import ValidationError

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import main as scanner  # noqa: E402
from robots import ACCESS_ALLOWED  # noqa: E402
from schemas import ScrapeTarget  # noqa: E402

#: Seconds to wait before a second request to the same host.
HOST_DELAY_SECONDS = 5
#: A form field is untrusted input, and each URL costs at least 5 seconds.
MAX_PROBES = 20
#: Same ceiling the scanner uses for one document.
MAX_LENGTH = 60000
#: The only characters of a URL's host that may appear in a saved file's name.
_FILE_NAME_CHARS = frozenset("abcdefghijklmnopqrstuvwxyz0123456789.-")


@dataclass(frozen=True)
class Probe:
    url: str
    guard: str | None = None


# ------------------------------------------------------------------
# Reading the input
# ------------------------------------------------------------------

class _Collect(argparse.Action):
    """--url starts a probe; --guard belongs to the --url before it."""

    def __call__(self, parser, namespace, values, option_string=None):
        probes: list[list] = namespace.probes
        if self.dest == "url":
            probes.append([values, None])
            return
        if not probes:
            parser.error("--guard must come after the --url it belongs to")
        if probes[-1][1] is not None:
            parser.error("each --url takes at most one --guard")
        probes[-1][1] = values


def parse_args(argv: list[str]) -> list[Probe]:
    parser = argparse.ArgumentParser(
        description="Can the scanner read this page? No model call, no database.",
        epilog="URLs may also be given in PROBE_URLS, one per line, with an optional guard after a tab or ' | '.",
    )
    parser.add_argument("--url", action=_Collect, metavar="URL", help="a page to check (repeatable)")
    parser.add_argument("--guard", action=_Collect, metavar="TEXT", help="text the page must contain")
    parser.set_defaults(probes=[])
    namespace = parser.parse_args(argv)
    return [Probe(url.strip(), guard) for url, guard in namespace.probes]


def parse_probe_urls(text: str) -> list[Probe]:
    """One URL per line. A guard follows after a tab or ' | '. Blank lines and # comments are skipped."""
    probes: list[Probe] = []
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        guard = None
        if "\t" in line:
            line, guard = line.split("\t", 1)
        elif " | " in line:
            line, guard = line.split(" | ", 1)
        guard = guard.strip() if guard else None
        probes.append(Probe(line.strip(), guard or None))
    return probes


def collect_probes(argv: list[str]) -> list[Probe]:
    probes = parse_args(argv) + parse_probe_urls(os.environ.get("PROBE_URLS", ""))
    if not probes:
        print("No URLs given. Use --url, or set PROBE_URLS.", file=sys.stderr)
        raise SystemExit(2)
    return probes[:MAX_PROBES]


# ------------------------------------------------------------------
# Checking
# ------------------------------------------------------------------

def _safe(value: str) -> str:
    """Printable on one line, so input can never forge a workflow command."""
    return ascii(value)[1:-1]


def saved_name(index: int, url: str) -> str:
    """
    The file name for a probe's saved text: its position and its host.

    The URL is untrusted input, so nothing from it reaches the file system except
    lower-case letters, digits, dots and hyphens from the host name, cut to 60
    characters. There is no path separator to escape the folder with, and a
    user name, password or port in the URL is left out.
    """
    try:
        host = (urlsplit(url).hostname or "").lower()
    except ValueError:
        host = ""
    slug = "".join(ch if ch in _FILE_NAME_CHARS else "-" for ch in host).strip(".-")[:60]
    return f"{index:02d}-{slug or 'page'}.txt"


def _check(
    probe: Probe,
    robots: "scanner.RobotsCache",
    fetch: Callable[[str], "scanner.RawFetch"],
    out: Callable[[str], None],
    save: Callable[[str], str] | None = None,
) -> bool:
    out(f"URL: {_safe(probe.url)}")

    def fail(reason: str) -> bool:
        out(f"  result: NOT READABLE ({reason})")
        return False

    try:
        target = ScrapeTarget(id=0, model_name="probe", url=probe.url, content_must_contain=probe.guard)
    except (ValidationError, ValueError):
        return fail("not a valid http or https URL")

    verdict = robots.access(target.url)
    out(f"  robots.txt: {verdict}")
    if verdict != ACCESS_ALLOWED:
        return fail("robots.txt does not let the scanner read it" if verdict == "disallowed"
                    else "robots.txt could not be read, so the scanner would not fetch it")

    try:
        scanner.clear_curl_failure()
        fetched = fetch(target.url)
    except httpx.HTTPStatusError as e:
        code = e.response.status_code
        out(f"  fetched by: refused (HTTP {code})")
        out(f"  status: {code}")
        why = f"refused with HTTP {code}"
        if code == 403:
            # The fetch layer says why its one curl attempt did not help, e.g.
            # a status of its own, a challenge page, or no curl installed.
            why += f", and the curl retry did not help: {scanner.last_curl_failure() or 'no reason recorded'}"
        return fail(why)
    except httpx.RequestError as e:
        out(f"  fetched by: no response ({type(e).__name__})")
        return fail("no response")

    out(f"  fetched by: {fetched.client}")
    out(f"  status: {fetched.status}")

    # The scanner discards a page that came from a redirect robots.txt disallows.
    if scanner.redirect_verdict(target.url, fetched, robots) != ACCESS_ALLOWED:
        out(f"  redirected to: {_safe(fetched.url)}")
        return fail("it redirected to a URL robots.txt does not allow, so the scanner would discard it")

    text = scanner.extract_policy_text(fetched, MAX_LENGTH)
    length = len(text) if text else 0
    out(f"  extracted: {length} chars")
    if text:
        # The same fingerprint the weekly scan stores. Two runs that print the
        # same value read the same text, whatever network each ran on.
        out(f"  content hash: {scanner._content_hash(text)}")
        if save is not None:
            out(f"  saved as: {save(text)}")

    ok = True
    reason = ""
    if not text:
        ok, reason = False, "no usable text extracted"
    elif length < scanner.MIN_DOCUMENT_CHARS:
        ok, reason = False, f"too short, the scanner skips anything under {scanner.MIN_DOCUMENT_CHARS} chars"

    if target.content_must_contain:
        present = bool(text) and target.content_must_contain.lower() in text.lower()
        out(f"  guard {_safe(repr(target.content_must_contain))}: {'present' if present else 'MISSING'}")
        if not present and ok:
            ok, reason = False, "guard phrase is missing"

    if not ok:
        return fail(reason)
    out("  result: READABLE")
    return True


def run(
    probes: list[Probe],
    *,
    fetch: Callable[[str], "scanner.RawFetch"] | None = None,
    robots_fetch: Callable[[str], "scanner.RawFetch"] | None = None,
    sleep: Callable[[float], None] = time.sleep,
    out: Callable[[str], None] = print,
    save_dir: str | None = None,
) -> int:
    """
    Check every probe. Returns the exit code: 0 if all were readable, else 1.

    With save_dir, the text extracted from each page is also written there, one
    file per probe, so what two networks were served can be compared line by line.
    """
    seen_hosts: set[str] = set()
    if save_dir:
        os.makedirs(save_dir, exist_ok=True)

    def polite(request: Callable[[str], "scanner.RawFetch"]) -> Callable[[str], "scanner.RawFetch"]:
        def wrapped(url: str):
            host = urlsplit(url).netloc.lower()
            if host in seen_hosts:
                sleep(HOST_DELAY_SECONDS)
            seen_hosts.add(host)
            return request(url)
        return wrapped

    page_fetch = polite(fetch or scanner.fetch_raw)
    robots = scanner.RobotsCache(fetch=polite(robots_fetch or fetch or scanner._robots_fetch))

    def saver(index: int, url: str) -> Callable[[str], str] | None:
        if not save_dir:
            return None

        def write(text: str) -> str:
            name = saved_name(index, url)
            with open(os.path.join(save_dir, name), "w", encoding="utf-8", newline="\n") as handle:
                handle.write(text)
            return name
        return write

    all_ok = True
    for index, probe in enumerate(probes, 1):
        if not _check(probe, robots, page_fetch, out, saver(index, probe.url)):
            all_ok = False
    out("")
    out(f"{'All readable.' if all_ok else 'At least one URL was not readable.'}")
    return 0 if all_ok else 1


def cli(argv: list[str] | None = None) -> int:
    probes = collect_probes(sys.argv[1:] if argv is None else argv)
    return run(probes, save_dir=os.environ.get("PROBE_SAVE_DIR") or None)


if __name__ == "__main__":
    sys.exit(cli())
