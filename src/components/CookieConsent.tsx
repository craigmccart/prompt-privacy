import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { onConsentReopen, readConsent, writeConsent } from '../lib/consent';

/**
 * Cookie consent banner.
 *
 * Two things here are deliberate rather than cosmetic:
 *
 *  - "Reject" and "Accept" are the same size, weight and colour. A styled-up
 *    Accept next to a greyed-out Reject is a dark pattern, and the EDPB has
 *    said so; on a site whose entire product is grading other people's privacy
 *    behaviour, it would also be quite funny in the wrong way.
 *  - Rejecting genuinely stops analytics loading. See lib/consent.ts.
 */
const CookieConsent: React.FC = () => {
    const [isVisible, setIsVisible] = useState(false);

    useEffect(() => {
        // Only prompt if there is no valid decision on record.
        if (readConsent() === null) {
            const timer = setTimeout(() => setIsVisible(true), 1200);
            return () => clearTimeout(timer);
        }
    }, []);

    // The footer's "Cookie settings" link reopens this so a decision can be changed.
    useEffect(() => onConsentReopen(() => setIsVisible(true)), []);

    const decide = useCallback((analytics: boolean) => {
        writeConsent(analytics);
        setIsVisible(false);
    }, []);

    if (!isVisible) return null;

    const current = readConsent();

    return (
        <div
            className="fixed bottom-0 left-0 right-0 z-[100] animate-fade-in"
            role="dialog"
            aria-modal="false"
            aria-labelledby="cookie-consent-title"
        >
            <div className="bg-surface-raised border-t border-border shadow-lg">
                <div className="max-w-content mx-auto px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="text-sm text-foreground-muted">
                        <p id="cookie-consent-title" className="font-medium text-foreground mb-1">
                            Analytics cookies
                        </p>
                        <p className="max-w-2xl leading-relaxed">
                            We&apos;d like to count page views so we know which model entries to verify first.
                            Nothing is loaded unless you say yes, and no advertising or cross-site tracking is
                            used either way.{' '}
                            <Link
                                to="/cookies"
                                onClick={() => setIsVisible(false)}
                                className="text-accent-link hover:underline font-medium"
                            >
                                What we store
                            </Link>
                        </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                        {/* Equal visual weight on both options — see the note above. */}
                        <button onClick={() => decide(false)} className="btn-secondary text-sm px-4">
                            Reject
                        </button>
                        <button onClick={() => decide(true)} className="btn-secondary text-sm px-4">
                            Accept
                        </button>
                        {current !== null && (
                            <button
                                onClick={() => setIsVisible(false)}
                                className="btn-ghost text-sm px-3"
                                aria-label="Close without changing your choice"
                            >
                                Close
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CookieConsent;
