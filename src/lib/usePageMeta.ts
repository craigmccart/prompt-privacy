import { useEffect } from 'react';

export const DEFAULT_TITLE = 'PromptPrivacy | Free AI Privacy Database & Transparency Platform';

/**
 * Set the document title, meta description and canonical URL for a route.
 *
 * This is a single-page app, so without something like this every route shares
 * the one title and description baked into index.html. Google will index a
 * dozen pages that all claim to be the same thing, and a shared link shows the
 * generic site blurb regardless of what was actually shared.
 *
 * ModelPage does its own richer version of this (it also writes Open Graph tags
 * and JSON-LD from the model data). This hook covers the static pages, and both
 * restore what was there on unmount so a route change never leaves stale tags
 * behind.
 */
export function usePageMeta(title: string, description?: string): void {
    useEffect(() => {
        document.title = `${title} | PromptPrivacy`;

        const descTag = document.querySelector('meta[name="description"]');
        const previousDesc = descTag?.getAttribute('content') ?? null;
        if (description && descTag) {
            descTag.setAttribute('content', description);
        }

        let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
        const createdCanonical = !canonical;
        if (!canonical) {
            canonical = document.createElement('link');
            canonical.rel = 'canonical';
            document.head.appendChild(canonical);
        }
        const previousCanonical = canonical.href;
        canonical.href = `${window.location.origin}${window.location.pathname}`;

        return () => {
            // Restore the site default rather than whatever the title happened
            // to be on the way in. Capturing the previous title looks tidier but
            // leaks: navigate /privacy -> / and the landing page inherits
            // "Privacy Notice | PromptPrivacy", because nothing on / sets a
            // title of its own. The default is always correct here, since any
            // route that cares sets its own on mount.
            document.title = DEFAULT_TITLE;
            if (description && descTag && previousDesc !== null) {
                descTag.setAttribute('content', previousDesc);
            }
            if (createdCanonical) {
                canonical?.remove();
            } else if (canonical) {
                canonical.href = previousCanonical;
            }
        };
    }, [title, description]);
}
