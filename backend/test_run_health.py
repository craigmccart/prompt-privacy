"""
test_run_health.py — proves a broken scan cannot finish looking healthy
=======================================================================

Run:  python -m pytest backend/test_run_health.py -q

Two real runs are the reason this exists. On 1 Nov 2026 run 41274561338 finished
"success" with 18 updated and 29 failed, every failure a Gemini 402. On 25 Oct
run 40158771828 was cancelled by the job timeout at vendor 41/93 and nothing
said so. These tests use no API keys and no network: Claude is the real
Anthropic SDK talking to a fake transport, so the errors are built exactly as
production would see them, and Supabase is a fake that records what would have
been written.

The error bodies are Anthropic's documented ones, checked on 1 Nov 2026 against
platform.claude.com/docs/en/api/errors and /api/rate-limits. The empty-credit
error is the one whose HTTP status the docs don't give, so it is tried as both.
"""

from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import anthropic
import httpx
import httpx2
import pytest
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main  # noqa: E402
import run_health  # noqa: E402
from run_health import (  # noqa: E402
    ACCESS,
    BILLING,
    OTHER,
    RATE_LIMIT,
    ScanReport,
    assess_scan,
    classify_model_error,
    outcome_of,
)

REPO = Path(__file__).resolve().parent.parent


def _error(kind: str, message: str, **details) -> dict:
    error = {"type": kind, "message": message}
    if details:
        error["details"] = details
    return {"type": "error", "error": error}


BILLING_402 = _error("billing_error", "There is an issue with your account's billing.")
CREDIT_EMPTY = _error(
    "invalid_request_error",
    "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing "
    "to upgrade or purchase credits.",
)
WORKSPACE_LIMIT_400 = _error(
    "invalid_request_error",
    "You have reached your specified workspace API usage limits. You will regain access on "
    "2026-12-01 at 00:00 UTC.",
)
ORGANISATION_LIMIT_400 = _error(
    "invalid_request_error",
    "You have reached your specified API usage limits. You will regain access on 2026-12-01 at 00:00 UTC.",
)
# The usage tier's monthly cap. A 429 like any rate limit, told apart only by its code.
SPEND_CAP_429 = _error(
    "rate_limit_error",
    "You have reached your API usage limits: your organization has crossed its monthly API usage "
    "threshold, set based on your organization's API tier. You will regain access on 2026-12-01 at 00:00 UTC.",
    error_code="enforced_spend_limit_reached",
)
RATE_LIMIT_429 = _error("rate_limit_error", "Number of request tokens has exceeded your per-minute rate limit.")
BAD_KEY_401 = _error("authentication_error", "invalid x-api-key")
NO_PERMISSION_403 = _error("permission_error", "Your API key does not have permission to use the specified resource.")
NO_MODEL_404 = _error("not_found_error", "model: claude-opus-5-5")
BAD_REQUEST_400 = _error("invalid_request_error", "messages: field required")
TOO_LARGE_413 = _error("request_too_large", "Request exceeds the maximum allowed number of bytes.")
SERVER_500 = _error("api_error", "Internal server error")
TIMEOUT_504 = _error("timeout_error", "Request timed out")
OVERLOADED_529 = _error("overloaded_error", "Overloaded")


def _message(stop_reason: str = "end_turn", text: str = "{}", model: str = "claude-opus-5-5", **extra) -> dict:
    """A Messages API reply, as JSON on the wire."""
    content = [{"type": "text", "text": text}] if text else []
    return {
        "id": "msg_test", "type": "message", "role": "assistant", "model": model,
        "content": content, "stop_reason": stop_reason, "stop_sequence": None,
        "usage": {"input_tokens": 1000, "output_tokens": 200}, **extra,
    }


REFUSAL = _message("refusal", text="", stop_details={"type": "refusal", "category": "cyber"})
CUT_OFF = _message("max_tokens", text='{"assessment": {"training": {"sco')


def _claude_answering(status: int, body: dict) -> tuple[anthropic.Anthropic, list[dict]]:
    """The real Anthropic client, answered by a fake transport. Returns (client, request bodies)."""
    calls: list[dict] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(json.loads(request.content))
        return httpx2.Response(status, json=body)

    client = anthropic.Anthropic(
        api_key="dummy", base_url=main.ANTHROPIC_API_URL, max_retries=0,
        http_client=httpx2.Client(transport=httpx2.MockTransport(handler)),
    )
    return client, calls


def _error_from_sdk(status: int, body: dict) -> Exception:
    client, _ = _claude_answering(status, body)
    with pytest.raises(anthropic.APIStatusError) as caught:
        client.messages.create(model="claude-opus-5-5", max_tokens=10, messages=[{"role": "user", "content": "hi"}])
    return caught.value


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch):
    # tenacity's backoff and the polite delay both end up in time.sleep.
    monkeypatch.setattr(time, "sleep", lambda _seconds: None)


# ------------------------------------------------------------------
# Classifying the error
# ------------------------------------------------------------------

@pytest.mark.parametrize(
    "status, body, expected",
    [
        (402, BILLING_402, BILLING),
        (400, CREDIT_EMPTY, BILLING),
        (402, CREDIT_EMPTY, BILLING),
        (400, WORKSPACE_LIMIT_400, BILLING),
        (400, ORGANISATION_LIMIT_400, BILLING),
        (429, SPEND_CAP_429, BILLING),
        (429, RATE_LIMIT_429, RATE_LIMIT),
        (401, BAD_KEY_401, ACCESS),
        (403, NO_PERMISSION_403, ACCESS),
        (404, NO_MODEL_404, ACCESS),
        (400, BAD_REQUEST_400, OTHER),
        (413, TOO_LARGE_413, OTHER),
        (500, SERVER_500, OTHER),
        (504, TIMEOUT_504, OTHER),
        (529, OVERLOADED_529, OTHER),
    ],
)
def test_real_sdk_errors_are_classified_from_the_error_itself(status, body, expected):
    assert classify_model_error(_error_from_sdk(status, body)) == expected


def test_errors_with_no_http_status_are_never_billing():
    # A malformed reply can contain any words at all, including a policy's own.
    assert classify_model_error(ValueError("Your credit balance is too low to access the Anthropic API")) == OTHER


def test_the_classifier_reads_what_the_sdk_exposes():
    # If the SDK stops exposing these, the classifier goes blind and every alert
    # above quietly becomes OTHER. Fail here instead.
    exc = _error_from_sdk(429, SPEND_CAP_429)
    assert exc.status_code == 429
    assert exc.body["error"]["details"]["error_code"] == "enforced_spend_limit_reached"
    assert "monthly API usage threshold" in str(exc)


@pytest.mark.parametrize("status, body", [(402, BILLING_402), (401, BAD_KEY_401), (404, NO_MODEL_404)])
def test_billing_and_access_errors_are_not_retried(status, body):
    client, calls = _claude_answering(status, body)
    with pytest.raises(anthropic.APIStatusError):
        main.analyze_policy(client, "claude-opus-5-5", "Acme", "Acme", "policy text")
    assert len(calls) == 1


@pytest.mark.parametrize("status, body", [(529, OVERLOADED_529), (429, RATE_LIMIT_429)])
def test_outages_and_rate_limits_are_retried(status, body):
    client, calls = _claude_answering(status, body)
    with pytest.raises(anthropic.APIStatusError):
        main.analyze_policy(client, "claude-opus-5-5", "Acme", "Acme", "policy text")
    assert len(calls) == 3


@pytest.mark.parametrize("body", [REFUSAL, CUT_OFF])
def test_a_refusal_or_cut_off_answer_is_not_retried(body):
    client, calls = _claude_answering(200, body)
    with pytest.raises(main.NoUsableAnswer):
        main.analyze_policy(client, "claude-opus-5-5", "Acme", "Acme", "policy text")
    assert len(calls) == 1


# ------------------------------------------------------------------
# Deciding whether a finished run was healthy
# ------------------------------------------------------------------

def _healthy_week(**changes) -> ScanReport:
    """A normal Sunday: 93 targets, 14 blocked, 79 attempted, one skip."""
    report = ScanReport(
        total=93, blocked=14, updated=12, unchanged=66, skipped=["Inflection"], finished=True,
    )
    for key, value in changes.items():
        setattr(report, key, value)
    return report


def test_a_normal_week_is_healthy():
    report = _healthy_week()
    assert assess_scan(report) == []
    assert outcome_of(report) == "ok"


def test_the_worst_normal_week_on_record_stays_healthy():
    # 27 Sep 2026: three vendors hit a 503 and one was skipped. 4/79 is 5%.
    report = _healthy_week(updated=9, other_failed=["Writesonic", "Gemini for Workspace", "Qwen"])
    assert assess_scan(report) == []


def test_failures_past_the_threshold_fail_the_run():
    report = _healthy_week(updated=5, unchanged=66, other_failed=[f"V{i}" for i in range(7)])
    assert len(report.other_failed) + len(report.skipped) == 8  # 8/79 is just over 10%
    assert any("10%" in reason for reason in assess_scan(report))
    assert outcome_of(report) == "failures"


def test_answers_that_could_not_be_used_count_as_failures():
    no_answer = [(f"V{i}", "refusal (cyber)") for i in range(7)]
    report = _healthy_week(updated=5, no_answer=no_answer)
    assert report.attempted == 79
    assert any("10%" in reason for reason in assess_scan(report))


def test_any_billing_failure_fails_the_run_even_below_the_threshold():
    report = _healthy_week(not_analysed=["HeyGen"], model_stop="402 billing_error", model_stop_kind=BILLING)
    assert any("billing" in reason for reason in assess_scan(report))
    assert outcome_of(report) == "billing"


def test_a_key_or_model_problem_has_its_own_outcome():
    report = _healthy_week(not_analysed=["HeyGen"], model_stop="401 invalid x-api-key", model_stop_kind=ACCESS)
    assert any("API key or model" in reason for reason in assess_scan(report))
    assert outcome_of(report) == "access"


def test_a_rate_limit_that_outlasted_the_retries_fails_the_run():
    # No stop was triggered, but a vendor still went unread because of a limit.
    report = _healthy_week(not_analysed=["HeyGen"])
    assert assess_scan(report)
    assert outcome_of(report) == "billing"


def test_the_first_of_november_run_would_have_failed():
    report = ScanReport(
        total=93, blocked=14, updated=18, unchanged=29, skipped=["Inflection"],
        not_analysed=[f"V{i}" for i in range(29)], unverified=[("A", "r"), ("B", "r")],
        model_stop="402 billing_error", model_stop_kind=BILLING, finished=True,
    )
    assert assess_scan(report)
    assert outcome_of(report) == "billing"


def test_running_out_of_time_fails_the_run():
    report = _healthy_week(not_reached=["Elicit", "Granola"])
    assert any("time" in reason for reason in assess_scan(report))
    assert outcome_of(report) == "out_of_time"


def test_a_summary_written_mid_run_reads_as_unfinished():
    # If the runner kills Python, this partial file is all the workflow has.
    report = ScanReport(total=93, reached=41, current="Elicit", finished=False)
    assert outcome_of(report) == "unfinished"
    assert "41/93" in report.markdown()
    assert "Elicit" in report.markdown()


def test_many_stale_models_fail_the_run():
    # One lingering row is a normal week. Thirty-two is what 1 Nov looked like.
    assert assess_scan(_healthy_week(stale=["One"])) == []
    assert any("not been refreshed" in r for r in assess_scan(_healthy_week(stale=[f"V{i}" for i in range(32)])))


def test_a_run_that_did_nothing_useful_still_fails():
    report = ScanReport(total=3, updated=0, unchanged=0, skipped=["A", "B", "C"], finished=True)
    assert any("no updates" in reason for reason in assess_scan(report))


def test_most_of_the_fleet_refused_by_gates_still_fails():
    refused = [(f"V{i}", "gate") for i in range(50)]
    assert any("erification" in r for r in assess_scan(_healthy_week(unverified=refused)))


def test_an_answer_from_another_model_fails_the_run():
    # The AI Transparency page names the model. If the API starts answering with
    # another one, someone has to update the page, so the run says so loudly.
    report = _healthy_week(other_model=[("Acme", "claude-opus-5-6")], scoring_model="claude-opus-5-5")
    reasons = assess_scan(report)
    assert any("claude-opus-5-6" in r and "claude-opus-5-5" in r for r in reasons)
    assert outcome_of(report) == "failures"
    assert "claude-opus-5-6" in report.markdown()


def test_the_summary_separates_billing_from_scrape_failures():
    text = _healthy_week(
        not_analysed=["HeyGen"], scrape_failed=["Acme"], model_stop="402 billing_error", model_stop_kind=BILLING,
    ).markdown()
    billing_line = next(line for line in text.splitlines() if "HeyGen" in line)
    scrape_line = next(line for line in text.splitlines() if "Acme" in line)
    assert billing_line != scrape_line
    assert "billing" in billing_line.lower()
    assert "scrape" in scrape_line.lower()
    assert "402 billing_error" in text


def test_a_billing_issue_says_where_to_look_and_when_it_comes_back():
    text = _healthy_week(not_analysed=["HeyGen"], model_stop="credit balance is too low", model_stop_kind=BILLING).markdown()
    assert "https://platform.claude.com/settings/billing" in text
    assert "billing cycle" in text
    assert "https://platform.claude.com/settings/workspaces" in text
    assert "regain access" in text
    assert "AI Studio" not in text and "ai.studio" not in text


def test_an_access_issue_names_the_key_and_the_model_setting():
    text = _healthy_week(not_analysed=["HeyGen"], model_stop="401 invalid x-api-key", model_stop_kind=ACCESS).markdown()
    assert "ANTHROPIC_API_KEY" in text
    assert "SCORING_MODEL" in text
    assert "https://platform.claude.com/settings/keys" in text


def test_a_refusal_is_listed_with_its_reason():
    text = _healthy_week(no_answer=[("Acme", "refusal (cyber)")]).markdown()
    line = next(line for line in text.splitlines() if "Acme" in line)
    assert "refusal (cyber)" in line


def test_every_outcome_that_raises_an_issue_has_a_title():
    # report-job-failure.cjs falls back to a generic title when a summary has
    # none, which would hide what actually went wrong.
    for outcome in ("billing", "access", "out_of_time", "unfinished", "failures"):
        assert run_health._ISSUE_TITLES[outcome]
    assert "Claude" in run_health._ISSUE_TITLES["billing"]
    assert "Gemini" not in "".join(run_health._ISSUE_TITLES.values())


# ------------------------------------------------------------------
# The real main loop, with Claude and Supabase faked
# ------------------------------------------------------------------

class _FakeQuery:
    """Accepts any supabase-py chain and returns no rows."""

    def __getattr__(self, _name):
        return lambda *_a, **_k: self

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=[])


class _FakeSupabase:
    def table(self, _name: str) -> _FakeQuery:
        return _FakeQuery()


def _target(name: str, method: str = "httpx") -> SimpleNamespace:
    return SimpleNamespace(
        model_name=name, provider="Acme", url=f"https://example.com/{name}", scrape_method=method,
        content_must_contain=None, supporting_documents=[],
    )


class _Scan:
    """Runs main.main() over fake targets; records what it did."""

    def __init__(self, monkeypatch, tmp_path, targets, client, unchanged=(), analyses=None, budget="0", robots=None):
        self.summary_path = tmp_path / "scan_summary.json"
        self.statuses: dict[str, tuple[str, str]] = {}
        self.scraped: list[str] = []
        # robots.txt per host, as (status, text). Any host not listed has none (404),
        # and nothing here touches the network.
        self.robots_requested: list[str] = []
        files = robots or {}

        def robots_fetch(url):
            self.robots_requested.append(url)
            status, text = files.get(url, (404, ""))
            if status is None:
                raise httpx.ConnectError("no route to host")
            request = httpx.Request("GET", url)
            if status >= 400:
                raise httpx.HTTPStatusError("robots", request=request, response=httpx.Response(status, request=request))
            return main.RawFetch(url=url, status=status, content_type="text/plain", text=text, client="httpx")

        monkeypatch.setattr(main, "_robots_fetch", robots_fetch)
        # main() and scrape_document share one module-level cache. A fresh one per scan.
        monkeypatch.setattr(main, "ROBOTS", main.RobotsCache())
        self.published: list[str] = []
        self.exit_code = 0
        self.monkeypatch = monkeypatch
        self.unchanged = set(unchanged)

        monkeypatch.setattr(sys, "argv", ["main.py"])
        monkeypatch.delenv("GITHUB_STEP_SUMMARY", raising=False)
        monkeypatch.setattr(main, "SCAN_SUMMARY_PATH", self.summary_path)
        monkeypatch.setattr(main, "load_config", lambda: {
            "REQUEST_DELAY_SECONDS": "0", "MAX_CONTENT_LENGTH": "60000",
            "SCORING_MODEL": "claude-opus-5-5", "SELF_CONSISTENCY": "1",
            "SCAN_TIME_BUDGET_MINUTES": budget,
        })
        monkeypatch.setattr(main, "init_supabase", lambda _c: _FakeSupabase())
        monkeypatch.setattr(main, "init_model_client", lambda _c: client)
        monkeypatch.setattr(main, "detect_optional_columns", lambda _s: set())
        monkeypatch.setattr(main, "fetch_targets", lambda _s: targets)
        monkeypatch.setattr(main, "fetch_published_score", lambda _s, _n: None)
        monkeypatch.setattr(main, "set_scrape_status", self._set_status)
        monkeypatch.setattr(main, "find_unchanged_model", self._find_unchanged)
        monkeypatch.setattr(main, "upsert_model", self._upsert)

        def scrape(url, _method, _max):
            self.scraped.append(url.rsplit("/", 1)[-1])
            return f"{url} " + "policy text " * 200

        monkeypatch.setattr(main, "scrape_document", scrape)

        if analyses:
            real = main.scored_analysis

            def scored(client_, config, name, provider, content, previous_score, documents=None):
                if name in analyses:
                    return analyses[name]
                return real(client_, config, name, provider, content, previous_score, documents)

            monkeypatch.setattr(main, "scored_analysis", scored)

    def _set_status(self, _supabase, name, status, note=""):
        self.statuses[name] = (status, note)

    def _find_unchanged(self, _supabase, name, _content):
        return 1 if name in self.unchanged else None

    def _upsert(self, _supabase, target, _analysis, scraped_text=None):
        self.published.append(target.model_name)
        return True

    def run(self) -> "_Scan":
        try:
            main.main()
        except SystemExit as stop:
            self.exit_code = stop.code
        return self

    @property
    def summary(self) -> dict:
        return json.loads(self.summary_path.read_text(encoding="utf-8"))


def _good(served_model: str = "claude-opus-5-5") -> tuple[SimpleNamespace, str]:
    return SimpleNamespace(privacy_score=70, verification={"model": served_model}), ""


GOOD = _good()


def test_first_billing_error_stops_claude_but_not_the_byte_comparison(monkeypatch, tmp_path):
    client, calls = _claude_answering(402, BILLING_402)
    scan = _Scan(
        monkeypatch, tmp_path,
        [_target("Done"), _target("HeyGen"), _target("Changed"), _target("Same"), _target("Grok", "blocked")],
        client, unchanged={"Same"}, analyses={"Done": GOOD},
    ).run()

    # The whole point: one call, not three attempts for every remaining vendor.
    assert len(calls) == 1
    assert scan.exit_code == 1
    assert scan.published == ["Done"]

    # Every vendor is still fetched: an unchanged policy can be confirmed for free.
    assert scan.scraped == ["Done", "HeyGen", "Changed", "Same"]
    assert scan.statuses["Same"][0] == "unchanged"
    assert scan.statuses["Grok"][0] == "blocked"

    # A changed policy we could not read says so, without blaming the vendor.
    for name in ("HeyGen", "Changed"):
        status, note = scan.statuses[name]
        assert status == "unverified"
        assert "previous score still stands" in note

    summary = scan.summary
    assert summary["outcome"] == "billing"
    assert summary["finished"] is True
    assert summary["not_analysed"] == ["HeyGen", "Changed"]
    assert summary["other_failed"] == []
    assert summary["scrape_failed"] == []
    assert "billing_error" in summary["model_stop"]
    assert summary["issue_title"].startswith("💳")


@pytest.mark.parametrize("body", [SPEND_CAP_429, CREDIT_EMPTY, WORKSPACE_LIMIT_400])
def test_spend_limits_and_empty_credit_stop_the_same_way(monkeypatch, tmp_path, body):
    status = 429 if body is SPEND_CAP_429 else 400
    client, calls = _claude_answering(status, body)
    scan = _Scan(monkeypatch, tmp_path, [_target("A"), _target("B")], client).run()

    assert len(calls) == 1
    assert scan.exit_code == 1
    assert scan.summary["not_analysed"] == ["A", "B"]
    assert scan.summary["outcome"] == "billing"


@pytest.mark.parametrize("status, body, setting", [(401, BAD_KEY_401, "ANTHROPIC_API_KEY"), (404, NO_MODEL_404, "SCORING_MODEL")])
def test_a_key_or_model_problem_stops_every_later_call(monkeypatch, tmp_path, status, body, setting):
    client, calls = _claude_answering(status, body)
    scan = _Scan(monkeypatch, tmp_path, [_target("A"), _target("B"), _target("C")], client).run()

    assert len(calls) == 1
    assert scan.exit_code == 1
    summary = scan.summary
    assert summary["outcome"] == "access"
    assert summary["not_analysed"] == ["A", "B", "C"]
    assert summary["issue_title"].startswith("🔑")
    assert setting in summary["issue_body"]


def test_a_rate_limit_keeps_going_then_stops_after_three_vendors_in_a_row(monkeypatch, tmp_path):
    client, _ = _claude_answering(429, RATE_LIMIT_429)
    names = ["A", "B", "C", "D", "E"]
    scan = _Scan(monkeypatch, tmp_path, [_target(n) for n in names], client).run()

    summary = scan.summary
    assert scan.exit_code == 1
    assert summary["not_analysed"] == names
    assert summary["outcome"] == "billing"
    assert "3 vendors in a row" in summary["model_stop"]


def test_a_vendor_read_between_rate_limits_resets_the_count(monkeypatch, tmp_path):
    client, _ = _claude_answering(429, RATE_LIMIT_429)
    scan = _Scan(
        monkeypatch, tmp_path,
        [_target("A"), _target("B"), _target("OK"), _target("C"), _target("D")],
        client, analyses={"OK": GOOD},
    ).run()

    assert scan.summary["model_stop"] == ""
    assert scan.published == ["OK"]
    assert scan.summary["not_analysed"] == ["A", "B", "C", "D"]


def test_an_outage_is_reported_as_a_failure_not_a_billing_stop(monkeypatch, tmp_path):
    client, _ = _claude_answering(529, OVERLOADED_529)
    scan = _Scan(monkeypatch, tmp_path, [_target("A")], client).run()

    assert scan.summary["other_failed"] == ["A"]
    assert scan.summary["not_analysed"] == []
    assert scan.summary["model_stop"] == ""


@pytest.mark.parametrize("body, reason", [(REFUSAL, "refusal (cyber)"), (CUT_OFF, "cut off at max_tokens")])
def test_a_refusal_keeps_the_old_score_and_is_reported(monkeypatch, tmp_path, body, reason):
    client, calls = _claude_answering(200, body)
    scan = _Scan(monkeypatch, tmp_path, [_target("A"), _target("B")], client).run()

    # One call per vendor: no retry, and no second pass for an answer that never came.
    assert len(calls) == 2
    assert scan.published == []
    assert scan.summary["no_answer"] == [["A", reason], ["B", reason]]
    assert scan.summary["model_stop"] == ""
    status, note = scan.statuses["A"]
    assert status == "unverified"
    assert "previous score still stands" in note


def test_an_answer_from_another_model_is_published_and_reported(monkeypatch, tmp_path):
    client, _ = _claude_answering(402, BILLING_402)
    scan = _Scan(monkeypatch, tmp_path, [_target("A")], client, analyses={"A": _good("claude-opus-5-6")}).run()

    assert scan.published == ["A"]
    assert scan.exit_code == 1
    assert scan.summary["other_model"] == [["A", "claude-opus-5-6"]]


def test_a_scrape_failure_is_counted_as_a_scrape_failure(monkeypatch, tmp_path):
    client, calls = _claude_answering(402, BILLING_402)
    scan = _Scan(monkeypatch, tmp_path, [_target("A"), _target("B")], client, analyses={"B": GOOD})

    def broken_scrape(url, _method, _max):
        if url.endswith("/A"):
            raise httpx.ConnectError("no route to host")
        return "policy text " * 200

    monkeypatch.setattr(main, "scrape_document", broken_scrape)
    scan.run()

    assert scan.summary["scrape_failed"] == ["A"]
    assert scan.summary["other_failed"] == []
    assert calls == []


def test_time_budget_stops_cleanly_and_names_who_was_missed(monkeypatch, tmp_path):
    clock = iter([0.0, 10.0])
    monkeypatch.setattr(main.time, "monotonic", lambda: next(clock, 99999.0))
    client, calls = _claude_answering(402, BILLING_402)
    scan = _Scan(
        monkeypatch, tmp_path,
        [_target("Done"), _target("Elicit"), _target("Blocked", "blocked"), _target("Granola")],
        client, analyses={"Done": GOOD}, budget="60",
    ).run()

    # The vendor finished before the budget ran out is already written. That,
    # plus the hash gate skipping it next time, is how progress survives.
    assert scan.published == ["Done"]
    assert scan.exit_code == 1
    assert calls == []

    summary = scan.summary
    assert summary["outcome"] == "out_of_time"
    assert summary["finished"] is True
    assert summary["not_reached"] == ["Elicit", "Granola"]


def test_a_killed_run_leaves_a_summary_that_says_how_far_it_got(monkeypatch, tmp_path):
    client, _ = _claude_answering(402, BILLING_402)
    scan = _Scan(monkeypatch, tmp_path, [_target("Done"), _target("Hangs"), _target("Later")], client,
                 analyses={"Done": GOOD})

    # Same effect as the runner killing the process mid-vendor.
    def die(url, _method, _max):
        if url.endswith("/Hangs"):
            raise KeyboardInterrupt
        return "policy text " * 200

    monkeypatch.setattr(main, "scrape_document", die)
    with pytest.raises(KeyboardInterrupt):
        main.main()

    summary = scan.summary
    assert summary["finished"] is False
    assert summary["outcome"] == "unfinished"
    assert summary["reached"] == 2
    assert summary["current"] == "Hangs"
    assert summary["updated"] == 1


def test_a_healthy_run_exits_zero_and_writes_the_step_summary(monkeypatch, tmp_path):
    client, calls = _claude_answering(402, BILLING_402)
    scan = _Scan(monkeypatch, tmp_path, [_target("A"), _target("B")], client,
                 unchanged={"A"}, analyses={"B": GOOD})
    step_summary = tmp_path / "step_summary.md"
    monkeypatch.setenv("GITHUB_STEP_SUMMARY", str(step_summary))
    scan.run()

    assert scan.exit_code == 0
    assert calls == []
    assert scan.summary["outcome"] == "ok"
    assert "Updated" in step_summary.read_text(encoding="utf-8")


# ------------------------------------------------------------------
# The workflow has to be able to act on all of the above
# ------------------------------------------------------------------

def _workflow(name: str) -> dict:
    return yaml.safe_load((REPO / ".github" / "workflows" / name).read_text(encoding="utf-8"))


def _steps(workflow: dict, job: str) -> dict[str, dict]:
    return {step.get("name", step.get("uses", "")): step for step in workflow["jobs"][job]["steps"]}


@pytest.mark.parametrize("file_name, job", [("privacy-scan.yml", "scan"), ("evals.yml", "evals")])
def test_a_cancelled_or_timed_out_job_still_raises_an_issue(file_name, job):
    # 25 Oct: `if: failure()` is false for a cancelled job, so nothing fired.
    steps = _steps(_workflow(file_name), job)
    alert = next(step for name, step in steps.items() if "issue" in name.lower())
    assert "failure()" in alert["if"]
    assert "cancelled()" in alert["if"]


@pytest.mark.parametrize("file_name, job", [("privacy-scan.yml", "scan"), ("evals.yml", "evals")])
def test_a_failed_log_upload_does_not_read_as_a_failed_job(file_name, job):
    # 25 Oct again: the upload hit the artifact storage quota. On a healthy run
    # that would have opened a false "scan failed" issue.
    steps = _steps(_workflow(file_name), job)
    upload = next(step for name, step in steps.items() if "upload" in name.lower())
    assert upload["continue-on-error"] is True


def test_the_scanner_stops_itself_before_the_runner_kills_it():
    workflow = _workflow("privacy-scan.yml")
    job = workflow["jobs"]["scan"]
    scan_step = _steps(workflow, "scan")["Run privacy scan"]
    budget = int(job["env"]["SCAN_TIME_BUDGET_MINUTES"])

    # Scanner budget, then the step's limit, then the job's: each layer gets a
    # chance to report before the next, harsher one takes over.
    assert budget < scan_step["timeout-minutes"] < job["timeout-minutes"]
    # A cold re-read of all 79 vendors was measured at about three hours.
    assert budget >= 180


def test_new_tests_are_wired_into_ci():
    ci = (REPO / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "test_run_health.py" in ci
    assert "test_scoring.py" in ci
    assert "test_run_evals.py" in ci
    assert "report-job-failure.test.cjs" in ci
    assert "pr-security-triage.test.cjs" in ci


def test_every_scoring_model_setting_names_the_same_model():
    # The scan, its workflow and the CI smoke test each name the scoring model.
    # Miss one on the next change and part of the project runs a model the site
    # doesn't name.
    settings = {
        "backend/main.py": r'"SCORING_MODEL": "([^"]+)"',
        ".github/workflows/privacy-scan.yml": r"SCORING_MODEL: '([^']+)'",
        ".github/workflows/ci.yml": r"cfg\['SCORING_MODEL'\] == '([^']+)'",
    }
    found = {
        path: re.search(pattern, (REPO / path).read_text(encoding="utf-8")).group(1)
        for path, pattern in settings.items()
    }
    assert set(found.values()) == {"claude-opus-5-5"}, found

    for page in ("src/pages/AiTransparency.tsx", "src/pages/Methodology.tsx"):
        assert ">claude-opus-5-5</code>" in (REPO / page).read_text(encoding="utf-8"), page


def test_the_ai_transparency_page_names_every_model_the_project_calls():
    # The judge, PR triage and the Compliance Checker each set their own model.
    settings = {
        "evals/run_evals.py": r'DEFAULT_CLAUDE_JUDGE = "([^"]+)"',
        "api/recommendations.ts": r"process\.env\.CHECKER_MODEL \|\| '([^']+)'",
        ".github/scripts/pr-security-triage.js": r"const TRIAGE_MODEL = '([^']+)'",
    }
    page = (REPO / "src/pages/AiTransparency.tsx").read_text(encoding="utf-8")
    for path, pattern in settings.items():
        model = re.search(pattern, (REPO / path).read_text(encoding="utf-8")).group(1)
        assert model.startswith("claude-"), (path, model)
        assert f">{model}</code>" in page, (path, model)


def test_module_has_no_third_party_imports():
    # evals/run_evals.py imports this too, and must not drag in the scraper or
    # main.py's log sink to do so.
    source = Path(run_health.__file__).read_text(encoding="utf-8")
    imported = [line.split()[1] for line in source.splitlines() if line.startswith(("import ", "from "))]
    assert set(imported) <= {"__future__", "dataclasses", "json", "os", "pathlib"}


# ------------------------------------------------------------------
# robots.txt in the main loop
# ------------------------------------------------------------------

DISALLOW_ALL = "User-agent: *\nDisallow: /\n"


def test_a_robots_disallowed_vendor_is_not_fetched_and_is_named(monkeypatch, tmp_path):
    client, calls = _claude_answering(402, BILLING_402)
    scan = _Scan(
        monkeypatch, tmp_path, [_target("Closed"), _target("Open")], client, analyses={"Open": GOOD},
        robots={"https://example.com/robots.txt": (200, "User-agent: *\nDisallow: /Closed\n")},
    ).run()

    assert scan.scraped == ["Open"]  # no page request at all for the vendor that said no
    assert scan.summary["robots_disallowed"] == ["Closed"]
    assert scan.statuses["Closed"][0] == "blocked"
    assert scan.statuses["Closed"][1] == main.ROBOTS_NOTE
    assert scan.summary["scrape_failed"] == [] and scan.summary["skipped"] == []
    assert scan.exit_code == 0  # an intentional skip is not a failure
    assert scan.robots_requested == ["https://example.com/robots.txt"]  # once per host


def test_a_robots_disallowed_supporting_document_skips_the_whole_target(monkeypatch, tmp_path):
    client, _ = _claude_answering(402, BILLING_402)
    target = _target("Docs")
    target.supporting_documents = [SimpleNamespace(url="https://legal.example.org/dpa", label="DPA", scrape_method="httpx",
                                                   content_must_contain=None)]
    scan = _Scan(
        monkeypatch, tmp_path, [target], client,
        robots={"https://legal.example.org/robots.txt": (200, DISALLOW_ALL)},
    ).run()
    assert scan.scraped == []
    assert scan.summary["robots_disallowed"] == ["Docs"]


def test_an_unreachable_robots_txt_is_a_fetch_failure_not_a_block(monkeypatch, tmp_path):
    client, _ = _claude_answering(402, BILLING_402)
    scan = _Scan(
        monkeypatch, tmp_path, [_target("Flaky"), _target("Fine")], client, analyses={"Fine": GOOD},
        robots={"https://example.com/robots.txt": (503, "")},
    ).run()
    assert scan.scraped == []
    assert scan.summary["scrape_failed"] == ["Flaky", "Fine"]
    assert scan.summary["robots_disallowed"] == []
    status, note = scan.statuses["Flaky"]
    assert status == "failing" and "robots.txt" in note


# The real robots.txt fetch, kept from before any test replaces it.
REAL_ROBOTS_FETCH = main._robots_fetch


def _robots_answered_by_httpx(monkeypatch, *outcomes) -> list[str]:
    """
    Put the real robots.txt fetch back under a _Scan, with httpx itself scripted:
    an exception is raised, text is a 200 with that body. Returns the URLs asked for.
    """
    script, asked = list(outcomes), []

    def httpx_attempt(url, timeout=None):
        asked.append(url)
        outcome = script.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return main.RawFetch(url=url, status=200, content_type="text/plain", text=outcome, client="httpx")

    monkeypatch.setattr(main, "_robots_fetch", REAL_ROBOTS_FETCH)
    monkeypatch.setattr(main, "_httpx_fetch", httpx_attempt)
    return asked


def test_one_robots_txt_timeout_no_longer_fails_the_vendor(monkeypatch, tmp_path):
    # 21 Nov 2026, run 44904949823: one ConnectTimeout on duckduckgo.com/robots.txt
    # marked DuckDuckGo AI Chat "failing", a day after two clean reads.
    client, _ = _claude_answering(402, BILLING_402)
    scan = _Scan(monkeypatch, tmp_path, [_target("DuckDuckGo")], client, analyses={"DuckDuckGo": GOOD})
    asked = _robots_answered_by_httpx(monkeypatch, httpx.ConnectTimeout("timed out"), "User-agent: *\nAllow: /\n")
    scan.run()

    assert asked == ["https://example.com/robots.txt"] * 2
    assert scan.scraped == ["DuckDuckGo"]
    assert scan.published == ["DuckDuckGo"]
    assert scan.summary["scrape_failed"] == []
    assert scan.statuses.get("DuckDuckGo", ("", ""))[0] != "failing"
    assert scan.exit_code == 0


def test_no_answer_on_either_attempt_skips_the_vendor_with_the_same_note(monkeypatch, tmp_path):
    client, _ = _claude_answering(402, BILLING_402)
    scan = _Scan(monkeypatch, tmp_path, [_target("Dead"), _target("SameHost")], client)
    asked = _robots_answered_by_httpx(monkeypatch, httpx.ConnectTimeout("timed out"), httpx.ConnectTimeout("timed out"))
    scan.run()

    # One lookup for the host, two attempts, and the second vendor on it asks nothing.
    assert asked == ["https://example.com/robots.txt"] * 2
    assert scan.scraped == []
    assert scan.summary["scrape_failed"] == ["Dead", "SameHost"]
    note = (
        "The last scan could not read this vendor's robots.txt, so it did not fetch the policy page. "
        "The score shown is from the last successful check."
    )
    assert scan.statuses["Dead"] == ("failing", note)
    assert scan.statuses["SameHost"] == ("failing", note)


def test_robots_disallowed_counts_like_blocked_for_health():
    clean = ScanReport(total=10, blocked=1, robots_disallowed=["A", "B"], updated=7, finished=True)
    assert clean.attempted == 7  # the intentional skips are not attempts
    assert assess_scan(clean) == []
    assert "A, B" in clean.markdown()

    # Stale is judged against the vendors we actually track: 1 of 8 is over the line,
    # where 1 of 10 (counting the two we chose not to read) would not be.
    stale = ScanReport(total=10, robots_disallowed=["A", "B"], updated=8, finished=True, stale=["X"])
    assert any("not been refreshed" in reason for reason in assess_scan(stale))


def test_robots_disallowed_survives_the_summary_file(tmp_path):
    report = ScanReport(total=3, robots_disallowed=["OpenAI", "xAI"], updated=1, finished=True)
    path = tmp_path / "scan_summary.json"
    run_health.write_summary(report, path)
    saved = json.loads(path.read_text(encoding="utf-8"))
    assert saved["robots_disallowed"] == ["OpenAI", "xAI"]
    assert saved["outcome"] == "ok"
    assert "OpenAI, xAI" in saved["issue_body"]
