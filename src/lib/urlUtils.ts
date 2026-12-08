export const isValidUrl = (url: string | undefined): boolean => {
    const trimmed = url?.trim();
    if (!trimmed) return false;
    try {
        const base = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
        const parsed = new URL(trimmed, base);
        return ['http:', 'https:', 'mailto:'].includes(parsed.protocol);
    } catch {
        return false;
    }
};

export const getSafeUrl = (url: string | undefined): string | undefined => {
    if (!isValidUrl(url)) return undefined;
    return url;
};
