-- Optional per-target content guard.
--
-- Some JS SPAs intermittently redirect to a DIFFERENT vendor's page (e.g.
-- qwen.ai/privacypolicy can bleed into emergentagent.com), which would store the
-- wrong company's policy. If content_must_contain is set, the scanner only
-- accepts a scrape whose extracted text contains that string (case-insensitive);
-- otherwise it skips the target rather than store a contaminated capture.

ALTER TABLE public.scrape_targets
    ADD COLUMN IF NOT EXISTS content_must_contain text;

COMMENT ON COLUMN public.scrape_targets.content_must_contain IS
    'Optional guard: only accept a scrape whose extracted text contains this string (case-insensitive). Prevents storing a wrong/cross-contaminated page.';
