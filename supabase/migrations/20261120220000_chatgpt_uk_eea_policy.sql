-- Score the ChatGPT consumer entries on OpenAI's UK and EEA privacy policy.
--
-- WHY
-- OpenAI serves two privacy policies at https://openai.com/policies/privacy-policy,
-- chosen by where the request comes from. The weekly scan runs on GitHub's
-- network and is served the "US privacy policy" (29,328 characters). A UK
-- connection is served the policy for the EEA, UK and Switzerland (34,585
-- characters), which has its own address:
--   https://openai.com/policies/eu-services-privacy-policy/
-- The scan on 2026-11-20 confirmed this: the text it stored for ChatGPT (Free)
-- opens "US privacy policy" and points EEA, UK and Swiss readers to the other
-- version. Craig chose to score these entries on the UK and EEA version.
--
-- WHAT CHANGES
-- ChatGPT (Free), ChatGPT (Plus/Pro) and DALL-E 3 read the UK and EEA address.
-- ChatGPT Enterprise is not changed: its page was the same length from a UK
-- connection and from GitHub's network (13,584 characters).
--
-- TESTED FROM GITHUB'S NETWORK (scanner probe, Actions run 44824796184)
--   eu-services-privacy-policy/   readable by httpx, 34,585 characters, guard present
--   privacy-policy                readable by httpx, 29,328 characters, guard MISSING
--
-- GUARD
-- "Legal bases for processing" is the heading of section 9 of the UK and EEA
-- policy. The US policy does not contain it. So if OpenAI ever serves the US
-- text at this address, the entry is skipped, not scored on the wrong document.
--
-- OTHER VENDORS
-- Only OpenAI is changed here. Every other entry is still scored on whatever
-- its vendor serves to GitHub's network. Whether other vendors vary their
-- policy by region has not been checked.
--
-- DATA ONLY. Not run by CI. Applied by hand to the live project through the
-- Supabase MCP on 2026-11-20. Each entry keeps its published score until a scan
-- reads the new page, and every gate applies then, the drift gate included.
-- The scan sets each entry's Source link to the page it read.
--
-- Rollback:
--   UPDATE public.scrape_targets
--   SET privacy_url = 'https://openai.com/policies/privacy-policy',
--       content_must_contain = 'Personal Data we collect'
--   WHERE model_name IN ('ChatGPT (Free)', 'ChatGPT (Plus/Pro)', 'DALL-E 3');

UPDATE public.scrape_targets
SET privacy_url = 'https://openai.com/policies/eu-services-privacy-policy/',
    content_must_contain = 'Legal bases for processing'
WHERE model_name IN ('ChatGPT (Free)', 'ChatGPT (Plus/Pro)', 'DALL-E 3')
  AND privacy_url = 'https://openai.com/policies/privacy-policy';
