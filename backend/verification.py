"""
verification.py — Anti-hallucination gates for scanner output
=============================================================

PURPOSE
-------
The model (Claude since Nov 2026, Gemini before) reads a privacy policy and
returns six sub-scores. Nothing in that process stops it inventing a
justification. This module is the layer that
decides whether a score is *allowed to be published*, and it does so without
calling any API: every function here is pure, so the rules can be unit-tested
and re-run against stored data.

THE RULE THAT MATTERS
---------------------
A sub-score may only move away from neutral (50) if the model supplied a
verbatim quote that is actually present in the scraped policy text.

That inverts the usual failure mode. Previously a confident hallucination
("this vendor trains on everything") became a low score with nothing behind
it. Now an unsupported claim cannot move the number at all — it is forced back
to neutral and recorded as unverified. A wrong score therefore requires the
model to fabricate a quote AND for that fabrication to appear word-for-word in
the vendor's own policy, which is not a failure mode LLMs have.

THREE GATES
-----------
1. EVIDENCE   — per-criterion. Unsupported criteria are neutralised. If half or
                more of the criteria are unsupported, the whole analysis is
                rejected rather than published as a half-guess.
2. CONSISTENCY— two independent passes over the same text must agree on the
                composite within a tolerance. Disagreement means the policy is
                ambiguous or the model is guessing; either way we don't publish.
3. DRIFT      — a large move away from the previously published score has to be
                backed by a majority of verified criteria, so a one-off bad
                read cannot rewrite a vendor's history.

A rejected analysis is never written. The previous score stands and the model
appears in the staleness audit, which is the behaviour we want: stale-but-true
beats fresh-but-fabricated.

MORE THAN ONE DOCUMENT
----------------------
Some targets are scored from a product page plus supporting documents (see
documents.py). The gate then takes the documents as a list and a quote has to
be found inside ONE of them. That is stricter than checking the combined text:
a quote stitched from the end of one document and the start of the next does
not verify, and neither does a quote of the header lines we put between them,
because those are in no document. A plain string is one document, so every
single-document caller gets exactly the result it always did. No threshold
below changes for multi-document targets.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass, field

# ============================================================
# Tunables — every threshold used by the gates lives here.
# ============================================================

#: A sub-score of exactly this value means "the policy is silent". It is the
#: only score allowed to stand without supporting evidence.
NEUTRAL_SCORE = 50

#: Shortest quote we will accept as evidence. Anything shorter matches too much
#: text by accident ("data", "we may").
MIN_QUOTE_CHARS = 25

#: Longest quote we ask for. Longer quotes are truncated before matching so a
#: model that dumps half the policy doesn't auto-pass.
MAX_QUOTE_CHARS = 600

#: Word-shingle size for the fuzzy fallback. 5 is long enough that matching
#: shingles imply a genuinely copied phrase rather than shared vocabulary.
SHINGLE_SIZE = 5

#: Fraction of a quote's shingles that must appear in the source for the fuzzy
#: match to count. 0.8 tolerates the model normalising punctuation or dropping
#: a markdown artefact; it does not tolerate paraphrase.
SHINGLE_THRESHOLD = 0.8

#: How many criteria may fail verification before the whole analysis is binned.
#: 3 of 6 — at half unsupported, the composite is guesswork.
MAX_UNVERIFIED_CRITERIA = 3

#: Verified criteria required for an analysis to count as an assessment at all.
#:
#: Observed in testing against real policies: a model handed a 56,000-character
#: document occasionally gives up and returns every criterion neutral, every
#: quote empty and every prose field "Not specified". The evidence gate handles
#: that correctly in the sense that nothing unsupported survives, but the result
#: is a composite of exactly 50 that looks like a considered "middling" score
#: and is really a blank page. Publishing that would be worse than publishing a
#: hallucination, because it is indistinguishable from a real finding. So an
#: analysis that verified nothing is rejected outright.
MIN_VERIFIED_CRITERIA = 1

#: Composite points two independent passes may differ by and still be trusted.
SELF_CONSISTENCY_TOLERANCE = 10

#: A move of at least this many points from the published score is "large".
LARGE_DRIFT_POINTS = 25

#: Verified criteria required to justify a large drift.
MIN_VERIFIED_FOR_LARGE_DRIFT = 4

#: Weights for the composite. Published on /methodology. Must sum to 1.0.
SUBSCORE_WEIGHTS: dict[str, float] = {
    "training": 0.25,
    "retention": 0.20,
    "opt_out": 0.15,
    "sharing": 0.15,
    "encryption": 0.15,
    "tier": 0.10,
}

CRITERIA: tuple[str, ...] = tuple(SUBSCORE_WEIGHTS)


# ============================================================
# Text normalisation
# ============================================================

# Everything that isn't a letter, digit or space becomes a space. That covers
# markdown artefacts html2text leaves behind (**bold**, > blockquote, | table),
# smart quotes and dashes, and the gap between "30 days," and "30 days ," once a
# bold marker has been stripped from between them.
_NON_WORD = re.compile(r"[^0-9a-z\s]+")


def normalise(text: str) -> str:
    """
    Fold text to a comparable form: NFKC, lowercased, punctuation flattened to
    spaces, whitespace collapsed.

    Both the quote and the policy go through this, so a match means the model
    reproduced the same words in the same order. Punctuation is discarded
    because vendors, html2text and the model all render it differently; words
    are never removed, which is what keeps the check strict against paraphrase.
    """
    text = unicodedata.normalize("NFKC", text).lower()
    text = _NON_WORD.sub(" ", text)
    return " ".join(text.split())


def _shingles(words: list[str], size: int = SHINGLE_SIZE) -> list[str]:
    """Overlapping n-grams. Shorter-than-n input yields one shingle of itself."""
    if len(words) <= size:
        return [" ".join(words)] if words else []
    return [" ".join(words[i:i + size]) for i in range(len(words) - size + 1)]


def quote_support(quote: str, source: str) -> float:
    """
    How much of `quote` is genuinely present in `source`, as 0.0-1.0.

    1.0 means the normalised quote is an exact substring. Below that, the score
    is the fraction of the quote's 5-word shingles found in the source, which
    absorbs punctuation drift without absorbing paraphrase — reworded text
    shares individual words but almost never shares five consecutive ones.
    """
    if not quote or not source:
        return 0.0

    n_quote = normalise(quote[:MAX_QUOTE_CHARS])
    n_source = normalise(source)

    if len(n_quote) < MIN_QUOTE_CHARS:
        return 0.0
    if n_quote in n_source:
        return 1.0

    shingles = _shingles(n_quote.split())
    if not shingles:
        return 0.0
    hits = sum(1 for s in shingles if s in n_source)
    return hits / len(shingles)


def quote_is_grounded(quote: str, source: str) -> bool:
    """True when the quote is present in the source text well enough to trust."""
    return quote_support(quote, source) >= SHINGLE_THRESHOLD


def _as_documents(source: str | Sequence[str]) -> tuple[str, ...]:
    """A plain string is one document. Never iterate it as characters."""
    if isinstance(source, str):
        return (source,)
    return tuple(source)


def best_support(quote: str, source: str | Sequence[str]) -> tuple[float, int]:
    """
    The best support any SINGLE document gives the quote, and which one.

    Each document is scored on its own and the best is kept. Shingles are never
    pooled across documents, so this can only ever be lower than checking the
    documents glued together, never higher. Returns index -1 when no document
    supports the quote at all.
    """
    best, index = 0.0, -1
    for i, document in enumerate(_as_documents(source)):
        support = quote_support(quote, document)
        if support > best:
            best, index = support, i
    return best, index


# ============================================================
# Gate 1 — evidence
# ============================================================

@dataclass
class CriterionVerdict:
    """The verification outcome for one of the six criteria."""

    criterion: str
    claimed_score: int
    final_score: int
    quote: str
    support: float
    #: "verified"    — non-neutral score backed by a grounded quote.
    #: "neutral"     — model scored 50; policy silent, no evidence required.
    #: "unsupported" — non-neutral score with no grounded quote. Neutralised.
    status: str
    #: Which document gave the quote its support (0 = the primary), or -1 if
    #: none did. Provenance only: it never changes the status.
    source_index: int = -1

    @property
    def was_neutralised(self) -> bool:
        return self.status == "unsupported"


def verify_criterion(
    criterion: str,
    claimed_score: int,
    quote: str,
    source: str | Sequence[str],
) -> CriterionVerdict:
    """
    Decide whether one claimed sub-score is allowed to stand.

    A score of exactly NEUTRAL_SCORE needs nothing — it is the model telling us
    the policy is silent, which is not a claim about the vendor. Any other score
    is a claim, and a claim needs a quote we can find in the policy. With several
    documents, it must be found inside one of them.
    """
    support, index = best_support(quote, source)

    if claimed_score == NEUTRAL_SCORE:
        return CriterionVerdict(criterion, claimed_score, NEUTRAL_SCORE, quote, support, "neutral", index)

    if support >= SHINGLE_THRESHOLD:
        return CriterionVerdict(criterion, claimed_score, claimed_score, quote, support, "verified", index)

    # The claim is unsupported. Neutralise it — do not let it move the score.
    return CriterionVerdict(criterion, claimed_score, NEUTRAL_SCORE, quote, support, "unsupported", index)


def composite_score(scores: dict[str, int]) -> int:
    """
    Weighted average of the six criteria, clamped to 0-100.

    Rounds half UP rather than using Python's round(), which rounds halves to
    even — that would turn a 62.5 into 62 and a 63.5 into 64, which is very hard
    to explain to someone recomputing the number by hand from /methodology.
    """
    total = sum(scores.get(k, NEUTRAL_SCORE) * w for k, w in SUBSCORE_WEIGHTS.items())
    return max(0, min(100, int(total + 0.5)))


@dataclass
class EvidenceReport:
    """Result of running the evidence gate over a full analysis."""

    verdicts: list[CriterionVerdict]
    final_scores: dict[str, int]
    composite: int
    accepted: bool
    reason: str = ""

    @property
    def verified_count(self) -> int:
        return sum(1 for v in self.verdicts if v.status == "verified")

    @property
    def unsupported_count(self) -> int:
        return sum(1 for v in self.verdicts if v.status == "unsupported")

    @property
    def neutral_count(self) -> int:
        return sum(1 for v in self.verdicts if v.status == "neutral")

    def evidence_payload(self) -> dict[str, dict]:
        """JSON-ready per-criterion evidence, for storage and for the UI."""
        return {
            v.criterion: {
                "score": v.final_score,
                "claimed_score": v.claimed_score,
                "quote": v.quote[:MAX_QUOTE_CHARS],
                "status": v.status,
                "support": round(v.support, 3),
            }
            for v in self.verdicts
        }


def run_evidence_gate(
    claimed_scores: dict[str, int],
    quotes: dict[str, str],
    source: str | Sequence[str],
) -> EvidenceReport:
    """
    Gate 1. Neutralise every unsupported criterion, then decide whether enough
    of the analysis survived to be worth publishing.

    `source` is the scraped policy text, or a list of document texts for a
    multi-document target. The thresholds are the same either way.
    """
    verdicts = [
        verify_criterion(c, int(claimed_scores.get(c, NEUTRAL_SCORE)), quotes.get(c, "") or "", source)
        for c in CRITERIA
    ]
    final_scores = {v.criterion: v.final_score for v in verdicts}
    report = EvidenceReport(
        verdicts=verdicts,
        final_scores=final_scores,
        composite=composite_score(final_scores),
        accepted=True,
    )

    if report.unsupported_count >= MAX_UNVERIFIED_CRITERIA:
        report.accepted = False
        report.reason = (
            f"{report.unsupported_count}/{len(CRITERIA)} criteria scored without a quote found "
            f"in the policy text (limit {MAX_UNVERIFIED_CRITERIA - 1}) — analysis rejected."
        )
    elif report.verified_count < MIN_VERIFIED_CRITERIA:
        # Nothing was evidenced. Whether the model gave up or the scrape was
        # empty, we learned nothing, and an all-neutral 50 must not masquerade
        # as a considered middling score.
        report.accepted = False
        report.reason = (
            "No criterion was backed by a quote found in the policy — the analysis is empty, "
            "not neutral."
        )

    return report


# ============================================================
# Gates 2 and 3 — consistency and drift
# ============================================================

@dataclass
class PublishDecision:
    """Final verdict on whether a scored analysis may be written to the DB."""

    publish: bool
    composite: int
    reason: str = ""
    #: Machine-readable audit trail, stored alongside the score.
    metadata: dict = field(default_factory=dict)


def decide(
    primary: EvidenceReport,
    secondary: EvidenceReport | None = None,
    previous_score: int | None = None,
) -> PublishDecision:
    """
    Run gates 2 and 3 over an analysis that already passed the evidence gate.

    `secondary` is an independent second pass over the same policy text. Pass
    None to skip the consistency gate (useful for backfills and tests, not for
    scheduled scans).

    `previous_score` is the currently published composite, used for the drift
    gate. None for a model we have never scored.
    """
    meta: dict = {
        "verified_criteria": primary.verified_count,
        "neutral_criteria": primary.neutral_count,
        "unsupported_criteria": primary.unsupported_count,
        "composite": primary.composite,
    }

    # Gate 1 result carries through — a rejected evidence report never publishes.
    if not primary.accepted:
        meta["gate_failed"] = "evidence"
        return PublishDecision(False, primary.composite, primary.reason, meta)

    # --- Gate 2: self-consistency across two independent passes ---
    if secondary is not None:
        if not secondary.accepted:
            meta["gate_failed"] = "consistency"
            meta["second_pass_composite"] = secondary.composite
            return PublishDecision(
                False,
                primary.composite,
                f"Second pass failed its own evidence gate ({secondary.reason})",
                meta,
            )
        delta = abs(primary.composite - secondary.composite)
        meta["second_pass_composite"] = secondary.composite
        meta["agreement_delta"] = delta
        if delta > SELF_CONSISTENCY_TOLERANCE:
            meta["gate_failed"] = "consistency"
            return PublishDecision(
                False,
                primary.composite,
                f"Two independent passes disagreed by {delta} points "
                f"(tolerance {SELF_CONSISTENCY_TOLERANCE}) — score is not reproducible.",
                meta,
            )

    # --- Gate 3: drift against the published score ---
    if previous_score is not None:
        drift = abs(primary.composite - previous_score)
        meta["previous_score"] = previous_score
        meta["drift"] = drift
        if drift >= LARGE_DRIFT_POINTS and primary.verified_count < MIN_VERIFIED_FOR_LARGE_DRIFT:
            meta["gate_failed"] = "drift"
            return PublishDecision(
                False,
                primary.composite,
                f"Score moved {drift} points from {previous_score} on only "
                f"{primary.verified_count} verified criteria — needs "
                f"{MIN_VERIFIED_FOR_LARGE_DRIFT} to publish a change this large.",
                meta,
            )

    meta["gate_failed"] = None
    return PublishDecision(True, primary.composite, "", meta)


def confidence_label(report: EvidenceReport) -> str:
    """
    Plain-English confidence for the UI, derived only from how much of the
    score is evidence-backed. Deliberately not model-reported — a model's own
    confidence is exactly the thing we can't trust.
    """
    verified = report.verified_count
    if verified >= 5:
        return "high"
    if verified >= 3:
        return "medium"
    return "low"
