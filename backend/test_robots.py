"""
test_robots.py — proves the robots.txt reader follows RFC 9309
==============================================================

Run:  python -m pytest backend/test_robots.py -q

robots.py is pure: text in, a yes or no out. No network. The scanner asks it
before every page it requests, so a wrong answer here is either a policy read
that a vendor asked us not to read, or a vendor skipped for nothing.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

from robots import (  # noqa: E402
    MAX_ROBOTS_BYTES,
    NO_RESTRICTIONS,
    PARSE_BODY,
    UNREACHABLE,
    is_allowed,
    parse_robots,
    path_and_query,
    verdict_for_status,
)

TOKEN = "PromptPrivacyBot"


def allowed(text: str, path: str, token: str = TOKEN) -> bool:
    return is_allowed(parse_robots(text), token, path)


# ------------------------------------------------------------------
# Group selection
# ------------------------------------------------------------------

def test_the_named_group_beats_the_star_group():
    text = "User-agent: *\nDisallow: /\n\nUser-agent: PromptPrivacyBot\nAllow: /\n"
    assert allowed(text, "/privacy") is True


def test_the_named_group_can_also_be_the_stricter_one():
    text = "User-agent: *\nAllow: /\n\nUser-agent: PromptPrivacyBot\nDisallow: /privacy\n"
    assert allowed(text, "/privacy") is False
    assert allowed(text, "/other") is True


def test_the_token_match_is_case_insensitive():
    text = "user-agent: PROMPTPRIVACYBOT\nDisallow: /\n"
    assert allowed(text, "/x") is False
    assert allowed("User-agent: promptprivacybot\nDisallow: /\n", "/x", token="PromptPrivacyBot") is False


def test_no_matching_group_allows_everything():
    assert allowed("User-agent: Googlebot\nDisallow: /\n", "/privacy") is True


def test_no_rules_at_all_allows_everything():
    assert allowed("", "/privacy") is True


def test_the_star_group_is_used_when_nothing_names_us():
    assert allowed("User-agent: *\nDisallow: /privacy\n", "/privacy") is False


def test_several_groups_for_the_same_token_are_merged():
    text = (
        "User-agent: PromptPrivacyBot\nDisallow: /a\n\n"
        "User-agent: Other\nDisallow: /z\n\n"
        "User-agent: promptprivacybot\nDisallow: /b\n"
    )
    assert allowed(text, "/a") is False
    assert allowed(text, "/b") is False
    assert allowed(text, "/z") is True


def test_consecutive_user_agent_lines_share_one_group():
    text = "User-agent: Other\nUser-agent: PromptPrivacyBot\nDisallow: /shared\n"
    assert allowed(text, "/shared") is False


def test_a_named_group_is_not_merged_with_the_star_group():
    text = "User-agent: *\nDisallow: /star\n\nUser-agent: PromptPrivacyBot\nDisallow: /named\n"
    assert allowed(text, "/star") is True
    assert allowed(text, "/named") is False


def test_rules_before_any_user_agent_line_are_ignored():
    assert allowed("Disallow: /\nUser-agent: Other\nDisallow: /x\n", "/privacy") is True


# ------------------------------------------------------------------
# Matching
# ------------------------------------------------------------------

def test_the_longest_matching_rule_wins():
    text = "User-agent: *\nDisallow: /legal/\nAllow: /legal/privacy\n"
    assert allowed(text, "/legal/privacy-policy") is True
    assert allowed(text, "/legal/terms") is False


def test_the_longer_disallow_beats_a_shorter_allow():
    text = "User-agent: *\nAllow: /legal\nDisallow: /legal/private\n"
    assert allowed(text, "/legal/private/x") is False
    assert allowed(text, "/legal/public") is True


def test_allow_wins_a_tie():
    text = "User-agent: *\nDisallow: /page\nAllow: /page\n"
    assert allowed(text, "/page") is True
    # Same result whichever order they are written in.
    text = "User-agent: *\nAllow: /page\nDisallow: /page\n"
    assert allowed(text, "/page") is True


def test_star_matches_any_run_of_characters():
    text = "User-agent: *\nDisallow: /private*/secret\n"
    assert allowed(text, "/private-area/x/secret") is False
    assert allowed(text, "/public/secret") is True


def test_dollar_anchors_the_end():
    text = "User-agent: *\nDisallow: /*.pdf$\n"
    assert allowed(text, "/files/policy.pdf") is False
    assert allowed(text, "/files/policy.pdf?download=1") is True
    assert allowed(text, "/files/policy.pdfx") is True


def test_a_dollar_in_the_middle_is_a_literal():
    assert allowed("User-agent: *\nDisallow: /a$b\n", "/a$b") is False


def test_an_empty_disallow_allows_everything():
    assert allowed("User-agent: *\nDisallow:\n", "/anything") is True


def test_an_empty_disallow_does_not_cancel_a_real_one_in_the_same_group():
    assert allowed("User-agent: *\nDisallow:\nDisallow: /x\n", "/x") is False


def test_matching_is_from_the_start_of_the_path():
    assert allowed("User-agent: *\nDisallow: /private\n", "/public/private") is True


def test_rules_are_case_sensitive_in_the_path():
    assert allowed("User-agent: *\nDisallow: /Private\n", "/private") is True


def test_percent_encoding_differences_do_not_matter_for_unreserved_characters():
    # %7E is "~", an unreserved character, so it is the same as "~".
    assert allowed("User-agent: *\nDisallow: /~user\n", "/%7Euser") is False
    assert allowed("User-agent: *\nDisallow: /%7Euser\n", "/~user") is False


def test_percent_hex_case_does_not_matter():
    assert allowed("User-agent: *\nDisallow: /a%2fb\n", "/a%2Fb") is False


def test_non_ascii_is_compared_as_utf8_percent_encoding():
    assert allowed("User-agent: *\nDisallow: /café\n", "/caf%C3%A9") is False
    assert allowed("User-agent: *\nDisallow: /caf%C3%A9\n", "/café") is False


# ------------------------------------------------------------------
# Tolerance
# ------------------------------------------------------------------

def test_crlf_and_a_bom_and_comments_and_blank_lines():
    text = (
        "﻿# robots for example.com\r\n"
        "\r\n"
        "User-agent: *   # everyone\r\n"
        "Crawl-delay: 10\r\n"
        "Sitemap: https://example.com/sitemap.xml\r\n"
        "Disallow: /tools/  # not these\r\n"
        "\r\n"
    )
    assert allowed(text, "/tools/x") is False
    assert allowed(text, "/legal/privacy-policy") is True


def test_a_bare_cr_line_ending_is_tolerated():
    assert allowed("User-agent: *\rDisallow: /x\r", "/x") is False


def test_directive_names_are_case_insensitive_and_spacing_is_free():
    assert allowed("USER-AGENT:*\nDISALLOW :   /x\n", "/x") is False
    assert allowed("user-agent: *\nallow: /x/y\ndisallow: /x\n", "/x/y") is True


def test_unknown_directives_and_junk_lines_are_ignored():
    text = "User-agent: *\nHost: example.com\nNoindex: /x\nthis line has no colon\nDisallow: /y\n"
    assert allowed(text, "/x") is True
    assert allowed(text, "/y") is False


def test_sitemap_between_rules_does_not_end_the_group():
    text = "User-agent: *\nDisallow: /a\nSitemap: https://example.com/s.xml\nDisallow: /b\n"
    assert allowed(text, "/b") is False


def test_only_the_first_500_kib_is_parsed():
    filler = "# padding\n" * (MAX_ROBOTS_BYTES // 10 + 10)
    late_rule = "User-agent: *\nDisallow: /\n"
    assert allowed(filler + late_rule, "/privacy") is True
    # A rule well inside the limit still counts.
    assert allowed("User-agent: *\nDisallow: /\n" + filler, "/privacy") is False


def test_a_cut_through_a_multibyte_character_does_not_crash():
    text = "User-agent: *\nDisallow: /x\n" + "é" * MAX_ROBOTS_BYTES
    assert allowed(text, "/x") is False


# ------------------------------------------------------------------
# Real-world shapes
# ------------------------------------------------------------------

def test_star_allow_slash_with_a_disallowed_tools_folder():
    text = "User-agent: *\nAllow: /\nDisallow: /tools/\n"
    assert allowed(text, "/legal/privacy-policy") is True
    assert allowed(text, "/tools/x") is False


def test_utm_disallow_blocks_tracking_urls_only():
    text = "User-agent: *\nDisallow: /*?utm_\n"
    assert allowed(text, "/privacy-policy") is True
    assert allowed(text, "/x?utm_source=a") is False


def test_disallow_slash_blocks_everything():
    text = "User-agent: *\nDisallow: /\n"
    assert allowed(text, "/") is False
    assert allowed(text, "/privacy") is False
    assert allowed(text, "/a?b=c") is False


# ------------------------------------------------------------------
# path_and_query
# ------------------------------------------------------------------

@pytest.mark.parametrize("url, expected", [
    ("https://example.com", "/"),
    ("https://example.com/", "/"),
    ("https://example.com/privacy", "/privacy"),
    ("https://example.com/privacy?lang=en", "/privacy?lang=en"),
    ("https://example.com/privacy#top", "/privacy"),
    ("https://example.com?x=1", "/?x=1"),
])
def test_path_and_query(url, expected):
    assert path_and_query(url) == expected


# ------------------------------------------------------------------
# What a status code means
# ------------------------------------------------------------------

@pytest.mark.parametrize("status", [200, 201, 204, 299])
def test_a_2xx_means_parse_the_body(status):
    assert verdict_for_status(status) == PARSE_BODY


@pytest.mark.parametrize("status", [400, 401, 403, 404, 410, 429, 499])
def test_a_4xx_means_no_restrictions(status):
    assert verdict_for_status(status) == NO_RESTRICTIONS


@pytest.mark.parametrize("status", [500, 502, 503, 599, None])
def test_a_5xx_or_no_response_means_unreachable(status):
    assert verdict_for_status(status) == UNREACHABLE


def test_a_status_we_have_no_rule_for_counts_as_unreachable():
    # 3xx should already have been followed. If one gets here, be careful.
    assert verdict_for_status(302) == UNREACHABLE


# ------------------------------------------------------------------
# access_for: status and body together
# ------------------------------------------------------------------

from robots import ACCESS_ALLOWED, ACCESS_DISALLOWED, ACCESS_UNREACHABLE, access_for  # noqa: E402


def test_access_for_reads_the_body_on_a_200():
    body = "User-agent: *\nDisallow: /legal/\n"
    assert access_for(200, body, TOKEN, "https://x.com/legal/privacy") == ACCESS_DISALLOWED
    assert access_for(200, body, TOKEN, "https://x.com/about") == ACCESS_ALLOWED


def test_access_for_ignores_the_body_of_a_404():
    assert access_for(404, "User-agent: *\nDisallow: /\n", TOKEN, "https://x.com/p") == ACCESS_ALLOWED


def test_access_for_says_unreachable_when_the_file_cannot_be_read():
    assert access_for(503, "", TOKEN, "https://x.com/p") == ACCESS_UNREACHABLE
    assert access_for(None, "", TOKEN, "https://x.com/p") == ACCESS_UNREACHABLE


# ------------------------------------------------------------------
# Hostile robots.txt: the matcher must be linear, never a regex
# ------------------------------------------------------------------

import time  # noqa: E402

from robots import MAX_PATH_CHARS, MAX_PATTERN_CHARS  # noqa: E402


def test_many_stars_against_a_nearly_matching_path_is_fast_and_right():
    pattern = "/" + "*a" * 40 + "$"
    text = f"User-agent: *\nDisallow: {pattern}\n"
    # Just under MAX_PATH_CHARS so the final "b" is still inside the tested path.
    path = "/" + "a" * (MAX_PATH_CHARS - 10) + "b"
    rules = parse_robots(text)

    started = time.perf_counter()
    answer = is_allowed(rules, TOKEN, path)
    elapsed = time.perf_counter() - started

    assert elapsed < 0.5
    assert answer is True  # the path ends in "b", so the anchored pattern cannot match
    # And the same pattern does match a path that really ends in "a".
    assert is_allowed(rules, TOKEN, "/" + "a" * 100) is False


def test_fifty_thousand_rule_lines_parse_and_answer_quickly_and_only_the_file_cap_applies():
    lines = "".join(f"Disallow: /p{i}\n" for i in range(50_000))
    started = time.perf_counter()
    rules = parse_robots("User-agent: *\n" + lines)
    kept = len(rules.applicable("*"))
    verdicts = [is_allowed(rules, TOKEN, "/p0"), is_allowed(rules, TOKEN, f"/p{kept - 1}"), is_allowed(rules, TOKEN, "/ok")]
    elapsed = time.perf_counter() - started

    assert elapsed < 2.0
    # Every rule inside the 500 KiB window is kept (no per-group cap), and the
    # window itself is what stops the file, not anything that drops rules.
    assert 20_000 < kept < 50_000
    assert verdicts == [False, False, True]


def test_a_disallow_as_the_last_rule_inside_the_500_kib_window_is_honoured():
    head = "User-agent: *\n"
    tail = "Disallow: /last\n"
    padding = "# x\n" * ((MAX_ROBOTS_BYTES - len(head) - len(tail)) // 4)
    text = head + padding + tail
    assert len(text.encode("utf-8")) <= MAX_ROBOTS_BYTES
    assert MAX_ROBOTS_BYTES - len(text.encode("utf-8")) < 4  # the rule really is at the very end
    assert allowed(text, "/last") is False


def test_an_over_long_allow_is_ignored_so_it_never_grants_access():
    text = "User-agent: *\nDisallow: /a\nAllow: /a" + "x" * MAX_PATTERN_CHARS + "\n"
    assert allowed(text, "/a" + "x" * MAX_PATTERN_CHARS) is False


def test_an_over_long_disallow_is_truncated_and_kept():
    text = "User-agent: *\nDisallow: /" + "x" * (MAX_PATTERN_CHARS + 500) + "\n"
    rules = parse_robots(text)
    assert len(rules.applicable("*")) == 1
    assert len(rules.applicable("*")[0].pattern) == MAX_PATTERN_CHARS
    # The shorter pattern blocks the page it was written for, and more.
    assert allowed(text, "/" + "x" * (MAX_PATTERN_CHARS + 500)) is False
    assert allowed(text, "/" + "x" * 100) is True


def test_truncating_never_turns_a_literal_dollar_into_an_anchor():
    # Cut right after a "$" in the middle of the pattern: it must not become an end anchor,
    # which would make the rule match less.
    text = "User-agent: *\nDisallow: /" + "x" * (MAX_PATTERN_CHARS - 2) + "$" + "y" * 50 + "\n"
    assert allowed(text, "/" + "x" * (MAX_PATTERN_CHARS - 2) + "$more") is False


def test_a_truncated_disallow_still_beats_a_shorter_allow():
    text = "User-agent: *\nAllow: /x\nDisallow: /" + "x" * (MAX_PATTERN_CHARS + 10) + "\n"
    assert allowed(text, "/" + "x" * (MAX_PATTERN_CHARS + 10)) is False


def test_the_path_is_truncated_before_matching():
    long_path = "/a" + "z" * (MAX_PATH_CHARS * 2)
    assert allowed("User-agent: *\nDisallow: /a*z$\n", long_path) is False
    assert allowed("User-agent: *\nDisallow: /a*q\n", long_path + "q") is True


def test_rule_length_is_measured_on_the_pattern_as_written():
    # "/a*" (3) loses to "/abc" (4) even though "/a*" matches more paths.
    text = "User-agent: *\nAllow: /a*\nDisallow: /abc\n"
    assert allowed(text, "/abc") is False
    assert allowed(text, "/abd") is True


@pytest.mark.parametrize("pattern, path, expected", [
    ("/a*b", "/axxb", True),
    ("/a*b", "/axxbyy", True),
    ("/a*b", "/ab", True),
    ("/a*b", "/a", False),
    ("/a*b$", "/axxb", True),
    ("/a*b$", "/axxbyy", False),
    ("/a*b$", "/ab", True),
    ("/*.pdf$", "/x/y.pdf", True),
    ("/*.pdf$", "/x/y.pdf?z", False),
    ("/*.pdf$", "/.pdf", True),
    ("/**/x", "/a/x", True),
    ("/**/x", "//x", True),
    ("/**/x", "/x", False),
    ("*", "/anything", True),
    ("$", "/anything", False),
    ("/a*b*c$", "/a1b2c", True),
    ("/a*b*c$", "/a1b2c3", False),
    ("/a*a$", "/a", False),       # the star may be empty but the two a's cannot overlap
    ("/a.b(c)[d]", "/a.b(c)[d]", True),
    ("/a.b(c)[d]", "/aXb(c)[d]", False),
    ("/a+b?", "/a+b?", True),
    ("/a+b?", "/aab", False),
    ("/x/", "/x", False),
    ("/x", "/x/y", True),
])
def test_the_matcher_agrees_with_the_intended_semantics(pattern, path, expected):
    from robots import _matches, _normalise

    assert _matches(_normalise(pattern), _normalise(path)) is expected


# ------------------------------------------------------------------
# Memory and time: each rule is stored once, however many tokens share it
# ------------------------------------------------------------------

def test_many_distinct_user_agents_sharing_many_rules_store_each_rule_once():
    agents = "".join(f"User-agent: a{i}\n" for i in range(14_000))
    rule_lines = "".join(f"Disallow: /x{i}\n" for i in range(15_000))
    text = agents + rule_lines

    started = time.perf_counter()
    rules = parse_robots(text)
    verdicts = (is_allowed(rules, "a5", "/x0"), is_allowed(rules, "a13999", "/x0"), is_allowed(rules, "other", "/x0"))
    elapsed = time.perf_counter() - started

    assert elapsed < 1.0
    assert rules.stored_rule_count() <= text.count("Disallow:")
    assert rules.stored_rule_count() < 20_000  # nowhere near 14,000 x 15,000
    assert verdicts == (False, False, True)


def test_a_repeated_user_agent_line_does_not_multiply_the_rules():
    text = "User-agent: *\n" * 18_000 + "".join(f"Disallow: /r{i}\n" for i in range(15_000))
    started = time.perf_counter()
    rules = parse_robots(text)
    answer = is_allowed(rules, TOKEN, "/r0")
    elapsed = time.perf_counter() - started

    assert elapsed < 1.0
    assert rules.stored_rule_count() <= text.count("Disallow:")
    assert answer is False


def test_the_total_stored_rules_never_exceed_the_rule_lines():
    text = (
        "User-agent: a\nUser-agent: b\nUser-agent: a\nDisallow: /1\nAllow: /2\n\n"
        "User-agent: a\nDisallow: /3\n"
        "User-agent: *\nDisallow:\nDisallow: /4\n"
    )
    rules = parse_robots(text)
    assert rules.stored_rule_count() == 4  # the empty Disallow is not stored


def test_same_token_groups_still_merge_without_copying():
    text = "User-agent: PromptPrivacyBot\nDisallow: /a\n\nUser-agent: Other\nDisallow: /z\n\nUser-agent: promptprivacybot\nDisallow: /b\n"
    rules = parse_robots(text)
    assert rules.stored_rule_count() == 3
    assert allowed(text, "/a") is False and allowed(text, "/b") is False and allowed(text, "/z") is True


def test_a_named_group_is_still_not_merged_with_the_star_group_in_the_new_structure():
    text = "User-agent: *\nDisallow: /star\n\nUser-agent: PromptPrivacyBot\nDisallow: /named\n"
    assert allowed(text, "/star") is True and allowed(text, "/named") is False
    assert allowed(text, "/star", token="SomeoneElse") is False


def test_nul_bytes_are_stripped_before_parsing():
    assert allowed("User-agent: *\x00\nDis\x00allow: /x\x00\n", "/x") is False
