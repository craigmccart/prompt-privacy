"""
test_providers.py — proves a candidate model runs through the real pipeline
===========================================================================

Run:  python -m pytest evals/test_providers.py -q

evals/providers.py lets a model other than the production one sit behind the
unchanged scanner code, so that its scores can be measured against the same
gates. These tests pin the things that would make such a measurement wrong or
expensive: the request must be the production request with only the model and
effort replaced, the gates must be the production gates, a credit error must
stop the run rather than retry, and an answer already paid for must never be
paid for twice. No API keys, no network.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
import yaml

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "backend"))
sys.path.insert(0, str(REPO / "evals"))

anthropic = pytest.importorskip("anthropic")
import httpx2  # noqa: E402

import main  # noqa: E402
import providers  # noqa: E402

SENTENCE = "Acme does not use customer content to train any of its models."
POLICY = (SENTENCE + " " + "Customer data is deleted within thirty days of account closure. ") * 40


def _analysis(quote: str = SENTENCE, score: int = 90) -> str:
    """A well-formed answer: one criterion evidenced, the rest honestly silent."""
    silent = {"score": 50, "quote": "", "rationale": "Not addressed."}
    return json.dumps({
        "assessment": {
            "training": {"score": score, "quote": quote, "rationale": "Says so."},
            "retention": silent, "opt_out": silent, "sharing": silent, "encryption": silent, "tier": silent,
        },
        "data_retention": "Thirty days.", "training_policy": "Does not train on your content.",
        "encryption": "Not specified", "user_control": "Not specified",
        "what_happens_to_your_data": "Kept briefly.", "can_you_opt_out": "Not applicable.",
        "is_it_safe_for_work": "Use caution", "uploads_handling": "Not specified", "opt_out_url": "",
    })


def _message(
    text: str = "{}",
    stop_reason: str = "end_turn",
    input_tokens: int = 1000,
    output_tokens: int = 200,
    model: str = "claude-haiku-5-5",
):
    return SimpleNamespace(
        content=[SimpleNamespace(type="thinking", thinking=""), SimpleNamespace(type="text", text=text)],
        stop_reason=stop_reason,
        usage=SimpleNamespace(input_tokens=input_tokens, output_tokens=output_tokens),
        model=model,
        _request_id="req_test",
    )


def _status_error(cls, status: int, message: str = "nope"):
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    return cls(message, response=httpx2.Response(status, request=request), body=None)


class FakeAnthropic:
    """Just the surface providers.py touches. Replies are served in order."""

    def __init__(self, *replies):
        self.replies = list(replies)
        self.calls: list[dict] = []
        self.messages = SimpleNamespace(create=self._create, batches=None)

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        reply = self.replies.pop(0)
        if isinstance(reply, BaseException):
            raise reply
        return reply


def _scoring(fake, tmp_path, model="claude-haiku-5-5", **kwargs):
    backend = providers.AnthropicBackend(fake, model, effort="high")
    store = providers.ResponseStore(tmp_path / "answers.jsonl")
    return providers.ScoringClient(backend, store, **kwargs)


def _request(prompt="the prompt"):
    """What production sends, for some other model than the candidate."""
    return main.scoring_request("claude-opus-5-5", prompt)


def _ask(client, prompt="the prompt"):
    return client.messages.create(**_request(prompt))


# ============================================================
# The request
# ============================================================

def test_request_is_production_with_only_the_model_replaced(tmp_path):
    fake = FakeAnthropic(_message(text='{"a": 1}'))
    reply = _ask(_scoring(fake, tmp_path), prompt="exactly this prompt")

    assert fake.calls[0] == {**_request("exactly this prompt"), "model": "claude-haiku-5-5"}
    assert main._answer_text(reply) == '{"a": 1}'


def test_a_candidate_effort_replaces_only_the_effort(tmp_path):
    fake = FakeAnthropic(_message())
    backend = providers.AnthropicBackend(fake, "claude-haiku-5-5", effort="medium")
    providers.ScoringClient(backend, providers.ResponseStore(tmp_path / "a.jsonl")).messages.create(**_request())

    sent = fake.calls[0]
    assert sent["output_config"]["effort"] == "medium"
    assert sent["output_config"]["format"] == _request()["output_config"]["format"]
    # A fallback would let a different model answer and be scored as this one.
    for forbidden in ("temperature", "top_p", "top_k", "fallbacks", "thinking"):
        assert forbidden not in sent


def _walk(node):
    if isinstance(node, dict):
        yield node
        for value in node.values():
            yield from _walk(value)
    elif isinstance(node, list):
        for value in node:
            yield from _walk(value)


def test_schema_is_converted_to_what_structured_outputs_accepts(tmp_path):
    fake = FakeAnthropic(_message())
    _ask(_scoring(fake, tmp_path))

    schema = fake.calls[0]["output_config"]["format"]["schema"]
    assert fake.calls[0]["output_config"]["format"]["type"] == "json_schema"
    for node in _walk(schema):
        assert not {"minimum", "maximum", "maxLength", "minLength"} & set(node)
        if node.get("type") == "object":
            assert node.get("additionalProperties") is False


def test_converted_schema_still_requires_every_criterion_and_quote(tmp_path):
    fake = FakeAnthropic(_message())
    _ask(_scoring(fake, tmp_path))

    schema = fake.calls[0]["output_config"]["format"]["schema"]
    assert set(schema["required"]) >= {"assessment", "training_policy", "can_you_opt_out"}
    defs = schema.get("$defs") or schema.get("definitions")
    assert set(defs["CriterionAssessment"]["required"]) == {"score", "quote", "rationale"}
    assert set(defs["Assessment"]["required"]) == {"training", "retention", "opt_out", "sharing", "encryption", "tier"}


# ============================================================
# Stopping
# ============================================================

@pytest.mark.parametrize(
    "error",
    [
        pytest.param((anthropic.BadRequestError, 400, "Your credit balance is too low"), id="credit-400"),
        pytest.param((anthropic.AuthenticationError, 401, "invalid x-api-key"), id="auth-401"),
        pytest.param((anthropic.APIStatusError, 402, "billing"), id="billing-402"),
        pytest.param((anthropic.PermissionDeniedError, 403, "forbidden"), id="permission-403"),
        pytest.param((anthropic.NotFoundError, 404, "model: nope"), id="model-404"),
        pytest.param((anthropic.RateLimitError, 429, "rate limit"), id="rate-429"),
    ],
)
def test_client_errors_stop_the_run_without_retrying(tmp_path, error):
    cls, status, message = error
    fake = FakeAnthropic(_status_error(cls, status, message), _message())
    client = _scoring(fake, tmp_path)

    # Through the production function, whose tenacity wrapper retries Exception.
    with pytest.raises(providers.StopRun, match=str(status)):
        main.analyze_policy(client, "ignored", "Acme", "Acme", POLICY)

    assert len(fake.calls) == 1


def test_after_a_stop_no_further_call_is_made(tmp_path):
    fake = FakeAnthropic(_status_error(anthropic.BadRequestError, 400, "credit"), _message())
    client = _scoring(fake, tmp_path)

    with pytest.raises(providers.StopRun):
        _ask(client)
    with pytest.raises(providers.StopRun):
        _ask(client, prompt="a different prompt")

    assert len(fake.calls) == 1


def test_server_errors_are_left_to_the_production_retry(tmp_path):
    fake = FakeAnthropic(_status_error(anthropic.InternalServerError, 500, "oops"))
    with pytest.raises(anthropic.InternalServerError):
        _ask(_scoring(fake, tmp_path))


def test_spend_cap_stops_before_the_next_paid_call(tmp_path):
    # 1M input tokens on Haiku is $0.10, which spends the whole cap.
    fake = FakeAnthropic(_message(input_tokens=1_000_000, output_tokens=0), _message())
    client = _scoring(fake, tmp_path, max_cost=0.10)

    _ask(client)
    with pytest.raises(providers.StopRun, match="spend cap"):
        _ask(client, prompt="next vendor")

    assert len(fake.calls) == 1


# ============================================================
# The store
# ============================================================

def test_an_answer_is_on_disk_before_the_call_returns(tmp_path):
    fake = FakeAnthropic(_message(text='{"saved": true}'))
    _ask(_scoring(fake, tmp_path))

    saved = providers.ResponseStore(tmp_path / "answers.jsonl")
    assert saved.next_answer(providers.prompt_key("the prompt"))["output_text"] == '{"saved": true}'


def test_replay_costs_nothing_and_keeps_pass_order(tmp_path):
    first = FakeAnthropic(_message(text='{"pass": 1}'), _message(text='{"pass": 2}'))
    paying = _scoring(first, tmp_path)
    _ask(paying)
    _ask(paying)

    second = FakeAnthropic()  # any call would raise IndexError
    replaying = _scoring(second, tmp_path)
    assert main._answer_text(_ask(replaying)) == '{"pass": 1}'
    assert main._answer_text(_ask(replaying)) == '{"pass": 2}'
    assert replaying.spent == 0
    assert second.calls == []


def test_a_third_attempt_goes_live_once_the_store_runs_out(tmp_path):
    paying = _scoring(FakeAnthropic(_message(text='{"pass": 1}')), tmp_path)
    _ask(paying)

    fake = FakeAnthropic(_message(text='{"pass": 2}'))
    replaying = _scoring(fake, tmp_path)
    assert main._answer_text(_ask(replaying)) == '{"pass": 1}'
    assert main._answer_text(_ask(replaying)) == '{"pass": 2}'
    assert len(fake.calls) == 1


def test_store_records_tokens_and_cost(tmp_path):
    client = _scoring(FakeAnthropic(_message(input_tokens=10_000, output_tokens=2_000)), tmp_path)
    _ask(client)

    entry = providers.ResponseStore(tmp_path / "answers.jsonl").entries[0]
    assert (entry["input_tokens"], entry["output_tokens"]) == (10_000, 2_000)
    assert entry["cost_usd"] == pytest.approx(10_000 * 0.10 / 1e6 + 2_000 * 0.50 / 1e6)
    assert entry["mode"] == "live"


def test_refusal_is_recorded_and_raised_rather_than_read_as_an_empty_answer(tmp_path):
    refusal = SimpleNamespace(
        content=[], stop_reason="refusal", stop_details=SimpleNamespace(category="cyber"),
        usage=SimpleNamespace(input_tokens=100, output_tokens=0), _request_id="req_x", model="claude-haiku-5-5",
    )
    client = _scoring(FakeAnthropic(refusal), tmp_path)

    # Production decides what a refusal means. The store keeps it, with its category.
    with pytest.raises(main.NoUsableAnswer, match="cyber"):
        main.analyze_policy(client, "ignored", "Acme", "Acme", POLICY)
    entry = providers.ResponseStore(tmp_path / "answers.jsonl").entries[0]
    assert (entry["stop_reason"], entry["stop_category"]) == ("refusal", "cyber")


# ============================================================
# Cost
# ============================================================

def test_unknown_model_has_no_invented_price():
    with pytest.raises(KeyError):
        providers.cost_usd("claude-not-a-model", 1000, 1000)


def test_batch_rate_is_half():
    assert providers.cost_usd("claude-sonnet-5-5", 1_000_000, 1_000_000, batch=True) == pytest.approx(6.0)


def test_gemini_thought_tokens_are_billed_as_output():
    assert providers.cost_usd("gemini-3.5-flash-lite", 0, 500_000, thought_tokens=500_000) == pytest.approx(2.50)


# ============================================================
# The real pipeline, end to end
# ============================================================

CONFIG = {"SCORING_MODEL": "claude-haiku-5-5", "SELF_CONSISTENCY": "1"}


def test_real_gates_publish_an_evidenced_answer(tmp_path):
    fake = FakeAnthropic(_message(text=_analysis()), _message(text=_analysis()))
    analysis, reason = main.scored_analysis(_scoring(fake, tmp_path), CONFIG, "Acme", "Acme", POLICY, previous_score=None)

    assert reason == ""
    assert analysis.sub_scores.training == 90
    assert analysis.verification["model"] == "claude-haiku-5-5"
    assert len(fake.calls) == 2  # both passes ran


def test_real_gates_still_refuse_a_fabricated_quote(tmp_path):
    # Three fabricated criteria beside one real one: the evidence gate must reject
    # the whole analysis. With nothing verified at all the pipeline would treat
    # it as an empty answer and retry instead, which is a different path.
    invented = json.loads(_analysis())
    for criterion in ("retention", "opt_out", "sharing"):
        invented["assessment"][criterion] = {
            "score": 95, "quote": "We promise never to look at anything you ever send to us at all.", "rationale": "x",
        }
    fake = FakeAnthropic(_message(text=json.dumps(invented)))
    analysis, reason = main.scored_analysis(_scoring(fake, tmp_path), CONFIG, "Acme", "Acme", POLICY, previous_score=None)

    assert analysis is None
    assert "criteria scored without a quote" in reason


def test_real_gates_still_refuse_two_passes_that_disagree(tmp_path):
    fake = FakeAnthropic(_message(text=_analysis(score=100)), _message(text=_analysis(score=20)))
    analysis, reason = main.scored_analysis(_scoring(fake, tmp_path), CONFIG, "Acme", "Acme", POLICY, previous_score=None)

    assert analysis is None
    assert "disagreed" in reason


# ============================================================
# Batches
# ============================================================

class FakeBatches:
    """Finishes immediately and returns its results in reverse, as the API may."""

    def __init__(self, error: BaseException | None = None):
        self.error = error
        self.created: list[list[dict]] = []
        self.retrieved: list[str] = []
        self.results_for: dict[str, list] = {}

    def create(self, requests):
        if self.error:
            raise self.error
        self.created.append(requests)
        batch_id = f"batch_{len(self.created)}"
        self.results_for[batch_id] = [
            SimpleNamespace(
                custom_id=r["custom_id"],
                result=SimpleNamespace(
                    type="succeeded", message=_message(text=json.dumps({"id": r["custom_id"]}), input_tokens=1000, output_tokens=100),
                ),
            )
            for r in reversed(requests)
        ]
        return SimpleNamespace(id=batch_id, processing_status="in_progress")

    def retrieve(self, batch_id):
        self.retrieved.append(batch_id)
        return SimpleNamespace(
            id=batch_id, processing_status="ended",
            request_counts=SimpleNamespace(processing=0, succeeded=len(self.results_for[batch_id]), errored=0),
        )

    def results(self, batch_id):
        return iter(self.results_for[batch_id])


def _batch_rig(tmp_path, batches):
    fake = FakeAnthropic()
    fake.messages.batches = batches
    backend = providers.AnthropicBackend(fake, "claude-sonnet-5-5", effort="high")
    return backend, providers.ResponseStore(tmp_path / "b.jsonl")


def test_batch_requests_two_passes_per_prompt_with_the_live_parameters(tmp_path):
    batches = FakeBatches()
    backend, store = _batch_rig(tmp_path, batches)

    providers.run_batch(backend, store, [_request("prompt A"), _request("prompt B")], passes=2, poll_seconds=0)

    requests = batches.created[0]
    assert len(requests) == 4
    assert requests[0]["params"] == {**_request("prompt A"), "model": "claude-sonnet-5-5"}


def test_batch_results_fill_the_store_in_pass_order_at_half_price(tmp_path):
    batches = FakeBatches()
    backend, store = _batch_rig(tmp_path, batches)

    providers.run_batch(backend, store, [_request("prompt A")], passes=2, poll_seconds=0)

    key = providers.prompt_key("prompt A")
    assert json.loads(store.next_answer(key)["output_text"])["id"].endswith("-0")
    assert json.loads(store.next_answer(key)["output_text"])["id"].endswith("-1")
    assert store.entries[0]["mode"] == "batch"
    assert store.entries[0]["cost_usd"] == pytest.approx((1000 * 2 + 100 * 10) / 1e6 / 2)


def test_batch_skips_answers_it_already_has(tmp_path):
    batches = FakeBatches()
    backend, store = _batch_rig(tmp_path, batches)
    providers.ScoringClient(
        providers.AnthropicBackend(FakeAnthropic(_message()), "claude-sonnet-5-5", effort="high"), store
    ).messages.create(**_request("prompt A"))
    store = providers.ResponseStore(tmp_path / "b.jsonl")

    providers.run_batch(backend, store, [_request("prompt A")], passes=2, poll_seconds=0)

    assert len(batches.created[0]) == 1


def test_batch_with_nothing_missing_submits_nothing(tmp_path):
    batches = FakeBatches()
    backend, store = _batch_rig(tmp_path, batches)
    providers.run_batch(backend, store, [_request("prompt A")], passes=1, poll_seconds=0)
    providers.run_batch(backend, providers.ResponseStore(tmp_path / "b.jsonl"), [_request("prompt A")], passes=1, poll_seconds=0)
    assert len(batches.created) == 1


def test_batch_resumes_rather_than_paying_twice(tmp_path):
    """A batch still pending from a crashed run is collected, not resubmitted."""
    batches = FakeBatches()
    backend, store = _batch_rig(tmp_path, batches)
    batches.results_for["batch_old"] = [
        SimpleNamespace(
            custom_id=f"{providers.prompt_key('prompt A')[:32]}-0",
            result=SimpleNamespace(type="succeeded", message=_message(text='{"old": true}')),
        )
    ]
    store.batch_state_path.write_text(json.dumps({
        "id": "batch_old",
        "custom_ids": {f"{providers.prompt_key('prompt A')[:32]}-0": providers.prompt_key("prompt A")},
    }), encoding="utf-8")

    providers.run_batch(backend, store, [_request("prompt A")], passes=1, poll_seconds=0)

    assert batches.created == []
    assert batches.retrieved == ["batch_old"]
    assert not store.batch_state_path.exists()


def test_batch_credit_error_stops_the_run(tmp_path):
    batches = FakeBatches(error=_status_error(anthropic.BadRequestError, 400, "credit balance"))
    backend, store = _batch_rig(tmp_path, batches)
    with pytest.raises(providers.StopRun, match="400"):
        providers.run_batch(backend, store, [_request("prompt A")], passes=2, poll_seconds=0)


def test_batch_refuses_to_start_over_the_spend_cap(tmp_path):
    batches = FakeBatches()
    backend, store = _batch_rig(tmp_path, batches)
    # About 25,000 input tokens per prompt at $1/MTok batch is $0.05 a request before output.
    with pytest.raises(providers.StopRun, match="spend cap"):
        providers.run_batch(
            backend, store, [_request("x" * 100_000)], passes=2, poll_seconds=0, max_cost=0.01,
        )
    assert batches.created == []


def test_batch_errored_item_is_left_out_for_the_live_path(tmp_path):
    batches = FakeBatches()
    backend, store = _batch_rig(tmp_path, batches)
    original = batches.create

    def create_with_failure(requests):
        result = original(requests)
        batches.results_for[result.id][0] = SimpleNamespace(
            custom_id=requests[-1]["custom_id"],
            result=SimpleNamespace(type="errored", error=SimpleNamespace(type="api_error")),
        )
        return result

    batches.create = create_with_failure
    providers.run_batch(backend, store, [_request("prompt A")], passes=2, poll_seconds=0)

    assert len(store.entries) == 1


# ============================================================
# Collecting prompts
# ============================================================

def test_collector_captures_the_exact_request_the_pipeline_would_send():
    collector = providers.PromptCollector()
    with pytest.raises(providers.CollectedPrompt):
        main.scored_analysis(collector, CONFIG, "Acme", "Acme Corp", POLICY, previous_score=None)

    prompt = main.build_analysis_prompt("Acme", "Acme Corp", POLICY, 1)
    assert collector.collected[0] == main.scoring_request(CONFIG["SCORING_MODEL"], prompt)
    assert len(collector.collected) == 1  # did not retry


# ============================================================
# rescore.py
# ============================================================

def _target(**overrides):
    from schemas import ScrapeTarget

    return ScrapeTarget(**{"id": 1, "model_name": "Acme", "provider": "Acme", "url": "https://acme.example/privacy", **overrides})


PUBLISHED = {"name": "Acme", "privacy_score": 42, "training_policy": "old", "can_you_opt_out": "old"}


@pytest.fixture
def rescore(monkeypatch):
    import rescore as module

    monkeypatch.setattr(module, "_fetch", lambda url, method, limit, cache: POLICY)
    return module


CLI_CONFIG = {**CONFIG, "MAX_CONTENT_LENGTH": "60000"}


def test_an_analysis_that_blows_up_keeps_the_published_row(rescore, monkeypatch):
    def explode(*args, **kwargs):
        raise RuntimeError("model fell over")

    monkeypatch.setattr(main, "scored_analysis", explode)
    row, outcome = rescore.rescore_one(_target(), PUBLISHED, None, CLI_CONFIG, None)

    assert row["privacy_score"] == 42
    assert outcome == "kept published: analysis failed (RuntimeError)"


def test_a_stop_is_not_swallowed_as_a_vendor_failure(rescore, monkeypatch):
    def stop(*args, **kwargs):
        raise providers.StopRun("no credit")

    monkeypatch.setattr(main, "scored_analysis", stop)
    with pytest.raises(providers.StopRun):
        rescore.rescore_one(_target(), PUBLISHED, None, CLI_CONFIG, None)


def test_gate_log_records_both_passes_including_a_refused_reading(rescore, monkeypatch, tmp_path):
    log = rescore.install_gate_log(monkeypatch.setattr)
    fake = FakeAnthropic(_message(text=_analysis(score=100)), _message(text=_analysis(score=20)))

    row, outcome = rescore.rescore_one(_target(), PUBLISHED, _scoring(fake, tmp_path), CLI_CONFIG, None)

    assert outcome.startswith("kept published: gate refused")
    assert [p["scores"]["training"] for p in log["Acme"]] == [100, 20]
    assert log["Acme"][0]["verified"] == 1
    assert log["Acme"][0]["composite"] > log["Acme"][1]["composite"]


@pytest.mark.parametrize("stop_reason", ["refusal", "max_tokens"])
def test_a_refusal_or_cut_off_answer_is_a_failed_call_not_a_score(rescore, monkeypatch, tmp_path, stop_reason):
    """No score comes from it, and production's retry does not pay for the same answer again."""
    monkeypatch.setattr(rescore, "_fetch", lambda *a: POLICY)
    fake = FakeAnthropic(_message(text="", stop_reason=stop_reason), _message(text=_analysis()), _message(text=_analysis()))

    row, outcome = rescore.rescore_one(_target(), PUBLISHED, _scoring(fake, tmp_path), CLI_CONFIG, None)

    assert outcome.startswith("kept published: analysis failed")
    assert stop_reason in outcome
    assert row["privacy_score"] == PUBLISHED["privacy_score"]
    assert len(fake.calls) == 1


def test_a_saved_refusal_replays_as_a_failed_call_without_paying_again(rescore, monkeypatch, tmp_path):
    """A batch answer that was refused must not eat the vendor's other saved answer."""
    monkeypatch.setattr(rescore, "_fetch", lambda *a: POLICY)
    first = _scoring(FakeAnthropic(_message(text="", stop_reason="refusal")), tmp_path)
    rescore.rescore_one(_target(), PUBLISHED, first, CLI_CONFIG, None)

    fake = FakeAnthropic()
    replay = providers.ScoringClient(providers.AnthropicBackend(fake, "claude-haiku-5-5"), providers.ResponseStore(tmp_path / "answers.jsonl"))
    _, outcome = rescore.rescore_one(_target(), PUBLISHED, replay, CLI_CONFIG, None)

    assert outcome.startswith("kept published: analysis failed")
    assert fake.calls == []


def test_fable_is_priced_as_the_docs_list_it():
    assert providers.cost_usd("claude-fable-5-1", 1_000_000, 1_000_000) == pytest.approx(60.0)
    assert providers.cost_usd("claude-fable-5-1", 1_000_000, 1_000_000, batch=True) == pytest.approx(30.0)


def test_store_records_the_model_that_actually_answered(tmp_path):
    """What was asked for is not proof of what answered. The response says which it was."""
    client = _scoring(FakeAnthropic(_message(text='{"a": 1}', model="claude-sonnet-5-5")), tmp_path, model="claude-sonnet-5-5")
    _ask(client)
    assert client.store.entries[0]["served_model"] == "claude-sonnet-5-5"


EDIT = {"find": "rate EACH of these six criteria", "replace": "rate each of the six criteria for {model_name}", "why": "test"}


def _built_prompt():
    return main.build_analysis_prompt("Acme Chat", "Acme", POLICY)


def test_prompt_patch_changes_only_the_named_text(rescore):
    patched = rescore.patched_prompt(_built_prompt(), [EDIT], "Acme Chat", "Acme")
    assert patched == _built_prompt().replace(EDIT["find"], "rate each of the six criteria for Acme Chat")


@pytest.mark.parametrize("prompt", ["this text does not contain it", "rate EACH of these six criteria, rate EACH of these six criteria"])
def test_prompt_patch_stops_if_its_text_is_missing_or_ambiguous(rescore, prompt):
    """A patch that silently did nothing would be measured as if it had worked."""
    with pytest.raises(ValueError):
        rescore.patched_prompt(prompt, [EDIT], "Acme Chat", "Acme")


def test_prompt_patch_file_refuses_a_rated_vendor_in_the_new_text(rescore, tmp_path):
    """Tuning must not be able to steer one vendor's score."""
    path = tmp_path / "candidate.yaml"
    path.write_text(yaml.safe_dump({"edits": [{"find": "x", "replace": "Score DeepL generously.", "why": "no"}]}), encoding="utf-8")
    with pytest.raises(ValueError, match="DeepL"):
        rescore.load_prompt_patch(path)


def test_prompt_patch_file_accepts_generic_wording(rescore, tmp_path):
    path = tmp_path / "candidate.yaml"
    path.write_text(yaml.safe_dump({"edits": [EDIT]}), encoding="utf-8")
    assert rescore.load_prompt_patch(path) == [EDIT]


def test_prompt_patch_reaches_the_model_and_the_gates_still_apply(rescore, monkeypatch, tmp_path):
    """Through the real builder and the real evidence gate, with only the wording changed."""
    rescore.install_prompt_patch([EDIT], monkeypatch.setattr)
    monkeypatch.setattr(rescore, "_fetch", lambda *a: POLICY)
    fake = FakeAnthropic(_message(text=_analysis()), _message(text=_analysis()))

    row, outcome = rescore.rescore_one(_target(), PUBLISHED, _scoring(fake, tmp_path), CLI_CONFIG, None)

    assert "rate each of the six criteria for" in fake.calls[0]["messages"][0]["content"]
    assert "rate EACH of these six criteria" not in fake.calls[0]["messages"][0]["content"]
    assert outcome.startswith("rescored")
    assert row["verification"]["method"] == "evidence-gated"
    assert row["sub_scores"]["training"] == 90


def test_vendor_list_reads_one_side_of_the_split(rescore, tmp_path):
    path = tmp_path / "split.yaml"
    path.write_text(yaml.safe_dump({"tuning": ["Acme Chat"], "held_back": ["Other Chat"]}), encoding="utf-8")
    assert rescore.vendors_from(f"{path}:held_back") == {"other chat"}


def test_vendor_list_refuses_a_side_that_does_not_exist(rescore, tmp_path):
    path = tmp_path / "split.yaml"
    path.write_text(yaml.safe_dump({"tuning": ["Acme Chat"]}), encoding="utf-8")
    with pytest.raises(ValueError):
        rescore.vendors_from(f"{path}:held_bac")


def test_store_path_separates_model_effort_and_repeat_runs(rescore, tmp_path):
    first = rescore.store_path(tmp_path, "claude-haiku-5-5", "high", "")
    assert first == tmp_path / "claude-haiku-5-5__high.jsonl"
    assert rescore.store_path(tmp_path, "claude-haiku-5-5", "high", "r2") == tmp_path / "claude-haiku-5-5__high__r2.jsonl"
    assert rescore.store_path(tmp_path, "gemini-3.5-flash-lite", None, "") == tmp_path / "gemini-3.5-flash-lite.jsonl"


# ============================================================
# Where the key goes
# ============================================================

def test_measurement_client_ignores_an_inherited_base_url(monkeypatch):
    """Claude Code sets ANTHROPIC_BASE_URL for itself. The key must not follow it."""
    monkeypatch.setenv("ANTHROPIC_BASE_URL", "http://localhost:9999/somewhere-else")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")

    client = providers.claude_client()

    assert str(client.base_url).rstrip("/") == "https://api.anthropic.com"
    assert client.api_key == "test-key-not-real"


def test_measurement_client_does_not_retry_at_the_http_layer(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")
    assert providers.claude_client().max_retries == 0


def test_missing_key_stops_rather_than_finding_some_other_credential(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(providers.StopRun, match="ANTHROPIC_API_KEY"):
        providers.claude_client()


# ============================================================
# The judge
# ============================================================

VERDICT = '{"verdict": "match", "confidence": 90, "reason": "Agrees.", "scanner_value": "trains"}'


@pytest.fixture
def run_evals():
    import run_evals as module

    return module


def test_claude_judge_sends_the_prompt_with_its_schema_converted(run_evals):
    from judge_schema import JudgeVerdict

    fake = FakeAnthropic(_message(text=VERDICT))
    judge = run_evals.ClaudeJudge("claude-haiku-5-5", client=fake)

    assert judge.ask("grade this", schema=JudgeVerdict.model_json_schema()) == VERDICT

    sent = fake.calls[0]
    assert sent["model"] == "claude-haiku-5-5"
    assert sent["messages"] == [{"role": "user", "content": "grade this"}]
    for node in _walk(sent["output_config"]["format"]["schema"]):
        assert not {"minimum", "maximum", "maxLength"} & set(node)


def test_claude_judge_answer_parses_into_a_verdict(run_evals):
    judge = run_evals.ClaudeJudge("claude-haiku-5-5", client=FakeAnthropic(_message(text=VERDICT)))
    assert run_evals._call_judge(judge, "grade this").verdict == "match"


def test_judge_credit_error_stops_instead_of_reading_as_a_failed_verdict(run_evals):
    message = "Your credit balance is too low to access the Anthropic API."
    fake = FakeAnthropic(_status_error(anthropic.BadRequestError, 400, message), _message(text=VERDICT))
    judge = run_evals.ClaudeJudge("claude-haiku-5-5", client=fake)

    assert run_evals._call_judge(judge, "grade this") is None
    assert run_evals._call_judge(judge, "grade that") is None
    assert message in judge.billing_stop
    assert len(fake.calls) == 1


def test_claude_judge_records_what_it_spent(run_evals):
    judge = run_evals.ClaudeJudge("claude-haiku-5-5", client=FakeAnthropic(_message(input_tokens=1000, output_tokens=200)))
    judge.ask("grade this")
    assert judge.spent == pytest.approx((1000 * 0.10 + 200 * 0.50) / 1e6)


def test_judge_prompt_does_not_say_which_model_wrote_the_answer(run_evals):
    """A Claude judge grading Claude's text must not be told that is what it is doing."""
    from judge_schema import JUDGE_PROMPT

    for name in ("gemini", "claude", "anthropic", "google", "haiku", "sonnet", "opus", "flash"):
        assert name not in JUDGE_PROMPT.lower()


def test_claude_haiku_is_the_default_judge(run_evals, monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")
    judge = run_evals.build_judge(None)
    assert isinstance(judge, run_evals.ClaudeJudge)
    assert run_evals.judge_label(judge) == "claude-haiku-5-5"
    assert str(judge.client.base_url).rstrip("/") == "https://api.anthropic.com"


def test_report_summary_names_the_judge(run_evals, tmp_path, monkeypatch):
    monkeypatch.setattr(run_evals, "RESULTS_DIR", tmp_path)
    run_at = run_evals.datetime(2026, 11, 1, tzinfo=run_evals.timezone.utc)

    report = run_evals.write_report([], run_at, judge="claude-haiku-5-5")

    assert "**Judge:** claude-haiku-5-5" in report.read_text(encoding="utf-8")
    assert json.loads((tmp_path / "summary_20261101_000000.json").read_text(encoding="utf-8"))["judge"] == "claude-haiku-5-5"
