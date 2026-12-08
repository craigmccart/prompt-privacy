-- ============================================================
-- Score evidence + verification audit trail
-- Created: 2026-08-26
--
-- The scanner now refuses to publish a sub-score unless the model supplied a
-- quote that is actually present in the scraped policy text. These two columns
-- store the result of that check so the number on the site can be audited
-- rather than taken on trust:
--
--   sub_score_evidence — per criterion:
--       { "training": { "score": 100,
--                       "claimed_score": 100,
--                       "quote": "We do not use your prompts to train...",
--                       "status": "verified" | "neutral" | "unsupported",
--                       "support": 1.0 },
--         ... }
--     status "unsupported" means the model claimed a score it could not back
--     up; the score shown was reset to neutral (50) and claimed_score records
--     what it originally said, so a pattern of bad claims is visible.
--
--   verification — which gates ran and what they saw:
--       { "verified_criteria": 5, "neutral_criteria": 1,
--         "unsupported_criteria": 0, "composite": 88,
--         "second_pass_composite": 86, "agreement_delta": 2,
--         "previous_score": 85, "drift": 3, "gate_failed": null,
--         "confidence": "high", "method": "evidence-gated",
--         "model": "gemini-3.7-flash", "gates_version": 1,
--         "checked_at": "2026-08-26T00:00:00+00:00" }
--
-- Both are nullable. Rows written before this migration keep their score and
-- simply have no evidence attached; the UI treats a missing record as
-- "unverified (scored before evidence checking)" rather than hiding it.
-- ============================================================

ALTER TABLE public.models
    ADD COLUMN IF NOT EXISTS sub_score_evidence jsonb,
    ADD COLUMN IF NOT EXISTS verification jsonb;

ALTER TABLE public.policy_versions
    ADD COLUMN IF NOT EXISTS sub_score_evidence jsonb,
    ADD COLUMN IF NOT EXISTS verification jsonb;

COMMENT ON COLUMN public.models.sub_score_evidence IS
    'Per-criterion evidence behind each sub-score: the verbatim policy quote, whether it was found in the source text (status), and the match strength (support). Unsupported claims are reset to 50 and recorded here.';

COMMENT ON COLUMN public.models.verification IS
    'Audit record of the verification gates: counts of verified/neutral/unsupported criteria, the second-pass composite and its agreement delta, drift against the previous score, and which gate (if any) refused publication.';

COMMENT ON COLUMN public.policy_versions.sub_score_evidence IS
    'Snapshot of sub_score_evidence at the time of this scan.';

COMMENT ON COLUMN public.policy_versions.verification IS
    'Snapshot of the verification audit record at the time of this scan.';

-- Lets the directory filter to "evidence-backed scores only" without a table scan.
CREATE INDEX IF NOT EXISTS idx_models_verification_confidence
    ON public.models ((verification ->> 'confidence'));
