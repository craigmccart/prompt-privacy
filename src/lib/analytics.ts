/**
 * Consent-aware wrapper around Vercel Analytics.
 *
 * Import `trackEvent` from here rather than calling `track` from
 * @vercel/analytics directly. The Analytics component only mounts once consent
 * is given, so a direct `track()` before that point either warns to the console
 * or queues an event the user never agreed to send. This checks first.
 */

import { track } from '@vercel/analytics';
import { analyticsAllowed } from './consent';

export function trackEvent(name: string, properties?: Record<string, string | number | boolean | null>): void {
    if (!analyticsAllowed()) return;
    try {
        track(name, properties);
    } catch {
        // Analytics is a nice-to-have. It must never break a user flow —
        // particularly not the compliance checker, where these calls live.
    }
}
