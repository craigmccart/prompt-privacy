-- Per-criterion sub-scores behind the composite privacy_score.
-- Stored as JSONB: { training, retention, opt_out, sharing, encryption, tier }
-- (each 0-100). The composite privacy_score is a published weighted average of
-- these, so the headline number is auditable rather than an unexplained integer.

ALTER TABLE public.models
    ADD COLUMN IF NOT EXISTS sub_scores jsonb;

ALTER TABLE public.policy_versions
    ADD COLUMN IF NOT EXISTS sub_scores jsonb;

COMMENT ON COLUMN public.models.sub_scores IS
    'Per-criterion 0-100 breakdown {training,retention,opt_out,sharing,encryption,tier} that privacy_score is computed from.';
