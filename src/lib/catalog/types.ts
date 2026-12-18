export type Category =
  | 'llm'
  | 'image'
  | 'video'
  | 'audio'
  | 'code'
  | 'agent'
  | 'assistant'
  | 'science'
  | 'robotics'
  | 'framework'
  | 'research'
  | 'legacy';

export type Kind = 'model' | 'product' | 'milestone' | 'framework';

/** A catalog entry describes one tradable AI model or tool. */
export interface CatalogEntry {
  symbol: string;
  name: string;
  org: string;
  /** Release date: YYYY, YYYY-MM or YYYY-MM-DD (precision is kept for display). */
  released: string;
  category: Category;
  kind: Kind;
  /** true = open weights / open source, false = closed, undefined = not stated. */
  open?: boolean;
  desc: string;
  /** Entries in the same family are superseded by later members (their popularity decays). */
  family?: string;
  /** Peak popularity, 0-100. */
  hype: number;
  /** Long-run popularity level after the launch buzz fades. */
  plateau?: number;
  /** Days from launch to peak popularity. */
  peakDays?: number;
  /** Half-life (days) of the decay from peak to plateau. */
  halfLife?: number;
  /** Explicit popularity keyframes [date, 0-100]; overrides the template curve. */
  keys?: [string, number][];
  /** Date the model/product was shut down or withdrawn. */
  retired?: string;
  /** Extra news keywords that should tag this asset. */
  aliases?: string[];
  /** Price (GBP) when popularity is 50. Derived from the symbol when omitted. */
  base?: number;
  /** Daily volatility (0.035 = 3.5%). */
  vol?: number;
  /** How strongly price follows popularity. */
  elasticity?: number;
  /** Listed by an admin at runtime (not part of the built-in catalog). */
  custom?: boolean;
}

export const CATEGORY_LABEL: Record<Category, string> = {
  llm: 'LLMs',
  image: 'Image',
  video: 'Video',
  audio: 'Audio & Music',
  code: 'Coding',
  agent: 'Agents',
  assistant: 'Assistants & Apps',
  science: 'Science',
  robotics: 'Robotics',
  framework: 'Frameworks',
  research: 'Research',
  legacy: 'Legacy',
};

export const CATEGORY_ORDER: Category[] = [
  'llm',
  'assistant',
  'code',
  'agent',
  'image',
  'video',
  'audio',
  'science',
  'robotics',
  'framework',
  'research',
  'legacy',
];
