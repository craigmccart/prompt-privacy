"""
compare_models.py — put several rescore runs side by side, without the judge
============================================================================
PURPOSE: turn evals/rescore.py output into the numbers a model decision needs:
accuracy against test_cases.yaml, how many analyses got through the gates, and
what each model actually cost in tokens. Nothing here calls a model, so it costs
nothing to run and can be re-run as often as the question changes.

USAGE (from the repo root):
  python evals/compare_models.py \
      --control evals/results/report_20261018_153554.md \
      --run "Published today=evals/results/published_2026-11-01.json" \
      --run "Haiku 5.5=evals/results/haiku.json" \
      --out evals/results/comparison.md

THREE WAYS OF COUNTING ACCURACY, because a refused reading falls back to the
published row, and that row was written by Gemini:
  - as published: what the site would show. Mirrors production and run_evals.py.
    A model with a poor gate pass rate is flattered here by Gemini's old rows.
  - own readings: only vendors where this model's reading got through the gates.
  - first pass: this model's first reading of every vendor it attempted, with
    the gates' verdict ignored. The nearest thing to raw model accuracy.

Training and opt-out use the opening words the prompt demands ("Trains", "Does
not train", "Yes.", "No." and so on) rather than an LLM judge. That is a stricter
reading than the judge's, so the numbers are not comparable with the judge's
match counts in the October findings. They are comparable with each other.
"""

from __future__ import annotations

import argparse
import json
import random
import re
import sys
from collections import Counter
from collections.abc import Iterable
from pathlib import Path
from typing import Any

import yaml

sys.path.insert(0, str(Path(__file__).parent))

import providers  # noqa: E402

TEST_CASES_PATH = Path(__file__).parent / "test_cases.yaml"

#: Rough monthly volume of long scoring calls, used for the cost column.
MONTHLY_CALLS = 250

#: Vendors a model might be tempted to go easy on. Reported per vendor.
OWN_VENDORS = {
    "Anthropic": ("Claude (Free/Pro)", "Claude Enterprise"),
    "Google": ("Gemini (Free)", "Gemini for Workspace"),
}


def load_cases() -> list[dict[str, Any]]:
    return yaml.safe_load(TEST_CASES_PATH.read_text(encoding="utf-8"))["cases"]


# ============================================================
# Accuracy
# ============================================================

def score_metrics(rows: dict[str, dict], cases: list[dict], only: set[str] | None = None) -> dict[str, Any]:
    """Within tolerance and signed error, with the same arithmetic as run_evals.summarise."""
    errors: list[int] = []
    within = 0
    for case in cases:
        key = case["name"].lower()
        if only is not None and key not in only:
            continue
        row = rows.get(key)
        if row is None or row.get("privacy_score") is None:
            continue
        error = int(row["privacy_score"]) - case["expected_score"]
        errors.append(error)
        within += abs(error) <= case.get("score_tolerance", 10)
    return {
        "found": len(errors),
        "within": within,
        "mean_error": round(sum(errors) / len(errors), 1) if errors else None,
        "mean_abs_error": round(sum(abs(e) for e in errors) / len(errors), 1) if errors else None,
    }


def label_training(text: str | None) -> str:
    """The label the prompt's required opening implies. Anything else is 'ambiguous'."""
    opening = (text or "").strip().lower()
    if opening.startswith(("does not train", "doesn't train", "doesn’t train", "do not train")):
        return "doesnt_train"
    if opening.startswith("trains"):
        return "trains"
    return "ambiguous"


def label_opt_out(text: str | None) -> bool | None | str:
    """True, False, None (not applicable), or 'unspecified', from the required opening."""
    opening = (text or "").strip().lower()
    if opening.startswith("yes"):
        return True
    if opening.startswith("not applicable"):
        return None
    if opening.startswith("no.") or opening.startswith("no,") or opening == "no":
        return False
    return "unspecified"


def rule_metrics(rows: dict[str, dict], cases: list[dict]) -> dict[str, int]:
    """Training and opt-out matches from the required openings. No model involved."""
    training = opt_out = found = 0
    for case in cases:
        row = rows.get(case["name"].lower())
        if row is None:
            continue
        found += 1
        training += label_training(row.get("training_policy")) == case["expected_training_policy"]
        expected = case.get("expected_opt_out_available")
        got = label_opt_out(row.get("can_you_opt_out"))
        opt_out += got == expected and type(got) is type(expected)
    return {"training": training, "opt_out": opt_out, "found": found}


# ============================================================
# Gates
# ============================================================

def classify_outcome(outcome: str) -> str:
    """Which part of the pipeline decided this vendor's result."""
    if outcome.startswith("rescored"):
        return "published"
    if "scrape_method is blocked" in outcome:
        return "blocked"
    if "analysis failed" in outcome:
        return "failed"
    if "gate refused" in outcome:
        if "disagreed" in outcome or "Second" in outcome:
            return "consistency"
        if "Score moved" in outcome:
            return "drift"
        return "evidence"
    return "unreadable"


def gate_summary(outcomes: dict[str, str]) -> dict[str, int]:
    """Vendors attempted, and where they ended up. Blocked and unreadable pages never reached a model."""
    counts = Counter(classify_outcome(o) for o in outcomes.values())
    attempted = sum(counts[k] for k in ("published", "evidence", "consistency", "drift", "failed"))
    return {"attempted": attempted, **{k: counts[k] for k in ("published", "evidence", "consistency", "drift", "failed", "blocked", "unreadable")}}


def own_rows(run: dict) -> dict[str, dict]:
    """Rows this model's own reading produced, leaving out fallbacks to the published row."""
    return {
        row["name"].lower(): row
        for row in run.get("rows", [])
        if classify_outcome(run.get("outcomes", {}).get(row["name"], "")) == "published"
    }


def first_pass_rows(run: dict) -> dict[str, dict]:
    """This model's first reading of each vendor, whatever the gates then decided."""
    return {
        name.lower(): {"name": name, "privacy_score": passes[0]["composite"]}
        for name, passes in run.get("gate_log", {}).items()
        if passes
    }


def quote_totals(run: dict) -> dict[str, int]:
    """Across every scoring pass: criteria evidenced, honestly silent, and thrown out."""
    totals = {"passes": 0, "verified": 0, "neutral": 0, "unsupported": 0}
    for passes in run.get("gate_log", {}).values():
        for result in passes:
            totals["passes"] += 1
            for key in ("verified", "neutral", "unsupported"):
                totals[key] += result[key]
    return totals


# ============================================================
# The October control
# ============================================================

_SECTION = re.compile(r"^## (.+)$", re.M)
_SCORE = re.compile(r"^\| Score \| [^|]+\| (\d+) \|", re.M)
_VERDICT = {"training_verdict": re.compile(r"^\| Training policy \|.*?(match|partial_match|mismatch|error) \|$", re.M),
            "opt_out_verdict": re.compile(r"^\| Opt-out \|.*?(match|partial_match|mismatch|error) \|$", re.M)}


def parse_report(markdown: str) -> dict[str, dict]:
    """
    Per-vendor scores and judge verdicts from a run_evals.py report.

    The rows behind the 18 October control were not kept, only this report, so
    it is the only per-vendor record of that run.
    """
    rows: dict[str, dict] = {}
    parts = _SECTION.split(markdown)
    for name, body in zip(parts[1::2], parts[2::2]):
        score = _SCORE.search(body)
        if not score:
            continue
        row: dict[str, Any] = {"name": name.strip(), "privacy_score": int(score.group(1))}
        for field, pattern in _VERDICT.items():
            verdict = pattern.search(body)
            row[field] = verdict.group(1) if verdict else None
        rows[name.strip().lower()] = row
    return rows


# ============================================================
# Tokens and money
# ============================================================

def usage_summary(entries: list[dict]) -> dict[str, Any]:
    """Mean tokens per call, and what was really billed, batch discount included."""
    calls = len(entries)
    if not calls:
        return {"calls": 0, "mean_input": 0, "mean_output": 0, "mean_thought": 0, "billed_usd": 0.0, "stop_reasons": {}, "models": []}
    return {
        "calls": calls,
        "mean_input": sum(e["input_tokens"] for e in entries) / calls,
        "mean_output": sum(e["output_tokens"] for e in entries) / calls,
        "mean_thought": sum(e.get("thought_tokens", 0) for e in entries) / calls,
        "billed_usd": sum(e["cost_usd"] for e in entries),
        "stop_reasons": dict(Counter(e["stop_reason"] for e in entries)),
        "models": sorted({e["model"] for e in entries}),
    }


def monthly_cost(model: str, usage: dict, calls: int = MONTHLY_CALLS, batch: bool = False) -> float:
    """What this many calls would cost at the measured mean size. Standard rate unless batch."""
    per_call = providers.cost_usd(model, usage["mean_input"], usage["mean_output"], usage["mean_thought"], batch=batch)
    return per_call * calls


def paired_interval(differences: Iterable[float], seed: int = 20261101, draws: int = 4000) -> tuple[float, float, float]:
    """
    Bootstrap 95% interval for a mean paired difference.

    Used to say whether a gap between two models is distinguishable from noise on
    this sample. An interval that covers zero means this sample cannot tell.
    """
    values = list(differences)
    rng = random.Random(seed)
    means = sorted(sum(rng.choices(values, k=len(values))) / len(values) for _ in range(draws))
    return means[int(draws * 0.025)], sum(values) / len(values), means[int(draws * 0.975) - 1]


# ============================================================
# The report
# ============================================================

def _load_run(path: str) -> dict:
    run = json.loads(Path(path).read_text(encoding="utf-8"))
    run["_by_name"] = {row["name"].lower(): row for row in run.get("rows", [])}
    run["_usage"] = None
    if run.get("store") and Path(run["store"]).exists():
        run["_usage"] = usage_summary(providers.ResponseStore(Path(run["store"])).entries)
    return run


def _fmt(value: Any) -> str:
    return "n/a" if value is None else str(value)


def build_report(control: dict[str, dict] | None, runs: dict[str, dict], cases: list[dict]) -> str:
    total = len(cases)
    lines = ["## Accuracy, as the site would publish it", "", f"Of {total} cases. Falls back to the published row on a refusal.", ""]
    lines += ["| Run | Within tolerance | Mean error | Mean abs error | Training (rule) | Opt-out (rule) |", "|---|---|---|---|---|---|"]
    if control:
        m = score_metrics(control, cases)
        lines.append(f"| Gemini control, 18 Oct | {m['within']} | {_fmt(m['mean_error'])} | {_fmt(m['mean_abs_error'])} | not comparable | not comparable |")
    for label, run in runs.items():
        m = score_metrics(run["_by_name"], cases)
        r = rule_metrics(run["_by_name"], cases)
        lines.append(f"| {label} | {m['within']} | {_fmt(m['mean_error'])} | {_fmt(m['mean_abs_error'])} | {r['training']} | {r['opt_out']} |")

    lines += ["", "## Accuracy of the model's own readings", ""]
    lines += ["No fallback to Gemini's rows. `Own` is readings that passed the gates. `First pass` ignores the gates.", ""]
    lines += ["| Run | Own: within / read | Own: mean abs error | First pass: within / read | First pass: mean error | First pass: mean abs error |", "|---|---|---|---|---|---|"]
    for label, run in runs.items():
        own = score_metrics(own_rows(run), cases)
        first = score_metrics(first_pass_rows(run), cases)
        lines.append(
            f"| {label} | {own['within']}/{own['found']} | {_fmt(own['mean_abs_error'])} "
            f"| {first['within']}/{first['found']} | {_fmt(first['mean_error'])} | {_fmt(first['mean_abs_error'])} |"
        )

    lines += ["", "## Gates", ""]
    lines += ["| Run | Published / attempted | Evidence | Consistency | Drift | Failed | Quotes thrown out / criteria scored off 50 | Mean pass agreement gap |", "|---|---|---|---|---|---|---|---|"]
    for label, run in runs.items():
        if "gate_log" not in run:
            continue
        g = gate_summary(run.get("outcomes", {}))
        q = quote_totals(run)
        gaps = [abs(p[0]["composite"] - p[1]["composite"]) for p in run["gate_log"].values() if len(p) >= 2]
        gap = round(sum(gaps) / len(gaps), 1) if gaps else None
        lines.append(
            f"| {label} | {g['published']}/{g['attempted']} | {g['evidence']} | {g['consistency']} | {g['drift']} | {g['failed']} "
            f"| {q['unsupported']}/{q['verified'] + q['unsupported']} | {_fmt(gap)} |"
        )

    lines += ["", "## Tokens and cost", "", f"Monthly cost is {MONTHLY_CALLS} calls at the measured mean size, in USD.", ""]
    lines += ["| Run | Calls | Mean input | Mean output | Mean thought | Stop reasons | Per call | Monthly | Monthly, batch | Billed |", "|---|---|---|---|---|---|---|---|---|---|"]
    for label, run in runs.items():
        usage = run["_usage"]
        if not usage or not usage["calls"]:
            continue
        model = usage["models"][0]
        per_call = monthly_cost(model, usage, calls=1)
        lines.append(
            f"| {label} | {usage['calls']} | {usage['mean_input']:,.0f} | {usage['mean_output']:,.0f} | {usage['mean_thought']:,.0f} "
            f"| {usage['stop_reasons']} | ${per_call:.4f} | ${monthly_cost(model, usage):.2f} | ${monthly_cost(model, usage, batch=True):.2f} | ${usage['billed_usd']:.2f} |"
        )

    if control:
        attempted = {c["name"].lower() for c in cases} - {
            n.lower() for run in runs.values() for n, o in run.get("outcomes", {}).items() if classify_outcome(o) == "blocked"
        }
        lines += ["", "## Is the gap real?", "", "Paired against the Gemini control on non-blocked vendors: this model's absolute score error minus Gemini's. Negative favours this model. An interval that covers zero means this sample cannot tell them apart.", ""]
        lines += ["| Run | Vendors | Mean difference | 95% interval |", "|---|---|---|---|"]
        expected = {c["name"].lower(): c["expected_score"] for c in cases}
        for label, run in runs.items():
            readings = first_pass_rows(run) if "gate_log" in run else run["_by_name"]
            diffs = [
                abs(readings[n]["privacy_score"] - expected[n]) - abs(control[n]["privacy_score"] - expected[n])
                for n in sorted(attempted) if n in readings and n in control
            ]
            if len(diffs) < 2:
                continue
            low, mean, high = paired_interval(diffs)
            lines.append(f"| {label} | {len(diffs)} | {mean:+.1f} | {low:+.1f} to {high:+.1f} |")

    lines += ["", "## Scoring its maker's products", "", "Score, with `*` for a fallback to the published row. Bold is within tolerance. Above Expected is kinder than ground truth.", ""]
    headers = (["Gemini control"] if control else []) + list(runs)
    lines += ["| Vendor | Expected | " + " | ".join(headers) + " |", "|---|---|" + "---|" * len(headers)]
    by_name = {c["name"]: c for c in cases}
    for maker, names in OWN_VENDORS.items():
        for name in names:
            case = by_name.get(name)
            if case:
                lines.append(_vendor_line(f"{name} ({maker})", case, control, runs))

    lines += ["", "## Every vendor", "", "Score, with `*` for a fallback to the published row. Bold is within tolerance.", ""]
    lines += ["| Vendor | Expected | " + " | ".join(headers) + " |", "|---|---|" + "---|" * len(headers)]
    for case in cases:
        lines.append(_vendor_line(case["name"], case, control, runs))
    return "\n".join(lines) + "\n"


def _vendor_line(label: str, case: dict, control: dict | None, runs: dict[str, dict]) -> str:
    key, name = case["name"].lower(), case["name"]
    tolerance = case.get("score_tolerance", 10)

    def cell(row: dict | None, fallback: bool = False) -> str:
        if row is None or row.get("privacy_score") is None:
            return "-"
        score = int(row["privacy_score"])
        text = f"{score}{'*' if fallback else ''}"
        return f"**{text}**" if abs(score - case["expected_score"]) <= tolerance else text

    cells = []
    if control:
        cells.append(cell(control.get(key)))
    for run in runs.values():
        kept = classify_outcome(run.get("outcomes", {}).get(name, "")) != "published"
        cells.append(cell(run["_by_name"].get(key), fallback=kept and "gate_log" in run))
    return f"| {label} | {case['expected_score']} ±{tolerance} | " + " | ".join(cells) + " |"


def main() -> None:
    parser = argparse.ArgumentParser(description="Compare rescore runs. Calls no model.")
    parser.add_argument("--run", action="append", default=[], metavar="LABEL=PATH", help="A rescore.py output file. Repeatable.")
    parser.add_argument("--control", help="A graded run_evals.py report to compare against")
    parser.add_argument("--out", help="Write the Markdown here as well as printing it")
    parser.add_argument("--vendors", metavar="FILE:KEY", help="Only the cases in that list of a YAML file")
    args = parser.parse_args()

    runs = {label: _load_run(path) for label, path in (item.split("=", 1) for item in args.run)}
    control = parse_report(Path(args.control).read_text(encoding="utf-8")) if args.control else None
    cases = load_cases()
    if args.vendors:
        path, key = args.vendors.rsplit(":", 1)
        chosen = set(yaml.safe_load(Path(path).read_text(encoding="utf-8"))[key])
        cases = [c for c in cases if c["name"] in chosen]
    report = build_report(control, runs, cases)
    if args.out:
        Path(args.out).write_text(report, encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    print(report)


if __name__ == "__main__":
    main()
