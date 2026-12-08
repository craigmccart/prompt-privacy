"""
test_verification.py — proves the anti-hallucination gates actually bite
========================================================================

Run:  python -m pytest backend/test_verification.py -q
      (or: python backend/test_verification.py  — no pytest needed)

These tests use no API keys and no network. The whole point of keeping the
gates in a pure module is that the rules can be checked in CI on every push,
so a refactor cannot quietly loosen them.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from verification import (  # noqa: E402
    CRITERIA,
    LARGE_DRIFT_POINTS,
    NEUTRAL_SCORE,
    SELF_CONSISTENCY_TOLERANCE,
    composite_score,
    confidence_label,
    decide,
    quote_is_grounded,
    quote_support,
    run_evidence_gate,
    verify_criterion,
)

POLICY = """
Acme AI Privacy Policy. Last updated March 2026.

We do not use your prompts or outputs to train our models. Content from
Business and Enterprise workspaces is excluded from training by default.

We retain conversation data for 30 days, after which it is permanently deleted
from our production systems and backups.

You can delete individual conversations or your entire account from
Settings > Privacy at any time, and export your data as JSON.

We share limited data with the cloud sub-processors listed at
acme.ai/subprocessors. We do not sell personal data or share it with advertisers.

All data is encrypted in transit using TLS 1.3 and at rest using AES-256.
Acme is SOC 2 Type II certified and ISO 27001 certified.
"""


# ============================================================
# Quote grounding
# ============================================================

def test_exact_quote_is_fully_supported():
    quote = "We do not use your prompts or outputs to train our models."
    assert quote_support(quote, POLICY) == 1.0
    assert quote_is_grounded(quote, POLICY)


def test_markdown_and_smart_punctuation_still_match():
    # html2text leaves bold markers behind and vendors use curly quotes; neither
    # should break a genuine match.
    quote = "**We retain conversation data for 30 days**, after which it is permanently deleted"
    assert quote_is_grounded(quote, POLICY)


def test_paraphrase_is_not_accepted():
    # Same meaning, different words. This is the common LLM failure: a correct-
    # sounding summary presented as a quotation.
    quote = "Acme states that customer prompts are never utilised for the purpose of model training."
    assert not quote_is_grounded(quote, POLICY)


def test_outright_fabrication_is_not_accepted():
    quote = "We may sell your conversation history to third-party advertising partners."
    assert quote_support(quote, POLICY) < 0.2
    assert not quote_is_grounded(quote, POLICY)


def test_trivially_short_quote_is_rejected():
    # "we do not" appears in the policy but supports nothing.
    assert not quote_is_grounded("we do not", POLICY)


def test_empty_quote_is_rejected():
    assert quote_support("", POLICY) == 0.0
    assert quote_support("anything", "") == 0.0


# ============================================================
# Gate 1 — evidence
# ============================================================

def test_supported_score_stands():
    v = verify_criterion(
        "training", 100,
        "We do not use your prompts or outputs to train our models.",
        POLICY,
    )
    assert v.status == "verified"
    assert v.final_score == 100


def test_unsupported_score_is_neutralised_not_published():
    # The exact bug the user described: the model claims a score the policy does
    # not support. The claim must not survive into the published number.
    v = verify_criterion(
        "training", 10,
        "We use all customer data to continuously train our foundation models.",
        POLICY,
    )
    assert v.status == "unsupported"
    assert v.final_score == NEUTRAL_SCORE
    assert v.claimed_score == 10  # the claim is kept for the audit trail
    assert v.was_neutralised


def test_neutral_score_needs_no_evidence():
    v = verify_criterion("tier", NEUTRAL_SCORE, "", POLICY)
    assert v.status == "neutral"
    assert v.final_score == NEUTRAL_SCORE


def test_mostly_fabricated_analysis_is_rejected_wholesale():
    claimed = {c: 5 for c in CRITERIA}
    quotes = {c: "We sell all of your data to anyone who asks for it." for c in CRITERIA}
    report = run_evidence_gate(claimed, quotes, POLICY)
    assert not report.accepted
    assert report.unsupported_count == len(CRITERIA)
    assert "rejected" in report.reason


def test_one_bad_criterion_neutralises_but_does_not_bin_the_analysis():
    claimed = {
        "training": 100,
        "retention": 90,
        "opt_out": 95,
        "sharing": 85,
        "encryption": 95,
        "tier": 10,  # unsupported claim
    }
    quotes = {
        "training": "We do not use your prompts or outputs to train our models.",
        "retention": "We retain conversation data for 30 days, after which it is permanently deleted",
        "opt_out": "You can delete individual conversations or your entire account from Settings > Privacy",
        "sharing": "We do not sell personal data or share it with advertisers.",
        "encryption": "All data is encrypted in transit using TLS 1.3 and at rest using AES-256.",
        "tier": "Free tier users receive no contractual protections whatsoever.",
    }
    report = run_evidence_gate(claimed, quotes, POLICY)
    assert report.accepted
    assert report.verified_count == 5
    assert report.unsupported_count == 1
    assert report.final_scores["tier"] == NEUTRAL_SCORE
    # The fabricated 10 must not have dragged the composite down.
    assert report.composite > 80
    assert report.evidence_payload()["tier"]["status"] == "unsupported"


def test_empty_analysis_is_rejected_not_published_as_a_neutral_50():
    # Found against a live 56,000-character policy: handed a very long document
    # the model sometimes returns every criterion neutral with every quote
    # blank. Nothing is unsupported, so the old rules accepted it — and a
    # composite of exactly 50 then looked like a considered middling score
    # rather than the blank page it actually was.
    report = run_evidence_gate(
        {c: NEUTRAL_SCORE for c in CRITERIA},
        {c: "" for c in CRITERIA},
        POLICY,
    )
    assert report.composite == 50
    assert report.unsupported_count == 0  # nothing was fabricated...
    assert report.verified_count == 0     # ...but nothing was established either
    assert not report.accepted
    assert "empty, not neutral" in report.reason
    assert not decide(report).publish


def test_a_single_verified_criterion_is_enough_to_be_an_assessment():
    # The bar is "we learned something", not "we learned everything". One solid
    # finding plus five honest silences is a publishable, if low-confidence,
    # assessment.
    claimed = {c: NEUTRAL_SCORE for c in CRITERIA}
    claimed["training"] = 100
    quotes = {c: "" for c in CRITERIA}
    quotes["training"] = "We do not use your prompts or outputs to train our models."
    report = run_evidence_gate(claimed, quotes, POLICY)
    assert report.accepted
    assert report.verified_count == 1
    assert confidence_label(report) == "low"


def test_composite_matches_published_weighting():
    assert composite_score({c: 100 for c in CRITERIA}) == 100
    assert composite_score({c: 0 for c in CRITERIA}) == 0
    assert composite_score({c: NEUTRAL_SCORE for c in CRITERIA}) == NEUTRAL_SCORE
    # training carries 0.25, so a perfect training score on an otherwise neutral
    # policy should lift the composite by 0.25 * 50 = 12.5 points.
    lifted = composite_score({**{c: NEUTRAL_SCORE for c in CRITERIA}, "training": 100})
    assert lifted == 63  # 50 + 12.5, rounded


# ============================================================
# Gates 2 and 3 — consistency and drift
# ============================================================

def _good_report(offset: int = 0):
    """An accepted evidence report with all six criteria verified."""
    claimed = {
        "training": 100 - offset, "retention": 90 - offset, "opt_out": 95 - offset,
        "sharing": 85 - offset, "encryption": 95 - offset, "tier": 80 - offset,
    }
    quotes = {
        "training": "We do not use your prompts or outputs to train our models.",
        "retention": "We retain conversation data for 30 days, after which it is permanently deleted",
        "opt_out": "You can delete individual conversations or your entire account from Settings > Privacy",
        "sharing": "We do not sell personal data or share it with advertisers.",
        "encryption": "All data is encrypted in transit using TLS 1.3 and at rest using AES-256.",
        "tier": "Content from Business and Enterprise workspaces is excluded from training by default.",
    }
    return run_evidence_gate(claimed, quotes, POLICY)


def test_two_agreeing_passes_publish():
    d = decide(_good_report(), _good_report(2), previous_score=88)
    assert d.publish
    assert d.metadata["agreement_delta"] <= SELF_CONSISTENCY_TOLERANCE
    assert d.metadata["gate_failed"] is None


def test_two_disagreeing_passes_do_not_publish():
    d = decide(_good_report(0), _good_report(40))
    assert not d.publish
    assert d.metadata["gate_failed"] == "consistency"
    assert "not reproducible" in d.reason


def test_failed_evidence_gate_never_publishes():
    bad = run_evidence_gate(
        {c: 5 for c in CRITERIA},
        {c: "Totally invented sentence about selling data to advertisers." for c in CRITERIA},
        POLICY,
    )
    d = decide(bad, _good_report())
    assert not d.publish
    assert d.metadata["gate_failed"] == "evidence"


def test_large_drift_needs_a_verified_majority():
    # Only two criteria verified, and the score swings far from what is published.
    claimed = {c: NEUTRAL_SCORE for c in CRITERIA}
    claimed["training"] = 100
    claimed["encryption"] = 100
    quotes = {c: "" for c in CRITERIA}
    quotes["training"] = "We do not use your prompts or outputs to train our models."
    quotes["encryption"] = "All data is encrypted in transit using TLS 1.3 and at rest using AES-256."
    report = run_evidence_gate(claimed, quotes, POLICY)
    assert report.accepted
    assert report.verified_count == 2

    d = decide(report, previous_score=report.composite - LARGE_DRIFT_POINTS - 5)
    assert not d.publish
    assert d.metadata["gate_failed"] == "drift"


def test_large_drift_publishes_when_well_evidenced():
    good = _good_report()
    d = decide(good, previous_score=good.composite - LARGE_DRIFT_POINTS - 5)
    assert d.publish
    assert d.metadata["drift"] >= LARGE_DRIFT_POINTS


def test_first_ever_scan_has_no_drift_gate():
    d = decide(_good_report(), previous_score=None)
    assert d.publish
    assert "drift" not in d.metadata


def test_confidence_reflects_evidence_not_model_opinion():
    assert confidence_label(_good_report()) == "high"
    thin = run_evidence_gate({c: NEUTRAL_SCORE for c in CRITERIA}, {c: "" for c in CRITERIA}, POLICY)
    assert confidence_label(thin) == "low"


# ============================================================
# Several documents — stricter than one long text, never looser
# ============================================================

# A short product page that only covers training, and the DPA that fills in the
# rest. The shape of GitHub Copilot Business's real sources.
PRODUCT_TERMS = """
Acme Generative AI Services Terms. Acme will not use Customer Content to train
any generative AI model, and Customer Content is excluded from model training.
"""

DPA = """
Acme Data Protection Agreement. Acme retains Customer Personal Data for no longer
than 30 days after the end of the subscription, after which it is deleted.
Acme engages only the sub-processors listed on its sub-processor page.
Customer Personal Data is encrypted in transit using TLS and at rest using AES-256.
Acme maintains SOC 2 Type II and ISO 27001 certifications for the services.
"""

DOCUMENTS = [PRODUCT_TERMS, DPA]

_MULTI_QUOTES = {
    "training": "Acme will not use Customer Content to train any generative AI model",
    "retention": "retains Customer Personal Data for no longer than 30 days after the end of the subscription",
    "sharing": "Acme engages only the sub-processors listed on its sub-processor page.",
    "encryption": "encrypted in transit using TLS and at rest using AES-256",
}
_MULTI_SCORES = {"training": 100, "retention": 95, "sharing": 85, "encryption": 95,
                 "opt_out": NEUTRAL_SCORE, "tier": NEUTRAL_SCORE}


def test_gate_thresholds_are_pinned():
    """
    Tripwire. Supporting documents exist to give the gates more evidence, not to
    ask less of it. If any of these move, that is a decision to weaken or tighten
    publication, and it belongs in its own reviewed change.
    """
    import verification as v  # noqa: PLC0415

    assert (
        v.NEUTRAL_SCORE, v.MIN_QUOTE_CHARS, v.MAX_QUOTE_CHARS, v.SHINGLE_SIZE,
        v.SHINGLE_THRESHOLD, v.MAX_UNVERIFIED_CRITERIA, v.MIN_VERIFIED_CRITERIA,
        v.SELF_CONSISTENCY_TOLERANCE, v.LARGE_DRIFT_POINTS, v.MIN_VERIFIED_FOR_LARGE_DRIFT,
    ) == (50, 25, 600, 5, 0.8, 3, 1, 10, 25, 4)
    assert v.SUBSCORE_WEIGHTS == {
        "training": 0.25, "retention": 0.20, "opt_out": 0.15,
        "sharing": 0.15, "encryption": 0.15, "tier": 0.10,
    }


def test_a_string_source_and_a_one_document_list_agree():
    """Every existing caller passes a string. It must mean exactly one document."""
    scores = {"training": 95, "retention": 90, "encryption": 92}
    quotes = {
        "training": "We do not use your prompts or outputs to train our models.",
        "retention": "We retain conversation data for 30 days",
        "encryption": "I invented this sentence about quantum encryption entirely.",
    }
    as_string = run_evidence_gate(scores, quotes, POLICY)
    as_list = run_evidence_gate(scores, quotes, [POLICY])
    assert as_string.verdicts == as_list.verdicts
    assert as_string.final_scores == as_list.final_scores


def test_a_quote_from_a_supporting_document_verifies_and_says_where_from():
    report = run_evidence_gate(_MULTI_SCORES, _MULTI_QUOTES, DOCUMENTS)
    by_name = {v.criterion: v for v in report.verdicts}
    assert by_name["training"].status == "verified" and by_name["training"].source_index == 0
    assert by_name["retention"].status == "verified" and by_name["retention"].source_index == 1
    assert by_name["encryption"].source_index == 1
    assert report.verified_count == 4


def test_a_quote_stitched_across_two_documents_does_not_verify():
    """
    The end of the product page joined to the start of the DPA. Checked against
    the two documents glued together it would pass; checked against each on its
    own, as the gate does, it is in neither.
    """
    stitched = (
        "and Customer Content is excluded from model training. "
        "Acme Data Protection Agreement. Acme retains Customer Personal Data"
    )
    assert quote_support(stitched, PRODUCT_TERMS + DPA) >= 0.8
    verdict = verify_criterion("retention", 90, stitched, DOCUMENTS)
    assert verdict.status == "unsupported"
    assert verdict.final_score == NEUTRAL_SCORE


def test_our_own_document_headers_are_not_evidence():
    """The model sees header lines between documents. They are ours, not the vendor's."""
    import documents as docs  # noqa: PLC0415

    header = docs.document_header(2, 2, docs.SUPPORTING, "Acme Data Protection Agreement")
    verdict = verify_criterion("tier", 90, header, DOCUMENTS)
    assert verdict.status == "unsupported"


def test_drift_gate_is_unchanged_for_multi_document_targets():
    """
    The case that motivated supporting documents: a correct reading 30+ points
    from a wrong published score. Three evidenced criteria still cannot move it.
    Four can, wherever in the target's documents the evidence comes from.
    """
    three = {k: v for k, v in _MULTI_QUOTES.items() if k != "encryption"}
    thin = run_evidence_gate({**_MULTI_SCORES, "encryption": NEUTRAL_SCORE}, three, DOCUMENTS)
    assert thin.verified_count == 3
    refused = decide(thin, previous_score=thin.composite - 30)
    assert not refused.publish and refused.metadata["gate_failed"] == "drift"

    full = run_evidence_gate(_MULTI_SCORES, _MULTI_QUOTES, DOCUMENTS)
    assert full.verified_count == 4
    assert decide(full, previous_score=full.composite - 30).publish


# ============================================================
# Response schema — guards the fix for truncated generations
# ============================================================

def test_response_schema_requires_every_criterion_and_its_quote():
    """
    Regression guard. Stripping `required` from the schema let Gemini stop after
    one field roughly a third of the time, e.g. {"assessment": {"training":
    {"score": 70}}}. Pydantic filled the rest with neutral defaults, so a
    truncated generation looked like a considered "everything is average"
    reading. Requiring the fields fixed it outright (8/8 vs 1-in-3 failures).
    """
    import importlib.util
    spec = importlib.util.find_spec("main")
    if spec is None:  # pragma: no cover - main needs the scraper deps installed
        return
    try:
        import main  # noqa: PLC0415
    except Exception:  # pragma: no cover - optional deps missing in bare CI
        return

    schema = main._response_schema()

    assert "assessment" in schema["required"], "the model must be made to return scores"
    for field in main._REQUIRED_PROSE:
        assert field in schema["required"], f"{field} must be required"

    defs = schema["$defs"]
    assert set(defs["Assessment"]["required"]) == set(CRITERIA),         "every criterion must be required, or the model can stop early"
    assert "quote" in defs["CriterionAssessment"]["required"],         "a score without a quote is the unsupported claim the gate exists to reject"

    # The four fields we compute ourselves must never be asked of the model.
    for field in main._MODEL_OWNED_FIELDS:
        assert field not in schema["properties"], f"{field} is ours to compute, not the model's"
        assert field not in schema["required"]


# ============================================================
# Analysis prompt — guards the accuracy fixes found by the evals
# ============================================================

def test_prompt_never_asks_for_a_low_score_on_silence():
    """
    Regression guard. The encryption rubric used to say "~20 = nothing stated"
    while the evidence rules say a silent policy scores exactly 50. Asked for
    both, the model picked an unrelated real sentence as its "quote" so a 20
    could pass the evidence gate, which is a real quote supporting a claim it
    does not make. Silence must only ever mean 50.
    """
    main = _main_module()
    if main is None:
        return
    prompt = main.build_analysis_prompt("Example AI", "Example Inc", "policy text")
    assert "nothing stated" not in prompt.lower()
    assert "score 50" in prompt or "EXACTLY 50" in prompt


def test_prompt_keeps_opt_out_about_training():
    """
    Regression guard. The 1 Oct 2026 evals showed can_you_opt_out answering
    "Yes" for vendors that never train, because the policy let people
    unsubscribe from marketing email or reject cookies. The field is about AI
    training, and the prompt has to say so, and give "Not applicable" as the
    answer for vendors with nothing to opt out of.
    """
    main = _main_module()
    if main is None:
        return
    prompt = main.build_analysis_prompt("Example AI Business", "Example Inc", "policy text")
    assert "Not applicable." in prompt
    assert "marketing emails" in prompt and "NOT a" in prompt
    # A policy that never mentions an opt-out is not evidence there isn't one.
    assert "silence is not evidence" in prompt
    # The tier being rated must be named in the scoping rule.
    assert 'rating "Example AI Business" specifically' in prompt


def test_prompt_version_is_recorded_for_reanalysis():
    """
    The hash gate skips unchanged policies. Without a prompt version in the
    verification record, a prompt fix would never reach any vendor whose policy
    text happens not to change.
    """
    main = _main_module()
    if main is None:
        return
    assert isinstance(main.PROMPT_VERSION, int) and main.PROMPT_VERSION >= 2


# ============================================================
# Content extraction — guards against sending Gemini the navigation
# ============================================================

def _main_module():
    """Import main, or None when the scraper deps are not installed."""
    try:
        import main  # noqa: PLC0415
        return main
    except Exception:  # pragma: no cover - optional deps missing
        return None


def test_thin_main_wrapper_falls_back_to_body():
    """
    Regression guard for the Jasper bug. Its privacy page carries ~60,000
    characters of text while <main> holds ~1,400 characters of navigation.
    Blindly preferring <main> meant we sent Gemini the menu and then recorded
    the vendor as unscrapeable.
    """
    main = _main_module()
    if main is None:
        return
    from bs4 import BeautifulSoup  # noqa: PLC0415

    policy_body = "We collect personal information and retain it for 30 days. " * 200
    html = f"""
      <html><body>
        <main><ul><li>Platform</li><li>Pricing</li><li>Agents</li></ul></main>
        <div class="page_wrap"><h1>Privacy Policy</h1><p>{policy_body}</p></div>
      </body></html>
    """
    root = main._pick_content_root(BeautifulSoup(html, "lxml"))
    text = root.get_text(" ", strip=True)
    assert "personal information" in text, "the actual policy must survive extraction"
    assert len(text) > 5000, f"expected the policy body, got {len(text)} chars"


def test_substantial_main_wrapper_is_still_preferred():
    """The fallback must not throw away a legitimate <main>, or every page
    regains the nav noise that preferring <main> was there to remove."""
    main = _main_module()
    if main is None:
        return
    from bs4 import BeautifulSoup  # noqa: PLC0415

    policy_body = "We do not train on your data. " * 300
    html = f"""
      <html><body>
        <div class="sidebar">Tiny sidebar</div>
        <main><h1>Privacy Policy</h1><p>{policy_body}</p></main>
      </body></html>
    """
    root = main._pick_content_root(BeautifulSoup(html, "lxml"))
    assert root.name == "main", "a <main> holding most of the text should win"


# ============================================================
# Collapsed-policy expander
# ============================================================

class _FakeLocator:
    def __init__(self, page, selector, present=True, grows_to=None):
        self.page, self.selector, self.present, self.grows_to = page, selector, present, grows_to

    @property
    def first(self):
        return self

    def count(self):
        return 1 if self.present else 0

    def is_visible(self, timeout=None):
        return self.present

    def click(self, timeout=None):
        self.page.clicked.append(self.selector)
        if self.grows_to is not None:
            self.page.text_len = self.grows_to


class _FakePage:
    """Minimal stand-in for a Playwright page, so the click logic is testable
    without launching a browser."""

    def __init__(self, text_len=2000, reveals=None):
        self.text_len, self.reveals, self.clicked = text_len, reveals or {}, []

    def locator(self, selector):
        return _FakeLocator(self, selector, present=selector in self.reveals,
                            grows_to=self.reveals.get(selector))

    def evaluate(self, _script):
        return self.text_len

    def wait_for_timeout(self, _ms):
        pass


def test_expander_accepts_a_click_that_reveals_the_policy():
    main = _main_module()
    if main is None:
        return
    target = main._EXPAND_POLICY_SELECTORS[0]
    page = _FakePage(text_len=2124, reveals={target: 28216})  # the real Dia numbers
    main._expand_collapsed_policy(page)
    assert page.clicked == [target]
    assert page.text_len == 28216


def test_expander_keeps_looking_when_a_click_changes_nothing():
    """A button labelled 'View Policy' that does not grow the page is a miss,
    not a success. Stopping there would leave the real policy collapsed."""
    main = _main_module()
    if main is None:
        return
    dud, real = main._EXPAND_POLICY_SELECTORS[0], main._EXPAND_POLICY_SELECTORS[1]
    page = _FakePage(text_len=2000, reveals={dud: 2010, real: 40000})
    main._expand_collapsed_policy(page)
    assert page.clicked == [dud, real], "should have moved past the dud selector"
    assert page.text_len == 40000


def test_expander_is_a_no_op_when_nothing_matches():
    main = _main_module()
    if main is None:
        return
    page = _FakePage(text_len=50000, reveals={})
    main._expand_collapsed_policy(page)
    assert page.clicked == []
    assert page.text_len == 50000


# ============================================================
# Plain runner so this works without pytest installed
# ============================================================

if __name__ == "__main__":
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"  PASS  {name}")
        except AssertionError as exc:
            failed += 1
            print(f"  FAIL  {name}: {exc or 'assertion failed'}")
        except Exception as exc:  # noqa: BLE001
            failed += 1
            print(f"  ERROR {name}: {type(exc).__name__}: {exc}")
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    sys.exit(1 if failed else 0)
