"""
run_evals.py — PromptPrivacy accuracy harness
=============================================
PURPOSE: Compares live Supabase scanner output against curated ground-truth
cases in test_cases.yaml, grading the free-text answers with a Claude judge,
and writes a Markdown report to evals/results/.

USAGE:
  python evals/run_evals.py                        # full run
  python evals/run_evals.py --filter "ChatGPT"     # run only matching cases
  python evals/run_evals.py --dry-run              # print cases without grading
  python evals/run_evals.py --scanner-json FILE    # grade evals/rescore.py output
  python evals/run_evals.py --min-score 15 --min-training 24 --min-opt-out 21
                                                   # exit 1 if accuracy really fell
                                                   # below these floors; exit 3 if
                                                   # the evals could not run

ENVIRONMENT (reads from backend/.env or environment):
  SUPABASE_URL          — Supabase project URL
  SUPABASE_KEY          — service-role or publishable key (read-only is fine)
  ANTHROPIC_API_KEY     — for the judge calls

OUTPUT:
  evals/results/report_<timestamp>.md
  evals/results/summary_<timestamp>.json   (the headline numbers, for CI)
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# Dependency checks — give a helpful error before crashing
# ---------------------------------------------------------------------------
try:
    import yaml
except ImportError:
    sys.exit("Missing dependency: pip install pyyaml>=6.0")

try:
    from dotenv import load_dotenv
except ImportError:
    sys.exit("Missing dependency: pip install python-dotenv")

try:
    from supabase import create_client
except ImportError:
    sys.exit("Missing dependency: pip install supabase")

from pydantic import ValidationError

# Load .env from backend/ if it exists
_env_path = Path(__file__).parent.parent / "backend" / ".env"
load_dotenv(_env_path)

# Must import after dotenv load
from judge_schema import JUDGE_PROMPT, JudgeVerdict  # noqa: E402
import providers  # noqa: E402

# Shared with the scanner, so both jobs read a billing error the same way.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
from run_health import ACCESS, BILLING, classify_model_error, describe_model_error  # noqa: E402

# ============================================================
# Config
# ============================================================

RESULTS_DIR = Path(__file__).parent / "results"
TEST_CASES_PATH = Path(__file__).parent / "test_cases.yaml"
#: Grades the training and opt-out answers. Cheap, because grading a sentence
#: against a label is easy, and the same judge must grade every run compared.
DEFAULT_CLAUDE_JUDGE = "claude-haiku-5-5"

# What a run concluded. COULD_NOT_RUN has its own exit code and its own issue,
# because it needs a top-up or a retry, while ACCURACY_FELL needs an investigation.
OK = "ok"
ACCURACY_FELL = "accuracy_fell"
COULD_NOT_RUN = "could_not_run"
EXIT_ACCURACY_FELL = 1
EXIT_COULD_NOT_RUN = 3

# Training-policy keywords used for classify_training_text()
_NO_TRAIN_HINTS = frozenset([
    "does not train", "not used to train", "never used to train",
    "not train", "no training", "opt out of training", "won't train",
    "will not train", "not used for training", "not use.*for training",
    "never train", "prohibit.*train",
])
_TRAINS_HINTS = frozenset([
    "may use.*train", "used to train", "used to improve", "train.*model",
    "improve.*model", "uses your", "use your data", "may share",
])


# ============================================================
# 1. Load ground-truth cases
# ============================================================

def load_cases(filter_str: str | None = None) -> list[dict[str, Any]]:
    """Load test_cases.yaml and optionally filter by name substring."""
    with open(TEST_CASES_PATH, encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    cases = data.get("cases", [])
    if filter_str:
        cases = [c for c in cases if filter_str.lower() in c["name"].lower()]
    return cases


# ============================================================
# 2. Fetch scanner output from Supabase
# ============================================================

def fetch_scanner_output(supabase_client: Any) -> dict[str, dict[str, Any]]:
    """
    Pull all rows from the models table.
    Returns a dict keyed by lowercase model name → row dict.
    """
    result = supabase_client.table("models").select("*").execute()
    rows = result.data or []
    return {row["name"].lower(): row for row in rows}


# ============================================================
# 3. Classify free-text training_policy → label
# ============================================================

def classify_training_text(text: str | None) -> str:
    """
    Heuristic classification of a training_policy text field.
    Returns one of: trains | doesnt_train | ambiguous

    Only a fallback now: the report labels come from the judge's own reading
    (JudgeVerdict.scanner_value). Kept for when a judge call fails.
    """
    if not text:
        return "ambiguous"
    lower = text.lower()

    no_train_score = sum(
        1 for hint in _NO_TRAIN_HINTS if re.search(hint, lower)
    )
    # Blank out the negated phrases before looking for affirmative ones.
    # Otherwise "not used to train our models" also matches "used to train"
    # and "train.*model", and a clear no-training statement scores as training.
    for hint in _NO_TRAIN_HINTS:
        lower = re.sub(hint, " ", lower)
    trains_score = sum(
        1 for hint in _TRAINS_HINTS if re.search(hint, lower)
    )

    if no_train_score > trains_score:
        return "doesnt_train"
    if trains_score > no_train_score:
        return "trains"
    return "ambiguous"


# ============================================================
# 4. LLM-as-judge grading
# ============================================================

class ClaudeJudge:
    """
    Grades each answer with one Claude call. Runs being compared must all go
    through one judge, because judges differ. JUDGE_PROMPT does not say which
    model wrote the text, so the judge is blind to grading Claude's own answers.
    """

    def __init__(self, model: str, client: Any = None) -> None:
        # The SDK may retry a rate limit or an overload here. A billing error is
        # still caught below, and the scanner's no-retry rule exists so a refusal
        # isn't hidden, which doesn't apply to grading a sentence.
        self.client = client or providers.claude_client(max_retries=2)
        self.model = model
        self.spent = 0.0
        # Set on the first billing, limit, key or model error. From then on no more
        # calls are made: 80 identical errors tell us nothing the first did not.
        self.billing_stop: str | None = None

    def note_if_billing(self, exc: Exception) -> bool:
        """Remember an error every later call would hit too. True if `exc` was one."""
        if classify_model_error(exc) not in (BILLING, ACCESS):
            return False
        self.billing_stop = describe_model_error(exc)
        print(f"    [STOP] Claude refused over billing, a limit, the key or the model, so no more calls this run: {self.billing_stop}")
        return True

    def ask(self, prompt: str, *, schema: dict | None = None) -> str:
        output_config: dict[str, Any] = {"effort": "low"}
        if schema is not None:
            from anthropic import transform_schema

            output_config["format"] = {"type": "json_schema", "schema": transform_schema(schema)}
        message = self.client.messages.create(
            model=self.model,
            max_tokens=4000,
            output_config=output_config,
            messages=[{"role": "user", "content": prompt}],
        )
        reply = providers.reply_from_message(message)
        self.spent += providers.cost_usd(self.model, reply.input_tokens, reply.output_tokens)
        return reply.text.strip()


def build_judge(model: str | None) -> ClaudeJudge:
    return ClaudeJudge(model or DEFAULT_CLAUDE_JUDGE)


def judge_label(judge: Any) -> str:
    return judge.model


def _call_judge(judge: Any, prompt: str, attempts: int = 2) -> JudgeVerdict | None:
    """
    Send the judge prompt and parse JSON into a JudgeVerdict.

    Returns None on failure, and None means NOT GRADED. It must never be read as a
    wrong answer: see summarise() and assess_run().
    """
    for attempt in range(1, attempts + 1):
        if judge.billing_stop:
            return None
        try:
            raw = judge.ask(prompt, schema=JudgeVerdict.model_json_schema())
            # Strip markdown fences if present
            if raw.startswith("```"):
                raw = re.sub(r"^```[a-z]*\n?", "", raw)
                raw = re.sub(r"\n?```$", "", raw)
            parsed = json.loads(raw)
            return JudgeVerdict(**parsed)
        except (json.JSONDecodeError, ValidationError, Exception) as exc:
            if judge.note_if_billing(exc):
                return None
            print(f"    [WARN] Judge call failed (attempt {attempt}/{attempts}): {exc}")
            time.sleep(2)
    return None


def grade_one(
    case: dict[str, Any],
    scanner_row: dict[str, Any] | None,
    judge: ClaudeJudge,
) -> dict[str, Any]:
    """
    Grade a single test case against the scanner row.
    Returns a result dict with pass/fail verdicts and narrative.
    """
    name = case["name"]
    expected_score = case["expected_score"]
    tolerance = case.get("score_tolerance", 10)
    expected_training = case["expected_training_policy"]
    expected_opt_out = case.get("expected_opt_out_available")

    result: dict[str, Any] = {
        "name": name,
        "found_in_db": scanner_row is not None,
        "score_pass": None,
        "training_verdict": None,
        "opt_out_verdict": None,
        "scanner_score": None,
        "scanner_training_label": None,
        "scanner_opt_out_label": None,
        "errors": [],
    }

    if scanner_row is None:
        result["errors"].append("Model not found in Supabase — add it or fix the name spelling.")
        return result

    # --- Score check (simple tolerance band) ---
    scanner_score = scanner_row.get("privacy_score")
    result["scanner_score"] = scanner_score
    if scanner_score is not None:
        result["score_pass"] = abs(int(scanner_score) - expected_score) <= tolerance
    else:
        result["errors"].append("privacy_score is NULL in Supabase.")

    # --- Training policy check (LLM judge) ---
    scanner_training_text = scanner_row.get("training_policy") or ""
    scanner_opt_out_text = scanner_row.get("can_you_opt_out") or ""
    scanner_training_label = classify_training_text(scanner_training_text)
    result["scanner_training_label"] = scanner_training_label

    # The judge sees enough of each field to read the whole answer. It used to
    # get 300 and 200 characters, which often cut off the sentence that settled
    # the verdict.
    training_prompt = JUDGE_PROMPT.format(
        model_name=name,
        expected_training_policy=expected_training,
        expected_opt_out=expected_opt_out,
        scanner_training_policy=scanner_training_text[:1500],
        scanner_opt_out=scanner_opt_out_text[:1000],
        scanner_score=scanner_score,
        field="training_policy",
    )
    result["training_verdict"] = _call_judge(judge, training_prompt)
    if not judge.billing_stop:
        time.sleep(2)  # spread the judge calls out a little

    # --- Opt-out check (LLM judge) ---
    opt_out_prompt = JUDGE_PROMPT.format(
        model_name=name,
        expected_training_policy=expected_training,
        expected_opt_out=expected_opt_out,
        scanner_training_policy=scanner_training_text[:1500],
        scanner_opt_out=scanner_opt_out_text[:1000],
        scanner_score=scanner_score,
        field="opt_out_available",
    )
    result["opt_out_verdict"] = _call_judge(judge, opt_out_prompt)
    if not judge.billing_stop:
        time.sleep(2)  # spread the judge calls out a little

    # Report labels come from the judge's reading, so they cannot contradict
    # its verdict. The heuristic is only a fallback for a failed judge call.
    tv, ov = result["training_verdict"], result["opt_out_verdict"]
    if tv and tv.scanner_value:
        result["scanner_training_label"] = tv.scanner_value
    result["scanner_opt_out_label"] = ov.scanner_value if ov and ov.scanner_value else "?"

    return result


# ============================================================
# 5. Report writer
# ============================================================

def _verdict_icon(verdict: JudgeVerdict | None) -> str:
    if verdict is None:
        return "⚠️"
    return {"match": "✅", "partial_match": "🟡", "mismatch": "❌"}.get(verdict.verdict, "⚠️")


def summarise(results: list[dict[str, Any]]) -> dict[str, Any]:
    """The headline numbers, computed once for the report, the console and CI."""
    found = [r for r in results if r["found_in_db"]]
    errors = [
        int(r["scanner_score"]) - r["_expected_score"]
        for r in found if r.get("scanner_score") is not None
    ]
    return {
        "cases": len(results),
        "found": len(found),
        "score_pass": sum(1 for r in results if r.get("score_pass")),
        "training_match": sum(
            1 for r in results
            if r.get("training_verdict") and r["training_verdict"].verdict == "match"
        ),
        "opt_out_match": sum(
            1 for r in results
            if r.get("opt_out_verdict") and r["opt_out_verdict"].verdict == "match"
        ),
        # How many answers the judge actually gave. A mismatch is an answer; a
        # failed call is not, so these are the honest denominators.
        "training_graded": sum(1 for r in found if r.get("training_verdict") is not None),
        "opt_out_graded": sum(1 for r in found if r.get("opt_out_verdict") is not None),
        "judge_failures": sum(
            1 for r in found for k in ("training_verdict", "opt_out_verdict") if r.get(k) is None
        ),
        # Signed: negative means the scanner scores lower than the ground truth.
        # A pass rate cannot show a systematic bias; this can.
        "mean_score_error": round(sum(errors) / len(errors), 1) if errors else None,
        "mean_abs_score_error": round(sum(abs(e) for e in errors) / len(errors), 1) if errors else None,
    }


def assess_run(
    s: dict[str, Any],
    floors: dict[str, int | None],
    model_stop: str | None,
) -> dict[str, Any]:
    """
    Decide what this run actually showed: OK, ACCURACY_FELL or COULD_NOT_RUN.

    A failed judge call is unknown, not wrong. So a metric only counts as fallen
    if it would miss its floor even with every ungraded answer counted as right.
    If the ungraded answers could still close the gap, nobody can say either way,
    and that is what the report has to say. Scores need no model call, so that
    floor is always judged, even in a billing outage.

    On 1 Nov 2026 80 failed calls were reported as training and opt-out at 0/40.
    Issue #164 announced an accuracy collapse that never happened.
    """
    found = s["found"]
    below: list[str] = []
    unknown: list[str] = []
    for label, got, ungraded, floor in (
        ("score within tolerance", s["score_pass"], 0, floors.get("score")),
        ("training match", s["training_match"], found - s["training_graded"], floors.get("training")),
        ("opt-out match", s["opt_out_match"], found - s["opt_out_graded"], floors.get("opt_out")),
    ):
        if floor is None or got >= floor:
            continue
        if got + ungraded < floor:
            below.append(f"{label} {got} < {floor}")
        else:
            unknown.append(f"{label} {got} with {ungraded} not graded, floor {floor}")

    # With no floors set (a local run) there is nothing to compare, but a run where
    # most of the judging failed still did not measure what it set out to.
    judge_calls = found * 2
    mostly_failed = bool(judge_calls) and s["judge_failures"] / judge_calls > 0.5

    if below:
        outcome, exit_code, title = ACCURACY_FELL, EXIT_ACCURACY_FELL, "📉 Scanner accuracy below floor"
    elif model_stop or unknown or mostly_failed:
        outcome, exit_code, title = COULD_NOT_RUN, EXIT_COULD_NOT_RUN, "⚠️ Accuracy evals could not run"
    else:
        outcome, exit_code, title = OK, 0, ""

    body: list[str] = []
    if outcome == ACCURACY_FELL:
        body += [
            "The monthly accuracy evals measured a real fall below the floors in `.github/workflows/evals.yml`.",
            "",
            *[f"- Below floor: {line}" for line in below],
            "",
            "Check for a wrong scrape target, a prompt regression or a vendor policy change "
            "before touching the ground truth.",
            "",
        ]
    if outcome == COULD_NOT_RUN or unknown or model_stop:
        body += [
            "**The judge could not grade everything, so this says nothing about training or "
            "opt-out accuracy.** A failed judge call is not a wrong answer.",
            "",
            *[f"- Unknown: {line}" for line in unknown],
        ]
        if model_stop:
            body += [
                f"- Claude said: `{model_stop}`",
                "- To fix: a credit message means checking https://platform.claude.com/settings/billing "
                "(the plan's included credits refresh on its billing cycle). A workspace or API usage "
                "limit is set at https://platform.claude.com/settings/workspaces, and the message says "
                "when access returns. A key error means checking the `ANTHROPIC_API_KEY` secret. Then "
                "run this workflow again from the Actions tab.",
            ]
        body.append("")
    body += [
        f"- Score within tolerance: {s['score_pass']}/{found} (floor {floors.get('score')})",
        f"- Training policy match: {s['training_match']}/{s['training_graded']} graded (floor {floors.get('training')})",
        f"- Opt-out match: {s['opt_out_match']}/{s['opt_out_graded']} graded (floor {floors.get('opt_out')})",
        f"- Mean score error: {s['mean_score_error']} (negative = scanner scores low)",
        f"- Judge calls failed: {s['judge_failures']}",
        "",
        '- Download the "evals-report" artifact for the per-vendor table and the judge\'s reasons.',
    ]
    return {
        "outcome": outcome,
        "exit_code": exit_code,
        "below_floor": below,
        "unknown": unknown,
        "model_stop": model_stop,
        "issue_title": title,
        "issue_body": "\n".join(body),
    }


def write_report(
    results: list[dict[str, Any]],
    run_at: datetime,
    source: str = "Supabase (live)",
    assessed: dict[str, Any] | None = None,
    judge: str | None = None,
) -> Path:
    """Write a Markdown report and a JSON summary to evals/results/; return the report path."""
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    ts = run_at.strftime("%Y%m%d_%H%M%S")
    out_path = RESULTS_DIR / f"report_{ts}.md"

    s = summarise(results)
    found = s["found"]
    assessed = assessed or assess_run(s, {}, None)
    (RESULTS_DIR / f"summary_{ts}.json").write_text(
        json.dumps({"run_at": run_at.isoformat(), "source": source, "judge": judge, **s, **assessed}, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    banner = {
        COULD_NOT_RUN: ["> ⚠️ **These evals could not run properly.** Ungraded answers are unknown, not wrong.", ""],
        ACCURACY_FELL: ["> 📉 **Accuracy fell below a floor.**", ""],
    }.get(assessed["outcome"], [])
    lines: list[str] = [
        f"# PromptPrivacy Evals Report",
        f"",
        *banner,
        f"**Run:** {run_at.strftime('%Y-%m-%d %H:%M UTC')}  ",
        f"**Scanner data:** {source}  ",
        f"**Judge:** {judge}  ",
        f"**Cases:** {s['cases']}  ",
        f"**Found in DB:** {found}/{s['cases']}  ",
        f"**Score within tolerance:** {s['score_pass']}/{found}  ",
        f"**Training policy match:** {s['training_match']}/{s['training_graded']} graded ({found - s['training_graded']} not graded)  ",
        f"**Opt-out match:** {s['opt_out_match']}/{s['opt_out_graded']} graded ({found - s['opt_out_graded']} not graded)  ",
        f"**Mean score error:** {s['mean_score_error']} (mean absolute {s['mean_abs_score_error']})  ",
        f"**Judge calls failed:** {s['judge_failures']}  ",
        f"",
        f"---",
        f"",
    ]

    for r in results:
        name = r["name"]
        lines.append(f"## {name}")
        lines.append("")

        if not r["found_in_db"]:
            lines.append("> ⚠️ **Not found in Supabase.** " + (r["errors"][0] if r["errors"] else ""))
            lines.append("")
            continue

        score_icon = "✅" if r.get("score_pass") else "❌"
        scanner_score = r.get("scanner_score", "N/A")
        lines.append(f"| Field | Ground Truth | Scanner | Status |")
        lines.append(f"|-------|-------------|---------|--------|")

        # Score row (metadata attached in main() as _expected_* keys)
        lines.append(
            f"| Score | {r.get('_expected_score', '?')} ±{r.get('_tolerance', '?')} "
            f"| {scanner_score} | {score_icon} |"
        )

        # Training row
        tv = r.get("training_verdict")
        lines.append(
            f"| Training policy | {r.get('_expected_training', '?')} "
            f"| {r.get('scanner_training_label', '?')} "
            f"| {_verdict_icon(tv)} {tv.verdict if tv else 'not graded'} |"
        )

        # Opt-out row
        ov = r.get("opt_out_verdict")
        lines.append(
            f"| Opt-out | {r.get('_expected_opt_out', '?')} "
            f"| {r.get('scanner_opt_out_label') or '?'} "
            f"| {_verdict_icon(ov)} {ov.verdict if ov else 'not graded'} |"
        )

        lines.append("")

        # Reasons
        if tv and tv.reason:
            lines.append(f"**Training verdict:** {tv.reason}")
        if ov and ov.reason:
            lines.append(f"**Opt-out verdict:** {ov.reason}")

        # Errors
        for err in r.get("errors", []):
            lines.append(f"> ⚠️ {err}")

        lines.append("")

    out_path.write_text("\n".join(lines), encoding="utf-8")
    return out_path


# ============================================================
# 6. Main
# ============================================================

def main() -> None:
    parser = argparse.ArgumentParser(description="PromptPrivacy evals harness")
    parser.add_argument(
        "--filter",
        metavar="TEXT",
        help="Only run cases whose name contains TEXT (case-insensitive)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Print cases and exit without grading",
    )
    parser.add_argument(
        "--scanner-json",
        metavar="FILE",
        help="Grade rows from an evals/rescore.py output file instead of live Supabase",
    )
    # Floors, as counts of cases. Below any of them the run exits non-zero, so the
    # monthly workflow fails and opens an issue instead of reporting a quiet,
    # green run over bad numbers. assess_run() decides what counts as below.
    parser.add_argument("--min-score", type=int, help="Fail if fewer scores are within tolerance")
    parser.add_argument("--min-training", type=int, help="Fail if fewer training verdicts match")
    parser.add_argument("--min-opt-out", type=int, help="Fail if fewer opt-out verdicts match")
    parser.add_argument("--judge-model", help=f"Claude judge model. Default {DEFAULT_CLAUDE_JUDGE}.")
    parser.add_argument("--env-file", help="Credentials file, for a worktree with no backend/.env")
    args = parser.parse_args()
    if args.env_file:
        load_dotenv(args.env_file)

    # --- Env ---
    supabase_url = os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_KEY") or os.getenv("VITE_SUPABASE_PUBLISHABLE_KEY")

    needed = {} if args.dry_run else {"ANTHROPIC_API_KEY": os.getenv("ANTHROPIC_API_KEY")}
    if not args.scanner_json:
        needed |= {"SUPABASE_URL": supabase_url, "SUPABASE_KEY": supabase_key}
    missing = [k for k, v in needed.items() if not v]
    if missing:
        sys.exit(f"Missing environment variables: {', '.join(missing)}")

    # --- Load cases ---
    cases = load_cases(args.filter)
    if not cases:
        sys.exit("No cases matched. Check --filter or test_cases.yaml.")

    print(f"Loaded {len(cases)} test cases.")

    if args.dry_run:
        for c in cases:
            print(f"  - {c['name']} (expected score {c['expected_score']}, training={c['expected_training_policy']})")
        return

    # --- Clients ---
    judge = build_judge(args.judge_model)

    # --- Fetch scanner output ---
    if args.scanner_json:
        source = f"offline rescore ({Path(args.scanner_json).name})"
        rows = json.loads(Path(args.scanner_json).read_text(encoding="utf-8"))["rows"]
        scanner_map = {row["name"].lower(): row for row in rows}
        print(f"Loaded {len(scanner_map)} rescored models from {args.scanner_json}.")
    else:
        source = "Supabase (live)"
        print("Fetching scanner output from Supabase...")
        supabase_client = create_client(supabase_url, supabase_key)  # type: ignore[arg-type]
        scanner_map = fetch_scanner_output(supabase_client)
        print(f"Found {len(scanner_map)} models in Supabase.")

    # --- Grade each case ---
    run_at = datetime.now(timezone.utc)
    results: list[dict[str, Any]] = []

    for case in cases:
        name = case["name"]
        print(f"\nGrading: {name}")

        scanner_row = scanner_map.get(name.lower())
        result = grade_one(case, scanner_row, judge)

        # Attach ground truth metadata for the report
        result["_expected_score"] = case["expected_score"]
        result["_tolerance"] = case.get("score_tolerance", 10)
        result["_expected_training"] = case["expected_training_policy"]
        result["_expected_opt_out"] = case.get("expected_opt_out_available")

        results.append(result)

        score_icon = "✅" if result.get("score_pass") else ("❌" if result["found_in_db"] else "⚠️")
        tv = result.get("training_verdict")
        print(f"  Score {score_icon} | Training {_verdict_icon(tv)}")

        time.sleep(1)  # rate limit between judge calls

    # --- Floors ---
    s = summarise(results)
    floors = {"score": args.min_score, "training": args.min_training, "opt_out": args.min_opt_out}
    assessed = assess_run(s, floors, judge.billing_stop)

    # --- Write report ---
    report_path = write_report(results, run_at, source, assessed, judge=judge_label(judge))
    print(f"\nReport written to: {report_path}")
    print(f"Judge spent ${judge.spent:.4f}.")

    # --- Summary ---
    found = s["found"]
    print(f"\n{'='*50}")
    print(f"Results: {found}/{s['cases']} found in DB")
    print(f"  Score within tolerance : {s['score_pass']}/{found}")
    print(f"  Training policy match  : {s['training_match']}/{s['training_graded']} graded")
    print(f"  Opt-out match          : {s['opt_out_match']}/{s['opt_out_graded']} graded")
    print(f"  Mean score error       : {s['mean_score_error']} (abs {s['mean_abs_score_error']})")
    print(f"  Judge calls failed     : {s['judge_failures']}")
    print(f"{'='*50}")

    if assessed["below_floor"]:
        print("ACCURACY BELOW FLOOR: " + "; ".join(assessed["below_floor"]))
    if assessed["outcome"] == COULD_NOT_RUN or assessed["unknown"]:
        print("EVALS COULD NOT RUN PROPERLY: " + ("; ".join(assessed["unknown"]) or "too many judge calls failed"))
    if assessed["model_stop"]:
        print(f"Claude said: {assessed['model_stop']}")
    if assessed["exit_code"]:
        sys.exit(assessed["exit_code"])


if __name__ == "__main__":
    try:
        main()
    except providers.StopRun as stop:
        sys.exit(f"STOPPED: {stop}")
