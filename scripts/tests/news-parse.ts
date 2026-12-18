import { parseFeed } from '@/lib/server/news/parse';
import { buildAliasRules, categoryOf, sentimentOf, tagTickers } from '@/lib/news/classify';
import { resolveAssets } from '@/lib/market/assets';

const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>TC</title>
<item><title>Anthropic&#8217;s Claude Opus 5.5 tops coding benchmark as OpenAI ships GPT-6.3</title><link>https://example.com/a</link><dc:creator><![CDATA[Jane]]></dc:creator><pubDate>Sun, 13 Dec 2026 21:51:05 +0000</pubDate><category>AI</category><guid isPermaLink="false">https://example.com/?p=1</guid><description><![CDATA[<p>Claude Opus 5.5 beats rivals &amp; surges ahead.</p><img src="https://img.example.com/x.jpg"/>]]></description></item>
<item><title>Regulators probe Nvidia chip exports</title><link>https://example.com/b</link><pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate><media:content url="https://img.example.com/y.jpg" medium="image"/><description>Lawsuit and ban fears hit shares.</description></item>
</channel></rss>`;
const atom = `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Reg</title>
<entry><title type="html">DeepSeek-V4.1 Flash arrives with open weights</title><link rel="alternate" type="text/html" href="https://example.com/c"/><published>2026-12-14T08:00:00Z</published><updated>2026-12-14T09:00:00Z</updated><summary type="html">&lt;p&gt;The new &lt;b&gt;open-weight&lt;/b&gt; model&lt;/p&gt;</summary><author><name>Bob</name></author></entry></feed>`;
const gnews = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>"AI" - Google News</title>
<item><title>Google launches Gemini 4 Neon to all users - Reuters</title><link>https://news.google.com/rss/articles/CBMi?oc=5</link><guid isPermaLink="false">CBMi</guid><pubDate>Mon, 14 Dec 2026 12:00:00 GMT</pubDate><description>&lt;a href="https://news.google.com/rss/articles/CBMi?oc=5" target="_blank"&gt;Google launches Gemini 4 Neon to all users&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;Reuters&lt;/font&gt;</description><source url="https://www.reuters.com">Reuters</source></item>
</channel></rss>`;
const rdf = `<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/"><item rdf:about="https://example.com/d"><title>LLMs as Automated Trading Strategy Generators</title><link>https://arxiv.org/abs/2612.00001</link><description>arXiv:2612.00001v1 Announce Type: new Abstract: We study GPT-5 and Claude.</description><dc:date>2026-12-14T00:00:00-05:00</dc:date></item></rdf:RDF>`;

const rules = buildAliasRules(resolveAssets());
for (const [name, xml] of [['rss', rss], ['atom', atom], ['google', gnews], ['rdf', rdf]] as const) {
  const items = parseFeed(xml);
  console.log(`--- ${name}: ${items.length} items`);
  for (const it of items) {
    const tags = tagTickers(`${it.title} ${it.summary}`, rules);
    console.log(JSON.stringify({ title: it.title, link: it.link, date: new Date(it.publishedAt).toISOString(), img: it.image, src: it.source, summary: it.summary.slice(0, 80), tags, sent: sentimentOf(it.title, it.summary), cat: categoryOf(it.title, it.summary, 'top') }));
  }
}
console.log('tag gpt-4 vs gpt-4o:', tagTickers('OpenAI retires GPT-4 and GPT-4o; GPT-4.5 too', rules));
console.log('tag brand only:', tagTickers('Anthropic raises $10bn as Claude usage soars', rules));
console.log('tag specific+brand:', tagTickers('Anthropic releases Claude Sonnet 5.5', rules));
console.log('no false tag (cursor/runway words):', tagTickers('Move the cursor to the runway and click', rules));
