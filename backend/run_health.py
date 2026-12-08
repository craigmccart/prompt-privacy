"""
run_health.py — decides whether a scheduled job really worked
=============================================================

The scan's exit code is the only thing the workflow acts on, and for a long time
it only went non-zero when nothing at all was fetched or upserted. So on 1 Nov
2026 a scan with 29 vendors failing on a Gemini 402 finished green, and the site
went stale with nobody told. Scoring moved to Claude after that, so the errors
classified here are Anthropic's.

These are pure functions with a test suite (test_run_health.py), like the gates
in verification.py. Deliberately no third-party imports: evals/run_evals.py uses
the error classifier too, and must not drag in the scraper or main.py's log sink
to do so.
"""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field
from pathlib import Path

#: Money or a spend limit has run out. Retrying cannot help today, so stop asking.
BILLING = "billing"
#: A 429 with no sign of money in it. These clear by themselves within a minute.
RATE_LIMIT = "rate_limit"
#: The key or the model setting is wrong. Every later call would fail the same way.
ACCESS = "access"
OTHER = "other"

# Anthropic's documented wording, checked on 1 Nov 2026 against
# platform.claude.com/docs/en/api/errors and /api/rate-limits. The docs give the
# empty-credit message but not its status, so it counts on any 4xx.
_CREDIT_EMPTY = "your credit balance is too low to access the anthropic api"
# A spend limit someone set: a 400 invalid_request_error, the same status and type
# as a malformed request, so the opening words are the only way to tell them apart.
_SPEND_LIMIT_OPENINGS = (
    "you have reached your specified workspace api usage limits",
    "you have reached your specified api usage limits",
)
# The usage tier's monthly cap: a 429 like any rate limit, told apart by this code.
_SPEND_CAP_CODE = "enforced_spend_limit_reached"

#: Vendors that may fail in one run before the run itself counts as failed. The
#: worst normal week on record is 27 Sep 2026: 3 Gemini 503s and 1 skip out of 79
#: attempted, about 5%. Double that is a problem worth an issue.
MAX_FAILURE_RATE = 0.10
#: Refusals are the gates working. Most of the fleet refused at once is not: it
#: points at a prompt regression, a model change, or a scraper returning the
#: wrong page.
MAX_REFUSAL_RATE = 0.5
#: Normal weeks show 0 or 1 model not refreshed in 14+ days. 1 Nov 2026 showed 32.
MAX_STALE_RATE = 0.10

_ISSUE_TITLES = {
    "billing": "💳 Weekly privacy scan stopped: Claude credit or spend limit",
    "access": "🔑 Weekly privacy scan stopped: Claude API key or model",
    "out_of_time": "⏱️ Weekly privacy scan ran out of time",
    "unfinished": "⏱️ Weekly privacy scan did not finish",
    "failures": "🚨 Weekly privacy scan failed",
}

_BILLING_FIX = (
    "To fix: open the Claude Console. If the message says the credit balance is too low, "
    "check https://platform.claude.com/settings/billing: the plan's included credits refresh on "
    "its billing cycle. If it names a workspace or API usage limit, check that workspace's limit at "
    "https://platform.claude.com/settings/workspaces: the message says when you regain access. The "
    "usage tier's monthly cap resets on the 1st. Raising a limit or adding credit is the owner's "
    "decision, never the scan's. Once calls work again, run the scan by hand from the Actions tab "
    "rather than waiting for Sunday."
)

_ACCESS_FIX = (
    "To fix: a 401 means the `ANTHROPIC_API_KEY` secret is wrong, revoked or expired: check the key "
    "at https://platform.claude.com/settings/keys and the repository's Actions secret. A 403 means "
    "the key's workspace may not use this model. A 404 means `SCORING_MODEL` names a model that "
    "does not exist or has been retired. None of these clears by itself. Once fixed, run the scan "
    "by hand from the Actions tab."
)


def _status_code(exc: BaseException) -> int | None:
    """The HTTP status on an Anthropic SDK error, or None for anything else."""
    value = getattr(exc, "status_code", None)
    return value if isinstance(value, int) else None


def _error_body(exc: BaseException) -> dict:
    """The `error` object of an Anthropic error response, or {} if there isn't one."""
    body = getattr(exc, "body", None)
    error = body.get("error") if isinstance(body, dict) else None
    return error if isinstance(error, dict) else {}


def classify_model_error(exc: BaseException) -> str:
    """
    BILLING, RATE_LIMIT, ACCESS or OTHER, decided from the error itself.

    An error with no HTTP status is never billing, whatever it says: a malformed
    model reply can contain any words at all, a privacy policy's included.
    """
    code = _status_code(exc)
    if code is None:
        return OTHER
    error = _error_body(exc)
    message = str(error.get("message") or exc).lower()
    details = error.get("details")
    error_code = details.get("error_code") if isinstance(details, dict) else None

    if code == 402:
        return BILLING
    if 400 <= code < 500 and _CREDIT_EMPTY in message:
        return BILLING
    if code == 400 and message.startswith(_SPEND_LIMIT_OPENINGS):
        return BILLING
    if code == 429:
        return BILLING if error_code == _SPEND_CAP_CODE else RATE_LIMIT
    if code in (401, 403, 404):
        return ACCESS
    return OTHER


def describe_model_error(exc: BaseException) -> str:
    """Short enough for a log line, an issue and a job summary."""
    return str(exc)[:300]


@dataclass
class ScanReport:
    """Everything one scan did. Saved as it goes, so a killed run still leaves one."""

    total: int = 0
    #: How far through the targets the run got, and which vendor it was on.
    reached: int = 0
    current: str = ""
    finished: bool = False
    updated: int = 0
    unchanged: int = 0
    blocked: int = 0
    #: The vendor's robots.txt asks automated visitors not to read the page, so we
    #: did not. An intentional skip like `blocked`, never a failure.
    robots_disallowed: list[str] = field(default_factory=list)
    #: Fetched, but no usable text came back (empty page, too short, wrong vendor).
    skipped: list[str] = field(default_factory=list)
    #: The fetch itself failed, after its retries.
    scrape_failed: list[str] = field(default_factory=list)
    #: Anything else: a Claude outage, a failed database write, a crash.
    other_failed: list[str] = field(default_factory=list)
    #: (name, why): Claude answered, but with a refusal or an answer cut off at
    #: max_tokens, so there was no score to check. Old score kept.
    no_answer: list[tuple[str, str]] = field(default_factory=list)
    #: Fetched and changed, but Claude refused over billing, a limit, the key or
    #: the model setting. Old score kept.
    not_analysed: list[str] = field(default_factory=list)
    #: (name, reason): analysed, but a verification gate refused to publish it.
    unverified: list[tuple[str, str]] = field(default_factory=list)
    #: The time budget ran out before these were started.
    not_reached: list[str] = field(default_factory=list)
    #: Models not refreshed in 14+ days. Full runs only.
    stale: list[str] = field(default_factory=list)
    #: The model the scan asked for, and (name, model) for any answer that came
    #: from a different one, so the AI Transparency page can't go quietly wrong.
    scoring_model: str = ""
    other_model: list[tuple[str, str]] = field(default_factory=list)
    #: Why Claude stopped being called, and which kind of error it was. Empty
    #: while it is still in use.
    model_stop: str = ""
    model_stop_kind: str = ""
    time_budget_minutes: int = 0

    @property
    def attempted(self) -> int:
        """Vendors given a proper go: blocked, robots-disallowed, unread and unreached ones don't count."""
        return (
            self.updated + self.unchanged + len(self.skipped) + len(self.scrape_failed)
            + len(self.other_failed) + len(self.no_answer) + len(self.unverified)
        )

    def markdown(self) -> str:
        """The run in plain words, for the job summary and the GitHub issue."""
        outcome = outcome_of(self)
        lines = ["## Weekly privacy scan", ""]
        if not self.finished:
            lines += [
                f"**The run was killed at vendor {self.reached}/{self.total} ({self.current}).** "
                "Vendors finished before that are already saved, and the next scan's hash gate "
                "skips them, so nothing done so far is lost.",
                "",
            ]
        elif outcome == "ok":
            lines += ["**Healthy.**", ""]
        else:
            lines += ["**This run failed because:**", ""]
            lines += [f"- {reason}" for reason in assess_scan(self)]
            lines.append("")

        if self.model_stop:
            lines += [f"Claude said: `{self.model_stop}`", ""]
        if outcome == "billing":
            lines += [_BILLING_FIX, ""]
        if outcome == "access":
            lines += [_ACCESS_FIX, ""]
        if outcome in ("out_of_time", "unfinished"):
            lines += [
                "To fix: run the scan again from the Actions tab. It picks up where this one "
                "stopped. If this keeps happening, raise the limits in `privacy-scan.yml`.",
                "",
            ]

        lines += [
            f"- Targets: {self.total}",
            f"- Updated: {self.updated}",
            f"- Unchanged (policy identical, score preserved): {self.unchanged}",
            f"- Blocked (no free source, skipped by choice): {self.blocked}",
        ]
        lines += _named_line("robots.txt asks bots not to read the page, skipped by choice", self.robots_disallowed)
        lines += _named_line("Claude billing, limit, key or model problem, not analysed, old score kept", self.not_analysed)
        lines += _named_line("Scrape failed", self.scrape_failed)
        lines += _named_line("Skipped, no usable text", self.skipped)
        lines += _named_line("Other errors", self.other_failed)
        lines += _named_line(
            "Claude gave no usable answer, old score kept", [f"{n} ({why})" for n, why in self.no_answer]
        )
        lines += _named_line(
            f"Answered by a model other than {self.scoring_model}", [f"{n} ({m})" for n, m in self.other_model]
        )
        lines += _named_line("Refused by a verification gate, old score kept", [n for n, _ in self.unverified])
        lines += _named_line("Not reached, out of time", self.not_reached)
        lines += _named_line("Not refreshed in 14+ days", self.stale)
        return "\n".join(lines)


def _named_line(label: str, names: list[str]) -> list[str]:
    return [f"- {label} ({len(names)}): {', '.join(names)}"] if names else []


def assess_scan(report: ScanReport) -> list[str]:
    """Why this run should count as failed. An empty list means it was healthy."""
    reasons: list[str] = []
    attempted = report.attempted

    if report.model_stop_kind == ACCESS:
        reasons.append(
            f"Claude refused {len(report.not_analysed)} vendor(s) because of the API key or model "
            "setting, so their previous scores stand."
        )
    elif report.model_stop or report.not_analysed:
        reasons.append(
            f"Claude refused {len(report.not_analysed)} vendor(s) over billing, a spend limit or a "
            "rate limit, so their previous scores stand."
        )
    if report.not_reached:
        reasons.append(
            f"The run ran out of time: {len(report.not_reached)} vendor(s) were not reached "
            f"within the {report.time_budget_minutes}-minute budget."
        )

    if report.other_model:
        served = sorted({model for _, model in report.other_model})
        reasons.append(
            f"{len(report.other_model)} vendor(s) were scored by {', '.join(served)}, not "
            f"{report.scoring_model}. Check the AI Transparency and Methodology pages still name "
            "the model that is really answering."
        )

    failed = len(report.skipped) + len(report.scrape_failed) + len(report.other_failed) + len(report.no_answer)
    if attempted and failed / attempted > MAX_FAILURE_RATE:
        reasons.append(
            f"{failed} of {attempted} vendors failed or were skipped, over the "
            f"{MAX_FAILURE_RATE:.0%} a normal week stays under."
        )

    # An all-unchanged week is healthy, so unchanged counts as progress. Only a run
    # that touched nothing at all is broken.
    if attempted and report.updated + report.unchanged == 0:
        reasons.append(f"The run attempted {attempted} vendor(s) and produced no updates or unchanged confirmations.")

    if report.total and len(report.unverified) / report.total > MAX_REFUSAL_RATE:
        reasons.append(
            f"Verification refused {len(report.unverified)} of {report.total} targets: that is a "
            "systemic problem (prompt regression, model change, or bad scrapes), not vendor churn."
        )

    tracked = report.total - report.blocked - len(report.robots_disallowed)
    if tracked > 0 and len(report.stale) / tracked > MAX_STALE_RATE:
        reasons.append(
            f"{len(report.stale)} models have not been refreshed in 14+ days, so the site is "
            "serving stale data."
        )
    return reasons


def outcome_of(report: ScanReport) -> str:
    """ok, billing, access, out_of_time, unfinished or failures. Picks the issue title."""
    if not report.finished:
        return "unfinished"
    if report.model_stop_kind == ACCESS:
        return "access"
    if report.model_stop or report.not_analysed:
        return "billing"
    if report.not_reached:
        return "out_of_time"
    return "failures" if assess_scan(report) else "ok"


def write_summary(report: ScanReport, path: Path) -> None:
    """Write the JSON the workflow reads. Atomic, so a kill can't leave half a file."""
    outcome = outcome_of(report)
    payload = {
        **asdict(report),
        "outcome": outcome,
        "reasons": assess_scan(report),
        "issue_title": _ISSUE_TITLES.get(outcome, ""),
        "issue_body": report.markdown(),
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".tmp")
    partial.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(partial, path)


def write_step_summary(markdown: str) -> None:
    """Show the result on the run's page, if we are running inside GitHub Actions."""
    target = os.environ.get("GITHUB_STEP_SUMMARY")
    if target:
        with open(target, "a", encoding="utf-8") as handle:
            handle.write(markdown + "\n")
