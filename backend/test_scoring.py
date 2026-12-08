"""
test_scoring.py — pins how the scanner asks Claude for a score
==============================================================

Run:  python -m pytest backend/test_scoring.py -q

The request below is the one measured in evals/findings-2026-11-sonnet-tuning.md.
Changing it changes what the site publishes, so each part is pinned here: the
model, the effort, the token limit, the structured output, and what is
deliberately left out. Uses the real Anthropic SDK against a fake transport, so
no key and no network.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import anthropic
import httpx2
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main  # noqa: E402

GOOD_ANSWER = {
    "assessment": {
        "training": {"score": 100, "quote": "We do not use your prompts to train our models.", "rationale": "Stated."},
        "retention": {"score": 50, "quote": "", "rationale": "Silent."},
        "opt_out": {"score": 50, "quote": "", "rationale": "Silent."},
        "sharing": {"score": 50, "quote": "", "rationale": "Silent."},
        "encryption": {"score": 50, "quote": "", "rationale": "Silent."},
        "tier": {"score": 50, "quote": "", "rationale": "Silent."},
    },
    "data_retention": "Not specified", "training_policy": "Does not train on your content.",
    "encryption": "Not specified", "user_control": "Not specified",
    "what_happens_to_your_data": "Not specified", "can_you_opt_out": "Not applicable.",
    "is_it_safe_for_work": "Not specified", "uploads_handling": "Not specified",
}
POLICY = "We do not use your prompts to train our models. " + "Other text. " * 100


def _client(model: str = "claude-opus-5-5", answer: dict = GOOD_ANSWER):
    """The real SDK, answered with a thinking block and then the JSON."""
    sent: list[dict] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        sent.append({"body": json.loads(request.content), "url": str(request.url), "headers": dict(request.headers)})
        return httpx2.Response(200, json={
            "id": "msg_test", "type": "message", "role": "assistant", "model": model,
            "content": [
                {"type": "thinking", "thinking": "", "signature": "sig"},
                {"type": "text", "text": json.dumps(answer)},
            ],
            "stop_reason": "end_turn", "stop_sequence": None,
            "usage": {"input_tokens": 1000, "output_tokens": 200},
        })

    client = anthropic.Anthropic(
        api_key="dummy", base_url=main.ANTHROPIC_API_URL, max_retries=0,
        http_client=httpx2.Client(transport=httpx2.MockTransport(handler)),
    )
    return client, sent


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch):
    monkeypatch.setattr(time, "sleep", lambda _seconds: None)


def test_the_default_model_is_the_one_the_owner_approved(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_KEY", "dummy")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy")
    monkeypatch.delenv("SCORING_MODEL", raising=False)
    assert main.load_config()["SCORING_MODEL"] == "claude-opus-5-5"


def test_another_model_is_only_a_setting(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_KEY", "dummy")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "dummy")
    monkeypatch.setenv("SCORING_MODEL", "claude-sonnet-5-5")
    client, sent = _client(model="claude-sonnet-5-5")
    main.analyze_policy(client, main.load_config()["SCORING_MODEL"], "Acme", "Acme", POLICY)
    assert sent[0]["body"]["model"] == "claude-sonnet-5-5"


def test_the_key_is_required(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_KEY", "dummy")
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(main, "load_dotenv", lambda: None)
    with pytest.raises(SystemExit):
        main.load_config()


def test_the_request_is_the_one_that_was_measured():
    client, sent = _client()
    main.analyze_policy(client, "claude-opus-5-5", "Acme", "Acme", POLICY)
    body = sent[0]["body"]

    assert body["model"] == "claude-opus-5-5"
    assert body["max_tokens"] == 16000
    assert body["output_config"]["effort"] == "high"
    assert body["output_config"]["format"]["type"] == "json_schema"
    assert set(body["output_config"]["format"]["schema"]["required"]) >= {"assessment", "training_policy"}
    assert body["messages"] == [{"role": "user", "content": main.build_analysis_prompt("Acme", "Acme", POLICY)}]


def test_nothing_is_sent_that_was_not_measured():
    # No sampling parameters, no thinking setting (adaptive is the default), and
    # no fallback model, which would publish another model's score under this name.
    client, sent = _client()
    main.analyze_policy(client, "claude-opus-5-5", "Acme", "Acme", POLICY)
    assert set(sent[0]["body"]) == {"model", "max_tokens", "output_config", "messages"}


def test_the_client_goes_to_anthropic_and_leaves_retries_to_the_scanner(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "https://somewhere-else.example")
    client = main.init_model_client({"ANTHROPIC_API_KEY": "dummy", "SCORING_MODEL": "claude-opus-5-5"})
    assert str(client.base_url).rstrip("/") == "https://api.anthropic.com"
    assert client.max_retries == 0


def test_the_answer_is_read_past_the_thinking_block():
    client, _ = _client()
    analysis = main.analyze_policy(client, "claude-opus-5-5", "Acme", "Acme", POLICY)
    assert analysis.assessment.training.score == 100


def test_the_published_record_names_the_model_that_answered():
    client, _ = _client(model="claude-opus-5-5")
    config = {"SCORING_MODEL": "claude-opus-5-5", "SELF_CONSISTENCY": "0"}
    analysis, refusal = main.scored_analysis(client, config, "Acme", "Acme", POLICY, None)
    assert refusal == ""
    assert analysis.verification["model"] == "claude-opus-5-5"
    assert analysis.verification["requested_model"] == "claude-opus-5-5"
    assert analysis.verification["prompt_version"] == 3


def test_a_different_served_model_is_recorded_as_served():
    client, _ = _client(model="claude-opus-5-6")
    config = {"SCORING_MODEL": "claude-opus-5-5", "SELF_CONSISTENCY": "0"}
    analysis, _ = main.scored_analysis(client, config, "Acme", "Acme", POLICY, None)
    assert analysis.verification["model"] == "claude-opus-5-6"
    assert analysis.verification["requested_model"] == "claude-opus-5-5"


def test_the_prompt_says_how_to_use_the_levels():
    prompt = main.build_analysis_prompt("Acme", "Acme", POLICY)
    assert "When the text meets\na level's description, give that level's score." in prompt
    assert "A text that addresses a criterion only\nin part has not been silent about it" in prompt
    assert "a\n               consumer product is not marked down for lacking them" in prompt
    # The silence rule it sits beside is unchanged.
    assert "score it EXACTLY 50 and\n    return an empty quote" in prompt


def test_the_prompt_change_bumped_the_prompt_version():
    # Without the bump the hash gate keeps every unchanged policy on its Gemini
    # reading, and the switch never reaches the site.
    assert main.PROMPT_VERSION == 3
