/**
 * Vercel serverless function: GET /api/changes-rss
 *
 * Returns an RSS 2.0 feed of recent AI privacy-policy changes, built from the
 * policy_versions table (each row is a detected change). Read-only: uses the
 * public publishable key, same data the site already exposes.
 *
 * Env (already set for the frontend; Vercel injects them into functions too):
 *   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const SITE_URL = process.env.VITE_SITE_URL || 'https://prompt-privacy.vercel.app';

function slugify(name: string): string {
    return name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[()\[\]{}'"`]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function xmlEscape(s: string): string {
    return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

export default async function handler(_req: any, res: any) {
    if (!SUPABASE_URL || !SUPABASE_KEY) {
        res.status(503).send('Feed unavailable');
        return;
    }

    try {
        const url =
            `${SUPABASE_URL}/rest/v1/policy_versions` +
            `?select=id,scraped_at,privacy_score,summary,models(name,provider)` +
            `&order=scraped_at.desc&limit=40`;
        const resp = await fetch(url, {
            headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
        });
        if (!resp.ok) throw new Error(`Supabase ${resp.status}`);
        const rows: any[] = await resp.json();

        const items = rows.map((r) => {
            const name = r.models?.name ?? 'Unknown model';
            const link = `${SITE_URL}/model/${slugify(name)}`;
            const score = typeof r.privacy_score === 'number' ? ` (score ${r.privacy_score}/100)` : '';
            const desc = `${r.summary ?? 'Privacy policy updated.'}${score}`;
            const pub = new Date(r.scraped_at).toUTCString();
            return `    <item>
      <title>${xmlEscape(name)} privacy policy updated</title>
      <link>${xmlEscape(link)}</link>
      <guid isPermaLink="false">policy-version-${r.id}</guid>
      <pubDate>${pub}</pubDate>
      <description>${xmlEscape(desc)}</description>
    </item>`;
        }).join('\n');

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>PromptPrivacy — AI privacy policy changes</title>
    <link>${SITE_URL}/changes</link>
    <description>Recent changes to AI tools' privacy policies, detected by PromptPrivacy's weekly scan.</description>
    <language>en-gb</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>`;

        res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
        // Cache at the edge for an hour; the data changes at most weekly.
        res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=86400');
        res.status(200).send(xml);
    } catch (err) {
        res.status(500).send('Feed error');
    }
}
