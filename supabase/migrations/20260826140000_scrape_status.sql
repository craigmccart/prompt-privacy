-- ============================================================
-- Surface WHY an entry is stale
-- Created: 2026-08-26
--
-- 14 of 86 vendors sit behind bot protection with no openly published
-- alternative, so we deliberately do not scrape them (scrape_targets.
-- scrape_method = 'blocked'). Among them are the three ChatGPT entries, Grok
-- and Perplexity, which are some of the most-read pages on the site.
--
-- Until now that fact lived only in scrape_targets, which the frontend cannot
-- read. So those pages showed a "last verified" date months in the past on a
-- site that promises a weekly rescan, and a visitor had no way to tell
-- "deliberately not scraped, curated by hand" apart from "nobody is looking
-- after this". Those are very different things and the honest one is worth
-- saying out loud.
--
-- scrape_status values:
--   ok          — scraped and re-scored on the last run.
--   unchanged   — scraped; policy identical to last time, score preserved.
--   blocked     — vendor blocks automated access and publishes no open
--                 alternative. Not scraped, by choice. Curated by hand.
--   unverified  — scraped and analysed, but a verification gate refused the
--                 result, so the previous score still stands.
--   failing     — scrape attempted and failed (dead URL, WAF, empty render).
-- ============================================================

ALTER TABLE public.models
    ADD COLUMN IF NOT EXISTS scrape_status text,
    ADD COLUMN IF NOT EXISTS scrape_status_note text,
    ADD COLUMN IF NOT EXISTS scrape_status_at timestamptz;

ALTER TABLE public.models
    DROP CONSTRAINT IF EXISTS models_scrape_status_check;

ALTER TABLE public.models
    ADD CONSTRAINT models_scrape_status_check
    CHECK (scrape_status IS NULL OR scrape_status IN
        ('ok', 'unchanged', 'blocked', 'unverified', 'failing'));

COMMENT ON COLUMN public.models.scrape_status IS
    'Outcome of the most recent scan attempt: ok | unchanged | blocked | unverified | failing. Lets the UI explain a stale last_verified date instead of leaving it looking neglected.';

COMMENT ON COLUMN public.models.scrape_status_note IS
    'Human-readable reason for the status, shown on the model page (e.g. which verification gate refused, or that the vendor blocks automated access).';

-- Backfill the known-blocked vendors so the UI is honest immediately, rather
-- than only after the next Sunday scan.
UPDATE public.models m
SET scrape_status = 'blocked',
    scrape_status_note = 'This vendor blocks automated access to its privacy policy and publishes no open alternative. We will not disguise our scanner to get around that, so this entry is maintained by hand and re-checked manually rather than weekly.',
    scrape_status_at = now()
FROM public.scrape_targets t
WHERE t.model_name = m.name
  AND t.scrape_method = 'blocked';

CREATE INDEX IF NOT EXISTS idx_models_scrape_status
    ON public.models (scrape_status);
