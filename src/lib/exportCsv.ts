// Export a set of models to CSV so a DPO can drop the evidence into a DPIA.
import type { AIModel } from '../data/models';

const COLUMNS: { key: keyof AIModel | string; label: string }[] = [
    { key: 'name', label: 'Model' },
    { key: 'provider', label: 'Provider' },
    { key: 'type', label: 'Tier' },
    { key: 'privacy_score', label: 'Privacy score' },
    { key: 'training_policy', label: 'Training policy' },
    { key: 'data_retention', label: 'Data retention' },
    { key: 'can_you_opt_out', label: 'Opt-out' },
    { key: 'opt_out_url', label: 'Opt-out URL' },
    { key: 'is_it_safe_for_work', label: 'Safe for work' },
    { key: 'last_verified_at', label: 'Last verified' },
    { key: 'source_url', label: 'Source policy' },
];

function csvCell(value: unknown): string {
    const s = value === null || value === undefined ? '' : String(value);
    // Escape per RFC 4180 and neutralise CSV-injection (leading =,+,-,@).
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    if (/[",\n\r]/.test(safe)) return `"${safe.replace(/"/g, '""')}"`;
    return safe;
}

export function modelsToCsv(models: AIModel[]): string {
    const header = COLUMNS.map(c => csvCell(c.label)).join(',');
    const rows = models.map(m =>
        COLUMNS.map(c => csvCell((m as Record<string, unknown>)[c.key as string])).join(',')
    );
    return [header, ...rows].join('\r\n');
}

export function downloadCsv(models: AIModel[], filename = 'promptprivacy-directory.csv'): void {
    const blob = new Blob(['﻿' + modelsToCsv(models)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
