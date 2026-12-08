/**
 * Theme choice.
 *
 * Light is the default for every visitor, whatever their system setting. The
 * stylesheet carries the light ramp on `:root`, so a page with no attribute is
 * light and only dark needs marking (`data-theme="dark"` on <html>).
 *
 * The header switch is the only way to get dark. Choosing it stores one value,
 * and switching back to light removes it again, so nothing is kept in the
 * browser for anyone who has not asked for dark. The cookie policy lists it.
 *
 * A saved choice is applied before first paint by the inline script in
 * index.html. That script reads the same key: keep the two in step.
 */

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'pp-theme';

/** The theme the page is showing right now. */
export function currentTheme(): Theme {
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/** Switch theme at once and remember it on this device. */
export function setTheme(theme: Theme): void {
    if (theme === 'dark') {
        document.documentElement.dataset.theme = 'dark';
    } else {
        delete document.documentElement.dataset.theme;
    }
    try {
        if (theme === 'dark') {
            localStorage.setItem(STORAGE_KEY, 'dark');
        } else {
            localStorage.removeItem(STORAGE_KEY);
        }
    } catch {
        // Storage blocked. The choice holds for this page view and the next
        // visit starts light again.
    }
}
