-- PromptPrivacy: scrape_targets bootstrap seed
-- ============================================================================
-- ⚠️  HISTORICAL BOOTSTRAP — DO NOT BLINDLY RE-RUN.
-- The live Supabase database is the source of truth and now holds MORE targets
-- than this file (extra models added since, plus the scrape_method column).
-- This seed is INCOMPLETE and its `DELETE FROM scrape_targets` would wipe those
-- newer rows and reset every scrape_method back to 'httpx'. Use it only to
-- bootstrap a brand-new empty database, then re-apply the later migrations.
-- ============================================================================
-- Each entry maps to a model in the frontend by matching the `model_name` field.

-- Clear existing data first (only safe on a fresh/empty database — see warning above)
DELETE FROM scrape_targets;

-- Insert all consumer and enterprise models organized by provider
INSERT INTO scrape_targets (model_name, provider, privacy_url) VALUES

-- OpenAI
('ChatGPT (Free)', 'OpenAI', 'https://openai.com/policies/privacy-policy'),
('ChatGPT (Plus/Pro)', 'OpenAI', 'https://openai.com/policies/privacy-policy'),
('ChatGPT Enterprise', 'OpenAI', 'https://openai.com/enterprise-privacy'),
('DALL-E 3', 'OpenAI', 'https://openai.com/policies/privacy-policy'),

-- Anthropic
('Claude (Free/Pro)', 'Anthropic', 'https://www.anthropic.com/legal/privacy'),
('Claude Enterprise', 'Anthropic', 'https://www.anthropic.com/enterprise'),

-- Google
('Gemini (Free)', 'Google', 'https://support.google.com/gemini/answer/13594961'),
('Google AI Plus (Gemini Advanced)', 'Google', 'https://support.google.com/gemini/answer/13594961'),
('Gemini for Workspace', 'Google', 'https://support.google.com/gemini/answer/13594961'),

-- Microsoft
('Microsoft Copilot', 'Microsoft', 'https://privacy.microsoft.com/en-us/privacystatement'),
('Microsoft 365 Copilot', 'Microsoft', 'https://learn.microsoft.com/en-us/copilot/microsoft-365/microsoft-365-copilot-privacy'),
('Azure OpenAI Service', 'Microsoft', 'https://learn.microsoft.com/en-us/legal/cognitive-services/openai/data-privacy'),

-- GitHub/Microsoft
('GitHub Copilot (Individual)', 'GitHub/Microsoft', 'https://resources.github.com/copilot-trust-center/'),
('GitHub Copilot Business', 'GitHub/Microsoft', 'https://resources.github.com/copilot-trust-center/'),

-- xAI
('Grok', 'xAI', 'https://grok.com/privacy'),

-- Meta
('Meta AI', 'Meta', 'https://www.facebook.com/privacy/genai'),

-- Search & Chatbots
('Perplexity', 'Perplexity', 'https://www.perplexity.ai/hub/legal/privacy-policy'),
('You.com', 'You.com', 'https://you.com/legal/privacy'),
('Poe', 'Quora', 'https://poe.com/privacy'),
('Brave Leo', 'Brave', 'https://brave.com/privacy/browser/'),
('DuckDuckGo AI Chat', 'DuckDuckGo', 'https://duckduckgo.com/duckduckgo-help-pages/duckai/'),
('HuggingChat', 'Hugging Face', 'https://huggingface.co/chat/privacy'),
('Pi', 'Inflection AI', 'https://inflection.ai/privacy-policy'),

-- Creative & Media - Image
('Midjourney', 'Midjourney', 'https://docs.midjourney.com/docs/privacy-policy'),
('Adobe Firefly', 'Adobe', 'https://www.adobe.com/privacy/policy.html'),
('Adobe Firefly Enterprise', 'Adobe', 'https://www.adobe.com/privacy/policy.html'),
('Stable Diffusion', 'Stability AI', 'https://stability.ai/privacy-policy'),
('Leonardo.AI', 'Leonardo.AI', 'https://leonardo.ai/privacy-policy'),
('Ideogram', 'Ideogram', 'https://ideogram.ai/privacy'),

-- Creative & Media - Video
('Runway', 'Runway', 'https://runwayml.com/privacy-policy/'),
('Pika', 'Pika Labs', 'https://pika.art/privacy'),
('Luma Dream Machine', 'Luma AI', 'https://lumalabs.ai/legal/privacy'),
('Kling', 'Kuaishou', 'https://klingai.com/global/privacy'),

-- Creative & Media - Audio/Music
('Suno', 'Suno', 'https://suno.com/privacy'),
('Udio', 'Udio', 'https://www.udio.com/privacy-policy'),
('ElevenLabs', 'ElevenLabs', 'https://elevenlabs.io/privacy'),

-- Productivity & Design
('Canva Magic Studio', 'Canva', 'https://www.canva.com/policies/privacy-policy/'),
('Figma AI', 'Figma', 'https://www.figma.com/ai-terms/'),

-- Productivity & Writing
('Jasper', 'Jasper AI', 'https://www.jasper.ai/legal/privacy'),
('Grammarly', 'Grammarly', 'https://www.grammarly.com/trust'),
('Notion AI', 'Notion', 'https://www.notion.so/help/notion-ai-security-practices'),
('Copy.ai', 'Copy.ai', 'https://www.copy.ai/privacy-policy'),
('Writesonic', 'Writesonic', 'https://writesonic.com/privacy-policy'),
('Otter.ai', 'Otter.ai', 'https://otter.ai/privacy-policy'),
('Descript', 'Descript', 'https://www.descript.com/privacy'),
('DeepL', 'DeepL', 'https://www.deepl.com/en/privacy'),

-- Character & Social
('Character.AI', 'Character Technologies', 'https://character.ai/privacy'),
('Replika', 'Luka', 'https://replika.com/legal/privacy'),
('Talkie', 'SUBSUP PTE. LTD.', 'https://www.talkie-ai.com/static/privacy'),
('JanitorAI', 'JanitorAI', 'https://janitorai.com/privacy'),

-- Coding
('Cursor', 'Anysphere', 'https://cursor.com/privacy'),
('Windsurf (formerly Codeium)', 'Cognition AI (formerly Exafunction)', 'https://windsurf.ai/privacy-policy'),
('Tabnine', 'Tabnine', 'https://www.tabnine.com/privacy'),
('Replit AI', 'Replit', 'https://replit.com/privacy'),
('Amazon Q Developer', 'AWS', 'https://aws.amazon.com/q/developer/'),
('Antigravity', 'Google DeepMind', 'https://antigravityide.help/privacy'),
('Emergent.sh', 'Emergent', 'https://emergent.sh/privacy'),

-- Research
('Elicit', 'Elicit', 'https://elicit.com/privacy'),
('Consensus', 'Consensus', 'https://consensus.app/privacy'),
('Scite', 'Scite', 'https://scite.ai/privacy'),
('SciSpace', 'Typeset', 'https://scispace.com/privacy'),

-- International
('DeepSeek', 'DeepSeek', 'https://chat.deepseek.com/privacy-policy'),
('Kimi', 'Moonshot AI', 'https://kimi.moonshot.cn/privacy'),
('Mistral Le Chat', 'Mistral AI', 'https://legal.mistral.ai/terms/privacy-policy?language=en-US'),
('Qwen', 'Alibaba', 'https://tongyi.aliyun.com/qianwen/privacy'),

-- Enterprise (API & Platform)
('Amazon Bedrock', 'AWS', 'https://aws.amazon.com/bedrock/security-compliance/'),
('Cohere Command R+', 'Cohere', 'https://cohere.com/security'),
('Writer', 'Writer', 'https://writer.com/security'),
('Glean', 'Glean', 'https://www.glean.com/trust');

-- Verify the insert worked
SELECT COUNT(*) as total_targets FROM scrape_targets;
