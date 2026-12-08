"""
providers.py — put a candidate model behind the real scanner, for measurement
=============================================================================
PURPOSE: answer "could another model do this job?" without changing the job.

backend/main.py calls `client.messages.create(**request)` on an Anthropic
client and reads the reply's text, stop reason and model. ScoringClient has that
same shape, so the production functions run untouched: the same request, the
same prompt builder, the same JSON parsing, the same Pydantic validation and the
same gates in verification.py. Nothing in backend/ knows it is being measured.
A candidate model or effort only replaces those two fields of the production
request.

Three things exist because a paid run on a very small budget has to be careful:

  - Every answer goes to a JSONL store before the call returns. A re-run replays
    it for free, so a crash, or a change to how results are graded, never pays
    for the same answer twice.
  - A client error (no credit, spend limit, bad key, bad request) stops the run.
    It raises StopRun, a BaseException, so that it passes straight through the
    tenacity wrappers in main.py, which retry anything that is an Exception.
  - A refusal or cut-off answer is stored and replayed with its stop reason, so
    main.py fails that vendor exactly as a live scan would.
  - --max-cost is a hard ceiling. It is checked before each paid call.

No fallback model is configured. A server-side fallback would answer a refusal
with a different model, and that answer would then be scored as this one. A
refusal is left as a refusal and counted.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from typing import Any

#: USD per million tokens, standard tier, (input, output). Checked 1 Nov 2026 at
#: platform.claude.com/docs/en/about-claude/pricing and
#: ai.google.dev/gemini-api/docs/pricing. Gemini's output price includes thinking.
#: gemini-3.7-flash is listed by Google as routing to gemini-3.8-flash, and both
#: Flash prices double on 1 Jan 2027 (see FLASH_PRICE_2027).
PRICES: dict[str, tuple[float, float]] = {
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-opus-5-5": (4.00, 20.00),
    "claude-fable-5-1": (10.00, 50.00),
    "gemini-3.7-flash": (0.75, 3.75),
    "gemini-3.8-flash": (0.75, 3.75),
    "gemini-3.5-flash-lite": (0.30, 2.50),
}

FLASH_PRICE_2027: tuple[float, float] = (1.50, 7.50)

#: Both vendors charge half for batch work.
BATCH_MULTIPLIER = 0.5

#: Rough size of an English policy in tokens, only for a pre-flight estimate.
#: The real count comes back in the usage block and is what gets reported.
CHARS_PER_TOKEN = 3.5

#: Assumed answer size for a pre-flight estimate when nothing has been measured.
ASSUMED_OUTPUT_TOKENS = 6000


class StopRun(BaseException):
    """No more paid calls in this run. A BaseException so tenacity cannot retry it."""


class CollectedPrompt(BaseException):
    """Raised by PromptCollector to leave the pipeline at its first model call."""


def cost_usd(model: str, input_tokens: int, output_tokens: int, thought_tokens: int = 0, batch: bool = False) -> float:
    """What these tokens cost. An unknown model raises rather than guessing a price."""
    input_price, output_price = PRICES[model]
    total = (input_tokens * input_price + (output_tokens + thought_tokens) * output_price) / 1_000_000
    return total * BATCH_MULTIPLIER if batch else total


def prompt_key(prompt: str) -> str:
    return hashlib.sha256(prompt.encode("utf-8")).hexdigest()


def prompt_of(request: dict[str, Any]) -> str:
    """The prompt in a Messages API request built by main.scoring_request."""
    return request["messages"][0]["content"]


_VENDOR = re.compile(r'for the AI model "(.+?)" by "')


def _vendor_of(prompt: str) -> str:
    """Which vendor a prompt is about. Only used to label the store."""
    match = _VENDOR.search(prompt[:2000])
    return match.group(1) if match else ""


def status_of(exc: BaseException) -> int | None:
    """The HTTP status on an SDK error. Both SDKs carry it, under different names."""
    for attr in ("status_code", "code"):
        value = getattr(exc, attr, None)
        if isinstance(value, int):
            return value
    return None


def is_client_error(exc: BaseException) -> bool:
    status = status_of(exc)
    return status is not None and 400 <= status < 500


@dataclass
class Reply:
    """One model answer, reduced to what the pipeline and the report need."""

    text: str
    stop_reason: str
    input_tokens: int
    output_tokens: int
    thought_tokens: int = 0
    request_id: str = ""
    #: The model the API says answered, as opposed to the one that was asked for.
    served_model: str = ""
    #: For a refusal, the category the API gave.
    stop_category: str = ""


class ResponseStore:
    """Append-only JSONL of paid answers. Replayed in the order they were written."""

    def __init__(self, path: Path) -> None:
        self.path = Path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.entries: list[dict[str, Any]] = []
        self._lock = threading.Lock()
        self._unread: dict[str, list[dict[str, Any]]] = {}
        if self.path.exists():
            with open(self.path, encoding="utf-8") as fh:
                for line in fh:
                    if line.strip():
                        entry = json.loads(line)
                        self.entries.append(entry)
                        self._unread.setdefault(entry["prompt_key"], []).append(entry)

    @property
    def batch_state_path(self) -> Path:
        return self.path.with_suffix(".batch.json")

    def next_answer(self, key: str) -> dict[str, Any] | None:
        """The next stored answer for this prompt not yet handed out, if any."""
        with self._lock:
            queue = self._unread.get(key)
            return queue.pop(0) if queue else None

    def count(self, key: str) -> int:
        with self._lock:
            return len(self._unread.get(key, []))

    def append(self, entry: dict[str, Any], *, queue: bool = False) -> None:
        """Write to disk first. `queue` also makes it available to replay in this process."""
        with self._lock:
            with open(self.path, "a", encoding="utf-8") as fh:
                fh.write(json.dumps(entry) + "\n")
            self.entries.append(entry)
            if queue:
                self._unread.setdefault(entry["prompt_key"], []).append(entry)


def _entry(model: str, prompt: str, mode: str, reply: Reply, effort: str | None) -> dict[str, Any]:
    return {
        "prompt_key": prompt_key(prompt),
        "vendor": _vendor_of(prompt),
        "model": model,
        "served_model": reply.served_model,
        "effort": effort,
        "mode": mode,
        "stop_reason": reply.stop_reason,
        "stop_category": reply.stop_category,
        "input_tokens": reply.input_tokens,
        "output_tokens": reply.output_tokens,
        "thought_tokens": reply.thought_tokens,
        "cost_usd": cost_usd(model, reply.input_tokens, reply.output_tokens, reply.thought_tokens, batch=mode == "batch"),
        "request_id": reply.request_id,
        "at": datetime.now(timezone.utc).isoformat(),
        "output_text": reply.text,
    }


# ============================================================
# Backends — one model call each
# ============================================================

def _text_of(message: Any) -> str:
    """The answer text. A thinking block comes first when the model has thought."""
    return next((block.text for block in message.content if block.type == "text"), "")


def reply_from_message(message: Any) -> Reply:
    return Reply(
        text=_text_of(message),
        stop_reason=message.stop_reason or "",
        input_tokens=message.usage.input_tokens,
        output_tokens=message.usage.output_tokens,
        request_id=getattr(message, "_request_id", "") or "",
        served_model=getattr(message, "model", "") or "",
        stop_category=getattr(getattr(message, "stop_details", None), "category", "") or "",
    )


def message_from_entry(entry: dict[str, Any]) -> SimpleNamespace:
    """A stored answer, shaped like the Message main.py reads."""
    return SimpleNamespace(
        content=[SimpleNamespace(type="text", text=entry["output_text"])],
        stop_reason=entry["stop_reason"],
        stop_details=SimpleNamespace(category=entry.get("stop_category", "")),
        model=entry.get("served_model") or entry["model"],
        usage=SimpleNamespace(input_tokens=entry["input_tokens"], output_tokens=entry["output_tokens"]),
    )


def claude_client(max_retries: int = 0) -> Any:
    """
    The Anthropic client for a measurement run, with nothing left to the environment.

    The base URL is pinned because Claude Code sets ANTHROPIC_BASE_URL for itself,
    and the SDK would otherwise send this key and the policy text there. Only
    ANTHROPIC_API_KEY is accepted, so a run is always billed to the workspace with
    the spend limit and can never pick up some other credential on the machine.

    No SDK retries by default: a 429 should stop a scoring run. Server errors
    still get the three attempts main.py gives every model call.
    """
    import anthropic

    key = os.environ.get("ANTHROPIC_API_KEY")
    if not key:
        raise StopRun("ANTHROPIC_API_KEY is not set. Add it to the env file, never to the command line.")
    return anthropic.Anthropic(api_key=key, base_url="https://api.anthropic.com", max_retries=max_retries)


class AnthropicBackend:
    """
    Claude through the Messages API, sent the production request with only the
    model and the effort replaced. Thinking tokens are billed as output and show
    up in usage.output_tokens.
    """

    def __init__(self, client: Any, model: str, effort: str = "high") -> None:
        self.client = client
        self.model = model
        self.effort = effort

    def params(self, request: dict[str, Any]) -> dict[str, Any]:
        return {**request, "model": self.model, "output_config": {**request["output_config"], "effort": self.effort}}

    def call(self, request: dict[str, Any]) -> Reply:
        return reply_from_message(self.client.messages.create(**self.params(request)))


# ============================================================
# The client main.py is handed
# ============================================================

class ScoringClient:
    """Looks like anthropic.Anthropic to backend/main.py. Answers from the store, then the backend."""

    def __init__(self, backend: Any, store: ResponseStore, max_cost: float | None = None) -> None:
        self.backend = backend
        self.store = store
        self.max_cost = max_cost
        #: Paid in this process. Replayed answers cost nothing.
        self.spent = 0.0
        self._stopped: str | None = None
        self._lock = threading.Lock()
        self.messages = SimpleNamespace(create=self._create)

    def _stop(self, reason: str) -> StopRun:
        with self._lock:
            self._stopped = self._stopped or reason
        return StopRun(reason)

    def _create(self, **request: Any) -> SimpleNamespace:
        prompt = prompt_of(request)
        stored = self.store.next_answer(prompt_key(prompt))
        if stored is not None:
            return message_from_entry(stored)

        with self._lock:
            if self._stopped:
                raise StopRun(self._stopped)
            if self.max_cost is not None and self.spent >= self.max_cost:
                self._stopped = f"spend cap reached: ${self.spent:.4f} of ${self.max_cost:.2f}"
                raise StopRun(self._stopped)

        try:
            reply = self.backend.call(request)
        except Exception as exc:
            if is_client_error(exc):
                raise self._stop(f"HTTP {status_of(exc)} from {self.backend.model}: {exc}") from exc
            raise  # server and network errors go to the production retry

        entry = _entry(self.backend.model, prompt, "live", reply, self.backend.effort)
        self.store.append(entry)
        with self._lock:
            self.spent += entry["cost_usd"]
        return message_from_entry(entry)


class PromptCollector:
    """Leaves the pipeline at its first model call, so a batch sends exactly that request."""

    def __init__(self) -> None:
        self.collected: list[dict[str, Any]] = []
        self.messages = SimpleNamespace(create=self._create)

    def _create(self, **request: Any) -> None:
        self.collected.append(request)
        raise CollectedPrompt()


# ============================================================
# Batches — half price, for the runs that do not need an answer now
# ============================================================

def _preflight_cost(backend: AnthropicBackend, store: ResponseStore, requests: list[tuple[str, dict]]) -> float:
    """Estimate a batch before sending it. Uses measured answer sizes once there are any."""
    outputs = [e["output_tokens"] for e in store.entries if e["stop_reason"] == "end_turn"]
    assumed_output = max(sum(outputs) // len(outputs), 1) if outputs else ASSUMED_OUTPUT_TOKENS
    total_input = sum(len(prompt_of(request)) / CHARS_PER_TOKEN for _, request in requests)
    return cost_usd(backend.model, int(total_input), assumed_output * len(requests), batch=True)


def run_batch(
    backend: AnthropicBackend,
    store: ResponseStore,
    collected: list[dict[str, Any]],
    passes: int = 2,
    poll_seconds: int = 60,
    max_cost: float | None = None,
) -> int:
    """
    Fill the store with `passes` answers per collected request through the
    Batches API, then return how many it added. The normal rescore then replays
    them.

    Both passes go in together, so a vendor whose first pass fails a gate has a
    second answer that goes unused, at half price. The live path would have
    skipped it. The report counts only what the pipeline consumed for per-call
    figures, and what was actually billed for the total.

    The batch id is written to disk first, so a crash collects the batch it
    already paid for rather than sending another.
    """
    state_path = store.batch_state_path
    if state_path.exists():
        state = json.loads(state_path.read_text(encoding="utf-8"))
        print(f"Resuming batch {state['id']} (not resubmitting).")
    else:
        requests: list[tuple[str, dict]] = []
        for request in collected:
            key = prompt_key(prompt_of(request))
            for attempt in range(store.count(key), passes):
                requests.append((f"{key[:32]}-{attempt}", request))
        if not requests:
            print("Nothing to batch: the store already holds every answer.")
            return 0

        estimate = _preflight_cost(backend, store, requests)
        print(f"Batch: {len(requests)} requests, estimated ${estimate:.2f} at the batch rate.")
        if max_cost is not None and estimate > max_cost:
            raise StopRun(f"spend cap: batch estimated at ${estimate:.2f}, cap is ${max_cost:.2f}")

        try:
            batch = backend.client.messages.batches.create(requests=[
                {"custom_id": custom_id, "params": backend.params(request)}
                for custom_id, request in requests
            ])
        except Exception as exc:
            if is_client_error(exc):
                raise StopRun(f"HTTP {status_of(exc)} creating batch: {exc}") from exc
            raise
        state = {"id": batch.id, "custom_ids": {custom_id: prompt_key(prompt_of(request)) for custom_id, request in requests}}
        state_path.write_text(json.dumps(state), encoding="utf-8")
        print(f"Submitted batch {batch.id}.")

    while True:
        batch = backend.client.messages.batches.retrieve(state["id"])
        if batch.processing_status == "ended":
            break
        print(f"  {batch.processing_status}: {batch.request_counts.processing} still processing")
        time.sleep(poll_seconds)

    prompt_by_key = {prompt_key(prompt_of(request)): prompt_of(request) for request in collected}
    results = {r.custom_id: r.result for r in backend.client.messages.batches.results(state["id"])}
    added = 0
    # Sorted so pass 0 lands before pass 1. Results arrive in any order.
    for custom_id in sorted(results):
        result = results[custom_id]
        prompt = prompt_by_key.get(state["custom_ids"].get(custom_id, ""))
        if prompt is None:
            print(f"  {custom_id}: not a prompt in this run, ignored")
            continue
        if result.type != "succeeded":
            detail = getattr(getattr(result, "error", None), "type", "") or result.type
            print(f"  {custom_id}: {detail}, left for the live path")
            continue
        reply = reply_from_message(result.message)
        store.append(_entry(backend.model, prompt, "batch", reply, backend.effort), queue=True)
        added += 1

    state_path.unlink()
    return added
