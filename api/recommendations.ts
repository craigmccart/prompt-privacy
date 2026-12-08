/**
 * Vercel serverless function: POST /api/recommendations
 *
 * Accepts compliance assessment data and returns AI-generated recommendations
 * from Claude. The API key lives here on the server — it is never exposed to
 * the browser.
 *
 * Environment variable required (set in Vercel dashboard, NOT prefixed VITE_):
 *   ANTHROPIC_API_KEY  from its own Claude Console workspace, with a spend limit
 *
 * Tests: test/recommendations.test.ts
 */

import Anthropic from '@anthropic-ai/sdk';

// Its own setting, so this route never follows the scanner's SCORING_MODEL.
// Haiku at low effort: the output is a formatted list drawn from a fixed set of
// sources, not a reasoning problem, and this endpoint is public with only an
// Origin check, so a cheap model limits what abuse can cost.
export const CHECKER_MODEL = process.env.CHECKER_MODEL || 'claude-haiku-5-5';

// Anthropic designates Fable and Mythos models Covered Models: prompts are kept
// for at least 30 days and assessed by automated safety systems. This route
// handles people's own assessment answers, and the Privacy page describes the
// standard terms, so a Covered Model is refused here whatever the setting says.
const COVERED_MODEL = /^claude-(fable|mythos)-/;

export function checkerModelAllowed(model: string): boolean {
    return !COVERED_MODEL.test(model);
}

// Cheap abuse deterrent: only accept requests that originate from our own site.
// Not bulletproof (headers can be spoofed) but it stops casual cross-origin
// scripting against a paid endpoint. Full per-IP rate limiting would need
// external state and is a separate task. The workspace spend limit is the cap.
//
// Hosts are matched exactly and never by pattern. The check used to take any
// host ending in .vercel.app, so a page on anyone's Vercel project passed, and
// endsWith('promptprivacy.com') also let evilpromptprivacy.com through.
//
// No pattern for preview hosts either. Anyone can pick a Vercel team or project
// name, or claim a free *.vercel.app alias, so a pattern such as
// prompt-privacy-<anything>-craigmccart-projects.vercel.app can be matched by a
// stranger's deployment (a team called evil-craigmccart-projects, say).
const SITE_HOSTS = new Set([
    'prompt-privacy.vercel.app',
    'promptprivacy.com',
    'www.promptprivacy.com',
    'localhost',
    '127.0.0.1',
]);

export function hostAllowed(host: string): boolean {
    if (SITE_HOSTS.has(host)) return true;
    // Previews: Vercel tells each deployment its own hostnames (its unique URL
    // and its branch URL), and a preview page calls the function of that same
    // deployment, so an exact match on those is enough. These come from the
    // platform, not from the request. If the project's "expose System
    // Environment Variables" setting is off they are unset, and a preview
    // shows the static recommendations; production is unaffected.
    return [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
        .some((own) => Boolean(own) && own === host);
}

function originAllowed(req: any): boolean {
    const src = req.headers?.origin || req.headers?.referer || '';
    if (!src) return false;
    try {
        return hostAllowed(new URL(src).hostname);
    } catch {
        return false;
    }
}

// The frameworks the Checker offers, with the current regulatory position for
// each. Only the selected frameworks' lines go into the prompt, so an EU-only
// assessment never sees UK rules to mention.
//
// Last checked against EUR-Lex and legislation.gov.uk on 19 November 2026. The
// prompt also carries today's date, so a deadline in these lines that has since
// passed is described as in force and not as upcoming.
const FRAMEWORKS: Record<string, { name: string; position: string }> = {
    euaiact: {
        name: 'EU AI Act',
        position: 'EU AI Act (Regulation (EU) 2024/1689), as amended by the Digital Omnibus on AI (Regulation (EU) 2026/1744, in force 27 July 2026). Prohibited practices and AI literacy have applied since 2 February 2025; general-purpose AI model obligations since 2 August 2025; Article 50 transparency since 2 August 2026 (Article 50(2) machine-readable marking: by 2 December 2026 for systems placed on the market before 2 August 2026). High-risk obligations apply from 2 December 2027 for Annex III systems and 2 August 2028 for Annex I systems. New prohibitions on AI generating non-consensual intimate imagery or child sexual abuse material apply from 2 December 2026. Article 4 requires measures to support staff AI literacy, not a guaranteed level. Transparency is Article 50; Article 52 is the general-purpose AI systemic-risk procedure.',
    },
    ukgdpr: {
        name: 'UK GDPR',
        position: 'UK GDPR, as amended by the Data (Use and Access) Act 2025: solely automated significant decisions are governed by Articles 22A to 22D (since 5 February 2026). They are permitted with safeguards (information, representations, human intervention, contest) and restricted where special category data is involved. Since 19 June 2026 controllers must run a data protection complaints procedure and acknowledge complaints within 30 days (Data Protection Act 2018 section 164A).',
    },
    gdpr: {
        name: 'EU GDPR',
        position: 'EU GDPR: unchanged. The Digital Omnibus proposals that would amend it are not law.',
    },
    hipaa: {
        name: 'HIPAA',
        position: 'HIPAA: the January 2025 Security Rule proposal (90 FR 898) is not final. Describe its measures as proposed, never as current requirements.',
    },
};

/**
 * The framework ids the user selected, in order, keeping only ones the Checker
 * offers. Pages loaded before `frameworks` was sent give only display names.
 */
export function selectedFrameworks(body: any): string[] {
    let ids: unknown[] = [];
    if (Array.isArray(body?.frameworks)) {
        ids = body.frameworks;
    } else if (typeof body?.frameworkNames === 'string') {
        const idByName = Object.fromEntries(Object.entries(FRAMEWORKS).map(([id, f]) => [f.name, id]));
        ids = body.frameworkNames.split(',').map((name: string) => idByName[name.trim()]);
    }
    return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id in FRAMEWORKS))];
}

// Structured output: Claude's reply must match this, so the JSON parses. The
// framework enum is the user's selection, so a tag can't name another regime.
// The sanitising below still applies, because a schema says nothing about content.
function recommendationsSchema(frameworks: string[]) {
    return {
        type: 'object',
        properties: {
            recommendations: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        id: { type: 'string' },
                        title: { type: 'string' },
                        description: { type: 'string' },
                        priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                        framework: { type: 'string', enum: frameworks },
                        guidanceSteps: { type: 'array', items: { type: 'string' } },
                        sources: {
                            type: 'array',
                            items: {
                                type: 'object',
                                properties: { label: { type: 'string' }, url: { type: 'string' } },
                                required: ['label', 'url'],
                                additionalProperties: false,
                            },
                        },
                    },
                    required: ['id', 'title', 'description', 'priority', 'framework', 'guidanceSteps', 'sources'],
                    additionalProperties: false,
                },
            },
        },
        required: ['recommendations'],
        additionalProperties: false,
    };
}

/** The recommendations in Claude's reply. Throws on a refusal, a cut-off or unreadable answer. */
function readRecommendations(message: Anthropic.Message): any[] {
    if (message.stop_reason === 'refusal') {
        throw new Error(`Claude declined to answer (${message.stop_details?.category ?? 'no category given'})`);
    }
    if (message.stop_reason === 'max_tokens') {
        throw new Error('Claude was cut off before finishing');
    }
    const text = message.content.find((block): block is Anthropic.TextBlock => block.type === 'text')?.text;
    if (!text) {
        throw new Error('No content in Claude response');
    }
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed?.recommendations)) {
        throw new Error('Claude response has no recommendations list');
    }
    return parsed.recommendations;
}

function defaultClient(apiKey: string): Anthropic {
    // The base URL is pinned so nothing in the environment can redirect the key.
    return new Anthropic({ apiKey, baseURL: 'https://api.anthropic.com' });
}

export function makeHandler(createClient: (apiKey: string) => Anthropic = defaultClient) {
    return async function handler(req: any, res: any) {
        if (req.method !== 'POST') {
            return res.status(405).json({ error: 'Method not allowed' });
        }

        if (!originAllowed(req)) {
            return res.status(403).json({ error: 'Forbidden' });
        }

        const apiKey = process.env.ANTHROPIC_API_KEY;
        if (!apiKey || !checkerModelAllowed(CHECKER_MODEL)) {
            return res.status(503).json({ error: 'AI recommendations unavailable' });
        }

        const { overallScore, domainScores, gapsIdentified } = req.body ?? {};
        const frameworks = selectedFrameworks(req.body);

        if (frameworks.length === 0 || overallScore === undefined || !domainScores || !gapsIdentified) {
            return res.status(400).json({ error: 'Missing required assessment fields' });
        }

        const prompt = `You are an expert AI compliance consultant. Based on the following compliance assessment results, generate exactly 5 actionable recommendations.

## Assessment Context
- **Selected Frameworks**: ${frameworks.map((id) => FRAMEWORKS[id].name).join(', ')}
- **Overall Compliance Score**: ${Number(overallScore)}%
- **Domain Scores**: ${JSON.stringify(domainScores).slice(0, 500)}

## Identified Compliance Gaps
${JSON.stringify(gapsIdentified).slice(0, 3000)}

## Instructions
Generate exactly 5 recommendations. Each recommendation should:
1. Be specific to the gaps identified
2. Include practical guidance steps (3-5 steps each)
3. Reference official regulatory sources
4. Be prioritised by business impact

Only cover the selected frameworks. Don't bring in requirements, articles or deadlines from any other law or regime, not even as an aside for organisations that might also be subject to it.

## Current regulatory position
Today's date is ${new Date().toISOString().slice(0, 10)}. Where a date below has already passed, describe that rule as in force, not as upcoming.
Treat these as fact and never contradict them, even if older material says otherwise:
${frameworks.map((id) => `- ${FRAMEWORKS[id].position}`).join('\n')}

Each recommendation has: an id such as "REC_1"; a clear, action-oriented title; a description of the compliance gap and why addressing it matters; a priority of "high", "medium" or "low"; a framework, one of ${frameworks.map((id) => `"${id}"`).join(', ')}; guidanceSteps, each a specific action; and sources, each with a label and a url.

Use these authoritative source URLs:
- EU AI Act: https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32024R1689
- GDPR Full Text: https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679
- UK ICO AI Guidance: https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/artificial-intelligence/
- HIPAA Regulations: https://www.hhs.gov/hipaa/for-professionals/security/index.html
- NIST AI Risk Framework: https://www.nist.gov/itl/ai-risk-management-framework
- EU AI Office: https://digital-strategy.ec.europa.eu/en/policies/ai-office`;

        try {
            const message = await createClient(apiKey).messages.create({
                model: CHECKER_MODEL,
                max_tokens: 4096,
                output_config: {
                    effort: 'low',
                    format: { type: 'json_schema', schema: recommendationsSchema(frameworks) },
                },
                messages: [{ role: 'user', content: prompt }],
            });

            // The schema already limits the tag. This is the check that doesn't
            // depend on the API honouring it: an item for another regime is dropped.
            const inScope = readRecommendations(message).filter((rec: any) => frameworks.includes(rec?.framework));
            if (inScope.length === 0) {
                throw new Error('No recommendations for the selected frameworks');
            }

            const sanitised = inScope.slice(0, 5).map((rec: any, index: number) => ({
                id: rec.id || `REC_AI_${index + 1}`,
                title: rec.title || 'Compliance Improvement Recommendation',
                description: rec.description || 'Review your current practices and implement improvements.',
                priority: ['high', 'medium', 'low'].includes(rec.priority) ? rec.priority : 'medium',
                framework: rec.framework,
                guidanceSteps: Array.isArray(rec.guidanceSteps) ? rec.guidanceSteps.slice(0, 5) : [],
                sources: Array.isArray(rec.sources) ? rec.sources.slice(0, 3) : [],
            }));

            return res.status(200).json(sanitised);
        } catch (error) {
            // Anthropic's typed errors carry the status; billing, limit and key
            // problems all end here, and the page shows its static list.
            const status = error instanceof Anthropic.APIError ? ` (HTTP ${error.status})` : '';
            console.error(`Recommendations API error${status}:`, error);
            return res.status(500).json({ error: 'Failed to generate recommendations' });
        }
    };
}

export default makeHandler();
