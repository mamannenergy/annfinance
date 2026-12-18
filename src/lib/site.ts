import site from '@/config/site.json';

/** Brand shown across the site: src/config/site.json, or NEXT_PUBLIC_SITE_NAME at build time. */
export const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME?.trim() || site.siteName || 'ANN Finance';

/** Splits the brand for the two-tone logo: "ANN Finance" → ["ANN", " Finance"], "AIXchange" → ["AI", "Xchange"]. */
export function brandParts(name: string = SITE_NAME): [string, string] {
  const space = name.indexOf(' ');
  if (space > 0) return [name.slice(0, space), name.slice(space)];
  if (/^AI[A-Z]/.test(name)) return ['AI', name.slice(2)];
  return [name, ''];
}
