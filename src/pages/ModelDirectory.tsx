import React, { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, X, ArrowRight, ChevronUp, ChevronDown, Download, AlertTriangle } from 'lucide-react';
import { modelNameToSlug } from '../lib/slug';
import { mergeDbWins } from '../lib/mergeModels';
import { classifyTraining, TRAINING_LABEL, TRAINING_CLASS } from '../lib/trainingStatus';
import { downloadCsv } from '../lib/exportCsv';
import { ModelDetail } from '../components/ModelDetail';
import SavedCopyNotice from '../components/SavedCopyNotice';
import { INDUSTRY_PRESETS, applyPreset, getPreset } from '../lib/industryFilters';
import type { IndustryPreset } from '../lib/industryFilters';

import { models as allModels, AIModel } from '../data/models';
import { getSafeUrl } from '../lib/urlUtils';

function formatVerified(raw: string | undefined): string {
    if (!raw) return '—';
    const d = new Date(raw);
    if (isNaN(d.getTime())) return raw;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function VerifiedCell({ model }: { model: AIModel }) {
    const raw = (model as any).last_verified_at || (model as any).last_verified;
    const formatted = formatVerified(raw);

    if (raw) {
        const d = new Date(raw);
        if (!isNaN(d.getTime())) {
            const daysSince = (Date.now() - d.getTime()) / (1000 * 60 * 60 * 24);
            if (daysSince > 90) {
                return (
                    <span className="inline-flex items-center gap-1">
                        <AlertTriangle aria-hidden="true" size={12} className="text-score-warning" />
                        <span className="sr-only">Possibly out of date — last verified over 90 days ago: </span>
                        <span>{formatted}</span>
                    </span>
                );
            }
        }
    }

    return <>{formatted}</>;
}

function ScoreBadge({ score }: { score: number }) {
    if (score === 0) {
        return <span className="px-2 py-0.5 rounded text-xs font-mono text-foreground-muted border border-border-strong">No score</span>;
    }
    const cls = score >= 80 ? 'score-good' : score >= 60 ? 'score-warning' : 'score-danger';
    return <span className={`${cls} px-2 py-0.5 rounded text-xs`}>{score}/100</span>;
}

type SortKey = 'name' | 'provider' | 'privacy_score';
type SortDir = 'asc' | 'desc';

const ModelDirectory: React.FC = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const industrySlug = searchParams.get('industry') as IndustryPreset | null;
    const industryPreset = getPreset(industrySlug);

    const [searchTerm, setSearchTerm] = useState('');
    const [models, setModels] = useState<AIModel[]>([]);
    const [selectedModel, setSelectedModel] = useState<AIModel | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    // True only when the live fetch failed and the bundled copy is what's showing.
    const [usingSavedCopy, setUsingSavedCopy] = useState(false);
    const [activeTab, setActiveTab] = useState<'consumer' | 'enterprise'>('consumer');
    const [sortKey, setSortKey] = useState<SortKey>('name');
    const [sortDir, setSortDir] = useState<SortDir>('asc');
    const [noTrainingOnly, setNoTrainingOnly] = useState(false);
    const modalRef = useRef<HTMLDivElement>(null);
    const closeBtnRef = useRef<HTMLButtonElement>(null);

    // Accessible modal: lock scroll, close on Escape, trap focus, and restore
    // focus to the element that opened it.
    useEffect(() => {
        if (!selectedModel) return;
        const prevFocus = document.activeElement as HTMLElement | null;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        closeBtnRef.current?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { setSelectedModel(null); return; }
            if (e.key === 'Tab' && modalRef.current) {
                const f = modalRef.current.querySelectorAll<HTMLElement>(
                    'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])'
                );
                if (!f.length) return;
                const first = f[0], last = f[f.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            }
        };
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('keydown', onKey);
            document.body.style.overflow = prevOverflow;
            prevFocus?.focus?.();
        };
    }, [selectedModel]);

    useEffect(() => {
        const fetchModels = async () => {
            try {
                const { data, error } = await supabase.from('models').select('*');
                if (error || !data) {
                    console.error('Supabase error:', error);
                    setModels([...allModels].sort((a, b) => a.name.localeCompare(b.name)));
                    setUsingSavedCopy(true);
                } else {
                    // Database wins — the weekly scan is authoritative; models.ts is a fallback.
                    const dbModelMap = new Map(data.map(d => [d.name, d]));
                    const localModelNames = new Set(allModels.map(m => m.name));
                    const mergedModels = allModels.map(localModel => {
                        const dbModel = dbModelMap.get(localModel.name);
                        if (!dbModel) return localModel;
                        return mergeDbWins(localModel, dbModel);
                    });
                    const newDbModels = data.filter(d => !localModelNames.has(d.name));
                    setModels([...mergedModels, ...newDbModels].sort((a, b) => a.name.localeCompare(b.name)) as AIModel[]);
                }
            } catch (err) {
                console.error('Connection error:', err);
                setModels([...allModels].sort((a, b) => a.name.localeCompare(b.name)));
                setUsingSavedCopy(true);
            } finally {
                setIsLoading(false);
            }
        };
        fetchModels();
    }, []);

    const handleSort = (key: SortKey) => {
        if (sortKey === key) {
            setSortDir(d => d === 'asc' ? 'desc' : 'asc');
        } else {
            setSortKey(key);
            setSortDir(key === 'privacy_score' ? 'desc' : 'asc');
        }
    };

    const SortIcon = ({ column }: { column: SortKey }) => {
        if (sortKey !== column) return <ChevronDown size={14} className="opacity-30" />;
        return sortDir === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />;
    };

    useEffect(() => {
        document.title = industryPreset
            ? `${industryPreset.label} AI tools | PromptPrivacy`
            : 'AI Model Directory | PromptPrivacy';
        return () => { document.title = 'PromptPrivacy'; };
    }, [industryPreset]);

    const filteredModels = useMemo(() => {
        // Apply industry preset first, then the existing filters on top
        const basePool = industrySlug ? applyPreset(models, industrySlug) : models;

        const searchLower = searchTerm.toLowerCase();
        const filtered = basePool.filter(model => {
            const matchesSearch = model.name.toLowerCase().includes(searchLower) ||
                model.provider?.toLowerCase().includes(searchLower);
            const matchesTab = model.type === activeTab || (!model.type && activeTab === 'consumer');
            // Only genuine no-training vendors pass this filter. Opt-out-available
            // vendors train by default, so they must NOT appear here.
            const matchesTraining = !noTrainingOnly ||
                classifyTraining(model.training_policy) === 'no_training';
            return matchesSearch && matchesTab && matchesTraining;
        });

        return filtered.sort((a, b) => {
            let cmp = 0;
            if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
            else if (sortKey === 'provider') cmp = (a.provider || '').localeCompare(b.provider || '');
            else if (sortKey === 'privacy_score') cmp = (a.privacy_score || 0) - (b.privacy_score || 0);
            return sortDir === 'desc' ? -cmp : cmp;
        });
    }, [models, searchTerm, activeTab, sortKey, sortDir, noTrainingOnly, industrySlug]);

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-content mx-auto px-4 sm:px-6">

                {/* Header */}
                <div className="mb-8">
                    <p className="section-label mb-3">The directory</p>
                    <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-2">AI Model Directory</h1>
                    <p className="text-foreground-muted">
                        Privacy policies for {models.length}+ AI models, searchable and sortable.
                    </p>
                </div>

                {usingSavedCopy && <SavedCopyNotice className="mb-6" />}

                {/* Filter Bar */}
                <div className="flex flex-col sm:flex-row gap-3 mb-6">
                    <div className="relative flex-1 max-w-md">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-foreground-muted" size={16} />
                        <input
                            type="text"
                            placeholder="Filter by name or provider..."
                            aria-label="Filter by name or provider..."
                            className="input pl-9 caret-accent"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    <div className="flex gap-0.5 p-0.5 border border-border-strong bg-transparent rounded-lg">
                        {(['consumer', 'enterprise'] as const).map(tab => (
                            <button
                                key={tab}
                                onClick={() => setActiveTab(tab)}
                                className={`px-3 py-1.5 text-sm font-medium transition-colors capitalize rounded-md ${
                                    activeTab === tab
                                        ? 'bg-foreground text-surface-dim'
                                        : 'text-foreground-muted hover:text-foreground'
                                }`}
                            >
                                {tab}
                            </button>
                        ))}
                    </div>
                    <button
                        onClick={() => setNoTrainingOnly(v => !v)}
                        className={`flex items-center gap-2 px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap rounded-lg border ${
                            noTrainingOnly
                                ? 'text-score-good border-score-good/60 bg-score-good/[0.08]'
                                : 'text-foreground-muted hover:text-foreground border-border-strong'
                        }`}
                    >
                        <span className={`w-2 h-2 rounded-full ${noTrainingOnly ? 'bg-score-good' : 'bg-foreground-muted'}`} />
                        No training
                    </button>
                    <button
                        onClick={() => downloadCsv(filteredModels, `promptprivacy-${activeTab}.csv`)}
                        disabled={filteredModels.length === 0}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-foreground-muted hover:text-foreground transition-colors whitespace-nowrap disabled:opacity-40 rounded-lg border border-border-strong"
                        title="Download the current view as CSV"
                    >
                        <Download size={14} /> Export CSV
                    </button>
                </div>

                {/* Industry preset chips */}
                <div className="flex flex-wrap items-center gap-2 mb-4">
                    <span className="text-xs text-foreground-muted uppercase tracking-wider font-mono">Use case</span>
                    {INDUSTRY_PRESETS.map(p => {
                        const active = industrySlug === p.slug;
                        return (
                            <button
                                key={p.slug}
                                onClick={() => {
                                    const next = new URLSearchParams(searchParams);
                                    if (active) next.delete('industry'); else next.set('industry', p.slug);
                                    setSearchParams(next, { replace: true });
                                }}
                                className={`px-3 py-1.5 rounded-lg text-sm transition-colors border ${
                                    active
                                        ? 'bg-accent text-surface-dim border-accent font-medium'
                                        : 'text-foreground-muted hover:text-accent border-border hover:border-accent'
                                }`}
                            >
                                {p.label}
                            </button>
                        );
                    })}
                </div>

                {/* Industry preset description */}
                {industryPreset && (
                    <div className="card rounded-lg p-4 mb-6 text-sm text-foreground-muted">
                        <strong className="text-foreground">{industryPreset.label} preset:</strong> {industryPreset.description}
                        <br /><span className="text-xs">Heuristic only, not a certification. Run a DPIA for any vendor before approval.</span>
                    </div>
                )}

                {/* Data Table - no card wrapper, transparent bg */}
                {isLoading ? (
                    <div className="space-y-2">
                        {Array.from({ length: 8 }).map((_, i) => (
                            <div key={i} className="skeleton h-12 w-full" />
                        ))}
                    </div>
                ) : filteredModels.length === 0 ? (
                    <div className="py-16 text-center text-foreground-muted text-sm">
                        No {activeTab} models found{searchTerm && ` matching "${searchTerm}"`}. Try broadening your search.
                    </div>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>
                                        <button onClick={() => handleSort('name')} className="inline-flex items-center gap-1 hover:text-foreground">
                                            Model <SortIcon column="name" />
                                        </button>
                                    </th>
                                    <th>
                                        <button onClick={() => handleSort('provider')} className="inline-flex items-center gap-1 hover:text-foreground">
                                            Provider <SortIcon column="provider" />
                                        </button>
                                    </th>
                                    <th className="hidden sm:table-cell">Training Policy</th>
                                    <th>
                                        <button onClick={() => handleSort('privacy_score')} className="inline-flex items-center gap-1 hover:text-foreground">
                                            Score <SortIcon column="privacy_score" />
                                        </button>
                                    </th>
                                    <th className="hidden md:table-cell">Verified</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredModels.map((model, i) => (
                                    <tr
                                        key={i}
                                        onClick={() => setSelectedModel(model)}
                                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedModel(model); } }}
                                        tabIndex={0}
                                        role="button"
                                        aria-label={`View ${model.name} privacy details`}
                                        className="cursor-pointer focus:bg-foreground/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors"
                                    >
                                        <td className="px-4 py-3">
                                            <div className="flex items-center gap-2.5">
                                                {model.logo_url ? (
                                                    <img src={getSafeUrl(model.logo_url)} alt="" className="w-6 h-6 rounded object-contain shrink-0" />
                                                ) : (
                                                    <div className="w-6 h-6 rounded bg-surface-bright flex items-center justify-center text-xs font-semibold shrink-0">
                                                        {model.name.charAt(0)}
                                                    </div>
                                                )}
                                                <span className="font-medium">{model.name}</span>
                                                <Link
                                                    to={`/model/${modelNameToSlug(model.name)}`}
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="ml-2 text-xs text-foreground-muted hover:text-foreground inline-flex items-center gap-0.5"
                                                    title="Open the full assessment page"
                                                >
                                                    Details <ArrowRight size={11} />
                                                </Link>
                                            </div>
                                        </td>
                                        <td className="px-4 py-3 text-foreground-muted">
                                            {model.provider || '-'}
                                        </td>
                                        <td className="px-4 py-3 hidden sm:table-cell">
                                            {(() => {
                                                const status = classifyTraining(model.training_policy);
                                                return (
                                                    <span
                                                        className={`text-xs font-medium ${TRAINING_CLASS[status]}`}
                                                        title={model.training_policy || 'Not specified'}
                                                    >
                                                        {TRAINING_LABEL[status]}
                                                    </span>
                                                );
                                            })()}
                                        </td>
                                        <td className="px-4 py-3">
                                            <ScoreBadge score={model.privacy_score} />
                                        </td>
                                        <td className="px-4 py-3 text-xs text-foreground-muted hidden md:table-cell whitespace-nowrap">
                                            <VerifiedCell model={model} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                <p className="mt-4 text-xs text-foreground-muted">
                    Showing {filteredModels.length} {activeTab} model{filteredModels.length !== 1 ? 's' : ''}
                </p>
            </div>

            {/* Model Detail Modal */}
            {selectedModel && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
                    <div className="absolute inset-0 scrim backdrop-blur-sm" onClick={() => setSelectedModel(null)} />
                    <div
                        ref={modalRef}
                        role="dialog"
                        aria-modal="true"
                        aria-label={`${selectedModel.name} privacy details`}
                        className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto animate-fade-in card rounded-2xl shadow-xl"
                    >
                        <div className="p-6">
                            <button ref={closeBtnRef} onClick={() => setSelectedModel(null)} className="absolute top-4 right-4 btn-ghost p-1.5 z-10" aria-label="Close dialog">
                                <X size={18} />
                            </button>
                            <ModelDetail model={selectedModel} compact />
                        </div>
                        <div className="h-1.5 meter-track">
                            <div
                                className={`h-full rounded-r-full ${selectedModel.privacy_score >= 80 ? 'bg-score-good' : selectedModel.privacy_score >= 60 ? 'bg-score-warning' : 'bg-score-danger'}`}
                                style={{ width: `${selectedModel.privacy_score}%` }}
                            />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ModelDirectory;
