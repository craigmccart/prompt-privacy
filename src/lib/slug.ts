/**
 * Convert a model name into a URL-friendly slug.
 * Examples:
 *   "ChatGPT (Free)"     -> "chatgpt-free"
 *   "Claude 3.5 Sonnet"  -> "claude-3-5-sonnet"
 *   "DuckDuckGo AI"      -> "duckduckgo-ai"
 */
export function modelNameToSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics
    .replace(/[()[\]{}'"`]/g, '')     // drop brackets and quotes
    .replace(/[^a-z0-9]+/g, '-')       // anything non-alphanumeric -> hyphen
    .replace(/^-+|-+$/g, '');          // trim leading/trailing hyphens
}
