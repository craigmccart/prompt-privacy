"""
test_upsert_payload.py — proves a published assessment is dated as changed
==========================================================================

Run:  python -m pytest backend/test_upsert_payload.py -q

`models.last_updated` only had an insert-time default, and the scanner never
wrote it, so every row kept its creation date forever. The homepage "Scanned
this week" list filters on that column, so it sat empty even in weeks where
the scan rewrote a dozen assessments. These tests use no API keys and no
network: a fake client records what upsert_model would send.
"""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main  # noqa: E402


class _FakeQuery:
    def __init__(self, sink: list[dict]):
        self._sink = sink

    def upsert(self, payload: dict, on_conflict: str | None = None) -> "_FakeQuery":
        self._sink.append(payload)
        return self

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=[])


class _FakeSupabase:
    def __init__(self):
        self.upserts: list[dict] = []

    def table(self, name: str) -> _FakeQuery:
        return _FakeQuery(self.upserts)


def _analysis() -> SimpleNamespace:
    return SimpleNamespace(
        privacy_score=72,
        sub_scores=SimpleNamespace(model_dump=lambda: {"data_retention": 80}),
        sub_score_evidence={},
        verification={},
        what_happens_to_your_data="Prompts are kept for 30 days.",
        can_you_opt_out="Yes",
        opt_out_url="https://example.com/settings",
        is_it_safe_for_work="Yes, on the business tier.",
        uploads_handling="Deleted after 30 days.",
        data_retention="30 days",
        training_policy="Not used for training.",
        encryption="TLS 1.2+ and AES-256 at rest.",
        user_control="Delete from settings.",
    )


def _upsert() -> dict:
    client = _FakeSupabase()
    target = SimpleNamespace(model_name="Acme AI", provider="Acme", url="https://example.com/privacy")
    assert main.upsert_model(client, target, _analysis(), scraped_text=None)
    assert len(client.upserts) == 1
    return client.upserts[0]


def test_upsert_stamps_last_updated_with_the_current_time():
    payload = _upsert()

    assert "last_updated" in payload
    stamped = datetime.fromisoformat(payload["last_updated"])
    assert stamped.tzinfo is not None
    assert abs(datetime.now(timezone.utc) - stamped) < timedelta(minutes=1)


def test_last_updated_matches_last_verified_at():
    # One moment, one timestamp: a row rewritten by the scan was also verified then.
    payload = _upsert()

    assert payload["last_updated"] == payload["last_verified_at"]


def test_the_scan_never_writes_a_logo():
    # Logos are files the site serves itself (public/logos/), set by hand in a
    # migration. The scan must not send logo_url at all: an upsert only changes
    # the columns it is given, so leaving it out is what keeps a remote image
    # address from being written back over a local one.
    payload = _upsert()

    assert "logo_url" not in payload
    assert "logo_url" not in main._OPTIONAL_MODEL_COLUMNS
