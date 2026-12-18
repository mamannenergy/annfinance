/**
 * Scheduled jobs (GitHub Actions → .github/workflows/jobs.yml).
 *
 *   npx tsx --tsconfig tsconfig.json scripts/jobs/run.ts match audit news-impact backup
 *
 * match        fill resting limit/stop orders for people who haven't visited
 * audit        check every changed account against its trade history, then rebuild the leaderboard
 * news-impact  apply short-lived price moves to AI models in the news (if enabled in admin settings)
 * backup       write a full JSON export to $BACKUP_FILE (the workflow encrypts it)
 */
import { writeFileSync } from 'node:fs';
import { adminCashSince, auditAccount, auditSince } from '@/lib/core/account-audit';
import { newId } from '@/lib/core/ids';
import { computeLeaderboard, type Leaderboard } from '@/lib/core/leaderboard';
import { audit, getMarket, updateMarket } from '@/lib/core/market';
import { getRepo } from '@/lib/core/repo';
import { matchAllOrders } from '@/lib/core/trading';
import type { Adjustment } from '@/lib/market/types';
import { getNews, newsSignals } from '@/lib/server/news';
import { initJobRepo } from './init';

const NEWS_ENGINE = 'news-engine';
const MAX_NEWS_ADJUSTMENTS = 600;
const TRADE_SCAN_LIMIT = 10_000;

type Task = 'match' | 'audit' | 'news-impact' | 'backup';

async function runMatch() {
  return matchAllOrders();
}

async function runAudit(fs: NonNullable<ReturnType<typeof initJobRepo>>) {
  const repo = getRepo();
  const m = await getMarket(true);
  const prev = await fs.getDoc<Leaderboard & { auditedAt?: number }>('leaderboard', 'current');
  const since = prev?.auditedAt ?? 0;
  const startedAt = Date.now();
  const users = await repo.listUsers(50_000);
  const log = await repo.listAudit(5000);
  let checked = 0;
  let flagged = 0;
  let cleared = 0;
  for (const u of users) {
    if (u.status !== 'active') continue;
    const changed = !u.updatedAt || u.updatedAt >= since - 60_000 || u.flagged;
    if (!changed) continue;
    checked++;
    const [trades, open] = await Promise.all([repo.listUserTrades(u.id, TRADE_SCAN_LIMIT), repo.listUserOpenOrders(u.id)]);
    const result = auditAccount(u, trades, open, adminCashSince(log, u.id, auditSince(u)), m, trades.length < TRADE_SCAN_LIMIT);
    if (!result.ok && !u.flagged) {
      flagged++;
      u.flagged = true;
      u.flaggedReason = result.reason;
      await repo.patchUser(u.id, { flagged: true, flaggedReason: result.reason });
      await audit('system', 'account.flag', u.id, { email: u.email, reason: result.reason });
    } else if (result.ok && u.flagged) {
      cleared++;
      u.flagged = false;
      await repo.patchUser(u.id, { flagged: false, flaggedReason: '' });
    }
  }
  const lb = computeLeaderboard(users, m);
  await fs.putDoc('leaderboard', 'current', { ...lb, auditedAt: startedAt });
  return { users: users.length, checked, flagged, cleared, ranked: lb.rows.length };
}

async function runNewsImpact() {
  const m = await getMarket(true);
  if (!m.state.settings.newsImpact) return 'disabled in admin settings';
  const news = await getNews({ force: true, disabled: m.state.settings.disabledNewsSources });
  const now = Date.now();
  const signals = [...newsSignals(news.items, now - 86_400_000)]
    .filter(([sym, s]) => s.mentions >= 2 && Math.abs(s.sentiment) >= 0.05 && m.map.has(sym) && !m.map.get(sym)!.hidden)
    .sort((a, b) => b[1].mentions - a[1].mentions)
    .slice(0, 12);
  const created: Adjustment[] = [];
  for (const [symbol, s] of signals) {
    // A temporary move: drift toward the news reaction over 6h, then fade back.
    const pct = Math.max(-0.08, Math.min(0.08, s.sentiment * Math.log1p(s.mentions) * 0.03));
    const f = 1 + pct;
    created.push(
      { id: newId('adj_'), symbol, kind: 'glide', start: now, end: now + 6 * 3_600_000, factor: f, by: NEWS_ENGINE, createdAt: now },
      { id: newId('adj_'), symbol, kind: 'glide', start: now + 18 * 3_600_000, end: now + 30 * 3_600_000, factor: 1 / f, by: NEWS_ENGINE, createdAt: now },
    );
  }
  if (created.length) {
    await updateMarket((st) => {
      st.adjustments.push(...created);
      const engine = st.adjustments.filter((x) => x.by === NEWS_ENGINE).sort((a, b) => b.createdAt - a.createdAt);
      if (engine.length > MAX_NEWS_ADJUSTMENTS) {
        const drop = new Set(engine.slice(MAX_NEWS_ADJUSTMENTS).map((x) => x.id));
        st.adjustments = st.adjustments.filter((x) => !drop.has(x.id));
      }
    });
  }
  return { assets: signals.length, stories: news.items.length };
}

async function runBackup() {
  const file = process.env.BACKUP_FILE;
  if (!file) throw new Error('BACKUP_FILE is not set');
  const data = await getRepo().exportAll();
  writeFileSync(file, JSON.stringify(data));
  return { users: data.users.length, orders: data.orders.length, trades: data.trades.length };
}

async function main() {
  const tasks = process.argv.slice(2) as Task[];
  if (!tasks.length) throw new Error('Name at least one task: match, audit, news-impact, backup');
  const fs = initJobRepo({ required: true })!;
  const summary: Record<string, unknown> = {};
  let failed = false;
  for (const task of tasks) {
    try {
      if (task === 'match') summary.match = await runMatch();
      else if (task === 'audit') summary.audit = await runAudit(fs);
      else if (task === 'news-impact') summary.newsImpact = await runNewsImpact();
      else if (task === 'backup') summary.backup = await runBackup();
      else throw new Error(`Unknown task ${task}`);
    } catch (e) {
      failed = true;
      summary[task] = { error: e instanceof Error ? e.message : String(e) };
      console.error(`[${task}]`, e);
    }
  }
  await audit('system', `jobs.${tasks.join('+')}`, undefined, summary);
  console.log(JSON.stringify(summary, null, 2));
  if (failed) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
