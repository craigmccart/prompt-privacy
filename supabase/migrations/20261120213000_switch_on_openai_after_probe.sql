-- Switch the four OpenAI entries on, move PLAUD to a page its robots.txt
-- allows, and set Perplexity back to 'blocked'.
--
-- WHAT WAS TESTED
-- The scanner probe (.github/workflows/scanner-probe.yml) was run twice on
-- 2026-11-20 from GitHub's network, which is where the weekly scan runs
-- (Actions runs 44820199845 and 44820510798). The probe uses the scanner's own
-- robots.txt check, fetch and text extraction. Both runs gave the same answers:
--
--   openai.com/policies/privacy-policy        readable, 29,328 characters, httpx
--   openai.com/enterprise-privacy             readable, 13,584 characters, httpx
--   plaud.ai/pages/ai-data-usage-transparency-policy
--                                             readable,  7,092 characters, httpx
--   consensus.app/home/privacy-policy/        readable, 21,973 characters, httpx
--   x.ai/legal/privacy-policy                 refused, HTTP 403 to httpx and curl
--   janitorai.com/policy                      refused, HTTP 403 to httpx and curl
--   leonardo.ai/privacy-policy                refused, HTTP 403 to httpx and curl
--   perplexity.ai/hub/legal/privacy-notice    refused, HTTP 403 to httpx and curl
--
-- (PLAUD and Consensus were in the first run only. The other six were in both.)
--
-- THIS CORRECTS 20261120190000
-- That file was written from tests on a home connection, where xAI, JanitorAI,
-- Leonardo.AI and Perplexity all answered. From GitHub's network they refuse
-- both of the scanner's clients, so the curl retry does not help them and the
-- scanner does not read them. Grok, JanitorAI and Leonardo.AI stay 'blocked'
-- and are not touched here. OpenAI answered the scanner's ordinary httpx
-- request from GitHub's network. No curl retry was needed for any page.
--
-- OPENAI
-- ChatGPT (Free), ChatGPT (Plus/Pro) and DALL-E 3 read the privacy policy.
-- ChatGPT Enterprise reads the enterprise privacy page. The URLs do not change.
-- One caveat: the same privacy policy URL served 34,585 characters to a UK
-- connection and 29,328 to GitHub's runners, and the UK copy says a different
-- version applies outside the EEA, UK and Switzerland. So the scan most likely
-- reads the version shown to visitors outside those places. Not confirmed: the
-- probe reports lengths, not text.
--
-- PLAUD
-- PLAUD's robots.txt disallows /policies/ for every crawler, and its privacy
-- policy lives there, so the scanner no longer reads that page. Its "AI Data
-- Usage Transparency Policy" under /pages/ is allowed. It is a narrower
-- document than the privacy policy. Every gate applies when it is scored. If
-- too little of it supports a score, nothing is published: the current score
-- (82, read on 2026-11-20 before the robots.txt check existed) stands and the
-- entry shows as unverified.
--
-- PERPLEXITY
-- Perplexity and Perplexity Comet go back to 'blocked', which 20261120190000
-- said to do if they failed from GitHub's network. They keep the corrected URL
-- and guards for the next re-test. Their Source links are corrected too: the
-- old privacy-policy address redirects to the privacy notice, and the old
-- Comet notice returns 404.
--
-- GUARDS
-- Each guard is a heading from the document itself, never a commitment, and
-- each was found in the text the scanner extracted:
--   "Personal Data we collect"                    section 1 of the privacy policy
--   "Enterprise privacy at OpenAI"                that page's title
--   "Our Commitment Regarding Your Data and AI"   a section heading on PLAUD's page
--
-- DATA ONLY. Not run by CI. Applied by hand to the live project through the
-- Supabase MCP on 2026-11-20. Every entry keeps its published score until a
-- scan reads it, and every gate applies then, the drift gate included.
--
-- Rollback:
--   UPDATE public.scrape_targets SET scrape_method = 'blocked'
--   WHERE model_name IN ('ChatGPT (Free)', 'ChatGPT (Plus/Pro)', 'DALL-E 3', 'ChatGPT Enterprise');
--   UPDATE public.scrape_targets
--   SET privacy_url = 'https://www.plaud.ai/policies/privacy-policy', content_must_contain = 'PLAUD'
--   WHERE model_name = 'PLAUD';
--   (That puts PLAUD back on a page robots.txt disallows, so it would show as blocked.)

UPDATE public.scrape_targets
SET scrape_method = 'httpx',
    content_must_contain = 'Personal Data we collect'
WHERE model_name IN ('ChatGPT (Free)', 'ChatGPT (Plus/Pro)', 'DALL-E 3')
  AND scrape_method = 'blocked'
  AND privacy_url = 'https://openai.com/policies/privacy-policy';

UPDATE public.scrape_targets
SET scrape_method = 'httpx',
    content_must_contain = 'Enterprise privacy at OpenAI'
WHERE model_name = 'ChatGPT Enterprise'
  AND scrape_method = 'blocked'
  AND privacy_url = 'https://openai.com/enterprise-privacy';

UPDATE public.scrape_targets
SET privacy_url = 'https://www.plaud.ai/pages/ai-data-usage-transparency-policy',
    content_must_contain = 'Our Commitment Regarding Your Data and AI'
WHERE model_name = 'PLAUD'
  AND privacy_url = 'https://www.plaud.ai/policies/privacy-policy';

UPDATE public.scrape_targets
SET scrape_method = 'blocked'
WHERE model_name IN ('Perplexity', 'Perplexity Comet')
  AND scrape_method = 'httpx';

UPDATE public.models
SET source_url = 'https://www.perplexity.ai/hub/legal/privacy-notice'
WHERE name IN ('Perplexity', 'Perplexity Comet')
  AND source_url IN (
      'https://www.perplexity.ai/hub/legal/privacy-policy',
      'https://www.perplexity.ai/hub/legal/perplexity-comet-privacy-notice'
  );
