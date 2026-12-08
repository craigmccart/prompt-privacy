"""
judge_schema.py — Pydantic schema for LLM-as-judge calls in the evals harness.
Forces structured output so textual fields (training_policy, opt_out) can be
graded reliably against ground truth without brittle string matching.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

# ─────────────────────────────────────────────────────────────────────────────
# Verdict types
# ─────────────────────────────────────────────────────────────────────────────

TrainingLabel = Literal["trains", "doesnt_train", "ambiguous"]
"""Normalised labels that both the test cases and the scanner output map to."""

VerdictLabel = Literal["match", "partial_match", "mismatch"]
"""
match        — scanner output clearly agrees with ground truth
partial_match — mostly correct but with notable caveats or nuance differences
mismatch     — scanner output contradicts ground truth
"""


class JudgeVerdict(BaseModel):
    """
    Structured output from the LLM-as-judge.
    One of these is produced per graded field (score, training policy, opt-out).
    """

    verdict: VerdictLabel
    confidence: int = Field(ge=0, le=100, description="0–100 confidence in the verdict")
    reason: str = Field(max_length=500, description="Plain-English justification")
    # What the judge read the scanner as saying, in ground-truth vocabulary.
    # The report shows this in its Scanner column, so the label and the
    # verdict beside it always come from the same reading. (They used to come
    # from a keyword heuristic that counted "not used to train" as training.)
    scanner_value: str = Field(
        default="",
        max_length=40,
        description="trains/doesnt_train/ambiguous for training_policy; true/false/null for opt_out_available",
    )


# ─────────────────────────────────────────────────────────────────────────────
# Prompt templates
# ─────────────────────────────────────────────────────────────────────────────

JUDGE_PROMPT = """You are an expert privacy policy analyst acting as an impartial judge.

Model: {model_name}

Ground truth (from manual review of official policy pages):
  training_policy : {expected_training_policy}
  opt_out_available: {expected_opt_out}

Scanner output (from the automated PromptPrivacy scanner):
  training_policy text: "{scanner_training_policy}"
  can_you_opt_out text : "{scanner_opt_out}"
  privacy_score       : {scanner_score}

Field being graded: {field}

Task: Decide whether the scanner output for "{field}" matches the ground truth.
Respond with a JSON object containing:
  "verdict"       : one of "match", "partial_match", "mismatch"
  "confidence"    : integer 0–100
  "reason"        : ≤ 500 characters explaining your decision
  "scanner_value" : what the scanner text says for "{field}", in the same
                    vocabulary as the ground truth: "trains", "doesnt_train" or
                    "ambiguous" for training_policy; "true", "false" or "null"
                    for opt_out_available

Criteria:
- For training_policy: "trains" means clear default training; "doesnt_train" means explicit commitment not to train; "ambiguous" means unclear or opt-in.
- For opt_out_available: true = an opt-out from AI training exists and is accessible; false = no opt-out; null = enterprise/N/A (a scanner answer of "Not applicable" maps to null).
- A "partial_match" is appropriate when the scanner captures the right spirit but misses nuance (e.g., says "ambiguous" when ground truth is "trains" but the policy wording is genuinely unclear).

Reply with ONLY valid JSON — no prose outside the JSON object."""
