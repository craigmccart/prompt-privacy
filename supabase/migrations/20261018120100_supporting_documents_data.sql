-- Give three targets the supporting document their product page lacks.
--
-- Each of these is scored from a short product-specific page that settles the
-- training verdict but says nothing about retention, sharing or security, so
-- those criteria sit at a neutral 50 and the composite caps near 62. GitHub
-- Copilot Business is the sharpest case: on its correct contract page it scored
-- 63 with 3 evidenced criteria, and the drift gate (rightly) needs 4 to move it
-- from its wrong published 33.
--
-- Mirrors evals/proposed_supporting_documents.yaml, which is how this was
-- measured (see evals/findings-2026-10.md). Every URL was fetched with the
-- scanner's own httpx scraper on 2026-10-18 and contains its content guard.
--
-- DATA ONLY. Depends on:
--   20261016120000_product_specific_scrape_targets.sql  (Copilot Business and
--     Adobe Firefly primary URLs)
--   20261018120000_scrape_target_supporting_documents.sql  (the column)
-- Apply via the Supabase MCP (execute_sql) once both are in.
--
-- Each changed target gets a new content hash, so the next scan re-reads it and
-- every gate applies, the drift gate included. Rollback for any one target:
--   UPDATE public.scrape_targets SET supporting_documents = '[]'::jsonb WHERE model_name = '...';

UPDATE public.scrape_targets
SET supporting_documents = '[
      {"url": "https://github.com/customer-terms/github-data-protection-agreement",
       "label": "GitHub Data Protection Agreement",
       "scrape_method": "httpx",
       "content_must_contain": "Data Protection Agreement"}
    ]'::jsonb
WHERE model_name = 'GitHub Copilot Business';

-- Was anthropic.com/enterprise, a marketing page. The Commercial Terms carry the
-- training commitment; the DPA carries retention, security and sub-processors.
UPDATE public.scrape_targets
SET privacy_url = 'https://www.anthropic.com/legal/commercial-terms',
    scrape_method = 'httpx',
    content_must_contain = 'Commercial Terms',
    supporting_documents = '[
      {"url": "https://www.anthropic.com/legal/data-processing-addendum",
       "label": "Anthropic Data Processing Addendum",
       "scrape_method": "httpx",
       "content_must_contain": "Data Processing Addendum"}
    ]'::jsonb
WHERE model_name = 'Claude Enterprise';

-- Adobe publishes no open Firefly DPA and its help pages return 403, so the
-- company privacy policy is the supporting document. The Firefly commitments
-- page stays primary and decides training.
UPDATE public.scrape_targets
SET supporting_documents = '[
      {"url": "https://www.adobe.com/privacy/policy.html",
       "label": "Adobe Privacy Policy",
       "scrape_method": "httpx",
       "content_must_contain": "Adobe"}
    ]'::jsonb
WHERE model_name = 'Adobe Firefly';
