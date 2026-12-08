-- Stores a snapshot of each scan so we can show users what's changed over time.
-- Insert-only by the service_role; public read with RLS.

CREATE TABLE IF NOT EXISTS public.policy_versions (
    id bigserial PRIMARY KEY,
    model_id integer NOT NULL REFERENCES public.models(id) ON DELETE CASCADE,
    scraped_at timestamptz NOT NULL DEFAULT now(),
    source_url text,
    content_hash text NOT NULL,                 -- sha256 of the normalised policy text
    privacy_score integer CHECK (privacy_score >= 0 AND privacy_score <= 100),
    summary text,                               -- the what_happens_to_your_data field at this scan
    training_policy text,
    data_retention text,
    raw_excerpt text,                           -- first 4000 chars of the scraped content
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_policy_versions_model_scraped
    ON public.policy_versions (model_id, scraped_at DESC);

CREATE INDEX IF NOT EXISTS idx_policy_versions_content_hash
    ON public.policy_versions (model_id, content_hash);

ALTER TABLE public.policy_versions ENABLE ROW LEVEL SECURITY;

-- Public can read version history.
CREATE POLICY "policy_versions_public_read"
    ON public.policy_versions
    FOR SELECT
    USING (true);

-- Only the service_role (used by the scanner) can insert.
CREATE POLICY "policy_versions_service_insert"
    ON public.policy_versions
    FOR INSERT
    TO service_role
    WITH CHECK (true);

COMMENT ON TABLE public.policy_versions IS
    'Per-scan snapshots of model privacy data. Insert-only via service_role. Public read.';
