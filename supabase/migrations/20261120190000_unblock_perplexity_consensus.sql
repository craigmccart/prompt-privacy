-- Switch three vendors from 'blocked' back to 'httpx', and correct one source link.
--
-- All 14 'blocked' targets were re-tested on 2026-11-20 with the scanner's own
-- httpx scraper and honest user agent, which 20260630120000 says to do when a
-- vendor's protection may have relaxed. Two now answer in full:
--   Perplexity   32,665 characters. The URL moved from /hub/legal/privacy-policy
--                to /hub/legal/privacy-notice (the old one redirects there).
--   Consensus    21,973 characters, at the same URL as before.
-- Perplexity's separate Comet notice now returns 404. Its main Privacy Notice
-- says it covers "the Comet browser" (13 mentions), so Perplexity Comet reads
-- that document. Its guard is that phrase, so the entry is skipped, not
-- mis-scored, if Comet is ever dropped from the notice.
--
-- Each was run through the scanner's own steps up to the model call
-- (validation, length, content guard) and reached the scoring step. That was
-- from a home connection. The weekly scan runs from GitHub's network, which
-- some sites treat differently, so the first scan is the real test. If one
-- comes back 'failing', set it back to 'blocked'.
--
-- SciSpace stays blocked: it returns 403 to every client tried. Its Source link
-- pointed at typeset.com/privacy, which now redirects to an unrelated company,
-- so it is corrected to scispace.com/privacy.
--
-- The remaining blocked vendors are a different case and are not changed here.
-- OpenAI, xAI, JanitorAI and Leonardo.AI answer a plain curl request that
-- carries the scanner's own user agent, and their robots.txt allows the pages.
-- What they refuse is the Python HTTP library the scanner uses. See the PR.
--
-- DATA ONLY. Applied to the live project on 2026-11-20 via the Supabase MCP.
-- Each entry keeps its published score until a scan reads it, and every gate
-- applies then, the drift gate included.
--
-- Rollback:
--   UPDATE public.scrape_targets SET scrape_method = 'blocked'
--   WHERE model_name IN ('Perplexity', 'Perplexity Comet', 'Consensus');

UPDATE public.scrape_targets
SET privacy_url = 'https://www.perplexity.ai/hub/legal/privacy-notice',
    scrape_method = 'httpx',
    content_must_contain = 'Perplexity Privacy Notice'
WHERE model_name = 'Perplexity' AND scrape_method = 'blocked';

UPDATE public.scrape_targets
SET privacy_url = 'https://www.perplexity.ai/hub/legal/privacy-notice',
    scrape_method = 'httpx',
    content_must_contain = 'Comet browser'
WHERE model_name = 'Perplexity Comet' AND scrape_method = 'blocked';

UPDATE public.scrape_targets
SET scrape_method = 'httpx',
    content_must_contain = 'Consensus NLP'
WHERE model_name = 'Consensus' AND scrape_method = 'blocked';

UPDATE public.models
SET source_url = 'https://scispace.com/privacy'
WHERE name = 'SciSpace' AND source_url = 'https://typeset.com/privacy';

-- ChatGPT Atlas is removed. OpenAI's help centre now carries an article titled
-- "ChatGPT Atlas retirement" (read on 2026-11-20), and there is no Atlas privacy
-- notice to read. The entry never had a score or a stored policy version, so
-- nothing is lost. policy_versions rows would go with the model (ON DELETE
-- CASCADE); there were none. To restore it, re-insert the model and target.
DELETE FROM public.scrape_targets WHERE model_name = 'ChatGPT Atlas';
DELETE FROM public.models WHERE name = 'ChatGPT Atlas';
