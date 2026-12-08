/**
 * Consent store.
 *
 * The previous banner had an Accept button and a Decline button, and both did
 * exactly the same thing: hide the banner. Vercel Analytics loaded on page one
 * either way. Under GDPR/PECR that is worse than having no banner at all,
 * because it asks for a choice and then ignores it.
 *
 * So: nothing non-essential loads until `analytics` is true here, and the
 * choice can be changed at any time from the footer. Withdrawing consent has to
 * be as easy as giving it (GDPR Art. 7(3)), which is why there's a permanent
 * "Cookie settings" link rather than a one-shot banner you can never recall.
 *
 * Storage note: the record itself lives in localStorage. That is strictly
 * necessary to honour a "no" — without it we'd have to re-ask on every page
 * view — so it needs no consent of its own, which is also what the cookie
 * policy says.
 */

export type ConsentState = {
    /** Product analytics (Vercel Analytics). Off until explicitly allowed. */
    analytics: boolean;
    /** ISO timestamp of the decision, so we can re-ask if the policy changes. */
    decidedAt: string;
    /** Bumped when the categories change, which invalidates old decisions. */
    version: number;
};

const STORAGE_KEY = 'pp-consent';

/** Bump to re-prompt everyone, e.g. if a new category is introduced. */
export const CONSENT_VERSION = 1;

/** Fired whenever the stored decision changes, so mounted components re-read it. */
const CHANGE_EVENT = 'pp-consent-change';

/** Fired when the user asks to review their choice from the footer. */
const REOPEN_EVENT = 'pp-consent-reopen';

/**
 * The current decision, or null if the user has not chosen yet.
 *
 * Returns null rather than throwing when storage is unavailable (private mode,
 * blocked site data). The banner then shows and analytics stays off, which is
 * the correct fallback: no record of consent means no consent.
 */
export function readConsent(): ConsentState | null {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ConsentState>;
        if (parsed.version !== CONSENT_VERSION) return null;
        if (typeof parsed.analytics !== 'boolean') return null;
        return {
            analytics: parsed.analytics,
            decidedAt: typeof parsed.decidedAt === 'string' ? parsed.decidedAt : '',
            version: CONSENT_VERSION,
        };
    } catch {
        return null;
    }
}

/** Record a decision and tell every listener about it. */
export function writeConsent(analytics: boolean): void {
    const state: ConsentState = {
        analytics,
        decidedAt: new Date().toISOString(),
        version: CONSENT_VERSION,
    };
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Storage blocked. The decision holds for this page view via the event
        // below and we'll ask again next visit — annoying, but never wrong.
    }
    window.dispatchEvent(new CustomEvent<ConsentState>(CHANGE_EVENT, { detail: state }));
}

/** True only when the user has actively allowed analytics. */
export function analyticsAllowed(): boolean {
    return readConsent()?.analytics === true;
}

/** Ask the banner to reappear so the user can change their mind. */
export function reopenConsentBanner(): void {
    window.dispatchEvent(new Event(REOPEN_EVENT));
}

export function onConsentChange(handler: (state: ConsentState) => void): () => void {
    const listener = (e: Event) => handler((e as CustomEvent<ConsentState>).detail);
    window.addEventListener(CHANGE_EVENT, listener);
    return () => window.removeEventListener(CHANGE_EVENT, listener);
}

export function onConsentReopen(handler: () => void): () => void {
    window.addEventListener(REOPEN_EVENT, handler);
    return () => window.removeEventListener(REOPEN_EVENT, handler);
}
