import type { Asset } from '@/lib/market/assets';
import type { NewsCategory } from './types';

const POSITIVE = [
  'surge', 'surges', 'soar', 'soars', 'jump', 'jumps', 'rally', 'rallies', 'record', 'beats', 'beat', 'breakthrough',
  'launch', 'launches', 'unveil', 'unveils', 'win', 'wins', 'gain', 'gains', 'growth', 'raises', 'boost', 'boosts',
  'upgrade', 'partnership', 'partners', 'expands', 'milestone', 'leads', 'outperforms', 'strong', 'success', 'approved',
  'approves', 'adopts', 'profit', 'bullish', 'rises', 'tops', 'faster', 'cheaper', 'improves', 'best', 'surpasses',
];
const NEGATIVE = [
  'plunge', 'plunges', 'slump', 'slumps', 'fall', 'falls', 'drop', 'drops', 'crash', 'lawsuit', 'sues', 'sued', 'ban',
  'bans', 'banned', 'fine', 'fined', 'probe', 'investigation', 'outage', 'breach', 'leak', 'leaked', 'layoff',
  'layoffs', 'cuts', 'delay', 'delayed', 'fails', 'failed', 'failure', 'warns', 'warning', 'risk', 'risks', 'concern',
  'concerns', 'scandal', 'fraud', 'hacked', 'loss', 'losses', 'decline', 'declines', 'bearish', 'halts', 'recall',
  'misinformation', 'deepfake', 'deepfakes', 'criticism', 'backlash', 'shutdown', 'shuts', 'retires', 'slows', 'flaw',
];
const POS = new Set(POSITIVE);
const NEG = new Set(NEGATIVE);

/** Lexicon sentiment in [-1, 1]; the headline counts double. */
export function sentimentOf(title: string, summary: string): number {
  let pos = 0;
  let neg = 0;
  const count = (s: string, w: number) => {
    for (const word of s.toLowerCase().match(/[a-z]+/g) ?? []) {
      if (POS.has(word)) pos += w;
      else if (NEG.has(word)) neg += w;
    }
  };
  count(title, 2);
  count(summary.slice(0, 400), 1);
  if (pos + neg === 0) return 0;
  const s = (pos - neg) / Math.max(3, pos + neg);
  return Math.max(-1, Math.min(1, Math.round(s * 100) / 100));
}

const RULES: [NewsCategory, RegExp][] = [
  ['policy', /\b(regulat\w*|legislat\w*|lawsuit|sued|court|bill|senate|congress|parliament|european commission|eu ai act|ai act|ofcom|ftc|antitrust|safety institute|copyright|privacy|deepfakes?|executive order)\b/i],
  ['markets', /\b(stocks?|shares|nasdaq|earnings|nvidia|chips?|semiconductors?|gpus?|data cent(er|re)s?|ipo|market cap|investors?|valuation)\b/i],
  ['business', /\b(raises|funding|acquir\w*|acquisition|merger|startup|layoffs?|hires|ceo|partnership|series [a-f])\b/i],
  ['open-source', /\b(open[- ]source|open[- ]weights?|hugging face)\b/i],
  ['models', /\b(new model|launch(es|ed)?|releases?|unveil\w*|gpt-\d|claude|gemini|llama|grok|deepseek|qwen|mistral|benchmark)\b/i],
  ['research', /\b(research(ers)?|paper|study|scientists|arxiv|breakthrough|university)\b/i],
  ['products', /\b(app|feature|update|rolls? out|iphone|android|chrome|browser|users)\b/i],
];

export function categoryOf(title: string, summary: string, fallback: NewsCategory): NewsCategory {
  if (fallback === 'research' || fallback === 'uk' || fallback === 'open-source') return fallback;
  const s = `${title} ${summary.slice(0, 300)}`;
  for (const [cat, re] of RULES) if (re.test(s)) return cat;
  return fallback;
}

interface AliasRule {
  re: RegExp;
  symbol: string;
  org: string;
  specific: boolean;
  len: number;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Build regexes that map news text to asset tickers. */
export function buildAliasRules(assets: Asset[]): AliasRule[] {
  const rules: AliasRule[] = [];
  const seen = new Set<string>();
  for (const a of assets) {
    if (a.hidden) continue;
    const names = new Set<string>((a.aliases ?? []).map((x) => x.toLowerCase()));
    const name = a.name.toLowerCase();
    // Bare one-word model names (e.g. "Claude") are too ambiguous to auto-tag.
    if (/\d/.test(name) || /\s/.test(name)) names.add(name);
    for (const alias of names) {
      if (alias.length < 3) continue;
      const key = `${a.symbol}|${alias}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rules.push({
        re: new RegExp(`(?<![\\w.-])${escapeRe(alias)}(?![\\w-]|\\.\\d)`, 'gi'),
        symbol: a.symbol,
        org: a.org,
        specific: /\d/.test(alias) || /\s/.test(alias),
        len: alias.length,
      });
    }
  }
  return rules.sort((x, y) => y.len - x.len);
}

/** Tag a story with up to 5 tickers; specific model names win over brand words. */
export function tagTickers(text: string, rules: AliasRule[]): string[] {
  const taken: [number, number][] = [];
  const hits: { symbol: string; org: string; specific: boolean; pos: number }[] = [];
  for (const r of rules) {
    r.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = r.re.exec(text))) {
      const s = m.index;
      const e = s + m[0].length;
      if (!taken.some(([a, b]) => s < b && e > a)) {
        taken.push([s, e]);
        hits.push({ symbol: r.symbol, org: r.org, specific: r.specific, pos: s });
      }
      if (m[0].length === 0) r.re.lastIndex++;
    }
  }
  const specificOrgs = new Set(hits.filter((h) => h.specific).map((h) => h.org));
  const out: string[] = [];
  for (const h of hits.sort((a, b) => a.pos - b.pos)) {
    if (!h.specific && specificOrgs.has(h.org)) continue;
    if (!out.includes(h.symbol)) out.push(h.symbol);
    if (out.length >= 5) break;
  }
  return out;
}
