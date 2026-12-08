"""
test_run_evals.py — "the evals could not run" is not "accuracy fell"
====================================================================

Run:  python -m pytest evals/test_run_evals.py -q

On 1 Nov 2026 all 80 judge calls failed with a Gemini 402. Each failure counted
as a wrong answer, so training and opt-out scored 0/40 and issue #164 announced
an accuracy collapse that never happened. These tests use no API keys and no
network: the judge is the real Anthropic SDK talking to a fake transport.
"""

from __future__ import annotations

import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import anthropic
import httpx2
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import run_evals  # noqa: E402

CREDIT_EMPTY = {"type": "error", "error": {
    "type": "invalid_request_error",
    "message": "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing.",
}}
BAD_KEY = {"type": "error", "error": {"type": "authentication_error", "message": "invalid x-api-key"}}
MATCH = {"verdict": "match", "confidence": 90, "scanner_value": "doesnt_train", "reason": "Same answer."}
MISMATCH = {"verdict": "mismatch", "confidence": 90, "scanner_value": "trains", "reason": "Different answer."}
FLOORS = {"score": 15, "training": 24, "opt_out": 21}


def _judge(status: int, body: dict, calls: list[dict]) -> run_evals.ClaudeJudge:
    """The real judge, its HTTP answered by a fake transport."""

    def handler(request: httpx2.Request) -> httpx2.Response:
        calls.append(json.loads(request.content))
        return httpx2.Response(status, json=body)

    client = anthropic.Anthropic(
        api_key="dummy", base_url="https://api.anthropic.com", max_retries=0,
        http_client=httpx2.Client(transport=httpx2.MockTransport(handler)),
    )
    return run_evals.ClaudeJudge("claude-haiku-5-5", client=client)


def _answering(verdict: dict) -> dict:
    return {
        "id": "msg_test", "type": "message", "role": "assistant", "model": "claude-haiku-5-5",
        "content": [{"type": "text", "text": json.dumps(verdict)}], "stop_reason": "end_turn",
        "stop_sequence": None, "usage": {"input_tokens": 500, "output_tokens": 50},
    }


def _case(name: str = "Acme") -> dict:
    return {
        "name": name, "expected_score": 70, "score_tolerance": 10,
        "expected_training_policy": "doesnt_train", "expected_opt_out_available": True,
    }


def _row() -> dict:
    return {"name": "Acme", "privacy_score": 72, "training_policy": "No.", "can_you_opt_out": "Yes."}


def _graded(result: dict) -> dict:
    return {**result, "_expected_score": 70, "_tolerance": 10, "_expected_training": "doesnt_train",
            "_expected_opt_out": True}


def _summary(**numbers) -> dict:
    base = {
        "cases": 40, "found": 40, "score_pass": 16, "training_match": 30, "training_graded": 40,
        "opt_out_match": 30, "opt_out_graded": 40, "judge_failures": 0,
        "mean_score_error": -1.0, "mean_abs_score_error": 9.0,
    }
    return {**base, **numbers}


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch):
    monkeypatch.setattr(time, "sleep", lambda _seconds: None)


# ------------------------------------------------------------------
# The judge
# ------------------------------------------------------------------

def test_the_judge_is_claude_haiku_by_default():
    assert run_evals.DEFAULT_CLAUDE_JUDGE == "claude-haiku-5-5"


def test_a_judge_call_grades_through_structured_output():
    calls: list[dict] = []
    judge = _judge(200, _answering(MATCH), calls)
    result = run_evals.grade_one(_case(), _row(), judge)
    assert result["training_verdict"].verdict == "match"
    assert calls[0]["model"] == "claude-haiku-5-5"
    assert calls[0]["output_config"]["format"]["type"] == "json_schema"


@pytest.mark.parametrize("status, body", [(400, CREDIT_EMPTY), (401, BAD_KEY)])
def test_first_billing_or_key_error_stops_every_later_judge_call(status, body):
    calls: list[dict] = []
    judge = _judge(status, body, calls)

    for name in ("A", "B", "C"):
        result = run_evals.grade_one(_case(name), _row(), judge)
        assert result["training_verdict"] is None
        assert result["opt_out_verdict"] is None
        # The score needs no model call, so it is still graded.
        assert result["score_pass"] is True

    assert len(calls) == 1
    assert body["error"]["message"] in judge.billing_stop


def test_the_judge_prompt_does_not_say_who_wrote_the_answer():
    # A Claude judge grading Claude's answers must not be told that it is.
    for name in ("Claude", "Anthropic", "Gemini", "Google", "Opus", "Sonnet", "Haiku"):
        assert not re.search(rf"\b{name}\b", run_evals.JUDGE_PROMPT), name


def test_the_gemini_baseline_is_gone():
    assert not hasattr(run_evals, "run_baseline")
    assert not hasattr(run_evals, "Gemini")
    assert "gemini" not in Path(run_evals.__file__).read_text(encoding="utf-8").lower()


def test_a_failed_judge_call_is_not_a_wrong_answer():
    results = [
        _graded({"name": "A", "found_in_db": True, "score_pass": True, "scanner_score": 72,
                 "training_verdict": run_evals.JudgeVerdict(**MATCH), "opt_out_verdict": None}),
        _graded({"name": "B", "found_in_db": True, "score_pass": True, "scanner_score": 72,
                 "training_verdict": run_evals.JudgeVerdict(**MISMATCH), "opt_out_verdict": None}),
    ]
    summary = run_evals.summarise(results)

    assert summary["training_match"] == 1
    assert summary["training_graded"] == 2  # a mismatch is a real answer
    assert summary["opt_out_match"] == 0
    assert summary["opt_out_graded"] == 0   # a failed call is no answer at all
    assert summary["judge_failures"] == 2


# ------------------------------------------------------------------
# Could not run, or accuracy fell?
# ------------------------------------------------------------------

def test_the_first_of_november_run_reads_as_could_not_run():
    # The real numbers from run 41304988545.
    summary = _summary(training_match=0, training_graded=0, opt_out_match=0, opt_out_graded=0, judge_failures=80)
    assessed = run_evals.assess_run(summary, FLOORS, model_stop="credit balance is too low")

    assert assessed["outcome"] == run_evals.COULD_NOT_RUN
    assert assessed["exit_code"] == run_evals.EXIT_COULD_NOT_RUN
    assert assessed["below_floor"] == []
    assert "could not run" in assessed["issue_title"].lower()
    assert "fell" not in assessed["issue_title"].lower() and "below floor" not in assessed["issue_title"].lower()
    assert "credit balance is too low" in assessed["issue_body"]
    assert "https://platform.claude.com/settings/billing" in assessed["issue_body"]
    assert "ai.studio" not in assessed["issue_body"]


def test_real_low_scores_read_as_accuracy_fell():
    summary = _summary(training_match=17, opt_out_match=30)
    assessed = run_evals.assess_run(summary, FLOORS, model_stop=None)

    assert assessed["outcome"] == run_evals.ACCURACY_FELL
    assert assessed["exit_code"] == 1
    assert any("training" in line for line in assessed["below_floor"])
    assert "below floor" in assessed["issue_title"].lower()


def test_a_shortfall_the_failed_calls_could_explain_is_unknown_not_a_fall():
    # 23 matches and 2 ungraded against a floor of 24: it may or may not have passed.
    summary = _summary(training_match=23, training_graded=38, judge_failures=2)
    assessed = run_evals.assess_run(summary, FLOORS, model_stop=None)

    assert assessed["outcome"] == run_evals.COULD_NOT_RUN
    assert assessed["below_floor"] == []
    assert any("training" in line for line in assessed["unknown"])


def test_a_shortfall_the_failed_calls_cannot_explain_is_a_real_fall():
    # 20 matches plus 2 ungraded still cannot reach 24, even if both had matched.
    summary = _summary(training_match=20, training_graded=38, judge_failures=2)
    assessed = run_evals.assess_run(summary, FLOORS, model_stop=None)

    assert assessed["outcome"] == run_evals.ACCURACY_FELL
    assert any("training" in line for line in assessed["below_floor"])


def test_a_couple_of_failed_calls_do_not_fail_a_run_that_clears_its_floors():
    summary = _summary(training_match=30, training_graded=39, opt_out_graded=39, judge_failures=2)
    assessed = run_evals.assess_run(summary, FLOORS, model_stop=None)

    assert assessed["outcome"] == run_evals.OK
    assert assessed["exit_code"] == 0


def test_the_score_floor_is_still_judged_when_the_judge_cannot_run():
    # Scores need no model call, so a real drop there is still a real drop.
    summary = _summary(score_pass=4, training_match=0, training_graded=0, opt_out_match=0,
                       opt_out_graded=0, judge_failures=80)
    assessed = run_evals.assess_run(summary, FLOORS, model_stop="credit balance is too low")

    assert assessed["outcome"] == run_evals.ACCURACY_FELL
    assert assessed["unknown"]
    assert "credit balance is too low" in assessed["issue_body"]


def test_a_billing_stop_fails_even_without_floors():
    # A local run with no --min flags must not look like it passed.
    assessed = run_evals.assess_run(_summary(), {}, model_stop="credit balance is too low")
    assert assessed["outcome"] == run_evals.COULD_NOT_RUN


def test_mostly_failed_judge_calls_fail_even_without_floors():
    summary = _summary(training_graded=10, opt_out_graded=10, training_match=8, opt_out_match=8, judge_failures=60)
    assert run_evals.assess_run(summary, {}, model_stop=None)["outcome"] == run_evals.COULD_NOT_RUN


def test_healthy_numbers_pass():
    assessed = run_evals.assess_run(_summary(), FLOORS, model_stop=None)
    assert assessed["outcome"] == run_evals.OK
    assert assessed["exit_code"] == 0


# ------------------------------------------------------------------
# The report and the summary file the workflow reads
# ------------------------------------------------------------------

def test_a_run_with_no_credit_exits_3_after_one_call(monkeypatch, tmp_path, capsys):
    # The whole of main(), from the command line down, on the real empty-credit path.
    calls: list[dict] = []
    rows = tmp_path / "rescore.json"
    rows.write_text(json.dumps({"rows": [{**_row(), "name": name} for name in ("A", "B")]}), encoding="utf-8")
    monkeypatch.setattr(run_evals, "RESULTS_DIR", tmp_path)
    monkeypatch.setattr(run_evals, "load_cases", lambda _filter: [_case("A"), _case("B")])
    judge = _judge(400, CREDIT_EMPTY, calls)
    monkeypatch.setattr(run_evals, "build_judge", lambda _model: judge)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(sys, "argv", [
        "run_evals.py", "--scanner-json", str(rows), "--min-score", "2", "--min-training", "2", "--min-opt-out", "2",
    ])

    with pytest.raises(SystemExit) as stopped:
        run_evals.main()

    assert stopped.value.code == run_evals.EXIT_COULD_NOT_RUN
    assert len(calls) == 1
    assert "COULD NOT RUN" in capsys.readouterr().out
    written = json.loads(next(tmp_path.glob("summary_*.json")).read_text(encoding="utf-8"))
    assert written["outcome"] == run_evals.COULD_NOT_RUN
    assert written["score_pass"] == 2
    assert written["training_graded"] == 0
    assert written["judge"] == "claude-haiku-5-5"


def test_the_key_is_required_before_any_work(monkeypatch, tmp_path):
    rows = tmp_path / "rescore.json"
    rows.write_text(json.dumps({"rows": []}), encoding="utf-8")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(run_evals, "load_dotenv", lambda *_a, **_k: None)
    monkeypatch.setattr(sys, "argv", ["run_evals.py", "--scanner-json", str(rows)])
    with pytest.raises(SystemExit) as stopped:
        run_evals.main()
    assert "ANTHROPIC_API_KEY" in str(stopped.value.code)


def test_report_and_summary_say_what_happened(monkeypatch, tmp_path):
    monkeypatch.setattr(run_evals, "RESULTS_DIR", tmp_path)
    results = [_graded({"name": "Acme", "found_in_db": True, "score_pass": True, "scanner_score": 72,
                        "training_verdict": None, "opt_out_verdict": None, "errors": []})]
    summary = run_evals.summarise(results)
    assessed = run_evals.assess_run(summary, {"training": 1}, model_stop="credit balance is too low")

    report = run_evals.write_report(
        results, datetime(2026, 11, 1, tzinfo=timezone.utc), assessed=assessed, judge="claude-haiku-5-5",
    )

    text = report.read_text(encoding="utf-8")
    assert "could not run" in text.lower()
    assert "not graded" in text
    assert "claude-haiku-5-5" in text
    assert "baseline" not in text.lower()

    written = json.loads(next(tmp_path.glob("summary_*.json")).read_text(encoding="utf-8"))
    assert written["outcome"] == run_evals.COULD_NOT_RUN
    assert written["issue_title"] == assessed["issue_title"]
    assert written["issue_body"] == assessed["issue_body"]
    assert written["training_graded"] == 0
