// Generates public/sitemap.xml from the live Supabase models table.
// Runs at build time via "prebuild" npm script.
// Falls back silently if env vars aren't set (e.g. local dev without .env).

import { createClient } from '@supabase/supabase-js';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SITE_URL = process.env.VITE_SITE_URL || 'https://prompt-privacy.vercel.app';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function slugify(name) {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[()\[\]{}'"`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const staticRoutes = ['/', '/directory', '/changes', '/guides', '/compliance-checker', '/compare', '/about', '/methodology', '/ai-transparency', '/privacy', '/cookies', '/terms'];

async function main() {
  let modelRoutes = [];

  if (SUPABASE_URL && SUPABASE_KEY) {
    try {
      const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
      const { data, error } = await supabase.from('models').select('name,last_updated');
      if (error) throw error;
      modelRoutes = (data || []).map(row => ({
        loc: `${SITE_URL}/model/${slugify(row.name)}`,
        lastmod: row.last_updated ? new Date(row.last_updated).toISOString() : undefined,
      }));
    } catch (err) {
      console.warn('[sitemap] Could not fetch models from Supabase, writing static-only sitemap:', err.message);
    }
  } else {
    console.warn('[sitemap] VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY not set, writing static-only sitemap');
  }

  const industryRoutes = ['health', 'legal', 'finance'].map(slug => ({
    loc: `${SITE_URL}/directory?industry=${slug}`,
    changefreq: 'weekly',
    priority: '0.7',
  }));

  const urls = [
    ...staticRoutes.map(path => ({ loc: `${SITE_URL}${path}` })),
    ...industryRoutes,
    ...modelRoutes,
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}${u.changefreq ? `\n    <changefreq>${u.changefreq}</changefreq>` : ''}${u.priority ? `\n    <priority>${u.priority}</priority>` : ''}
  </url>`).join('\n')}
</urlset>
`;

  const publicDir = join(__dirname, '..', 'public');
  if (!existsSync(publicDir)) mkdirSync(publicDir, { recursive: true });
  writeFileSync(join(publicDir, 'sitemap.xml'), xml, 'utf8');
  console.log(`[sitemap] Wrote public/sitemap.xml with ${urls.length} URLs`);
}

main().catch(err => {
  console.error('[sitemap] Failed:', err);
  process.exit(0);
});
