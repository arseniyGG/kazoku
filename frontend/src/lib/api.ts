export const API_BASE = process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, "") ?? "";

export function normalizeUrl(url?: string | null): string | null {
    if (!url) return null;
    if (/^https?:\/\//i.test(url)) return url;
    return `${API_BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function hasValidPhoto(url?: string | null): boolean {
    const u = normalizeUrl(url);
    return !!u && u !== API_BASE && u !== `${API_BASE}/`;
}