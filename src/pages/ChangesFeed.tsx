import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Rss, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { modelNameToSlug } from '../lib/slug';

interface ChangeRow {
    id: number;
    scraped_at: string;
    privacy_score: number | null;
    summary: string | null;
    model_id: number;
    models: { name: string; provider: string | null; logo_url: string | null } | null;
}

function formatDate(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

const ChangesFeed: React.FC = () => {
    const [rows, setRows] = useState<ChangeRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        document.title = 'Recent AI privacy policy changes | PromptPrivacy';
        return () => { document.title = 'PromptPrivacy'; };
    }, []);

    useEffect(() => {
        (async () => {
            // Every policy_versions row is a detected change (unchanged scans don't
            // insert one), so this is a true "what changed" feed.
            //
            // A failed request is kept apart from an empty feed: "no changes
            // recorded yet" is a claim about the data, and wrong when the
            // database simply didn't answer.
            try {
                const { data, error } = await supabase
                    .from('policy_versions')
                    .select('id, scraped_at, privacy_score, summary, model_id, models(name, provider, logo_url)')
                    .order('scraped_at', { ascending: false })
                    .limit(60);
                if (error || !data) setFailed(true);
                else setRows(data as unknown as ChangeRow[]);
            } catch {
                setFailed(true);
            }
            setLoading(false);
        })();
    }, []);

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-content mx-auto px-4 sm:px-6">
                <div className="flex flex-wrap items-start justify-between gap-4 mb-8">
                    <div>
                        <p className="section-label mb-3">Change feed</p>
                        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-2">What changed recently</h1>
                        <p className="text-foreground-muted max-w-2xl">
                            Every time our weekly scan detects a difference in a vendor's privacy policy, it lands here.
                            Unchanged policies don't appear — this is only the movement worth knowing about.
                        </p>
                    </div>
                    <a
                        href="/api/changes-rss"
                        className="inline-flex items-center gap-1.5 text-sm text-accent hover:underline shrink-0"
                        title="Subscribe via RSS"
                    >
                        <Rss size={15} /> RSS feed
                    </a>
                </div>

                {loading ? (
                    <div className="space-y-3">
                        {Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-16 w-full rounded-lg" />)}
                    </div>
                ) : failed ? (
                    <p className="text-sm text-foreground-muted py-12 text-center" role="alert">
                        We couldn't load the change feed just now. Our database didn't answer, which is usually
                        brief. Please refresh the page in a moment.
                    </p>
                ) : rows.length === 0 ? (
                    <p className="text-sm text-foreground-muted py-12 text-center">
                        No policy changes recorded yet. Check back after the next weekly scan finds a difference.
                    </p>
                ) : (
                    <ol className="space-y-3">
                        {rows.map((r) => {
                            const name = r.models?.name ?? 'Unknown model';
                            const slug = modelNameToSlug(name);
                            return (
                                <li key={r.id}>
                                    <Link
                                        to={`/model/${slug}`}
                                        className="card flex items-center gap-4 px-4 py-3 rounded-xl transition-colors hover:bg-foreground/[0.03]"
                                    >
                                        <div className="text-xs text-foreground-muted font-mono w-20 shrink-0">{formatDate(r.scraped_at)}</div>
                                        <div className="min-w-0 flex-1">
                                            <div className="font-semibold text-sm">
                                                {name}
                                                {r.models?.provider && <span className="text-foreground-muted font-normal"> · {r.models.provider}</span>}
                                            </div>
                                            {r.summary && <div className="text-xs text-foreground-muted truncate">{r.summary}</div>}
                                        </div>
                                        {typeof r.privacy_score === 'number' && (
                                            <span className={`px-2 py-0.5 rounded text-xs shrink-0 ${r.privacy_score >= 80 ? 'score-good' : r.privacy_score >= 60 ? 'score-warning' : 'score-danger'}`}>
                                                {r.privacy_score}/100
                                            </span>
                                        )}
                                        <ArrowRight size={14} className="text-foreground-muted shrink-0" />
                                    </Link>
                                </li>
                            );
                        })}
                    </ol>
                )}

                {!loading && !failed && rows.length > 0 && (
                    <p className="mt-8 text-xs text-foreground-muted">
                        Showing the {rows.length} most recent recorded changes. For a specific vendor's full history, open its page and see the Changes tab.
                    </p>
                )}
            </div>
        </div>
    );
};

export default ChangesFeed;
