# PromptPrivacy Evals Harness

Agreement testing for the scanner. Compares live Supabase output against an
answer sheet of expected results, with a Claude judge grading the free-text
answers. The answer sheet was drafted by an AI and has not yet been checked by
a person, so the numbers measure agreement with it, not proven accuracy. The
judge prompt in `judge_schema.py` still describes the sheet as coming from
manual review. That wording is out of date. It will be corrected together with
the answer-sheet work, after an eval run confirms nothing shifts.
The Gemini-with-web-search baseline was removed when scoring moved to Claude in
November 2026.

## Files

| File | Purpose |
|------|---------|
| `test_cases.yaml` | The answer sheet: 40 vendors with expected scores, training labels and opt-out flags. Drafted by an AI, not yet checked by a person |
| `judge_schema.py` | Pydantic schema and prompt for the LLM-as-judge |
| `run_evals.py` | Main runner — loads cases, queries Supabase, grades with a Claude judge, writes report |
| `rescore.py` | Re-runs the real scanner pipeline for the eval vendors without writing to Supabase, so a change can be measured before it ships |
| `providers.py` | Puts a candidate Claude model behind the real scanner code, with a saved-answer store, for `rescore.py --provider` |
| `compare_models.py` | Side-by-side agreement with the answer sheet, gate and cost numbers from rescore output, without calling any model |
| `proposed_targets.yaml` | Proposed `scrape_targets` URL changes, for `rescore.py --overrides` |
| `proposed_supporting_documents.yaml` | Proposed `supporting_documents` (a DPA or privacy policy read alongside a short product page), layered on top of `proposed_targets.yaml` |
| `results/` | Output reports (gitignored) |

## Setup

The harness reads credentials from `backend/.env` (same file the scanner uses).
Required variables:

```
SUPABASE_URL=...
SUPABASE_KEY=...          # service-role or publishable key — read-only is fine
ANTHROPIC_API_KEY=...     # the judge, and any rescore
```

Dependencies are already in `backend/requirements.txt`. If you're running
outside the backend virtualenv:

```bash
pip install pyyaml supabase anthropic python-dotenv pydantic
```

## Running

From the repo root:

```bash
# Full run (grades all 40 cases with the judge, claude-haiku-5-5)
python evals/run_evals.py

# Only test models whose name contains "ChatGPT"
python evals/run_evals.py --filter "ChatGPT"

# Print cases without grading (sanity check)
python evals/run_evals.py --dry-run

# Exit 1 if agreement with the answer sheet is below these floors (counts of cases). CI uses this.
python evals/run_evals.py --min-score 15 --min-training 24 --min-opt-out 21
```

Reports land in `evals/results/report_<timestamp>.md`, with the headline
numbers in `summary_<timestamp>.json` next to it.

A failed judge call is unknown, not a wrong answer. The run exits 1 only if a
metric would miss its floor even with every ungraded answer counted as right. If
the ungraded answers could close the gap, or Claude refused over billing, a limit,
the key or the model, it exits 3 and reports that the evals could not run. The
first such error stops all further judge calls. The judge uses the scanner's own
error classifier (`backend/run_health.py`).

## Testing a scanner change before Sunday

`run_evals.py` grades whatever is live, and the scanner only re-reads a policy
when its text (or the prompt or gate version) changes. To measure a prompt or
URL change first, re-score offline and grade the result:

```bash
# Real pipeline, no database writes. Blocked vendors and gate refusals keep
# their published row, exactly as a real scan would.
python evals/rescore.py --cache-dir evals/results/scrape_cache --out evals/results/rescore.json

# Same, with proposed scrape_targets changes applied
python evals/rescore.py --overrides evals/proposed_targets.yaml   --cache-dir evals/results/scrape_cache --out evals/results/rescore_urls.json

python evals/run_evals.py --scanner-json evals/results/rescore.json
```

`--cache-dir` reuses scraped text, so two runs compare the change rather than
page churn. The model's sampling still varies between runs: treat a difference
of one or two cases as noise.

Without `--provider`, `rescore.py` calls the production model live, with no
saved answers and no spend cap. Prefer `--provider anthropic --model ...` with
`--max-cost`, below, so every answer is kept and a re-run is free.

### Multi-document targets

`--overrides` can be given more than once; later files add to earlier ones per
model. That lets the supporting documents be measured on top of the URL
changes, against a control that differs only in those documents:

```bash
# Control: URL changes only
python evals/rescore.py --overrides evals/proposed_targets.yaml \
    --cache-dir evals/results/scrape_cache --out evals/results/control.json

# Treatment: the same, plus supporting documents
python evals/rescore.py --overrides evals/proposed_targets.yaml \
    --overrides evals/proposed_supporting_documents.yaml \
    --cache-dir evals/results/scrape_cache --out evals/results/treatment.json
```

Each document is cached by its own URL, so the two arms read identical primary
pages. Use the same cache directory on the same day for both. Add
`--filter <name>` to repeat just the vendors you changed: one run per arm is not
enough to tell a 5-point move from sampling noise.

## Measuring another model

`rescore.py --provider` runs the unchanged scanner code against a candidate
model. Nothing in `backend/` changes. `providers.py` puts the candidate behind
the client `main.py` already calls, and replaces only the model and effort in
the production request, so the prompt, the parsing, Pydantic and the gates are
the production ones.

```bash

# Free: scrape into a cache, report prompt sizes, snapshot the published rows
python evals/rescore.py --plan --overrides evals/proposed_targets.yaml \
    --cache-dir evals/results/scrape_cache --out evals/results/published.json

# One vendor first
python evals/rescore.py --provider anthropic --model claude-haiku-5-5 --filter "Brave" \
    --overrides evals/proposed_targets.yaml --cache-dir evals/results/scrape_cache \
    --max-cost 0.05 --out evals/results/haiku_one.json

# The whole set through the Batches API, half price, usually under an hour
python evals/rescore.py --provider anthropic --model claude-haiku-5-5 --batch \
    --overrides evals/proposed_targets.yaml --cache-dir evals/results/scrape_cache \
    --max-cost 0.50 --out evals/results/haiku.json

# Side by side, without the judge
python evals/compare_models.py --control evals/results/report_XXXX.md \
    --run "Haiku 5.5=evals/results/haiku.json" --out evals/results/comparison.md
```

- Every answer is saved in `evals/results/responses/` before the call returns. A
  re-run replays them for free, so grading can change without paying again. Use
  `--tag r2` for an independent repeat run, which is how to measure noise.
- A client error (no credit, spend limit, 429, bad key) stops the run at once
  rather than retrying. `--max-cost` is a hard ceiling. Answers so far are kept.
- `--env-file` points at another checkout's `backend/.env`, for a git worktree.
- `compare_models.py` reads training and opt-out from the opening words the prompt
  requires, so it needs no model and no credit. For the judge's reading as well,
  use `run_evals.py --scanner-json FILE`. Runs being compared must all go through
  one judge. The prompt does not say which model wrote the text, so the Claude
  judge is blind to grading Claude's answers.
- No fallback model is set. A fallback would answer a refusal with a different
  model and that answer would be scored as this one.
- A `refusal` or `max_tokens` stop fails that vendor once, with the reason in its
  outcome, exactly as the scanner does. It never produces a score and is not
  retried. A saved refusal replays as a refusal.

### Testing a prompt change on held-back vendors

`--prompt-patch` tries wording edits for one run without touching `backend/`, and
`--vendors FILE:KEY` limits a run to one side of a split. Each edit must match the
prompt's text exactly once, and the loader rejects any rated vendor's name.

```bash
python evals/rescore.py --provider anthropic --model claude-sonnet-5-5 --batch \
    --prompt-patch evals/prompt_candidates/sonnet_b.yaml \
    --vendors evals/sonnet_tuning_split.yaml:tuning --tag tuned-b \
    --overrides evals/proposed_targets.yaml --cache-dir evals/results/scrape_cache \
    --max-cost 2 --out evals/results/tuned_b_tuning.json
```

Decide the split and the rules before any tuned run, and commit them. Tune on
`tuning` only, and score `held_back` once.

`sonnet_b.yaml` is now part of the production prompt (`PROMPT_VERSION` 3), so it
no longer applies on top of it. The held-back vendors in
`sonnet_tuning_split.yaml` have been scored once each by Sonnet, Opus and Fable,
so a later change needs a fresh split to be checked honestly.

## How Grading Works

**Score check** — simple tolerance band. The scanner's `privacy_score` must
be within `±score_tolerance` of `expected_score`. No LLM needed.

**Training policy check** — Claude (as judge, `claude-haiku-5-5`) reads the scanner's free-text
`training_policy`, reports the label it implies (`trains | doesnt_train |
ambiguous`, shown in the report's Scanner column) and returns a `match |
partial_match | mismatch` verdict against the answer sheet with a reason. The
keyword heuristic `classify_training_text` is only a fallback when the judge
call fails.

**Opt-out check** — same judge approach, applied to the `can_you_opt_out` text.
It is about opting out of AI training; marketing or cookie opt-outs don't count,
and "Not applicable" (the vendor doesn't train) maps to `null`.

**Mean score error** — the average of scanner score minus expected score.
Negative means the scanner scores low. A pass rate can't show a systematic
bias; this can.

**No baseline** — a Gemini-with-web-search baseline used to run alongside. The
monthly workflow had long skipped it, and it was removed with the move to Claude.

## Adding Test Cases

Edit `test_cases.yaml`. Each case needs:

```yaml
- name: Exact Model Name          # must match the 'name' column in Supabase
  expected_score: 85
  score_tolerance: 10
  expected_training_policy: doesnt_train  # trains | doesnt_train | ambiguous
  expected_opt_out_available: null        # true | false | null
  notes: >
    One sentence saying where the expected answer comes from.
```

Read the vendor's official policy yourself before adding a case.
Don't copy from models.ts — the point is to test models.ts, not echo it.
Aim for cases where the truth is unambiguous.
