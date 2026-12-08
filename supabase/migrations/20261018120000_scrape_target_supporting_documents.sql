-- Let a scrape target carry supporting documents alongside its primary URL.
--
-- A product-specific page (GitHub's Generative AI Services Terms for Copilot
-- Business, Adobe's Firefly commitments) decides the training verdict but says
-- nothing about retention, sharing or security. The evidence gate scores those
-- criteria a neutral 50, so the composite caps near 62. This column lets the
-- target also read the document that fills the gaps, usually the vendor's DPA.
-- See openspec/changes/add-multi-document-scrape-targets/.
--
-- Shape: an ordered array of up to 3 objects,
--   {"url": "https://...", "label": "...", "scrape_method": "httpx",
--    "content_must_contain": "..."}
-- privacy_url stays the primary document and takes precedence. An empty array
-- (the default) means single-document, exactly as before.
--
-- DDL only, and safe to apply at any time: the scanner already treats a
-- missing or empty column as single-document, and validates every entry with
-- the same http(s)-only Pydantic check as privacy_url before fetching it. The
-- CHECK here only guards shape and count.
--
-- RLS is unchanged. The column inherits scrape_targets' policies: public read
-- (the same kind of public metadata as privacy_url), writes blocked for anon
-- and authenticated, so only the service-role key can set it.
--
-- Apply via the Supabase MCP (apply_migration). Rollback:
--   ALTER TABLE public.scrape_targets DROP COLUMN supporting_documents;

ALTER TABLE public.scrape_targets
    ADD COLUMN IF NOT EXISTS supporting_documents jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.scrape_targets
    DROP CONSTRAINT IF EXISTS scrape_targets_supporting_documents_check;

-- CASE rather than AND: Postgres does not promise to short-circuit, and
-- jsonb_array_length raises on anything that is not an array.
ALTER TABLE public.scrape_targets
    ADD CONSTRAINT scrape_targets_supporting_documents_check CHECK (
        CASE WHEN jsonb_typeof(supporting_documents) = 'array'
             THEN jsonb_array_length(supporting_documents) <= 3
             ELSE false
        END
    );

COMMENT ON COLUMN public.scrape_targets.supporting_documents IS
    'Up to 3 extra documents scored with privacy_url, in precedence order: [{url, label, scrape_method, content_must_contain}]. privacy_url wins where it speaks. Empty = single-document.';
