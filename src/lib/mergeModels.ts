// Merge a hand-curated models.ts entry with its Supabase row.
//
// Policy: the weekly scan (database) wins wherever it has real data. The curated
// models.ts entry is only a fallback — for models the database doesn't have yet,
// or for individual fields the scan left empty ("Not specified"). This keeps the
// public list pages in step with the database and the model detail page, so a
// fresh scan actually shows up within a week (see /methodology).
//
// Exception: a privacy_score of 0 means "not yet scored" rather than a real zero,
// so the curated score is kept in that case rather than rendering "No score".

const isMeaningful = (v: unknown): boolean =>
    v !== null && v !== undefined && v !== '' && v !== 'Not specified';

export function mergeDbWins<T extends Record<string, any>>(
    local: T,
    db: Record<string, any>,
): T {
    const merged: any = { ...local };
    for (const [key, value] of Object.entries(db)) {
        if (key === 'privacy_score' && !value) continue; // 0/null → keep curated score
        if (isMeaningful(value)) merged[key] = value;
    }
    return merged as T;
}
