"""
tuning_split.py — which vendors a prompt may be tuned on, and which it may not
==============================================================================
PURPOSE: decide the split by a rule, before any tuned result exists, so nobody
(human or model) can choose vendors that flatter a prompt. The rule uses only a
hash of the vendor's name and its expected score. It never reads a model's answer.

  - One product from each maker pair goes to each side, so own-maker scoring shows
    up in the held-back result too.
  - The other vendors are ordered by expected-score band, then by hash, and every
    so often one is taken, so both sides span high and low scorers.

USAGE (from the repo root):
  python evals/tuning_split.py    # rewrites evals/sonnet_tuning_split.yaml
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import yaml

TEST_CASES_PATH = Path(__file__).parent / "test_cases.yaml"
SPLIT_PATH = Path(__file__).parent / "sonnet_tuning_split.yaml"

SALT = "promptprivacy-sonnet-tuning-2026-11"

#: Hand-maintained rows. No prompt can move them, so they are on neither side.
BLOCKED = ("ChatGPT (Free)", "ChatGPT Enterprise", "DALL-E 3", "Grok", "Perplexity")

MAKER_PAIRS = (
    ("Claude (Free/Pro)", "Claude Enterprise"),
    ("Gemini (Free)", "Gemini for Workspace"),
)

HELD_BACK_SIZE = 14


def _hash(name: str) -> str:
    return hashlib.sha256(f"{SALT}|{name}".encode()).hexdigest()


def _band(expected_score: int) -> int:
    return 0 if expected_score >= 90 else 1 if expected_score >= 75 else 2


def readable_vendors() -> dict[str, int]:
    """Vendor name to expected score, for every case the scanner can actually read."""
    cases = yaml.safe_load(TEST_CASES_PATH.read_text(encoding="utf-8"))["cases"]
    return {c["name"]: c["expected_score"] for c in cases if c["name"] not in BLOCKED}


def make_split(vendors: dict[str, int]) -> dict[str, list[str]]:
    """The two lists, sorted. The same input always gives the same answer."""
    held_back = [min(pair, key=_hash) for pair in MAKER_PAIRS]
    in_pairs = {name for pair in MAKER_PAIRS for name in pair}
    rest = sorted((n for n in vendors if n not in in_pairs), key=lambda n: (_band(vendors[n]), _hash(n)))
    wanted = HELD_BACK_SIZE - len(held_back)
    held_back += [rest[k * len(rest) // wanted] for k in range(wanted)]
    return {"tuning": sorted(set(vendors) - set(held_back)), "held_back": sorted(held_back)}


if __name__ == "__main__":
    split = make_split(readable_vendors())
    header = (
        "# Written by evals/tuning_split.py. Do not edit by hand: test_tuning_split.py\n"
        "# pins this file to the rule. See evals/sonnet_tuning_plan.md.\n"
    )
    SPLIT_PATH.write_text(header + yaml.safe_dump(split, sort_keys=False, allow_unicode=True), encoding="utf-8")
    print(f"tuning {len(split['tuning'])}, held back {len(split['held_back'])}")
    print("held back:", ", ".join(split["held_back"]))
