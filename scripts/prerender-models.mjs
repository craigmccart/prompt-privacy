// Prerenders a static HTML file per model at dist/model/<slug>/index.html.
//
// The site is a client-rendered SPA, so without this a crawler (or a link
// preview) sees an empty <div id="root"></div> on every one of the ~86 model
// pages — the site's biggest long-tail SEO asset is invisible. This runs at
// build time (postbuild), takes the built dist/index.html as a template, and for
// each model injects a real <title>, meta description, canonical, Open Graph
// tags, Product JSON-LD, and a crawlable content block inside #root (React
// replaces it on mount, so real users still get the full SPA).
//
// Vercel serves an existing static file before applying the SPA rewrite, so
// /model/<slug> resolves to the prerendered file; unknown routes still fall back
// to index.html.

import { createClient } from '@supabase/supabase-js';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = join(__dirname, '..', 'dist');
const SITE_URL = process.env.VITE_SITE_URL || 'https://prompt-privacy.vercel.app';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function slugify(name) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[()\[\]{}'"`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fieldOrDash(v) {
  const s = String(v ?? '').trim();
  return s && s.toLowerCase() !== 'not specified' ? s : 'Not specified';
}

function buildTitle(m) {
  return `${m.name} privacy: training, retention & data use | PromptPrivacy`;
}

function buildDescription(m) {
  const base = String(m.what_happens_to_your_data ?? '').trim();
  if (base && base.toLowerCase() !== 'not specified') return base.slice(0, 155);
  return `Independent, dated privacy assessment of ${m.name} by ${m.provider ?? 'its provider'}: what happens to your data, training policy, retention, and opt-out. Score ${m.privacy_score ?? '—'}/100.`;
}

function contentBlock(m, url) {
  return `<main style="max-width:720px;margin:0 auto;padding:24px">
<h1>${esc(m.name)} — privacy &amp; data policy</h1>
<p>Provider: ${esc(m.provider ?? 'Unknown')}. PromptPrivacy score: ${esc(m.privacy_score ?? '—')}/100.${m.last_verified ? ` Last verified ${esc(m.last_verified)}.` : ''}</p>
<h2>What happens to your data?</h2><p>${esc(fieldOrDash(m.what_happens_to_your_data))}</p>
<h2>Does it train on your data?</h2><p>${esc(fieldOrDash(m.training_policy))}</p>
<h2>Can you opt out?</h2><p>${esc(fieldOrDash(m.can_you_opt_out))}</p>
<h2>Data retention</h2><p>${esc(fieldOrDash(m.data_retention))}</p>
<h2>Encryption &amp; security</h2><p>${esc(fieldOrDash(m.encryption))}</p>
<h2>Is it safe for work?</h2><p>${esc(fieldOrDash(m.is_it_safe_for_work))}</p>
${m.source_url ? `<p>Source policy: <a href="${esc(m.source_url)}">${esc(m.source_url)}</a></p>` : ''}
</main>`;
}

function jsonLd(m, url) {
  const product = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: m.name,
    description: buildDescription(m),
    brand: { '@type': 'Brand', name: m.provider ?? 'Unknown' },
    url,
  };
  if (m.last_updated) {
    try { product.dateModified = new Date(m.last_updated).toISOString(); } catch { /* ignore */ }
  }
  return `<script type="application/ld+json">${JSON.stringify(product)}</script>`;
}

function renderPage(template, m) {
  const url = `${SITE_URL}/model/${slugify(m.name)}`;
  const title = esc(buildTitle(m));
  const desc = esc(buildDescription(m));

  let html = template;
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${title}</title>`);
  html = html.replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${desc}" />`);

  const head = [
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${desc}" />`,
    jsonLd(m, url),
  ].join('\n  ');
  html = html.replace('</head>', `  ${head}\n</head>`);

  // Seed crawlable content; React replaces #root children on mount.
  html = html.replace('<div id="root"></div>', `<div id="root">${contentBlock(m, url)}</div>`);
  return html;
}

async function main() {
  const templatePath = join(DIST, 'index.html');
  if (!existsSync(templatePath)) {
    console.warn('[prerender] dist/index.html not found — did vite build run? Skipping.');
    return;
  }
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.warn('[prerender] Supabase env not set — skipping model prerender.');
    return;
  }

  const template = readFileSync(templatePath, 'utf8');
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  const { data, error } = await supabase.from('models').select('*');
  if (error) {
    console.warn('[prerender] Could not fetch models:', error.message);
    return;
  }

  let count = 0;
  for (const m of data || []) {
    if (!m?.name) continue;
    const slug = slugify(m.name);
    const dir = join(DIST, 'model', slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), renderPage(template, m), 'utf8');
    count++;
  }
  console.log(`[prerender] Wrote ${count} static model pages to dist/model/<slug>/index.html`);
}

main().catch(err => {
  // Never fail the build over prerendering — the SPA still works.
  console.error('[prerender] Failed (non-fatal):', err);
  process.exit(0);
});
