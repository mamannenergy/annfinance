import type { NewsCategory } from '@/lib/news/types';

export interface NewsSource {
  id: string;
  name: string;
  url: string;
  category: NewsCategory;
  kind: 'google' | 'rss';
}

const google = (id: string, name: string, q: string, category: NewsCategory, region: 'GB' | 'US' = 'GB'): NewsSource => ({
  id,
  name,
  kind: 'google',
  category,
  url: `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-${region}&gl=${region}&ceid=${region}:en`,
});

const rss = (id: string, name: string, url: string, category: NewsCategory): NewsSource => ({ id, name, url, category, kind: 'rss' });

/** Every feed the news terminal aggregates. Admins can switch feeds off in Settings. */
export const NEWS_SOURCES: NewsSource[] = [
  // Google News searches (headlines from thousands of publishers)
  google('gn-ai', 'Google News · AI', 'artificial intelligence when:2d', 'top'),
  google('gn-models', 'Google News · Model launches', '(OpenAI OR Anthropic OR "Google DeepMind" OR Gemini OR DeepSeek OR xAI OR Meta AI) model launch when:3d', 'models'),
  google('gn-business', 'Google News · AI business', 'AI startup funding OR acquisition OR valuation when:3d', 'business'),
  google('gn-markets', 'Google News · AI stocks', 'AI stocks Nvidia chips when:2d', 'markets', 'US'),
  google('gn-policy', 'Google News · AI policy', 'AI regulation OR "AI Act" OR "AI safety" when:3d', 'policy'),
  google('gn-research', 'Google News · AI research', 'AI research breakthrough when:7d', 'research'),
  google('gn-open', 'Google News · Open-source AI', '"open-source" OR "open-weight" AI model when:7d', 'open-source'),
  google('gn-apps', 'Google News · AI apps', '(ChatGPT OR Claude OR Gemini OR Copilot OR Perplexity) app update when:3d', 'products'),
  google('gn-uk', 'Google News · UK AI', 'artificial intelligence UK government OR Britain when:3d', 'uk'),
  google('gn-reuters', 'Reuters (via Google News)', 'artificial intelligence site:reuters.com when:3d', 'top', 'US'),
  // Major publishers
  rss('techcrunch', 'TechCrunch', 'https://techcrunch.com/category/artificial-intelligence/feed/', 'business'),
  rss('verge', 'The Verge', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', 'products'),
  rss('wired', 'WIRED', 'https://www.wired.com/feed/tag/ai/latest/rss', 'top'),
  rss('mittr', 'MIT Technology Review', 'https://www.technologyreview.com/topic/artificial-intelligence/feed', 'research'),
  rss('ars', 'Ars Technica', 'https://arstechnica.com/ai/feed/', 'top'),
  rss('venturebeat', 'VentureBeat', 'https://venturebeat.com/category/ai/feed/', 'business'),
  rss('guardian', 'The Guardian', 'https://www.theguardian.com/technology/artificialintelligenceai/rss', 'uk'),
  rss('bbc', 'BBC News', 'https://feeds.bbci.co.uk/news/technology/rss.xml', 'uk'),
  rss('sky', 'Sky News', 'https://feeds.skynews.com/feeds/rss/technology.xml', 'uk'),
  rss('ft', 'Financial Times', 'https://www.ft.com/technology?format=rss', 'markets'),
  rss('nyt', 'The New York Times', 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml', 'top'),
  rss('cnbc', 'CNBC', 'https://www.cnbc.com/id/19854910/device/rss/rss.html', 'markets'),
  rss('bloomberg', 'Bloomberg', 'https://feeds.bloomberg.com/technology/news.rss', 'markets'),
  rss('register', 'The Register', 'https://www.theregister.com/software/ai_ml/headlines.atom', 'top'),
  rss('zdnet', 'ZDNET', 'https://www.zdnet.com/topic/artificial-intelligence/rss.xml', 'products'),
  rss('ieee', 'IEEE Spectrum', 'https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss', 'research'),
  // Labs and research
  rss('openai', 'OpenAI', 'https://openai.com/news/rss.xml', 'models'),
  rss('deepmind', 'Google DeepMind', 'https://deepmind.google/blog/rss.xml', 'models'),
  rss('googleai', 'Google AI Blog', 'https://blog.google/technology/ai/rss/', 'products'),
  rss('msai', 'Microsoft AI Blog', 'https://blogs.microsoft.com/ai/feed/', 'products'),
  rss('nvidia', 'NVIDIA Blog', 'https://blogs.nvidia.com/feed/', 'markets'),
  rss('hf', 'Hugging Face Blog', 'https://huggingface.co/blog/feed.xml', 'open-source'),
  rss('natmi', 'Nature Machine Intelligence', 'https://www.nature.com/natmachintell.rss', 'research'),
  rss('arxiv-ai', 'arXiv cs.AI', 'https://rss.arxiv.org/rss/cs.AI', 'research'),
  rss('arxiv-cl', 'arXiv cs.CL', 'https://rss.arxiv.org/rss/cs.CL', 'research'),
  rss('hn', 'Hacker News', 'https://hnrss.org/newest?q=AI+OR+LLM+OR+GPT&points=120', 'top'),
];
