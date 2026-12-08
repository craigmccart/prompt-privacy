-- Serve vendor logos from the site itself, not from Google's favicon service.
--
-- WHY
-- Every logo_url in public.models was an address on Google's favicon service:
--   https://www.google.com/s2/favicons?domain=<vendor domain>&sz=64
-- So on the homepage, the directory, the compare page and every model page,
-- each visitor's browser asked Google for the pictures. For a privacy site
-- that is a third-party call nobody needs.
--
-- WHAT CHANGES
-- The same pictures are now files in the repository, public/logos/<domain>.png
-- (.jpg for 3 that Google serves as JPEG: meta.com, replika.com, zendesk.com). Each
-- was fetched once on 2026-11-23 from the address the row held, so no picture
-- changes. public/logos/sources.json records where each came from.
--
-- This file points each row at its local file: 87 rows across 76 domains.
-- The 17 rows with no logo_url are not touched.
--
-- CHECKED, 2026-11-23, against the live table through the public read-only API
--   104 rows. 87 held a favicon-service address, 17 held NULL, none held
--   anything else. All 76 domains have a file in public/logos/.
--
-- ORDER MATTERS
-- Apply this only AFTER the pull request that adds public/logos/ is merged and
-- live. Applied first, the rows would point at files the site does not have
-- yet, and every logo would be blank until the deploy.
--
-- IF THE SITE IS ROLLED BACK
-- Once this is applied, a deployment from before that pull request has no
-- /logos/ files, and the pages have no fallback for a picture that fails to
-- load. So rolling the site back to an older build shows blank logo boxes.
-- If the site has to go back that far, run the Rollback below as well, so the
-- rows point at the old addresses again. Rolling back only the data, with the
-- new build live, is harmless: the logos load from Google as they did before.
--
-- GUARDS
-- Each UPDATE matches the exact old address, so it is safe to run twice and
-- leaves alone any row somebody has changed since.
--
-- DATA ONLY. Not run by CI. To be applied by hand to the live project through
-- the Supabase MCP, once Craig says so. The weekly scan never writes logo_url
-- (backend/test_upsert_payload.py pins that), so it cannot undo this.
--
-- AFTER APPLYING, this should return no rows:
--   SELECT name, logo_url FROM public.models
--   WHERE logo_url IS NOT NULL AND logo_url !~ '^/logos/[a-z0-9.-]+\.(png|jpg)$';
--
-- Rollback (puts back exactly the addresses this file replaced):
--   UPDATE public.models
--   SET logo_url = 'https://www.google.com/s2/favicons?domain='
--                  || substring(logo_url from '^/logos/(.+)\.(?:png|jpg)$') || '&sz=64'
--   WHERE logo_url ~ '^/logos/[a-z0-9.-]+\.(png|jpg)$';

-- Abridge
UPDATE public.models SET logo_url = '/logos/abridge.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=abridge.com&sz=64';

-- Adobe Firefly, Adobe Firefly Enterprise
UPDATE public.models SET logo_url = '/logos/adobe.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=adobe.com&sz=64';

-- Qwen
UPDATE public.models SET logo_url = '/logos/alibabacloud.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=alibabacloud.com&sz=64';

-- Amazon Q Developer
UPDATE public.models SET logo_url = '/logos/amazonwebservices.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=amazonwebservices.com&sz=64';

-- Claude (Free/Pro), Claude Enterprise, Claude API
UPDATE public.models SET logo_url = '/logos/anthropic.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=anthropic.com&sz=64';

-- Atlassian Intelligence
UPDATE public.models SET logo_url = '/logos/atlassian.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=atlassian.com&sz=64';

-- Amazon Bedrock
UPDATE public.models SET logo_url = '/logos/aws.amazon.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=aws.amazon.com&sz=64';

-- Azure OpenAI Service
UPDATE public.models SET logo_url = '/logos/azure.microsoft.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=azure.microsoft.com&sz=64';

-- Brave Leo
UPDATE public.models SET logo_url = '/logos/brave.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=brave.com&sz=64';

-- Canva Magic Studio
UPDATE public.models SET logo_url = '/logos/canva.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=canva.com&sz=64';

-- Character.AI
UPDATE public.models SET logo_url = '/logos/character.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=character.ai&sz=64';

-- Gemini Enterprise Agent Platform (formerly Vertex AI)
UPDATE public.models SET logo_url = '/logos/cloud.google.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=cloud.google.com&sz=64';

-- Cohere Command R+
UPDATE public.models SET logo_url = '/logos/cohere.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=cohere.com&sz=64';

-- Consensus
UPDATE public.models SET logo_url = '/logos/consensus.app.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=consensus.app&sz=64';

-- Copy.ai
UPDATE public.models SET logo_url = '/logos/copy.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=copy.ai&sz=64';

-- Cursor
UPDATE public.models SET logo_url = '/logos/cursor.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=cursor.com&sz=64';

-- DeepL
UPDATE public.models SET logo_url = '/logos/deepl.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=deepl.com&sz=64';

-- DeepSeek
UPDATE public.models SET logo_url = '/logos/deepseek.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=deepseek.com&sz=64';

-- Descript
UPDATE public.models SET logo_url = '/logos/descript.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=descript.com&sz=64';

-- Dia Browser
UPDATE public.models SET logo_url = '/logos/diabrowser.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=diabrowser.com&sz=64';

-- DuckDuckGo AI Chat
UPDATE public.models SET logo_url = '/logos/duckduckgo.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=duckduckgo.com&sz=64';

-- ElevenLabs
UPDATE public.models SET logo_url = '/logos/elevenlabs.io.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=elevenlabs.io&sz=64';

-- Elicit
UPDATE public.models SET logo_url = '/logos/elicit.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=elicit.com&sz=64';

-- Figma AI
UPDATE public.models SET logo_url = '/logos/figma.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=figma.com&sz=64';

-- Gemini (Free), Gemini Advanced
UPDATE public.models SET logo_url = '/logos/gemini.google.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=gemini.google.com&sz=64';

-- GitHub Copilot (Individual), GitHub Copilot Business
UPDATE public.models SET logo_url = '/logos/github.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=github.com&sz=64';

-- Glean
UPDATE public.models SET logo_url = '/logos/glean.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=glean.com&sz=64';

-- Gemini Notebook (formerly NotebookLM)
UPDATE public.models SET logo_url = '/logos/google.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=google.com&sz=64';

-- Grammarly
UPDATE public.models SET logo_url = '/logos/grammarly.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=grammarly.com&sz=64';

-- Granola
UPDATE public.models SET logo_url = '/logos/granola.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=granola.ai&sz=64';

-- Harvey AI
UPDATE public.models SET logo_url = '/logos/harvey.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=harvey.ai&sz=64';

-- Hugging Face Inference Providers
UPDATE public.models SET logo_url = '/logos/huggingface.co.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=huggingface.co&sz=64';

-- HuggingChat
UPDATE public.models SET logo_url = '/logos/huggingface.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=huggingface.com&sz=64';

-- Ideogram
UPDATE public.models SET logo_url = '/logos/ideogram.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=ideogram.ai&sz=64';

-- Intercom Fin AI Agent
UPDATE public.models SET logo_url = '/logos/intercom.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=intercom.com&sz=64';

-- JanitorAI
UPDATE public.models SET logo_url = '/logos/janitorai.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=janitorai.com&sz=64';

-- Jasper
UPDATE public.models SET logo_url = '/logos/jasper.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=jasper.ai&sz=64';

-- Kagi Assistant
UPDATE public.models SET logo_url = '/logos/kagi.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=kagi.com&sz=64';

-- Kling
UPDATE public.models SET logo_url = '/logos/kuaishou.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=kuaishou.com&sz=64';

-- Leonardo.AI
UPDATE public.models SET logo_url = '/logos/leonardo.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=leonardo.ai&sz=64';

-- Luma Dream Machine
UPDATE public.models SET logo_url = '/logos/lumalabs.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=lumalabs.ai&sz=64';

-- Meta AI
UPDATE public.models SET logo_url = '/logos/meta.com.jpg'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=meta.com&sz=64';

-- Microsoft Copilot, Microsoft 365 Copilot
UPDATE public.models SET logo_url = '/logos/microsoft.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=microsoft.com&sz=64';

-- Midjourney
UPDATE public.models SET logo_url = '/logos/midjourney.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=midjourney.com&sz=64';

-- Mistral Le Chat, Mistral AI Studio (API)
UPDATE public.models SET logo_url = '/logos/mistral.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=mistral.ai&sz=64';

-- Kimi
UPDATE public.models SET logo_url = '/logos/moonshot.cn.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=moonshot.cn&sz=64';

-- Notion AI
UPDATE public.models SET logo_url = '/logos/notion.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=notion.com&sz=64';

-- ChatGPT (Free), ChatGPT (Plus/Pro), DALL-E 3, ChatGPT Enterprise, OpenAI API
UPDATE public.models SET logo_url = '/logos/openai.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=openai.com&sz=64';

-- OpenRouter
UPDATE public.models SET logo_url = '/logos/openrouter.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=openrouter.ai&sz=64';

-- Otter.ai
UPDATE public.models SET logo_url = '/logos/otter.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=otter.com&sz=64';

-- Perplexity Comet
UPDATE public.models SET logo_url = '/logos/perplexity.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=perplexity.ai&sz=64';

-- Perplexity
UPDATE public.models SET logo_url = '/logos/perplexity.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=perplexity.com&sz=64';

-- Pi
UPDATE public.models SET logo_url = '/logos/pi.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=pi.ai&sz=64';

-- Pika
UPDATE public.models SET logo_url = '/logos/pika.art.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=pika.art&sz=64';

-- PLAUD
UPDATE public.models SET logo_url = '/logos/plaud.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=plaud.ai&sz=64';

-- Poe
UPDATE public.models SET logo_url = '/logos/poe.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=poe.com&sz=64';

-- Proton Lumo
UPDATE public.models SET logo_url = '/logos/proton.me.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=proton.me&sz=64';

-- Replika
UPDATE public.models SET logo_url = '/logos/replika.com.jpg'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=replika.com&sz=64';

-- Replit AI
UPDATE public.models SET logo_url = '/logos/replit.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=replit.com&sz=64';

-- Runway
UPDATE public.models SET logo_url = '/logos/runwayml.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=runwayml.com&sz=64';

-- Scite
UPDATE public.models SET logo_url = '/logos/scite.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=scite.ai&sz=64';

-- Stable Diffusion
UPDATE public.models SET logo_url = '/logos/stability.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=stability.ai&sz=64';

-- Suno
UPDATE public.models SET logo_url = '/logos/suno.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=suno.com&sz=64';

-- Synthesia
UPDATE public.models SET logo_url = '/logos/synthesia.io.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=synthesia.io&sz=64';

-- Tabnine
UPDATE public.models SET logo_url = '/logos/tabnine.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=tabnine.com&sz=64';

-- Talkie
UPDATE public.models SET logo_url = '/logos/talkie-ai.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=talkie-ai.com&sz=64';

-- Together AI
UPDATE public.models SET logo_url = '/logos/together.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=together.ai&sz=64';

-- SciSpace
UPDATE public.models SET logo_url = '/logos/typeset.io.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=typeset.io&sz=64';

-- Udio
UPDATE public.models SET logo_url = '/logos/udio.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=udio.com&sz=64';

-- Gemini for Workspace
UPDATE public.models SET logo_url = '/logos/workspace.google.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=workspace.google.com&sz=64';

-- Writer
UPDATE public.models SET logo_url = '/logos/writer.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=writer.com&sz=64';

-- Writesonic
UPDATE public.models SET logo_url = '/logos/writesonic.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=writesonic.com&sz=64';

-- Grok API
UPDATE public.models SET logo_url = '/logos/x.ai.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=x.ai&sz=64';

-- Grok
UPDATE public.models SET logo_url = '/logos/x.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=x.com&sz=64';

-- You.com
UPDATE public.models SET logo_url = '/logos/you.com.png'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=you.com&sz=64';

-- Zendesk AI
UPDATE public.models SET logo_url = '/logos/zendesk.com.jpg'
WHERE logo_url = 'https://www.google.com/s2/favicons?domain=zendesk.com&sz=64';
