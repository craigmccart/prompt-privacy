"""
test_tuning_split.py — the held-back vendors stay held back
===========================================================

Run:  python -m pytest evals/test_tuning_split.py -q

A prompt tuned on the same vendors it is judged on proves nothing. These tests pin
the split in sonnet_tuning_split.yaml to its published rule, so it cannot be edited
by hand after a result has been seen.
"""

from __future__ import annotations

import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))

import tuning_split  # noqa: E402

COMMITTED = Path(__file__).parent / "sonnet_tuning_split.yaml"


def test_committed_split_is_exactly_what_the_rule_produces():
    committed = yaml.safe_load(COMMITTED.read_text(encoding="utf-8"))
    expected = tuning_split.make_split(tuning_split.readable_vendors())
    assert committed["tuning"] == expected["tuning"]
    assert committed["held_back"] == expected["held_back"]


def test_every_readable_vendor_is_on_exactly_one_side():
    vendors = tuning_split.readable_vendors()
    split = tuning_split.make_split(vendors)
    assert set(split["tuning"]) | set(split["held_back"]) == set(vendors)
    assert not set(split["tuning"]) & set(split["held_back"])


def test_blocked_vendors_are_on_neither_side():
    """They keep a hand-maintained row, so no prompt can move them."""
    split = tuning_split.make_split(tuning_split.readable_vendors())
    assert not set(tuning_split.BLOCKED) & (set(split["tuning"]) | set(split["held_back"]))


def test_held_back_size_is_as_published():
    assert len(tuning_split.make_split(tuning_split.readable_vendors())["held_back"]) == tuning_split.HELD_BACK_SIZE


def test_each_maker_has_one_product_on_each_side():
    """So own-maker scoring is seen in the held-back result too."""
    split = tuning_split.make_split(tuning_split.readable_vendors())
    for pair in tuning_split.MAKER_PAIRS:
        assert sum(name in split["held_back"] for name in pair) == 1


def test_the_split_does_not_depend_on_input_order():
    vendors = tuning_split.readable_vendors()
    backwards = dict(reversed(list(vendors.items())))
    assert tuning_split.make_split(vendors) == tuning_split.make_split(backwards)
