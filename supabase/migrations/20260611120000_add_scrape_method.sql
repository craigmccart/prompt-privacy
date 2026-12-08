-- Adds scrape_method to scrape_targets so the scanner can route
-- JS-heavy pages through Playwright instead of plain httpx.
--
-- Allowed values: 'httpx' (default) | 'playwright'
-- 'playwright' should be set for vendors whose policy pages are
-- React SPAs, client-side routed, or behind Cloudflare anti-bot.

ALTER TABLE public.scrape_targets
    ADD COLUMN IF NOT EXISTS scrape_method text NOT NULL DEFAULT 'httpx'
    CONSTRAINT scrape_targets_scrape_method_check CHECK (scrape_method IN ('httpx', 'playwright'));

COMMENT ON COLUMN public.scrape_targets.scrape_method IS
    'Scraping strategy: httpx (default, static pages) or playwright (JS-rendered pages).';

-- Flag known JS-heavy / Cloudflare-protected vendors.
-- These names must match the model_name column exactly; adjust if needed.
UPDATE public.scrape_targets
SET scrape_method = 'playwright'
WHERE model_name IN (
    'Harvey AI',
    'Synthesia',
    'Atlassian Intelligence'
);
