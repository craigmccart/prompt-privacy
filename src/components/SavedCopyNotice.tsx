import { TriangleAlert } from 'lucide-react';

/**
 * Shown only when the live fetch from the database failed and the page has
 * fallen back to the copy of the data bundled in src/data/models.ts. That copy
 * is not updated by the weekly scan, so its scores can differ from live.
 * Never render this during loading or after a successful fetch.
 */
export default function SavedCopyNotice({ className = '' }: { className?: string }) {
    return (
        <div role="status" className={`card rounded-lg p-4 flex items-start gap-3 text-sm text-foreground-muted ${className}`}>
            <TriangleAlert aria-hidden="true" size={18} className="text-score-warning mt-0.5 shrink-0" />
            <p>
                <strong className="text-foreground">We couldn't load the live scores just now.</strong>{' '}
                You're seeing a saved copy, which may be out of date. Please try again later.
            </p>
        </div>
    );
}
