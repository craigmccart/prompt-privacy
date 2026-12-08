"""
test_compare_models.py — the comparison arithmetic, pinned
==========================================================

Run:  python -m pytest evals/test_compare_models.py -q

compare_models.py decides what the findings say about each model. These tests
pin that its score maths is the same maths as run_evals.py, that a vendor which
fell back to Gemini's published row is never credited to the candidate, and that
a monthly cost comes from measured tokens. No API keys, no network.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "backend"))
sys.path.insert(0, str(REPO / "evals"))

import compare_models as cm  # noqa: E402

CASES = [
    {"name": "A", "expected_score": 80, "score_tolerance": 10, "expected_training_policy": "trains", "expected_opt_out_available": True},
    {"name": "B", "expected_score": 50, "score_tolerance": 5, "expected_training_policy": "doesnt_train", "expected_opt_out_available": None},
    {"name": "C", "expected_score": 90, "score_tolerance": 10, "expected_training_policy": "ambiguous", "expected_opt_out_available": False},
]


def _rows(a=75, b=60, c=None):
    rows = {"a": {"name": "A", "privacy_score": a}, "b": {"name": "B", "privacy_score": b}}
    if c is not None:
        rows["c"] = {"name": "C", "privacy_score": c}
    return rows


def test_score_metrics_match_run_evals_arithmetic():
    run_evals = pytest.importorskip("run_evals")
    results = [
        {"found_in_db": True, "scanner_score": 75, "_expected_score": 80, "score_pass": True},
        {"found_in_db": True, "scanner_score": 60, "_expected_score": 50, "score_pass": False},
        {"found_in_db": False, "scanner_score": None, "_expected_score": 90, "score_pass": None},
    ]
    theirs = run_evals.summarise(results)

    ours = cm.score_metrics(_rows(), CASES)

    assert ours["within"] == theirs["score_pass"]
    assert ours["mean_error"] == theirs["mean_score_error"]
    assert ours["mean_abs_error"] == theirs["mean_abs_score_error"]


def test_score_metrics_can_be_limited_to_some_vendors():
    assert cm.score_metrics(_rows(), CASES, only={"a"})["found"] == 1


def test_a_boundary_score_counts_as_within_tolerance():
    assert cm.score_metrics(_rows(a=70, b=55), CASES)["within"] == 2


@pytest.mark.parametrize(
    "text, label",
    [
        ("Does not train on your content.", "doesnt_train"),
        ("Doesn't train on your content.", "doesnt_train"),
        ("Trains on your content by default, with an opt-out.", "trains"),
        ("Trains on your content by default.", "trains"),
        ("Not specified", "ambiguous"),
        ("", "ambiguous"),
        (None, "ambiguous"),
    ],
)
def test_training_label_comes_from_the_required_opening(text, label):
    assert cm.label_training(text) == label


@pytest.mark.parametrize(
    "text, label",
    [
        ("Yes. Use the settings page.", True),
        ("No. Training cannot be switched off.", False),
        ("Not applicable. Content is not used.", None),
        ("Not specified.", "unspecified"),
        ("Maybe, it is unclear.", "unspecified"),
        (None, "unspecified"),
    ],
)
def test_opt_out_label_comes_from_the_required_opening(text, label):
    assert cm.label_opt_out(text) == label


def test_rule_metrics_compare_labels_with_ground_truth():
    rows = {
        "a": {"name": "A", "training_policy": "Trains on your content by default.", "can_you_opt_out": "Yes. Settings."},
        "b": {"name": "B", "training_policy": "Trains on your content.", "can_you_opt_out": "Not applicable."},
        "c": {"name": "C", "training_policy": "Not specified", "can_you_opt_out": "Not specified."},
    }
    assert cm.rule_metrics(rows, CASES) == {"training": 2, "opt_out": 2, "found": 3}


@pytest.mark.parametrize(
    "outcome, kind",
    [
        ("rescored (1000 chars from https://x)", "published"),
        ("rescored (2000 chars from 2 documents)", "published"),
        ("kept published: scrape_method is blocked", "blocked"),
        ("kept published: scrape failed (ConnectError)", "unreadable"),
        ("kept published: scrape too short (10 chars)", "unreadable"),
        ("kept published: content guard 'x' absent", "unreadable"),
        ("kept published: supporting document missing: y", "unreadable"),
        ("kept published: gate refused: Two independent passes disagreed by 14 points", "consistency"),
        ("kept published: gate refused: Second pass failed its own evidence gate (x)", "consistency"),
        ("kept published: gate refused: Second scoring pass returned no usable analysis", "consistency"),
        ("kept published: gate refused: Score moved 30 points from 33 on only 3 verified", "drift"),
        ("kept published: gate refused: 3/6 criteria scored without a quote found", "evidence"),
        ("kept published: gate refused: No criterion was backed by a quote", "evidence"),
        ("kept published: gate refused: Gemini returned no usable analysis after retries", "evidence"),
        ("kept published: analysis failed (ValueError)", "failed"),
    ],
)
def test_outcomes_are_sorted_by_which_gate_decided(outcome, kind):
    assert cm.classify_outcome(outcome) == kind


def test_gate_summary_excludes_vendors_no_model_could_have_read():
    summary = cm.gate_summary({
        "A": "rescored (1 chars from u)",
        "B": "kept published: gate refused: Score moved 30 points",
        "C": "kept published: scrape_method is blocked",
        "D": "kept published: scrape too short (10 chars)",
    })
    assert summary["attempted"] == 2
    assert summary["published"] == 1
    assert summary["drift"] == 1


def test_own_readings_ignore_rows_that_fell_back_to_published():
    run = {
        "rows": [{"name": "A", "privacy_score": 75}, {"name": "B", "privacy_score": 60}],
        "outcomes": {"A": "rescored (1 chars from u)", "B": "kept published: gate refused: Score moved"},
    }
    assert set(cm.own_rows(run)) == {"a"}


def test_first_pass_reading_is_the_model_with_no_gate_in_the_way():
    run = {
        "gate_log": {"A": [{"composite": 71}, {"composite": 99}], "B": [{"composite": 40}]},
        "outcomes": {"A": "rescored (1 chars from u)", "B": "kept published: gate refused: x"},
    }
    readings = cm.first_pass_rows(run)
    assert readings["a"]["privacy_score"] == 71
    assert readings["b"]["privacy_score"] == 40


def test_gate_log_totals_count_every_quote_the_gate_threw_out():
    run = {"gate_log": {"A": [{"verified": 5, "neutral": 1, "unsupported": 0}, {"verified": 3, "neutral": 1, "unsupported": 2}]}}
    assert cm.quote_totals(run) == {"passes": 2, "verified": 8, "neutral": 2, "unsupported": 2}


REPORT = """# PromptPrivacy Evals Report

## ChatGPT (Free)

| Field | Ground Truth | Scanner | Status |
|-------|-------------|---------|--------|
| Score | 60 ±10 | 45 | ❌ |
| Training policy | trains | trains | ✅ match |
| Opt-out | True | true | ✅ match |

**Training verdict:** fine

## Claude (Free/Pro)

| Field | Ground Truth | Scanner | Status |
|-------|-------------|---------|--------|
| Score | 80 ±10 | 75 | ✅ |
| Training policy | ambiguous | trains | 🟡 partial_match |
| Opt-out | True | true | ❌ mismatch |
"""


def test_parses_a_graded_report_into_rows():
    rows = cm.parse_report(REPORT)
    assert rows["chatgpt (free)"]["privacy_score"] == 45
    assert rows["claude (free/pro)"]["privacy_score"] == 75
    assert rows["claude (free/pro)"]["training_verdict"] == "partial_match"
    assert rows["claude (free/pro)"]["opt_out_verdict"] == "mismatch"


def test_usage_summary_reports_per_call_means_and_what_was_billed():
    entries = [
        {"model": "claude-haiku-5-5", "mode": "batch", "input_tokens": 1000, "output_tokens": 200, "thought_tokens": 0, "cost_usd": 0.5, "stop_reason": "end_turn", "vendor": "A"},
        {"model": "claude-haiku-5-5", "mode": "batch", "input_tokens": 3000, "output_tokens": 400, "thought_tokens": 0, "cost_usd": 0.25, "stop_reason": "end_turn", "vendor": "B"},
        {"model": "claude-haiku-5-5", "mode": "live", "input_tokens": 3000, "output_tokens": 0, "thought_tokens": 0, "cost_usd": 0.25, "stop_reason": "refusal", "vendor": "B"},
    ]
    usage = cm.usage_summary(entries)
    assert usage["calls"] == 3
    assert usage["mean_input"] == pytest.approx(7000 / 3)
    assert usage["billed_usd"] == pytest.approx(1.0)
    assert usage["stop_reasons"] == {"end_turn": 2, "refusal": 1}


def test_monthly_cost_uses_measured_tokens_at_the_standard_rate():
    usage = {"mean_input": 10_000, "mean_output": 2_000, "mean_thought": 0}
    assert cm.monthly_cost("claude-sonnet-5-5", usage, calls=250) == pytest.approx(250 * (0.02 + 0.02))


def test_monthly_cost_at_the_batch_rate_is_half():
    usage = {"mean_input": 10_000, "mean_output": 2_000, "mean_thought": 0}
    assert cm.monthly_cost("claude-sonnet-5-5", usage, calls=250, batch=True) == pytest.approx(250 * 0.02)


def test_paired_difference_interval_covers_zero_when_there_is_no_signal():
    low, mean, high = cm.paired_interval([1, -1, 2, -2, 1, -1, 2, -2], seed=7)
    assert low < 0 < high
    assert mean == pytest.approx(0)


def test_paired_difference_interval_is_clear_of_zero_on_a_real_gap():
    low, mean, high = cm.paired_interval([5, 6, 7, 5, 6, 7, 5, 6], seed=7)
    assert low > 0
    assert low <= mean <= high


def test_paired_interval_is_repeatable():
    data = [3, -4, 1, 7, -2, 0, 5]
    assert cm.paired_interval(data, seed=1) == cm.paired_interval(data, seed=1)
