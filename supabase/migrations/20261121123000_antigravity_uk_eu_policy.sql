-- Score Antigravity on the UK and EU version of Google's privacy policy.
--
-- WHY
-- Google serves two versions of https://policies.google.com/privacy, chosen by
-- where the request comes from. The weekly scan runs on GitHub's network and is
-- served the US version, which has a "U.S. state law requirements" section. A
-- UK connection is served a version with a "European requirements" section
-- instead (legal bases, the data controller, how to exercise your rights). Both
-- are cut at the scanner's 60,000 character limit, so they are the same length
-- and only a content hash tells them apart.
--
-- Craig chose to score OpenAI's entries on its UK and EEA policy
-- (20261120220000), and on 2026-11-21 chose the same for this one.
--
-- WHAT CHANGES
-- Antigravity reads https://policies.google.com/privacy?hl=en&gl=GB. It is the
-- only entry whose page is Google's general privacy policy.
--
-- TESTED, 2026-11-21, with the scanner's own fetch, extraction and content hash
--   From a UK connection, no parameters      hash b9935478a930...
--   From a UK connection, ?hl=en&gl=GB       hash b9935478a930...  (the same)
--   From a UK connection, ?hl=en&gl=US       hash d0f996723a52...
--   From GitHub's network, no parameters     hash d0f996723a52...  (what the scan had stored)
--   From GitHub's network, ?hl=en&gl=GB      hash b9935478a930...  (Actions run 44904616194)
-- So with gl=GB, GitHub's network is served exactly the text a UK connection
-- gets. ?hl=en-GB on its own does not do it: that changes the language, not
-- the region (Actions run 44903305857).
--
-- GUARD
-- "European requirements" is a section heading in the UK and EU version and is
-- absent from the US version. If Google ever ignores the parameter and serves
-- the US text, the entry is skipped, not scored on the wrong document.
--
-- THE OTHER GOOGLE ENTRIES ARE NOT CHANGED
-- Gemini (Free) and Gemini Advanced read the Gemini Apps Privacy Hub. It is one
-- page everywhere: within the 60,000 characters the scanner reads, GitHub's
-- copy has one extra sentence about opting in to personalisation with
-- Connected Apps and is otherwise identical. That page picks the region from
-- the connection and ignores the parameter, so there is no UK address to use.
--
-- DATA ONLY. Not run by CI. Applied by hand to the live project through the
-- Supabase MCP on 2026-11-21. The entry keeps its published score until a scan
-- reads the new page, and every gate applies then, the drift gate included.
-- The scan sets the entry's Source link to the page it read.
--
-- Rollback:
--   UPDATE public.scrape_targets
--   SET privacy_url = 'https://policies.google.com/privacy', content_must_contain = NULL
--   WHERE model_name = 'Antigravity';

UPDATE public.scrape_targets
SET privacy_url = 'https://policies.google.com/privacy?hl=en&gl=GB',
    content_must_contain = 'European requirements'
WHERE model_name = 'Antigravity'
  AND privacy_url = 'https://policies.google.com/privacy';
