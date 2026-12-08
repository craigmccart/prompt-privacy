// Lightweight word-level diff (LCS) so the Changes tab can show WHAT changed in a
// policy field, not just that it changed. Dependency-free.

export type DiffPart = { type: 'same' | 'add' | 'del'; text: string };

export function wordDiff(before: string, after: string): DiffPart[] {
    const a = (before ?? '').split(/(\s+)/);
    const b = (after ?? '').split(/(\s+)/);
    const n = a.length;
    const m = b.length;

    // LCS length table.
    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
            dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
    }

    const parts: DiffPart[] = [];
    let i = 0;
    let j = 0;
    const push = (type: DiffPart['type'], text: string) => {
        if (!text) return;
        const last = parts[parts.length - 1];
        if (last && last.type === type) last.text += text;
        else parts.push({ type, text });
    };

    while (i < n && j < m) {
        if (a[i] === b[j]) { push('same', a[i]); i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { push('del', a[i]); i++; }
        else { push('add', b[j]); j++; }
    }
    while (i < n) { push('del', a[i++]); }
    while (j < m) { push('add', b[j++]); }
    return parts;
}
