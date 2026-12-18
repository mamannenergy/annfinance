import { XMLParser } from 'fast-xml-parser';

export interface RawFeedItem {
  title: string;
  link: string;
  publishedAt: number;
  summary: string;
  image?: string;
  source?: string;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
  htmlEntities: true,
  trimValues: true,
  isArray: (name) => ['item', 'entry', 'link', 'category', 'media:content', 'media:thumbnail', 'enclosure'].includes(name),
});

type Node = unknown;

function text(v: Node): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') {
    const o = v as Record<string, Node>;
    if ('#text' in o) return text(o['#text']);
    if ('@_href' in o) return text(o['@_href']);
  }
  return '';
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  pound: '£',
  euro: '€',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function stripHtml(s: string): string {
  return decodeEntities(
    s
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<\/p>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function firstImgSrc(html: string): string | undefined {
  const m = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
  return m?.[1];
}

function imageOf(item: Record<string, Node>, html: string): string | undefined {
  const pick = (arr: Node): string | undefined => {
    if (!Array.isArray(arr)) return undefined;
    for (const x of arr) {
      if (x && typeof x === 'object') {
        const o = x as Record<string, Node>;
        const url = text(o['@_url']);
        const type = text(o['@_type']);
        const medium = text(o['@_medium']);
        if (url && (!type || type.startsWith('image') || medium === 'image')) return url;
      }
    }
    return undefined;
  };
  const group = item['media:group'] as Record<string, Node> | undefined;
  const img =
    pick(item['media:content']) ??
    pick(item['media:thumbnail']) ??
    (group ? pick(group['media:content']) ?? pick(group['media:thumbnail']) : undefined) ??
    pick(item['enclosure']) ??
    firstImgSrc(html);
  return img && /^https?:\/\//i.test(img) ? img : undefined;
}

function atomLink(links: Node): string {
  if (!Array.isArray(links)) return text(links);
  let fallback = '';
  for (const l of links) {
    if (typeof l === 'string') {
      fallback ||= l;
      continue;
    }
    const o = l as Record<string, Node>;
    const href = text(o['@_href']);
    const rel = text(o['@_rel']) || 'alternate';
    if (rel === 'alternate' && href) return href;
    fallback ||= href;
  }
  return fallback;
}

function parseDate(...vals: Node[]): number {
  for (const v of vals) {
    const s = text(v);
    if (!s) continue;
    const t = Date.parse(s);
    if (Number.isFinite(t)) return t;
  }
  return NaN;
}

/** Parse RSS 2.0, RSS 1.0 (RDF) or Atom into plain items. */
export function parseFeed(xml: string): RawFeedItem[] {
  const doc = parser.parse(xml) as Record<string, Node>;
  const out: RawFeedItem[] = [];
  const rssRoot = doc['rss'] as Record<string, Node> | undefined;
  const rdfRoot = doc['rdf:RDF'] as Record<string, Node> | undefined;
  const channel = rssRoot?.['channel'] as Record<string, Node> | undefined;
  const rssItems = (channel?.['item'] ?? rdfRoot?.['item'] ?? []) as Record<string, Node>[];
  for (const it of rssItems) {
    const html = text(it['content:encoded']) || text(it['description']);
    const link = text(it['link']) || text(it['guid']);
    out.push({
      title: stripHtml(text(it['title'])),
      link: link.trim(),
      publishedAt: parseDate(it['pubDate'], it['dc:date'], it['published'], it['updated']),
      summary: stripHtml(html),
      image: imageOf(it, html),
      source: text(it['source']) || undefined,
    });
  }
  const feed = doc['feed'] as Record<string, Node> | undefined;
  const entries = (feed?.['entry'] ?? []) as Record<string, Node>[];
  for (const e of entries) {
    const html = text(e['content']) || text(e['summary']);
    out.push({
      title: stripHtml(text(e['title'])),
      link: atomLink(e['link']).trim(),
      publishedAt: parseDate(e['published'], e['updated']),
      summary: stripHtml(html),
      image: imageOf(e, html),
    });
  }
  return out.filter((x) => x.title && /^https?:\/\//i.test(x.link));
}
