"""
robots.py — may the scanner read this page? (RFC 9309, no network)
=================================================================

PURPOSE
-------
The scanner identifies itself as PromptPrivacyBot. Before it requests a page it
reads the site's robots.txt and does what it says. This module is the reading
half: text in, a yes or no out. It is pure, like documents.py and
verification.py, so every rule can be tested without a network.

The fetching half (one robots.txt lookup per host per run) lives in main.py.

THE RULES (RFC 9309)
--------------------
1. Group selection. A group is one or more User-agent lines followed by its
   rules. The group that names our product token wins (case-insensitive match).
   If none does, the "*" group applies. If neither exists, everything is
   allowed. Several groups naming the same token are merged. A named group is
   never merged with the "*" group.
2. Longest matching rule wins. Length is that of the normalised pattern. On a
   tie between Allow and Disallow, Allow wins.
3. "*" matches any run of characters. "$" at the very end anchors the end of
   the path. Matching starts at the beginning of the path plus query.
4. An empty Disallow allows everything. An empty Allow matches nothing.
5. Percent-encoding is normalised on both sides before matching: unreserved
   characters are decoded, other escapes get upper-case hex, and non-ASCII is
   compared as UTF-8 percent-encoding.
6. Only the first 500 KiB is parsed.
7. What the HTTP status of the robots.txt request means:
       2xx          parse the body
       4xx          "unavailable": no restrictions
       5xx, or no   "unreachable": treat as disallowed for now. The scanner
       response     skips that target this run and tries again next week.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from urllib.parse import urlsplit

#: RFC 9309 section 2.5: a crawler must parse at least 500 KiB.
MAX_ROBOTS_BYTES = 500 * 1024
#: robots.txt is untrusted text from the site being scanned, so what scales with
#: it is bounded: the file (above), each pattern and the tested path. The bounds
#: only ever fail closed. Nothing is dropped in a way that would let the scanner
#: fetch a page the file disallows: an Allow pattern longer than MAX_PATTERN_CHARS
#: is ignored (we will not grant access on a rule we did not read in full), and a
#: longer Disallow is cut to MAX_PATTERN_CHARS and kept (a shorter pattern blocks
#: at least as much). There is deliberately no cap on the number of rules. What
#: keeps the work linear is the structure, not a cap: each group's rules are
#: stored ONCE, shared by every token that names the group, and a token repeated
#: in a group is stored once. So the stored rules never outnumber the rule lines
#: in the file, however many User-agent lines it has.
MAX_PATTERN_CHARS = 2000
MAX_PATH_CHARS = 2000

#: What verdict_for_status() can say.
PARSE_BODY = "parse_body"
NO_RESTRICTIONS = "no_restrictions"
UNREACHABLE = "unreachable"

_UNRESERVED = frozenset(
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
)
_PERCENT = re.compile(r"%([0-9A-Fa-f]{2})")


@dataclass(frozen=True)
class Rule:
    allow: bool
    pattern: str  # normalised, for matching
    length: int   # the pattern as written, for "longest match wins"

    @property
    def specificity(self) -> int:
        return self.length


@dataclass
class Group:
    """One block of User-agent lines and the rules under them. Rules are stored once."""

    tokens: set[str] = field(default_factory=set)
    rules: list[Rule] = field(default_factory=list)


@dataclass
class Rules:
    """Parsed robots.txt: the groups, and which groups name each lower-cased token."""

    groups: list[Group] = field(default_factory=list)
    by_token: dict[str, list[Group]] = field(default_factory=dict)

    def applicable(self, token: str) -> list[Rule]:
        """
        The rules that apply to a token: every group naming it, merged without
        copying; otherwise every "*" group; otherwise none.
        """
        named = self.by_token.get(_token_of(token))
        if named is None:
            named = self.by_token.get("*", [])
        return [rule for group in named for rule in group.rules]

    def stored_rule_count(self) -> int:
        return sum(len(group.rules) for group in self.groups)


def verdict_for_status(status_code: int | None) -> str:
    """What a robots.txt response status means. See the module docstring."""
    if status_code is None:
        return UNREACHABLE
    if 200 <= status_code < 300:
        return PARSE_BODY
    if 400 <= status_code < 500:
        return NO_RESTRICTIONS
    return UNREACHABLE


def _normalise(value: str) -> str:
    """Make two spellings of the same path compare equal."""
    out: list[str] = []
    for char in value:
        if char == "%" or char in _UNRESERVED or char.isascii():
            out.append(char)
        else:
            out.extend(f"%{byte:02X}" for byte in char.encode("utf-8"))
    text = "".join(out)

    def fix(match: re.Match[str]) -> str:
        char = chr(int(match.group(1), 16))
        return char if char in _UNRESERVED else f"%{match.group(1).upper()}"

    return _PERCENT.sub(fix, text)


def path_and_query(url: str) -> str:
    """The part of a URL robots.txt rules are matched against, fragment dropped."""
    parts = urlsplit(url)
    path = parts.path or "/"
    return f"{path}?{parts.query}" if parts.query else path


def _token_of(value: str) -> str:
    """'PromptPrivacyBot/1.0' and 'promptprivacybot' are the same product token."""
    return value.split("/", 1)[0].strip().lower()


def parse_robots(text: str) -> Rules:
    """Parse robots.txt text. Never raises for junk: odd lines are ignored."""
    raw = text.encode("utf-8", errors="ignore")[:MAX_ROBOTS_BYTES]
    text = raw.decode("utf-8", errors="ignore").replace("\x00", "").lstrip("\ufeff")

    rules = Rules()
    current: Group | None = None  # the group being read
    in_agent_block = False        # True while consecutive User-agent lines are being read

    for line in re.split(r"\r\n|\r|\n", text):
        line = line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        name, _, value = line.partition(":")
        name, value = name.strip().lower(), value.strip()

        if name == "user-agent":
            if not in_agent_block or current is None:
                current = Group()
                rules.groups.append(current)
                in_agent_block = True
            token = _token_of(value)
            if token and token not in current.tokens:
                current.tokens.add(token)
                rules.by_token.setdefault(token, []).append(current)
        elif name in ("allow", "disallow"):
            in_agent_block = False
            if not value or current is None:
                continue  # empty Disallow allows everything, empty Allow matches nothing
            is_allow = name == "allow"
            written_length = len(value)
            if written_length > MAX_PATTERN_CHARS:
                if is_allow:
                    continue
                # Cut, then drop a "$" the cut may have left at the end: in the
                # middle of the original it was a literal, and as an anchor it
                # would make the rule match less.
                value = value[:MAX_PATTERN_CHARS].rstrip("$")
            current.rules.append(Rule(allow=is_allow, pattern=_normalise(value), length=written_length))
        # Sitemap, Crawl-delay and anything unknown: ignored, and they do not
        # end a group either.
    return rules


def _matches(pattern: str, path: str) -> bool:
    """
    Does a robots pattern match the start of the path?

    Deliberately not a regular expression: the pattern comes from the site we
    are scanning, and a regex built from many stars backtracks exponentially.
    Patterns only have "*" (any run of characters) and an optional trailing "$",
    and matching is anchored at the start, so taking each piece at its first
    occurrence is correct and runs in linear passes.
    """
    anchored = pattern.endswith("$")
    body = pattern[:-1] if anchored else pattern
    pieces = body.split("*")
    if len(pieces) == 1:
        return path == body if anchored else path.startswith(body)

    first, last = pieces[0], pieces[-1]
    if not path.startswith(first):
        return False
    position = len(first)
    for piece in pieces[1:-1]:
        found = path.find(piece, position)
        if found < 0:
            return False
        position = found + len(piece)
    if anchored:
        return len(path) - len(last) >= position and path.endswith(last)
    return path.find(last, position) >= 0


def is_allowed(rules: Rules, user_agent_token: str, url_path_and_query: str) -> bool:
    """May the product token request this path (with its query)?"""
    group = rules.applicable(user_agent_token)
    if not group:
        return True

    path = _normalise(url_path_and_query or "/")[:MAX_PATH_CHARS]
    best: Rule | None = None
    for rule in group:
        if not _matches(rule.pattern, path):
            continue
        if best is None or rule.specificity > best.specificity or (
            rule.specificity == best.specificity and rule.allow and not best.allow
        ):
            best = rule
    return True if best is None else best.allow


#: What access_for() can say.
ACCESS_ALLOWED = "allowed"
ACCESS_DISALLOWED = "disallowed"
ACCESS_UNREACHABLE = "unreachable"


def access_for(status_code: int | None, body: str, user_agent_token: str, url: str) -> str:
    """
    May we request this URL, given how the host's robots.txt request went?

    ACCESS_UNREACHABLE is "disallowed for now" (RFC 9309 section 2.3.1.4). It is
    kept apart from ACCESS_DISALLOWED because the two mean different things: the
    vendor asked us not to read the page, or we could not find out what they asked.
    """
    verdict = verdict_for_status(status_code)
    if verdict == UNREACHABLE:
        return ACCESS_UNREACHABLE
    if verdict == NO_RESTRICTIONS:
        return ACCESS_ALLOWED
    allowed = is_allowed(parse_robots(body), user_agent_token, path_and_query(url))
    return ACCESS_ALLOWED if allowed else ACCESS_DISALLOWED
