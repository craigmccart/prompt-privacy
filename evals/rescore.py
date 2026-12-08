"""
rescore.py — re-score the eval vendors offline, without writing to Supabase
==========================================================================
PURPOSE: run_evals.py grades whatever is live in Supabase. That makes it a
poor way to test a scanner change: the change only shows up after a Sunday
scan, and the hash gate means an unchanged policy is never re-read at all.

This script runs the real pipeline (scrape -> Claude -> evidence, consistency
and drift gates) for the vendors in test_cases.yaml and writes the rows it
WOULD have published to a JSON file. run_evals.py --scanner-json grades that
file exactly as it grades the live table. Nothing is written to the database.

It mirrors production on purpose:
  - scrape_method 'blocked' vendors keep their published, hand-maintained row.
  - a reading refused by a gate keeps the published row, as the scan would.
  - the drift gate sees the currently published score.

USAGE (from the repo root):
  python evals/rescore.py --out evals/results/rescore.json
  python evals/rescore.py --overrides evals/proposed_targets.yaml --out ...
  python evals/rescore.py --overrides evals/proposed_targets.yaml \
      --overrides evals/proposed_supporting_documents.yaml --out ...
  python evals/rescore.py --cache-dir evals/results/scrape_cache --out ...
  python evals/run_evals.py --scanner-json evals/results/rescore.json

--overrides takes a YAML mapping of model name to {url, scrape_method,
content_must_contain, supporting_documents}, so a proposed scrape_targets change
can be measured before anyone applies it. supporting_documents is a list of
{url, label, scrape_method, content_must_contain}, exactly as the column holds
it. --cache-dir reuses scraped text between runs, one file per URL, so two runs
over the same URLs compare prompts and configuration rather than page churn.

MEASURING ANOTHER MODEL (see providers.py and findings-2026-11-model-comparison.md):
  python evals/rescore.py --plan ...                       # no model calls: scrape, size, publish snapshot
  python evals/rescore.py --provider anthropic --model claude-haiku-5-5 --filter Brave --max-cost 0.05 --out ...
  python evals/rescore.py --provider anthropic --model claude-haiku-5-5 --batch --max-cost 0.50 --out ...

Without --provider it calls the production model live, with no store and no
spend cap. With it, the same backend/ code runs against the candidate and every
answer is kept, so a re-run replays rather than pays again. --env-file reads the credentials from
another checkout, because a git worktree has no backend/.env of its own.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import threading
from collections import defaultdict
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import yaml
from dotenv import load_dotenv

REPO = Path(__file__).resolve().parent.parent
load_dotenv(REPO / "backend" / ".env")
sys.path.insert(0, str(REPO / "backend"))

import main  # noqa: E402
from schemas import ScrapeTarget  # noqa: E402

sys.path.insert(0, str(Path(__file__).parent))

import providers  # noqa: E402

TEST_CASES_PATH = Path(__file__).parent / "test_cases.yaml"

#: Fields copied from a published row when the rescore keeps it.
_ROW_FIELDS = (
    "name", "privacy_score", "training_policy", "can_you_opt_out", "opt_out_url",
    "sub_scores", "sub_score_evidence", "verification", "source_url",
)


#: Which vendor this thread is working on, for the gate log.
_current = threading.local()


def install_gate_log(set_attribute: Callable = setattr) -> dict[str, list[dict[str, Any]]]:
    """
    Record every evidence-gate result, per vendor and per pass, without changing it.

    A rescore's row only says what would be published. This keeps what a refused
    reading actually scored and how many of its quotes were found, which is how
    "the gate refused it" can be told apart from "the model could not do this".
    """
    log: dict[str, list[dict[str, Any]]] = defaultdict(list)
    real_gate = main.run_evidence_gate

    def logged_gate(scores, quotes, source):
        report = real_gate(scores, quotes, source)
        log[getattr(_current, "vendor", "")].append({
            "scores": dict(scores),
            "composite": report.composite,
            "verified": report.verified_count,
            "neutral": report.neutral_count,
            "unsupported": report.unsupported_count,
            "accepted": report.accepted,
        })
        return report

    set_attribute(main, "run_evidence_gate", logged_gate)
    return log


def patched_prompt(prompt: str, edits: list[dict[str, str]], model_name: str, provider: str) -> str:
    """Apply a candidate's edits. Each must match exactly once, or the run stops."""
    for edit in edits:
        found = prompt.count(edit["find"])
        if found != 1:
            raise ValueError(f"Prompt patch text found {found} times, expected once: {edit['find'][:80]!r}")
        replacement = edit["replace"].replace("{model_name}", model_name).replace("{provider}", provider)
        prompt = prompt.replace(edit["find"], replacement)
    return prompt


def load_prompt_patch(path: Path) -> list[dict[str, str]]:
    """Read a candidate's edits, refusing any that name a vendor the evals rate."""
    edits = yaml.safe_load(Path(path).read_text(encoding="utf-8"))["edits"]
    names = [c["name"] for c in yaml.safe_load(TEST_CASES_PATH.read_text(encoding="utf-8"))["cases"]]
    for edit in edits:
        for name in names:
            if re.search(rf"\b{re.escape(name)}\b", edit["replace"]):
                raise ValueError(f"Prompt patch names a rated vendor, {name}: {edit['replace'][:80]!r}")
    return edits


def install_prompt_patch(edits: list[dict[str, str]], set_attribute: Callable = setattr) -> None:
    """Change the wording for this process only. backend/ is not touched."""
    real_builder = main.build_analysis_prompt

    def patched_builder(model_name: str, provider: str, content: str, document_count: int = 1) -> str:
        return patched_prompt(real_builder(model_name, provider, content, document_count), edits, model_name, provider)

    set_attribute(main, "build_analysis_prompt", patched_builder)


def vendors_from(spec: str) -> set[str]:
    """Lowercase vendor names from FILE:KEY, one side of a tuning split."""
    path, key = spec.rsplit(":", 1)
    sides = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    if key not in sides:
        raise ValueError(f"{path} has no list called {key!r}: it has {sorted(sides)}")
    return {name.lower() for name in sides[key]}


def store_path(store_dir: Path, model: str, effort: str | None, tag: str) -> Path:
    """One answer file per model and effort. A tag keeps a repeat run independent."""
    parts = [model, *([effort] if effort else []), *([tag] if tag else [])]
    return Path(store_dir) / ("__".join(parts) + ".jsonl")


def _fetch(url: str, scrape_method: str, max_length: int, cache_dir: Path | None) -> str | None:
    """Scrape one document, reading from and writing to the cache when given."""
    cache_file = None
    if cache_dir is not None:
        cache_file = cache_dir / (hashlib.sha256(url.encode()).hexdigest()[:16] + ".md")
        if cache_file.exists():
            return cache_file.read_text(encoding="utf-8")

    content = main.scrape_document(url, scrape_method, max_length)

    if content and cache_file is not None:
        cache_file.write_text(content, encoding="utf-8")
    return content


def _kept(published: dict[str, Any] | None, name: str, why: str) -> tuple[dict[str, Any] | None, str]:
    """The published row unchanged, as production would leave it."""
    if published is None:
        return None, f"no published row; {why}"
    return {k: published.get(k) for k in _ROW_FIELDS}, f"kept published: {why}"


def rescore_one(
    target: ScrapeTarget,
    published: dict[str, Any] | None,
    client: Any,
    config: dict[str, str],
    cache_dir: Path | None,
) -> tuple[dict[str, Any] | None, str]:
    """Run one vendor through the pipeline. Returns (row, outcome)."""
    name = target.model_name
    _current.vendor = name
    if target.scrape_method == "blocked":
        return _kept(published, name, "scrape_method is blocked")

    max_length = int(config["MAX_CONTENT_LENGTH"])
    try:
        content = _fetch(target.url, target.scrape_method, max_length, cache_dir)
    except Exception as exc:  # network errors after retries
        return _kept(published, name, f"scrape failed ({type(exc).__name__})")
    if not content or len(content) < main.MIN_DOCUMENT_CHARS:
        return _kept(published, name, f"scrape too short ({len(content or '')} chars)")
    guard = target.content_must_contain
    if guard and guard.lower() not in content.lower():
        return _kept(published, name, f"content guard '{guard}' absent")

    # Same all-or-nothing retrieval and budget as the scanner, via the cache.
    documents = None
    if target.supporting_documents:
        documents, missing = main.retrieve_supporting_documents(
            target, content, max_length,
            fetch=lambda url, method, limit: _fetch(url, method, limit, cache_dir),
        )
        if documents is None:
            return _kept(published, name, f"supporting document missing: {missing}")
        content = documents.combined

    previous = published.get("privacy_score") if published else None
    try:
        analysis, refusal = main.scored_analysis(
            client, config, name, target.provider, content, previous_score=previous, documents=documents
        )
    except main.NoUsableAnswer as no_answer:
        return _kept(published, name, f"analysis failed ({no_answer.describe()})")
    except Exception as exc:  # retries spent. One vendor must not lose the whole run.
        return _kept(published, name, f"analysis failed ({type(exc).__name__})")
    if analysis is None:
        return _kept(published, name, f"gate refused: {refusal}")

    row = {
        "name": name,
        "privacy_score": analysis.privacy_score,
        "training_policy": analysis.training_policy,
        "can_you_opt_out": analysis.can_you_opt_out,
        "opt_out_url": analysis.opt_out_url,
        "sub_scores": analysis.sub_scores.model_dump(),
        "sub_score_evidence": analysis.sub_score_evidence,
        "verification": analysis.verification,
        "source_url": target.url,
    }
    if documents is not None and documents.is_multi:
        return row, f"rescored ({len(content)} chars from {len(documents.documents)} documents)"
    return row, f"rescored ({len(content)} chars from {target.url})"


def _collect(names, targets, published, collector, config, cache_dir) -> dict[str, str]:
    """Run each vendor up to its first model call, recording the prompt it would send."""
    outcomes: dict[str, str] = {}
    for name in names:
        before = len(collector.collected)
        try:
            _, outcomes[targets[name].model_name] = rescore_one(targets[name], published.get(name), collector, config, cache_dir)
        except providers.CollectedPrompt:
            size = len(providers.prompt_of(collector.collected[before]))
            outcomes[targets[name].model_name] = f"would analyse ({size} chars of prompt)"
    return outcomes


def _write_plan(out: Path, collector, outcomes, published, targets, overrides) -> None:
    """Report what a run would send, and snapshot what is published now as a control."""
    total_input = sum(len(providers.prompt_of(r)) / providers.CHARS_PER_TOKEN for r in collector.collected)
    print(f"\nWould analyse {len(collector.collected)} of {len(targets)} vendors, about {total_input:,.0f} input tokens per pass.")
    for name, outcome in outcomes.items():
        print(f"  {name}: {outcome}")
    out.parent.mkdir(parents=True, exist_ok=True)
    rows = [{k: published[n].get(k) for k in _ROW_FIELDS} for n in sorted(targets) if n in published]
    out.write_text(json.dumps({
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "provider": "published",
        "prompt_version": getattr(main, "PROMPT_VERSION", 1),
        "overrides": overrides,
        "outcomes": outcomes,
        "rows": rows,
    }, indent=1, default=str), encoding="utf-8")
    print(f"\nWrote the published rows to {out}. No model was called.")


def main_cli() -> None:
    parser = argparse.ArgumentParser(description="Offline rescore of the eval vendors")
    parser.add_argument("--out", required=True, help="JSON file to write")
    parser.add_argument(
        "--overrides", action="append", default=[],
        help="YAML of proposed scrape_targets changes. Repeatable; later files add to earlier ones per model.",
    )
    parser.add_argument("--cache-dir", help="Reuse scraped text from this folder")
    parser.add_argument(
        "--filter", metavar="TEXT",
        help="Only vendors whose name contains TEXT. Comma-separate to match any of several.",
    )
    parser.add_argument("--workers", type=int, default=4, help="Vendors analysed in parallel")
    parser.add_argument("--env-file", help="Credentials file, for a worktree with no backend/.env")
    parser.add_argument("--provider", choices=["anthropic"], help="Measure --model through the response store")
    parser.add_argument("--model", help="Candidate model id, with --provider")
    parser.add_argument("--effort", default="high", help="Claude effort. 'high' is production's")
    parser.add_argument("--store-dir", default=str(Path(__file__).parent / "results" / "responses"))
    parser.add_argument("--tag", default="", help="Separate answers for a repeat run, to measure run-to-run noise")
    parser.add_argument("--max-cost", type=float, help="Stop before spending more than this many USD")
    parser.add_argument("--batch", action="store_true", help="Fill the store through the Batches API first (Claude only)")
    parser.add_argument("--plan", action="store_true", help="No model calls: scrape, report sizes, write published rows")
    parser.add_argument("--prompt-patch", help="YAML of wording edits to try on the analysis prompt, for this run only")
    parser.add_argument("--vendors", metavar="FILE:KEY", help="Only the vendors in that list of a YAML file")
    args = parser.parse_args()
    if args.provider and not args.model:
        parser.error("--provider needs --model")
    if args.batch and args.provider != "anthropic":
        parser.error("--batch needs --provider anthropic, so the answers are stored")

    if args.env_file:
        load_dotenv(args.env_file)
    config = main.load_config()
    supabase = main.init_supabase(config)
    if args.prompt_patch:
        install_prompt_patch(load_prompt_patch(Path(args.prompt_patch)))

    store, backend = None, None
    if args.plan:
        client: Any = providers.PromptCollector()
    elif args.provider:
        store = providers.ResponseStore(store_path(Path(args.store_dir), args.model, args.effort, args.tag))
        try:
            backend = providers.AnthropicBackend(providers.claude_client(), args.model, args.effort)
        except providers.StopRun as stop:
            sys.exit(f"STOPPED: {stop}")
        client = providers.ScoringClient(backend, store, max_cost=args.max_cost)
        config["SCORING_MODEL"] = args.model  # what the request and the verification record name
    else:
        client = main.init_model_client(config)

    cases = yaml.safe_load(TEST_CASES_PATH.read_text(encoding="utf-8"))["cases"]
    wanted = {c["name"].lower() for c in cases}
    if args.filter:
        needles = [f.strip().lower() for f in args.filter.split(",") if f.strip()]
        wanted = {n for n in wanted if any(needle in n for needle in needles)}
    if args.vendors:
        wanted &= vendors_from(args.vendors)

    # Read-only: the targets the scan would use, and what is published now.
    targets = {t.model_name.lower(): t for t in main.fetch_targets(supabase) if t.model_name.lower() in wanted}
    published = {
        r["name"].lower(): r
        for r in supabase.table("models").select(", ".join(_ROW_FIELDS)).execute().data or []
    }

    overrides: dict[str, dict] = {}
    for path in args.overrides:
        for name, change in (yaml.safe_load(Path(path).read_text(encoding="utf-8")) or {}).items():
            overrides[name] = {**overrides.get(name, {}), **(change or {})}
    for name, change in overrides.items():
        key = name.lower()
        if key not in targets:
            print(f"[WARN] override for unknown target: {name}")
            continue
        # Through the same Pydantic model as a DB row, so the SSRF check applies.
        targets[key] = ScrapeTarget(**{**targets[key].model_dump(), **change})

    cache_dir = Path(args.cache_dir) if args.cache_dir else None
    if cache_dir is not None:
        cache_dir.mkdir(parents=True, exist_ok=True)

    names = sorted(targets)

    if args.plan or args.batch:
        collector = client if args.plan else providers.PromptCollector()
        outcomes = _collect(names, targets, published, collector, config, cache_dir)
        if args.plan:
            _write_plan(Path(args.out), collector, outcomes, published, targets, overrides)
            return
        try:
            added = providers.run_batch(backend, store, collector.collected, max_cost=args.max_cost)
        except providers.StopRun as stop:
            sys.exit(f"STOPPED: {stop}")
        print(f"Batch added {added} answers.")

    gate_log = install_gate_log()
    try:
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            results = list(pool.map(
                lambda n: rescore_one(targets[n], published.get(n), client, config, cache_dir), names
            ))
    except providers.StopRun as stop:
        # Every answer so far is in the store, so a re-run picks up from here free.
        sys.exit(f"STOPPED: {stop}\nSpent ${client.spent:.4f} this run. Answers kept in {store.path}.")

    rows, outcomes = [], {}
    for name, (row, outcome) in zip(names, results):
        if row is not None:
            rows.append(row)
        outcomes[targets[name].model_name] = outcome
        print(f"  {targets[name].model_name}: {outcome}")

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "scoring_model": config["SCORING_MODEL"],
        "provider": args.provider or "production",
        "effort": args.effort if args.provider else main.SCORING_EFFORT,
        "store": str(store.path) if store else None,
        "prompt_version": getattr(main, "PROMPT_VERSION", 1),
        "prompt_patch": args.prompt_patch,
        "overrides": overrides,
        "outcomes": outcomes,
        "gate_log": gate_log,
        "rows": rows,
    }, indent=1, default=str), encoding="utf-8")
    print(f"\nWrote {len(rows)} rows to {out}")
    if store is not None:
        print(f"Spent ${client.spent:.4f} on live calls this run. Answers kept in {store.path}.")


if __name__ == "__main__":
    main_cli()
