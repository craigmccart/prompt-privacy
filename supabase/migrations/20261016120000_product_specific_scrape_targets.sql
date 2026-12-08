-- Point enterprise and product-tier targets at the document that governs them.
--
-- The 2026-10 accuracy evals found these vendors scored from the company's
-- general or website privacy policy. A real quote from the wrong document
-- passes the evidence gate and still gives the wrong verdict: GitHub Copilot
-- Business was published at 33 against a ground truth of 95 because it was
-- read from the consumer GitHub Privacy Statement.
--
-- Each URL was fetched with the scanner's own httpx scraper on 2026-10-16 and
-- carries an explicit statement about training on customer data. The content
-- guard makes the scanner skip a capture that has drifted to another page.
-- Mirrors evals/proposed_targets.yaml, which is how the change was measured.
--
-- Data only, no DDL. A changed URL changes the content hash, so the next scan
-- re-analyses these vendors. The drift gate still applies: a large move needs
-- 4+ evidence-backed criteria or the old score stands. In the offline rescore
-- that held GitHub Copilot Business at 33 (the new reading was 63 on only 3
-- evidenced criteria), so this alone does not fix that row.

UPDATE public.scrape_targets SET privacy_url = 'https://github.com/customer-terms/github-generative-ai-services-terms',
    scrape_method = 'httpx', content_must_contain = 'Generative AI Services'
  WHERE model_name = 'GitHub Copilot Business';

UPDATE public.scrape_targets SET privacy_url = 'https://docs.github.com/en/copilot/how-tos/manage-your-account/manage-policies',
    scrape_method = 'httpx', content_must_contain = 'model training'
  WHERE model_name = 'GitHub Copilot (Individual)';

UPDATE public.scrape_targets SET privacy_url = 'https://www.atlassian.com/trust/ai',
    scrape_method = 'httpx', content_must_contain = 'Rovo'
  WHERE model_name = 'Atlassian Intelligence';

UPDATE public.scrape_targets SET privacy_url = 'https://www.adobe.com/cc-shared/fragments/ai-hub/overview/firefly/commitments-to-creators.plain.html',
    scrape_method = 'httpx', content_must_contain = 'Firefly'
  WHERE model_name = 'Adobe Firefly';

UPDATE public.scrape_targets SET privacy_url = 'https://www.salesforce.com/artificial-intelligence/trusted-ai/',
    scrape_method = 'httpx', content_must_contain = 'Trust Layer'
  WHERE model_name = 'Salesforce Einstein';

UPDATE public.scrape_targets SET privacy_url = 'https://www.gong.io/trust-center/',
    scrape_method = 'httpx', content_must_contain = 'Gong'
  WHERE model_name = 'Gong';

UPDATE public.scrape_targets SET privacy_url = 'https://www.synthesia.io/ai-governance',
    scrape_method = 'httpx', content_must_contain = 'Synthesia'
  WHERE model_name = 'Synthesia';

UPDATE public.scrape_targets SET privacy_url = 'https://www.harvey.ai/security',
    scrape_method = 'httpx', content_must_contain = 'Harvey'
  WHERE model_name = 'Harvey AI';

UPDATE public.scrape_targets SET privacy_url = 'https://cohere.com/data-usage-policy',
    scrape_method = 'httpx', content_must_contain = 'Cohere'
  WHERE model_name = 'Cohere Command R+';
