-- Add twelve products the directory was missing.
--
-- A coverage review on 2026-11-19 found the directory strong on consumer chat,
-- meeting and media tools and thin on the API and platform tier, which is what
-- a business actually signs a contract for. This adds eight API and platform
-- products, two support-desk AI products and two privacy-focused assistants.
--
-- Each target points at the document that governs customer content for that
-- product (commercial or API terms, an AI addendum, or the product's own data
-- handling page), never the vendor's general website privacy policy as the
-- primary. Scoring a business product from a consumer policy is the mistake
-- 20261016120000 corrected. Where the primary is silent on retention, sharing
-- or security, the DPA or privacy policy is a supporting document.
--
-- Every URL was fetched on 2026-11-20 with the scanner's own httpx scraper and
-- honest user agent, then run through the scanner's own steps up to the model
-- call: ScrapeTarget validation, length check, content guard, all-or-nothing
-- supporting documents, and the shared 60,000 character budget. All twelve
-- reached the scoring step. Characters read (primary + supporting, in order):
--   Claude API: 24,737 + 3,214 + 32,049 of 34,833
--   OpenAI API: 32,034
--   Gemini Enterprise Agent Platform (formerly Vertex AI): 19,518 + 40,482 of 60,000
--   Mistral AI Studio (API): 43,192 + 16,808 of 21,648
--   Grok API: 11,230
--   OpenRouter: 2,782 + 2,848 + 38,581
--   Together AI: 4,338 + 19,308 + 21,794
--   Hugging Face Inference Providers: 1,670 + 16,725
--   Zendesk AI: 6,556 + 29,069
--   Intercom Fin AI Agent: 22,957 + 9,931 + 27,112 of 60,000
--   Proton Lumo: 8,653 + 5,805
--   Kagi Assistant: 16,232 + 4,168 + 20,853
--
-- Content guards are a heading or title that names the vendor's own document
-- ("Hugging Face Privacy Policy", "Mistral AI as Controller"), so a redirect to
-- another page or another company's page is refused. None is a statement of
-- policy: a guard that quoted a commitment would make the scanner skip the
-- vendor on the day the commitment changed, which is the day it matters.
--
-- Notes on particular rows:
--   OpenAI API   openai.com and help.openai.com refuse the scanner (403). This
--                reads OpenAI's developer documentation instead, which is on a
--                host that answers. Single document: no DPA is openly readable.
--   Grok API     x.ai refuses the scanner (403). This reads the developer
--                documentation FAQ, which calls the company SpaceXSI.
--   Gemini Enterprise Agent Platform   Google's old Vertex AI data governance
--                URL now redirects to this page, which never says Vertex AI.
--   Hugging Face The primary is short (1,670 characters) but is the only page
--                that speaks about requests routed through Inference Providers.
--
-- Looked at and left out:
--   Gemini API (AI Studio)   the terms text sits inside a <noscript> block, so
--                the scraper reads 0 characters. Needs an extraction change or
--                a Playwright check first.
--   Manus        every legal page is rendered by JavaScript only.
--   HubSpot Breeze   its AI FAQ says AI service providers may not train on
--                customer data, while its privacy policy says HubSpot may train
--                its own models. A real quote from either would pass the
--                evidence gate and could give the wrong verdict. Needs a human
--                read of which applies to customer content.
--
-- DATA ONLY. Depends on 20261018120000_scrape_target_supporting_documents.sql
-- (the supporting_documents column), which was NOT yet applied to the live
-- project on 2026-11-20. Apply that first. Apply via the Supabase MCP
-- (execute_sql) or the SQL editor.
-- The DO block below refuses to run without that column.
--
-- Safe to run twice: each insert skips a name that already exists. A new row
-- starts at privacy_score 0, which the site shows as "No score", and is filled
-- in by its first scan, where every verification gate applies as usual.
--
-- Rollback:
--   DELETE FROM public.scrape_targets WHERE model_name IN ('Claude API', 'OpenAI API', 'Gemini Enterprise Agent Platform (formerly Vertex AI)', 'Mistral AI Studio (API)',
--     'Grok API', 'OpenRouter', 'Together AI', 'Hugging Face Inference Providers',
--     'Zendesk AI', 'Intercom Fin AI Agent', 'Proton Lumo', 'Kagi Assistant');
--   then the same list against public.models (name), after removing any
--   policy_versions rows that point at them.

-- Stop before inserting anything if the column this needs is missing, so a run
-- in the wrong order cannot leave twelve models with no scrape target.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'scrape_targets'
          AND column_name = 'supporting_documents'
    ) THEN
        RAISE EXCEPTION 'scrape_targets.supporting_documents is missing. Apply 20261018120000_scrape_target_supporting_documents.sql first.';
    END IF;
END $$;

INSERT INTO public.models (name, provider, description, privacy_score, type, logo_url, source_url)
SELECT v.name, v.provider, v.description, 0, v.type, v.logo_url, v.source_url
FROM (VALUES
    ('Claude API', 'Anthropic', 'Claude models through the API, including Claude Code on API or business plans.', 'enterprise', 'https://www.google.com/s2/favicons?domain=anthropic.com&sz=64', 'https://www.anthropic.com/legal/commercial-terms'),
    ('OpenAI API', 'OpenAI', 'OpenAI models through the developer API.', 'enterprise', 'https://www.google.com/s2/favicons?domain=openai.com&sz=64', 'https://developers.openai.com/api/docs/guides/your-data'),
    ('Gemini Enterprise Agent Platform (formerly Vertex AI)', 'Google Cloud', 'Google Cloud''s managed platform for Gemini and other models.', 'enterprise', 'https://www.google.com/s2/favicons?domain=cloud.google.com&sz=64', 'https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/zero-data-retention'),
    ('Mistral AI Studio (API)', 'Mistral AI', 'Mistral''s developer platform and API.', 'enterprise', 'https://www.google.com/s2/favicons?domain=mistral.ai&sz=64', 'https://legal.mistral.ai/terms/commercial-terms-of-service'),
    ('Grok API', 'xAI', 'Grok models through the developer API.', 'enterprise', 'https://www.google.com/s2/favicons?domain=x.ai&sz=64', 'https://docs.x.ai/developers/faq/security'),
    ('OpenRouter', 'OpenRouter', 'One API that routes requests to many AI models.', 'enterprise', 'https://www.google.com/s2/favicons?domain=openrouter.ai&sz=64', 'https://openrouter.ai/docs/guides/privacy/data-collection'),
    ('Together AI', 'Together AI', 'Hosted inference and fine-tuning for open models.', 'enterprise', 'https://www.google.com/s2/favicons?domain=together.ai&sz=64', 'https://docs.together.ai/docs/privacy-and-security'),
    ('Hugging Face Inference Providers', 'Hugging Face', 'Model inference routed through Hugging Face to partner providers.', 'enterprise', 'https://www.google.com/s2/favicons?domain=huggingface.co&sz=64', 'https://huggingface.co/docs/inference-providers/security'),
    ('Zendesk AI', 'Zendesk', 'AI agents and Copilot inside Zendesk.', 'enterprise', 'https://www.google.com/s2/favicons?domain=zendesk.com&sz=64', 'https://www.zendesk.com/company/agreements-and-terms/ai-services-addendum/'),
    ('Intercom Fin AI Agent', 'Intercom', 'Intercom''s AI agent for customer support.', 'enterprise', 'https://www.google.com/s2/favicons?domain=intercom.com&sz=64', 'https://www.intercom.com/legal/terms-and-policies/additional-product-terms'),
    ('Proton Lumo', 'Proton', 'Proton''s encrypted AI chat assistant.', 'consumer', 'https://www.google.com/s2/favicons?domain=proton.me&sz=64', 'https://proton.me/lumo/privacy-policy'),
    ('Kagi Assistant', 'Kagi', 'Multi-model AI chat inside Kagi Search.', 'consumer', 'https://www.google.com/s2/favicons?domain=kagi.com&sz=64', 'https://help.kagi.com/kagi/ai/assistant.html')
) AS v(name, provider, description, type, logo_url, source_url)
WHERE NOT EXISTS (SELECT 1 FROM public.models m WHERE m.name = v.name);

INSERT INTO public.scrape_targets (model_name, provider, privacy_url, scrape_method, content_must_contain, supporting_documents)
SELECT v.model_name, v.provider, v.privacy_url, 'httpx', v.content_must_contain, v.supporting_documents::jsonb
FROM (VALUES
    ('Claude API', 'Anthropic', 'https://www.anthropic.com/legal/commercial-terms', 'Commercial Terms of Service',
      '[
        {
          "url": "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data",
          "label": "Anthropic data retention for organisations",
          "scrape_method": "httpx",
          "content_must_contain": "Standard Retention Timeframe"
        },
        {
          "url": "https://www.anthropic.com/legal/data-processing-addendum",
          "label": "Anthropic Data Processing Addendum",
          "scrape_method": "httpx",
          "content_must_contain": "Anthropic Commercial Terms"
        }
      ]'),
    ('OpenAI API', 'OpenAI', 'https://developers.openai.com/api/docs/guides/your-data', 'Types of data stored with the OpenAI API',
      '[]'),
    ('Gemini Enterprise Agent Platform (formerly Vertex AI)', 'Google Cloud', 'https://docs.cloud.google.com/gemini-enterprise-agent-platform/resources/zero-data-retention', 'Gemini Enterprise Agent Platform and zero data retention',
      '[
        {
          "url": "https://cloud.google.com/terms/data-processing-addendum",
          "label": "Google Cloud Data Processing Addendum",
          "scrape_method": "httpx",
          "content_must_contain": "Cloud Data Processing Addendum"
        }
      ]'),
    ('Mistral AI Studio (API)', 'Mistral AI', 'https://legal.mistral.ai/terms/commercial-terms-of-service', 'Terms of Service for Commercial Users',
      '[
        {
          "url": "https://legal.mistral.ai/terms/data-processing-addendum",
          "label": "Mistral AI Data Processing Addendum",
          "scrape_method": "httpx",
          "content_must_contain": "Mistral AI as Controller"
        }
      ]'),
    ('Grok API', 'xAI', 'https://docs.x.ai/developers/faq/security', 'Zero Data Retention (ZDR)',
      '[]'),
    ('OpenRouter', 'OpenRouter', 'https://openrouter.ai/docs/guides/privacy/data-collection', 'Anonymous Input Categorization',
      '[
        {
          "url": "https://openrouter.ai/docs/guides/privacy/provider-logging",
          "label": "OpenRouter provider logging and retention",
          "scrape_method": "httpx",
          "content_must_contain": "Safety Retention"
        },
        {
          "url": "https://openrouter.ai/privacy",
          "label": "OpenRouter Privacy Policy",
          "scrape_method": "httpx",
          "content_must_contain": "OpenRouter, Inc"
        }
      ]'),
    ('Together AI', 'Together AI', 'https://docs.together.ai/docs/privacy-and-security', 'What Together stores',
      '[
        {
          "url": "https://www.together.ai/privacy",
          "label": "Together AI Privacy Policy",
          "scrape_method": "httpx",
          "content_must_contain": "Specific Data Collection and Deletion Policy"
        },
        {
          "url": "https://www.together.ai/terms-of-service",
          "label": "Together AI Terms of Service",
          "scrape_method": "httpx",
          "content_must_contain": "owned and operated by Together Computer"
        }
      ]'),
    ('Hugging Face Inference Providers', 'Hugging Face', 'https://huggingface.co/docs/inference-providers/security', 'Data Security/Privacy',
      '[
        {
          "url": "https://huggingface.co/privacy",
          "label": "Hugging Face Privacy Policy",
          "scrape_method": "httpx",
          "content_must_contain": "Hugging Face Privacy Policy"
        }
      ]'),
    ('Zendesk AI', 'Zendesk', 'https://www.zendesk.com/company/agreements-and-terms/ai-services-addendum/', 'Service Data and Model Training',
      '[
        {
          "url": "https://www.zendesk.com/company/data-processing-agreement/",
          "label": "Zendesk Data Processing Agreement",
          "scrape_method": "httpx",
          "content_must_contain": "Sub-Processor Policy"
        }
      ]'),
    ('Intercom Fin AI Agent', 'Intercom', 'https://www.intercom.com/legal/terms-and-policies/additional-product-terms', 'Third Party AI Providers',
      '[
        {
          "url": "https://www.intercom.com/security",
          "label": "Intercom Security and Trust",
          "scrape_method": "httpx",
          "content_must_contain": "Information Security Management"
        },
        {
          "url": "https://www.intercom.com/legal/data-processing-agreement",
          "label": "Intercom Data Processing Addendum",
          "scrape_method": "httpx",
          "content_must_contain": "Intercom as a Processor"
        }
      ]'),
    ('Proton Lumo', 'Proton', 'https://proton.me/lumo/privacy-policy', 'Lumo Privacy Policy',
      '[
        {
          "url": "https://proton.me/support/lumo-privacy",
          "label": "Proton support: Lumo privacy",
          "scrape_method": "httpx",
          "content_must_contain": "Zero-access encrypted chat history"
        }
      ]'),
    ('Kagi Assistant', 'Kagi', 'https://help.kagi.com/kagi/ai/assistant.html', 'Which model to choose',
      '[
        {
          "url": "https://help.kagi.com/kagi/ai/llms-privacy.html",
          "label": "Kagi: LLMs and privacy",
          "scrape_method": "httpx",
          "content_must_contain": "Trains on User Data"
        },
        {
          "url": "https://kagi.com/privacy",
          "label": "Kagi Privacy Policy",
          "scrape_method": "httpx",
          "content_must_contain": "Use of AI services in Kagi"
        }
      ]')
) AS v(model_name, provider, privacy_url, content_must_contain, supporting_documents)
WHERE NOT EXISTS (SELECT 1 FROM public.scrape_targets s WHERE s.model_name = v.model_name);
