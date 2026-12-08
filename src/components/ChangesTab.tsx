import React from 'react';
import { ExternalLink } from 'lucide-react';
import { usePolicyVersions } from '../lib/usePolicyVersions';
import { getSafeUrl, isValidUrl } from '../lib/urlUtils';
import { wordDiff } from '../lib/wordDiff';

function DiffText({ before, after }: { before: string; after: string }) {
    const parts = wordDiff(before, after);
    return (
        <p className="text-xs leading-relaxed mt-2" style={{ whiteSpace: 'pre-wrap' }}>
            {parts.map((p, i) =>
                p.type === 'same' ? (
                    <span key={i} className="text-foreground-muted">{p.text}</span>
                ) : p.type === 'add' ? (
                    <span key={i} className="score-good" style={{ padding: '0 1px', borderRadius: '2px' }}>{p.text}</span>
                ) : (
                    <span key={i} className="score-danger line-through" style={{ padding: '0 1px', borderRadius: '2px' }}>{p.text}</span>
                )
            )}
        </p>
    );
}

function formatDate(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ChangesTab({ modelId }: { modelId: number | undefined }) {
    const { versions, loading, error } = usePolicyVersions(modelId);

    if (loading) {
        return (
            <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="skeleton h-20 w-full rounded-lg" />
                ))}
            </div>
        );
    }

    if (error) {
        return (
            <p className="text-sm text-foreground-muted">
                Could not load change history. Try refreshing the page.
            </p>
        );
    }

    if (!versions.length) {
        return (
            <p className="text-sm text-foreground-muted">
                No version history yet. We started recording changes for this vendor recently —
                new entries will appear here after each weekly scan that finds a policy difference.
            </p>
        );
    }

    return (
        <ol className="space-y-4">
            {versions.map((v, i) => {
                const next = versions[i + 1];
                const scoreChanged = next !== undefined && next.privacy_score !== v.privacy_score;
                const policyChanged = next !== undefined && next.training_policy !== v.training_policy;
                const isFirst = i === versions.length - 1;
                const sourceSafe = v.source_url && isValidUrl(v.source_url) ? getSafeUrl(v.source_url) : null;

                return (
                    <li
                        key={v.id}
                        className="card rounded-lg p-4"
                    >
                        <div className="flex flex-wrap items-baseline gap-2 mb-2">
                            <span className="font-semibold text-sm font-mono">{formatDate(v.scraped_at)}</span>

                            {scoreChanged && (
                                <span className="text-xs px-2 py-0.5 rounded font-mono bg-accent/12 text-accent">
                                    Score: {next.privacy_score ?? '—'} → {v.privacy_score ?? '—'}
                                </span>
                            )}

                            {policyChanged && (
                                <span className="text-xs px-2 py-0.5 rounded bg-score-warning/12 text-score-warning">
                                    Training policy text changed
                                </span>
                            )}

                            {!scoreChanged && !policyChanged && isFirst && (
                                <span className="text-xs text-foreground-muted">First recorded scan</span>
                            )}

                            {!scoreChanged && !policyChanged && !isFirst && (
                                <span className="text-xs text-foreground-muted">No change detected</span>
                            )}
                        </div>

                        {v.summary && (
                            <p className="text-sm text-foreground-muted leading-relaxed">{v.summary}</p>
                        )}

                        {policyChanged && next?.training_policy && v.training_policy && (
                            <details className="mt-2">
                                <summary className="text-xs cursor-pointer text-accent-link hover:underline select-none">
                                    See what changed in the training policy
                                </summary>
                                <DiffText before={next.training_policy} after={v.training_policy} />
                            </details>
                        )}

                        {sourceSafe && (
                            <a
                                href={sourceSafe}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 mt-2 text-xs text-accent underline"
                            >
                                Source policy <ExternalLink size={10} />
                            </a>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}
