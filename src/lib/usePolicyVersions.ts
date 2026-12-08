import { useEffect, useState } from 'react';
import { supabase } from './supabaseClient';

export interface PolicyVersion {
    id: number;
    model_id: number;
    scraped_at: string;
    source_url: string | null;
    content_hash: string;
    privacy_score: number | null;
    summary: string | null;
    training_policy: string | null;
    data_retention: string | null;
}

export function usePolicyVersions(modelId: number | undefined): {
    versions: PolicyVersion[];
    loading: boolean;
    error: string | null;
} {
    const [versions, setVersions] = useState<PolicyVersion[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!modelId) return;
        setLoading(true);
        setError(null);
        (async () => {
            const { data, error: dbError } = await supabase
                .from('policy_versions')
                .select('id, model_id, scraped_at, source_url, content_hash, privacy_score, summary, training_policy, data_retention')
                .eq('model_id', modelId)
                .order('scraped_at', { ascending: false })
                .limit(20);
            if (dbError) {
                setError(dbError.message);
            } else {
                setVersions((data ?? []) as PolicyVersion[]);
            }
            setLoading(false);
        })();
    }, [modelId]);

    return { versions, loading, error };
}
