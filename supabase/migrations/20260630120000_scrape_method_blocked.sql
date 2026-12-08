-- Adds 'blocked' to the allowed scrape_method values.
--
-- A 'blocked' target is one we have confirmed cannot be scraped for free without
-- either (a) impersonating a browser (against our honest-UA stance) or (b) a
-- paid residential/managed fetch. The scanner skips these explicitly instead of
-- attempting and failing every week, and the staleness audit excludes them so it
-- only surfaces UNEXPECTED failures. Reversible: flip back to httpx/playwright to
-- re-test if a vendor's protection later relaxes.

ALTER TABLE public.scrape_targets
    DROP CONSTRAINT IF EXISTS scrape_targets_scrape_method_check;

ALTER TABLE public.scrape_targets
    ADD CONSTRAINT scrape_targets_scrape_method_check
    CHECK (scrape_method IN ('httpx', 'playwright', 'blocked'));

COMMENT ON COLUMN public.scrape_targets.scrape_method IS
    'Scraping strategy: httpx (static), playwright (JS-rendered), or blocked (no free source — skipped).';
