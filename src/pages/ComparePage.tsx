import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { models as allModels, AIModel } from '../data/models';
import { modelNameToSlug } from '../lib/slug';
import { mergeDbWins } from '../lib/mergeModels';
import { Search, X, ArrowLeft, ExternalLink } from 'lucide-react';
import { getSafeUrl, isValidUrl } from '../lib/urlUtils';
import { usePageMeta } from '../lib/usePageMeta';
import SavedCopyNotice from '../components/SavedCopyNotice';

// ─── helpers ─────────────────────────────────────────────────────────────────

function formatDate(raw: string | undefined): string {
    if (!raw) return '—';
    const d = new Date(raw);
    if (isNaN(d.getTime())) return raw;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function ScoreBar({ score }: { score: number }) {
    if (!score) return <span className="text-foreground-muted text-xs font-mono">No score</span>;
    const cls = score >= 80 ? 'text-score-good' : score >= 60 ? 'text-score-warning' : 'text-score-danger';
    const barCls = score >= 80 ? 'bg-score-good' : score >= 60 ? 'bg-score-warning' : 'bg-score-danger';
    return (
        <div className="flex items-center gap-2">
            <span className={`font-mono font-bold text-sm ${cls}`}>{score}/100</span>
            <div className="flex-1 h-1.5 rounded-full bg-foreground/10 overflow-hidden" style={{ minWidth: '60px' }}>
                <div className={`h-full rounded-full ${barCls}`} style={{ width: `${score}%` }} />
            </div>
        </div>
    );
}

// ─── row definitions ──────────────────────────────────────────────────────────

type RowDef = {
    label: string;
    render: (model: AIModel) => React.ReactNode;
    /** Return a string to compare equality between the two sides. */
    compare?: (model: AIModel) => string;
};

const ROWS: RowDef[] = [
    {
        label: 'Privacy Score',
        render: m => <ScoreBar score={m.privacy_score} />,
        compare: m => String(m.privacy_score ?? ''),
    },
    {
        label: 'Training Policy',
        render: m => <span className="text-sm">{m.training_policy || '—'}</span>,
        compare: m => (m.training_policy ?? '').toLowerCase(),
    },
    {
        label: 'Data Retention',
        render: m => <span className="text-sm">{m.data_retention || '—'}</span>,
        compare: m => (m.data_retention ?? '').toLowerCase(),
    },
    {
        label: 'What happens to your data',
        render: m => <span className="text-sm leading-relaxed">{m.what_happens_to_your_data || '—'}</span>,
    },
    {
        label: 'Can you opt out?',
        render: m => {
            const text = m.can_you_opt_out;
            const url = m.opt_out_url && isValidUrl(m.opt_out_url) ? getSafeUrl(m.opt_out_url) : null;
            return (
                <div className="text-sm space-y-1">
                    <span>{text || '—'}</span>
                    {url && (
                        <a href={url} target="_blank" rel="noopener noreferrer"
                            className="flex items-center gap-1 text-xs underline text-accent">
                            Opt-out settings <ExternalLink size={10} />
                        </a>
                    )}
                </div>
            );
        },
        compare: m => (m.can_you_opt_out ?? '').toLowerCase(),
    },
    {
        label: 'Safe for work?',
        render: m => <span className="text-sm">{m.is_it_safe_for_work || '—'}</span>,
        compare: m => (m.is_it_safe_for_work ?? '').toLowerCase(),
    },
    {
        label: 'Uploads handling',
        render: m => <span className="text-sm">{m.uploads_handling || '—'}</span>,
        compare: m => (m.uploads_handling ?? '').toLowerCase(),
    },
    {
        label: 'Encryption',
        render: m => <span className="text-sm">{m.encryption || '—'}</span>,
        compare: m => (m.encryption ?? '').toLowerCase(),
    },
    {
        label: 'User control',
        render: m => <span className="text-sm">{m.user_control || '—'}</span>,
        compare: m => (m.user_control ?? '').toLowerCase(),
    },
    {
        label: 'Last verified',
        render: m => {
            const raw = (m as any).last_verified_at || m.last_verified;
            return <span className="text-sm">{formatDate(raw)}</span>;
        },
    },
];

// ─── model picker ─────────────────────────────────────────────────────────────

function ModelPicker({
    models,
    selected,
    onSelect,
    label,
}: {
    models: AIModel[];
    selected: AIModel | null;
    onSelect: (m: AIModel | null) => void;
    label: string;
}) {
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);

    const filtered = useMemo(() => {
        const q = query.toLowerCase();
        return models.filter(m =>
            m.name.toLowerCase().includes(q) || (m.provider ?? '').toLowerCase().includes(q)
        ).slice(0, 8);
    }, [models, query]);

    if (selected) {
        return (
            <div className="card flex items-center gap-3 p-4 rounded-lg">
                {selected.logo_url ? (
                    <img src={getSafeUrl(selected.logo_url)} alt="" className="w-8 h-8 rounded object-contain shrink-0" />
                ) : (
                    <div className="w-8 h-8 rounded bg-surface-bright flex items-center justify-center text-sm font-semibold shrink-0">
                        {selected.name.charAt(0)}
                    </div>
                )}
                <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm truncate">{selected.name}</div>
                    <div className="text-xs text-foreground-muted">{selected.provider}</div>
                </div>
                <button onClick={() => onSelect(null)} className="btn-ghost p-1" aria-label="Remove model">
                    <X size={14} />
                </button>
            </div>
        );
    }

    return (
        <div className="relative">
            <div className="text-xs text-foreground-muted mb-1.5 font-medium">{label}</div>
            <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground-muted" size={14} />
                <input
                    type="text"
                    placeholder="Search for a model..."
                    className="input pl-9 w-full text-sm caret-accent"
                    value={query}
                    onChange={e => { setQuery(e.target.value); setOpen(true); }}
                    onFocus={() => setOpen(true)}
                    onBlur={() => setTimeout(() => setOpen(false), 150)}
                />
            </div>
            {open && filtered.length > 0 && (
                <div className="card absolute z-50 w-full mt-1 rounded-lg overflow-hidden shadow-xl">
                    {filtered.map(m => (
                        <button
                            key={m.name}
                            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-sm hover:bg-surface-bright transition-colors"
                            onMouseDown={() => { onSelect(m); setQuery(''); setOpen(false); }}
                        >
                            {m.logo_url ? (
                                <img src={getSafeUrl(m.logo_url)} alt="" className="w-5 h-5 rounded object-contain shrink-0" />
                            ) : (
                                <div className="w-5 h-5 rounded bg-surface-bright flex items-center justify-center text-xs font-semibold shrink-0">
                                    {m.name.charAt(0)}
                                </div>
                            )}
                            <span className="flex-1 truncate">{m.name}</span>
                            <span className="text-xs text-foreground-muted shrink-0">{m.provider}</span>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

// ─── main page ────────────────────────────────────────────────────────────────

const ComparePage: React.FC = () => {
    usePageMeta('Compare AI Tools', 'Compare AI vendors side by side on training use, retention, opt-out, sharing, encryption and tier protections.');

    const [searchParams, setSearchParams] = useSearchParams();
    const [models, setModels] = useState<AIModel[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    // True only when the live fetch failed and the bundled copy is what's showing.
    const [usingSavedCopy, setUsingSavedCopy] = useState(false);

    const slugA = searchParams.get('a') ?? '';
    const slugB = searchParams.get('b') ?? '';

    useEffect(() => {
        const load = async () => {
            try {
                const { data, error } = await supabase.from('models').select('*');
                if (error || !data) {
                    setModels([...allModels].sort((a, b) => a.name.localeCompare(b.name)));
                    setUsingSavedCopy(true);
                } else {
                    // Database wins — the weekly scan is authoritative; models.ts is a fallback.
                    const dbMap = new Map(data.map(d => [d.name, d]));
                    const localNames = new Set(allModels.map(m => m.name));
                    const merged = allModels.map(local => {
                        const db = dbMap.get(local.name);
                        if (!db) return local;
                        return mergeDbWins(local, db);
                    });
                    const extra = data.filter(d => !localNames.has(d.name));
                    setModels([...merged, ...extra].sort((a, b) => a.name.localeCompare(b.name)) as AIModel[]);
                }
            } catch {
                setModels([...allModels].sort((a, b) => a.name.localeCompare(b.name)));
                setUsingSavedCopy(true);
            } finally {
                setIsLoading(false);
            }
        };
        load();
    }, []);

    const modelA = useMemo(() => models.find(m => modelNameToSlug(m.name) === slugA) ?? null, [models, slugA]);
    const modelB = useMemo(() => models.find(m => modelNameToSlug(m.name) === slugB) ?? null, [models, slugB]);

    const setModel = (side: 'a' | 'b', model: AIModel | null) => {
        const next = new URLSearchParams(searchParams);
        if (model) {
            next.set(side, modelNameToSlug(model.name));
        } else {
            next.delete(side);
        }
        setSearchParams(next, { replace: true });
    };

    const isReady = !isLoading && modelA && modelB;

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-content mx-auto px-4 sm:px-6">

                <div className="mb-2">
                    <Link to="/directory" className="text-sm text-foreground-muted hover:text-foreground inline-flex items-center gap-1 mb-4">
                        <ArrowLeft size={14} /> Back to directory
                    </Link>
                </div>

                <div className="mb-8">
                    <p className="section-label mb-3">Side by side</p>
                    <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-2">Compare AI Models</h1>
                    <p className="text-foreground-muted text-sm">
                        Pick two models to see their privacy policies side by side.
                    </p>
                </div>

                {usingSavedCopy && <SavedCopyNotice className="mb-6" />}

                {/* Model pickers */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-10">
                    {isLoading ? (
                        <>
                            <div className="skeleton h-14 w-full rounded-lg" />
                            <div className="skeleton h-14 w-full rounded-lg" />
                        </>
                    ) : (
                        <>
                            <ModelPicker models={models} selected={modelA} onSelect={m => setModel('a', m)} label="Model A" />
                            <ModelPicker models={models} selected={modelB} onSelect={m => setModel('b', m)} label="Model B" />
                        </>
                    )}
                </div>

                {/* Prompt to pick models */}
                {!isLoading && (!modelA || !modelB) && (
                    <div className="py-16 text-center text-foreground-muted text-sm">
                        {!modelA && !modelB
                            ? 'Search for two models above to start comparing.'
                            : 'Now pick a second model to compare.'}
                    </div>
                )}

                {/* Comparison table */}
                {isReady && (
                    <div className="overflow-x-auto card rounded-xl">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th className="w-40">
                                        Field
                                    </th>
                                    <th className="w-1/2">
                                        <div className="flex items-center gap-2">
                                            {modelA.logo_url ? (
                                                <img src={getSafeUrl(modelA.logo_url)} alt="" className="w-5 h-5 rounded object-contain shrink-0" />
                                            ) : (
                                                <div className="w-5 h-5 rounded bg-surface-bright flex items-center justify-center text-xs font-semibold shrink-0">
                                                    {modelA.name.charAt(0)}
                                                </div>
                                            )}
                                            <Link
                                                to={`/model/${modelNameToSlug(modelA.name)}`}
                                                className="font-semibold hover:underline"
                                            >
                                                {modelA.name}
                                            </Link>
                                        </div>
                                    </th>
                                    <th className="w-1/2">
                                        <div className="flex items-center gap-2">
                                            {modelB.logo_url ? (
                                                <img src={getSafeUrl(modelB.logo_url)} alt="" className="w-5 h-5 rounded object-contain shrink-0" />
                                            ) : (
                                                <div className="w-5 h-5 rounded bg-surface-bright flex items-center justify-center text-xs font-semibold shrink-0">
                                                    {modelB.name.charAt(0)}
                                                </div>
                                            )}
                                            <Link
                                                to={`/model/${modelNameToSlug(modelB.name)}`}
                                                className="font-semibold hover:underline"
                                            >
                                                {modelB.name}
                                            </Link>
                                        </div>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {ROWS.map((row, i) => {
                                    const valA = row.compare ? row.compare(modelA) : null;
                                    const valB = row.compare ? row.compare(modelB) : null;
                                    const differs = valA !== null && valB !== null && valA !== valB;
                                    return (
                                        <tr key={i} className={differs ? 'bg-accent/[0.04]' : undefined}>
                                            <td className="text-xs font-mono font-medium text-foreground-muted align-top whitespace-nowrap">
                                                {row.label}
                                            </td>
                                            <td className="align-top">
                                                {row.render(modelA)}
                                            </td>
                                            <td className="align-top">
                                                {row.render(modelB)}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}

                {/* Full page links */}
                {isReady && (
                    <div className="mt-6 flex flex-col sm:flex-row gap-3">
                        <Link to={`/model/${modelNameToSlug(modelA.name)}`} className="btn-ghost text-sm inline-flex items-center gap-1">
                            Full {modelA.name} profile <ExternalLink size={12} />
                        </Link>
                        <Link to={`/model/${modelNameToSlug(modelB.name)}`} className="btn-ghost text-sm inline-flex items-center gap-1">
                            Full {modelB.name} profile <ExternalLink size={12} />
                        </Link>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ComparePage;
