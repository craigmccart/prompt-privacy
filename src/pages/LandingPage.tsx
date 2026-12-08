import { useEffect, useState, useMemo } from 'react';
import { ArrowRight, Clock, Search, X, Shield, Eye, Database, Lock, ToggleRight, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { models as staticModels, AIModel } from '../data/models';
import { supabase } from '../lib/supabaseClient';
import { getSafeUrl } from '../lib/urlUtils';
import { ModelDetail } from '../components/ModelDetail';
import { modelNameToSlug } from '../lib/slug';
import { mergeDbWins } from '../lib/mergeModels';
import Redacted from '../components/Redacted';
import SavedCopyNotice from '../components/SavedCopyNotice';
import { useReveal } from '../lib/useReveal';

function ScoreBadge({ score }: { score: number }) {
    const cls = score >= 80 ? 'score-good' : score >= 60 ? 'score-warning' : 'score-danger';
    return <span className={`${cls} px-2.5 py-1 rounded-lg text-xs`}>{score}/100</span>;
}

/** A score meter that fills from zero when scrolled into view. */
function RevealBar({ score }: { score: number }) {
    const [ref, revealed] = useReveal<HTMLDivElement>();
    const colour = score >= 80 ? 'bg-score-good' : score >= 60 ? 'bg-score-warning' : 'bg-score-danger';
    return (
        <div ref={ref} className="h-1.5 meter-track">
            <div
                className={`h-full w-full origin-left rounded-r-full bar-fill ${colour} ${revealed ? 'is-revealed' : ''}`}
                style={{ ['--fill' as string]: Math.max(0, Math.min(100, score)) / 100 }}
            />
        </div>
    );
}

const LandingPage: React.FC = () => {
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [results, setResults] = useState<AIModel[] | null>(null);
    const [selectedModel, setSelectedModel] = useState<AIModel | null>(null);
    const [dataSource, setDataSource] = useState<AIModel[]>(staticModels);
    // True only when the live fetch failed and the bundled copy is what's showing.
    const [usingSavedCopy, setUsingSavedCopy] = useState(false);

    const modelCount = dataSource.length > 0 ? `${dataSource.length}+` : '70+';

    const lastScanned = useMemo(() => {
        if (dataSource.length === 0) return null;
        const dates = dataSource
            .map(m => ((m as any).last_verified_at || (m as any).last_verified) as string | undefined)
            .filter(Boolean)
            .map((d) => new Date(d!))
            .filter((d) => !isNaN(d.getTime()));
        if (dates.length === 0) return null;
        const latest = new Date(Math.max(...dates.map((d) => d.getTime())));
        return latest.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }, [dataSource]);

    // Derived list: models updated in the last 7 days, newest first, capped at 6.
    const recentlyScanned = useMemo(() => {
        const now = Date.now();
        const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
        return dataSource
            .filter((m) => {
                const raw = (m as AIModel & { last_updated?: string }).last_updated;
                if (!raw) return false;
                const ts = new Date(raw).getTime();
                return Number.isFinite(ts) && now - ts <= sevenDaysMs;
            })
            .sort((a, b) => {
                const ta = new Date((a as AIModel & { last_updated?: string }).last_updated ?? 0).getTime();
                const tb = new Date((b as AIModel & { last_updated?: string }).last_updated ?? 0).getTime();
                return tb - ta;
            })
            .slice(0, 6);
    }, [dataSource]);

    // Sample-assessment card is driven from live data (never hardcoded) so it can
    // never contradict the real model page. ChatGPT (Free) is the recognisable
    // example and is used whenever it was verified in the last 90 days, the same
    // line the directory draws for "possibly out of date". An entry whose page
    // the scanner cannot read (refused, or disallowed by robots.txt) is not
    // rescanned weekly, so it can fall behind. When it
    // has, the card shows the next well-known tool that is fresh, so the homepage
    // doesn't lead with a months-old date beside "rescanned every week where the
    // vendor lets us read the policy". If none
    // is fresh, ChatGPT (Free) is shown with its real date, as before.
    const sample = useMemo(() => {
        const verifiedAt = (m: AIModel): Date | null => {
            const raw = (m as any).last_verified_at || (m as any).last_verified;
            const d = raw ? new Date(raw) : null;
            return d && !isNaN(d.getTime()) ? d : null;
        };
        const candidates = ['ChatGPT (Free)', 'Gemini (Free)', 'Microsoft Copilot', 'DeepSeek', 'Claude (Free/Pro)']
            .map(name => dataSource.find(x => x.name === name))
            .filter((m): m is AIModel => Boolean(m));
        if (candidates.length === 0) return null;
        const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
        const fresh = candidates.find(m => {
            const d = verifiedAt(m);
            return d !== null && Date.now() - d.getTime() <= ninetyDaysMs && m.privacy_score > 0;
        });
        // Nothing fresh: the first candidate that has a score, so the card
        // never leads with an unscored entry.
        const m = fresh ?? candidates.find(c => c.privacy_score > 0) ?? candidates[0];
        const d = verifiedAt(m);
        const dateStr = d
            ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
            : 'recently';
        return { m, dateStr };
    }, [dataSource]);

    // Watchlist facts — recognisable brands, capped at 4, derived from live policy text.
    const watchlistItems = useMemo(() => {
        const watchlist = [
            { name: 'ChatGPT (Free)', warnIfTrains: true },
            { name: 'Gemini (Free)', warnIfTrains: true },
            { name: 'DeepSeek', warnIfTrains: true },
            { name: 'Claude Enterprise', warnIfTrains: false },
            { name: 'Amazon Bedrock', warnIfTrains: false },
            { name: 'Microsoft 365 Copilot', warnIfTrains: false },
        ];
        const items: { label: string; fact: string; warn: boolean }[] = [];
        for (const entry of watchlist) {
            if (items.length >= 4) break;
            const model = dataSource.find(m => m.name === entry.name);
            if (!model) continue;
            const policy = model.training_policy || '';
            const trains = policy.toLowerCase().includes('used to train') ||
                (policy.toLowerCase().includes('improve') && !policy.toLowerCase().includes('does not') && !policy.toLowerCase().includes('not used'));
            const warn = entry.warnIfTrains ? trains : false;
            const shortPolicy = policy.length > 90 ? policy.slice(0, policy.indexOf(' ', 80)) + '…' : policy;
            items.push({ label: model.name, fact: shortPolicy || 'See full assessment.', warn });
        }
        if (items.length > 0) return items;
        // Fallback if dataSource not yet loaded
        return [
            { label: 'ChatGPT (Free)', fact: 'Trains on inputs by default. Flag for DPIA.', warn: true },
            { label: 'Claude (Enterprise)', fact: 'No training on business data. Lower vendor risk.', warn: false },
            { label: 'Gemini (Free)', fact: 'Human reviewers may access prompts. GDPR concern.', warn: true },
            { label: 'DeepSeek', fact: 'China-hosted. UK/EU transfer risk to review.', warn: true },
        ];
    }, [dataSource]);

    useEffect(() => {
        const fetchModels = async () => {
            try {
                const { data, error } = await supabase.from('models').select('*');
                if (error || !data) {
                    console.error('Supabase error:', error);
                    setUsingSavedCopy(true);
                } else {
                    // Database wins — the weekly scan is authoritative; models.ts is a fallback.
                    const dbModelMap = new Map(data.map(d => [d.name, d]));
                    const localModelNames = new Set(staticModels.map(m => m.name));
                    const mergedModels = staticModels.map(localModel => {
                        const dbModel = dbModelMap.get(localModel.name);
                        if (!dbModel) return localModel;
                        return mergeDbWins(localModel, dbModel);
                    });
                    const newDbModels = data.filter(d => !localModelNames.has(d.name));
                    setDataSource([...mergedModels, ...newDbModels] as AIModel[]);
                }
            } catch (err) {
                console.error('Connection error:', err);
                setUsingSavedCopy(true);
            }
        };
        fetchModels();
    }, []);

    const handleSearch = async () => {
        if (!searchQuery.trim()) return;
        setIsSearching(true);
        setResults(null);
        try {
            const queryLower = searchQuery.toLowerCase();
            const filteredResults = dataSource.filter(m =>
                m.name.toLowerCase().includes(queryLower) ||
                m.provider?.toLowerCase().includes(queryLower)
            );
            setResults(filteredResults);
        } catch (error) {
            console.error('Search error:', error);
            const queryLower = searchQuery.toLowerCase();
            setResults(dataSource.filter(m => m.name.toLowerCase().includes(queryLower)));
        } finally {
            setIsSearching(false);
        }
    };

    const criteria = [
        { icon: <Database size={15} />, text: 'Data retention and deletion commitments' },
        { icon: <Eye size={15} />, text: 'Whether inputs train future models' },
        { icon: <AlertTriangle size={15} />, text: 'Enterprise vs consumer tier gaps' },
        { icon: <Lock size={15} />, text: 'Encryption in transit and at rest' },
        { icon: <ToggleRight size={15} />, text: 'Opt-out process and data subject rights' },
        { icon: <Shield size={15} />, text: 'Sub-processors and third-party sharing' },
    ];

    const industries = [
        { slug: 'health', label: 'Health', blurb: 'No-training defaults, enterprise encryption.' },
        { slug: 'legal', label: 'Legal', blurb: "Tiers that don't train on client data." },
        { slug: 'finance', label: 'Finance', blurb: 'SOC 2 / ISO 27001, clear retention.' },
    ];

    return (
        <div>
            {usingSavedCopy && (
                <div className="max-w-content mx-auto px-4 sm:px-6 pt-6">
                    <SavedCopyNotice />
                </div>
            )}

            {/* Hero — left-aligned editorial, prompt-box search */}
            <section className="border-b border-border">
                <div className="max-w-content mx-auto px-4 sm:px-6 pt-16 pb-14 sm:pt-24 sm:pb-20 grid lg:grid-cols-12 gap-10 lg:gap-8 items-center">
                    <div className="lg:col-span-7 stagger-children">
                        <div className="section-label mb-5">
                            <span className="pulse-indicator mr-2" />
                            For compliance leads and DPOs
                        </div>

                        <h1 className="font-display font-extrabold tracking-[-0.02em] leading-[0.98] text-[2.75rem] sm:text-6xl lg:text-[4.25rem] mb-6">
                            Is this AI tool<br />
                            <Redacted accent>safe to approve?</Redacted>
                        </h1>

                        <p className="text-lg text-foreground-muted max-w-xl leading-relaxed">
                            Defensible, dated privacy assessments of {modelCount} AI tools,
                            rescanned every week where the vendor lets us read the policy. Built for the person who has to sign off on
                            vendor risk.
                        </p>
                    </div>

                    <div className="lg:col-span-5 w-full">
                        <p className="section-label mb-3">Check a vendor</p>
                        <div className="flex items-center gap-2 rounded-xl border border-border-strong bg-surface-dim/60 p-2 transition-all focus-within:border-accent focus-within:shadow-[0_0_0_3px_hsl(var(--accent)/0.18)]">
                            <Search className="ml-2 text-foreground-muted shrink-0" size={16} />
                            <input
                                type="text"
                                placeholder="eg ChatGPT, Gemini, Copilot"
                                aria-label="Look up an AI vendor by name"
                                className="flex-1 min-w-0 bg-transparent text-foreground text-sm focus:outline-none placeholder:text-foreground-muted caret-accent"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            />
                            <button onClick={handleSearch} disabled={isSearching} className="btn-primary shrink-0 whitespace-nowrap">
                                {isSearching ? '...' : 'Check'}
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 mt-3">
                            <span className="text-xs text-foreground-muted font-mono uppercase tracking-wider">Try</span>
                            {['ChatGPT', 'Claude', 'Gemini', 'Copilot', 'DeepSeek'].map(term => (
                                <button
                                    key={term}
                                    onClick={() => { setSearchQuery(term); setTimeout(handleSearch, 0); }}
                                    className="px-2.5 py-1 rounded-md text-xs font-mono text-foreground-muted border border-border hover:border-accent hover:text-accent transition-colors"
                                >
                                    {term}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* Search Results — full width under the hero grid */}
                {results && (
                    <div className="max-w-content mx-auto px-4 sm:px-6 pb-14 animate-fade-in">
                        <div className="flex items-center justify-between mb-4">
                            <p className="section-label">
                                {results.length} result{results.length !== 1 ? 's' : ''}
                            </p>
                            <button onClick={() => setResults(null)} className="text-sm text-accent hover:underline transition-colors">
                                Clear
                            </button>
                        </div>

                        {results.length > 0 ? (
                            <div className="card overflow-hidden rounded-xl">
                                {results.map((model, i) => (
                                    <button
                                        key={i}
                                        onClick={() => setSelectedModel(model)}
                                        className={`w-full flex items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-foreground/[0.03] ${i > 0 ? 'border-t border-border' : ''}`}
                                    >
                                        {model.logo_url ? (
                                            <img src={getSafeUrl(model.logo_url)} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0" />
                                        ) : (
                                            <div className="w-8 h-8 rounded-lg bg-surface-bright shrink-0" />
                                        )}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-semibold text-sm">{model.name}</span>
                                                {model.provider && (
                                                    <span className="text-xs text-foreground-muted">{model.provider}</span>
                                                )}
                                            </div>
                                            <p className="text-xs text-foreground-muted truncate">{model.description}</p>
                                        </div>
                                        <ScoreBadge score={model.privacy_score} />
                                    </button>
                                ))}
                            </div>
                        ) : (
                            <div className="card py-12 text-center text-foreground-muted text-sm rounded-xl">
                                No models found matching "{searchQuery}". <Link to="/directory" className="text-accent hover:underline">Browse the full directory</Link>.
                            </div>
                        )}

                        {results.length === 2 && (
                            <div className="mt-3">
                                <Link
                                    to={`/compare?a=${modelNameToSlug(results[0].name)}&b=${modelNameToSlug(results[1].name)}`}
                                    className="text-sm text-accent hover:underline inline-flex items-center gap-1 transition-colors"
                                >
                                    Compare these two side by side <ArrowRight size={14} />
                                </Link>
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* Data strip — mono figures, hairline dividers, no cards */}
            <section className="border-b border-border bg-surface-dim/40">
                <div className="max-w-content mx-auto px-4 sm:px-6 py-6 grid grid-cols-2 md:grid-cols-4 gap-y-6 md:divide-x divide-border">
                    {[
                        { value: modelCount, label: 'AI vendors assessed' },
                        { value: lastScanned ?? 'Weekly', label: 'Last scanned' },
                        { value: '6', label: 'GDPR-aligned criteria' },
                        { value: 'Sourced', label: 'Every claim linked to policy' },
                    ].map((stat, i) => (
                        <div key={i} className="md:px-6 first:pl-0">
                            <div className="font-display font-bold text-2xl tracking-tight text-foreground">{stat.value}</div>
                            <div className="text-xs text-foreground-muted mt-1">{stat.label}</div>
                        </div>
                    ))}
                </div>
            </section>

            {/* Watchlist ledger — asymmetric, redaction-tick markers */}
            <section className="py-14 sm:py-20">
                <div className="max-w-content mx-auto px-4 sm:px-6 grid lg:grid-cols-12 gap-10">
                    <div className="lg:col-span-4">
                        <p className="section-label mb-3">On the watchlist</p>
                        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                            The vendors people ask about most, at a glance.
                        </h2>
                    </div>
                    <ul className="lg:col-span-8 grid sm:grid-cols-2 gap-x-8">
                        {watchlistItems.map((item, i) => (
                            <li key={i} className="flex items-start gap-3 py-4 border-b border-border">
                                {item.warn
                                    ? <AlertTriangle size={15} className="text-score-warning shrink-0 mt-1" />
                                    : <Shield size={15} className="text-score-good shrink-0 mt-1" />}
                                <div>
                                    <span className="font-semibold text-sm">{item.label}</span>
                                    <p className="text-foreground-muted text-xs mt-1 leading-relaxed">{item.fact}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            {/* Scanned this week — data register of rows */}
            <section className="py-14 sm:py-20 border-y border-border bg-surface-dim/40">
                <div className="max-w-content mx-auto px-4 sm:px-6">
                    <div className="flex items-center gap-2 mb-6">
                        <Clock size={16} className="text-accent" />
                        <p className="section-label">Scanned this week</p>
                    </div>

                    {recentlyScanned.length > 0 ? (
                        <>
                            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mb-4">
                                {recentlyScanned.length} {recentlyScanned.length === 1 ? 'policy' : 'policies'} changed in the last 7 days
                            </h2>
                            <p className="text-foreground-muted mb-8 max-w-2xl">
                                Every tool whose policy we can read is re-verified weekly{lastScanned ? ` (last run ${lastScanned})` : ''}; these are the ones whose policy actually changed. Each link shows the dated assessment and the underlying policy.
                            </p>
                            <div className="card rounded-xl overflow-hidden divide-y divide-border">
                                {recentlyScanned.map((model) => (
                                    <Link
                                        key={model.name}
                                        to={`/model/${modelNameToSlug(model.name)}`}
                                        className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-foreground/[0.03]"
                                    >
                                        {model.logo_url ? (
                                            <img src={getSafeUrl(model.logo_url)} alt="" className="w-7 h-7 rounded-md object-contain shrink-0" />
                                        ) : (
                                            <div className="w-7 h-7 rounded-md bg-surface-bright shrink-0" />
                                        )}
                                        <div className="min-w-0 flex-1">
                                            <div className="font-semibold text-sm truncate">{model.name}</div>
                                            {model.provider && (
                                                <div className="text-xs text-foreground-muted truncate">{model.provider}</div>
                                            )}
                                        </div>
                                        <ArrowRight size={14} className="text-foreground-muted shrink-0" />
                                    </Link>
                                ))}
                            </div>
                        </>
                    ) : (
                        <>
                            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mb-4">
                                Next scan: this Sunday
                            </h2>
                            <p className="text-foreground-muted max-w-2xl">
                                The scanner re-checks each privacy policy a vendor lets us read every Sunday at midnight GMT. New and updated assessments will appear here once the next run completes.
                            </p>
                        </>
                    )}
                </div>
            </section>

            {/* What we monitor — bento grid */}
            <section className="py-16 sm:py-24">
                <div className="max-w-content mx-auto px-4 sm:px-6">
                    <div className="max-w-2xl mb-10">
                        <p className="section-label mb-3">What we track</p>
                        <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-4">
                            Evidence you can hand to an auditor.
                        </h2>
                        <p className="text-foreground-muted leading-relaxed">
                            Every week we scrape each privacy policy a vendor lets us read, validate the output
                            against a strict schema, and score it across six criteria that map to
                            GDPR, UK GDPR, and EU AI Act questions.
                        </p>
                    </div>

                    <div className="grid lg:grid-cols-3 gap-3 auto-rows-min">
                        {/* Sample assessment — anchor cell */}
                        <div className="card rounded-2xl overflow-hidden lg:col-span-2 lg:row-span-2 flex flex-col">
                            <div className="px-6 py-5 flex items-center justify-between border-b border-border">
                                <div>
                                    <p className="section-label mb-1.5">Sample assessment</p>
                                    <h3 className="font-display font-bold text-lg">{sample?.m.name ?? 'ChatGPT (Free)'}</h3>
                                    <p className="text-xs text-foreground-muted font-mono">
                                        {sample?.m.provider ?? 'OpenAI'} · verified {sample?.dateStr ?? 'recently'}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <div className="font-display font-extrabold text-3xl tabular-nums">
                                        <Redacted>{sample?.m.privacy_score ?? 45}</Redacted>
                                    </div>
                                    <div className="text-[0.65rem] text-foreground-muted font-mono">/ 100</div>
                                </div>
                            </div>
                            <dl className="px-6 py-5 space-y-5 flex-1">
                                {[
                                    { icon: <Database size={15} />, q: 'What happens to the data employees paste in?', a: sample?.m.what_happens_to_your_data ?? 'Inputs may be used to train future models by default. Material DPIA concern.' },
                                    { icon: <ToggleRight size={15} />, q: 'Can you switch training off?', a: sample?.m.can_you_opt_out ?? 'Check the vendor’s data controls for an opt-out.' },
                                    { icon: <Shield size={15} />, q: 'Safe for the workforce to use?', a: sample?.m.is_it_safe_for_work ?? 'Use with controls; restrict to non-sensitive use or a business tier.' },
                                ].map((row, i) => (
                                    <div key={i}>
                                        <dt className="font-medium text-sm mb-1 flex items-center gap-2 text-foreground">
                                            <span className="text-accent">{row.icon}</span> {row.q}
                                        </dt>
                                        <dd className="text-sm text-foreground-muted leading-relaxed pl-6">{row.a}</dd>
                                    </div>
                                ))}
                            </dl>
                            <RevealBar score={sample?.m.privacy_score ?? 45} />
                        </div>

                        {/* Criteria checklist — tall cell */}
                        <div className="card rounded-2xl p-6 lg:row-span-2">
                            <p className="section-label mb-4">The six criteria</p>
                            <ul className="space-y-4">
                                {criteria.map((item, i) => (
                                    <li key={i} className="flex items-start gap-3 text-sm">
                                        <span className="text-accent shrink-0 mt-0.5">{item.icon}</span>
                                        <span className="leading-snug">{item.text}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>

                        {/* Industry cells */}
                        {industries.map((item) => (
                            <Link
                                key={item.slug}
                                to={`/directory?industry=${item.slug}`}
                                className="card rounded-2xl px-5 py-4 flex flex-col gap-1.5 group"
                            >
                                <span className="font-display font-bold">{item.label}</span>
                                <span className="text-xs text-foreground-muted leading-relaxed flex-1">{item.blurb}</span>
                                <span className="text-xs text-accent mt-1 inline-flex items-center gap-1">
                                    View directory <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" />
                                </span>
                            </Link>
                        ))}
                    </div>
                </div>
            </section>

            {/* CTA: left-aligned band. The site used to ask for an email address
                here. That was removed, and the stored addresses were deleted. */}
            <section className="py-16 sm:py-20 border-t border-border">
                <div className="max-w-content mx-auto px-4 sm:px-6">
                    <div>
                        <p className="section-label mb-4">Free compliance self-assessment</p>
                        <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-4">
                            Is your organisation's AI use <Redacted accent>defensible?</Redacted>
                        </h2>
                        <p className="text-foreground-muted mb-8 max-w-lg leading-relaxed">
                            Run a quick self-assessment against GDPR, UK GDPR, HIPAA, and the EU AI Act.
                            Takes about ten minutes. Produces a dated PDF you can share with your board
                            or auditor. Free, no sign-up to start.
                        </p>
                        <Link to="/compliance-checker" className="btn-primary inline-flex text-base px-7 py-3">
                            Start the assessment
                            <ArrowRight size={18} />
                        </Link>
                        <p className="mt-4 text-xs text-foreground-muted">Informational only, not legal advice.</p>
                    </div>
                </div>
            </section>

            {/* Model Detail Modal */}
            {selectedModel && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={() => setSelectedModel(null)} />
                    <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-fade-in rounded-2xl card shadow-xl">
                        <div className="p-6">
                            <button
                                onClick={() => setSelectedModel(null)}
                                className="absolute top-4 right-4 btn-ghost p-1.5 z-10"
                                aria-label="Close"
                            >
                                <X size={18} />
                            </button>
                            <ModelDetail model={selectedModel} compact />
                        </div>
                        <RevealBar score={selectedModel.privacy_score} />
                    </div>
                </div>
            )}
        </div>
    );
};

export default LandingPage;
