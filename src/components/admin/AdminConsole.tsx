'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client/api';
import { SITE_NAME } from '@/lib/site';
import { CATEGORY_LABEL, CATEGORY_ORDER, type CatalogEntry, type Category } from '@/lib/catalog/types';
import { clsx, fmtCompact, fmtDateTime, fmtGBP, fmtPct, fmtPrice, fmtQty, isDown } from '@/lib/market/format';
import type { Settings } from '@/lib/market/types';
import type { AccountSnapshot, AuditEntry, OrderDoc, PlatformStats, PublicUser, TradeDoc } from '@/lib/core/types';
import type { NewsFeedStatus } from '@/lib/news/types';
import { useMarket, useNow } from '../providers/market';
import { useToast } from '../providers/toast';
import { HoldingsTable, TradesTable } from '../trade/AccountPanel';
import { Badge, Button, Empty, Field, inputClass, Modal, Panel, Spinner, Stat, Tabs } from '../ui';
import { MarketControl } from './MarketControl';

type Tab = 'overview' | 'market' | 'assets' | 'users' | 'orders' | 'settings' | 'backups' | 'audit';

export function AdminConsole() {
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <div className="mx-auto max-w-[1700px] px-3 py-5 md:px-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Admin console</h1>
          <p className="text-sm text-sub">Every change made here is written to the audit log.</p>
        </div>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'market', label: 'Price control' },
            { id: 'assets', label: 'Assets & listings' },
            { id: 'users', label: 'Users' },
            { id: 'orders', label: 'Orders & trades' },
            { id: 'settings', label: 'Settings' },
            { id: 'backups', label: 'Backups' },
            { id: 'audit', label: 'Audit log' },
          ]}
        />
      </div>
      {tab === 'overview' ? <Overview /> : null}
      {tab === 'market' ? <MarketControl /> : null}
      {tab === 'assets' ? <AssetsAdmin /> : null}
      {tab === 'users' ? <UsersAdmin /> : null}
      {tab === 'orders' ? <OrdersAdmin /> : null}
      {tab === 'settings' ? <SettingsAdmin /> : null}
      {tab === 'backups' ? <BackupsAdmin /> : null}
      {tab === 'audit' ? <AuditAdmin /> : null}
    </div>
  );
}

function useLoad<T>(url: string) {
  const [res, setRes] = useState<{ url: string; data: T | null; error: string | null }>({ url, data: null, error: null });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    api<T>(url)
      .then((data) => alive && setRes({ url, data, error: null }))
      .catch((e) => alive && setRes((r) => ({ url, data: r.url === url ? r.data : null, error: e instanceof Error ? e.message : 'Failed to load' })));
    return () => {
      alive = false;
    };
  }, [url, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data: res.url === url ? res.data : null, error: res.error, reload };
}

function Loading({ error }: { error: string | null }) {
  return error ? (
    <Empty>{error}</Empty>
  ) : (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-sub">
      <Spinner /> Loading…
    </div>
  );
}

interface OverviewData {
  users: number;
  platform: PlatformStats;
  openOrders: number;
  recentTrades: TradeDoc[];
  assets: number;
  listed: number;
  halted: string[];
  adjustments: number;
  settings: Settings;
  flagged: number;
  system: {
    storage: string;
    firebaseProject: string | null;
    adminEmails: number;
    lastJobAt: number | null;
    lastJob: { action: string; details: Record<string, unknown> } | null;
    newsFetchedAt: number | null;
    newsFeedsOk: number;
    newsFeeds: number;
  };
}

function Overview() {
  const { data, error } = useLoad<OverviewData>('/api/admin/overview');
  const now = useNow();
  if (!data) return <Loading error={error} />;
  const s = data.system;
  const jobAgeH = s.lastJobAt && now ? (now - s.lastJobAt) / 3_600_000 : Infinity;
  const checks: [string, boolean, string][] = [
    ['Database', s.storage === 'firebase', s.storage === 'firebase' ? `Firebase · ${s.firebaseProject}` : 'This browser only (local mode) — add the Firebase config'],
    ['Admin accounts', s.adminEmails > 0, `${s.adminEmails} email(s) in src/config/site.json`],
    ['Scheduled jobs', jobAgeH < 30, s.lastJobAt ? `Last run ${fmtDateTime(s.lastJobAt)} (${s.lastJob?.action.replace('jobs.', '')})` : 'Not run yet — GitHub Actions “Jobs” workflow'],
    ['News feeds', s.newsFeedsOk > 0, s.newsFetchedAt ? `${s.newsFeedsOk}/${s.newsFeeds} sources · built ${fmtDateTime(s.newsFetchedAt)}` : 'Not built yet — refreshed hourly by GitHub Actions'],
    ['Flagged accounts', data.flagged === 0, data.flagged ? `${data.flagged} account(s) failed the nightly balance check` : 'None'],
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
        <Stat label="Registered traders" value={data.users} />
        <Stat label="Trades executed" value={data.platform.tradeCount.toLocaleString('en-GB')} />
        <Stat label="Traded volume" value={fmtCompact(data.platform.volume)} />
        <Stat label="Commission collected" value={fmtGBP(data.platform.feesCollected, 2)} sub={<span className="text-sub">at {(data.settings.feeRate * 100).toFixed(2)}% per trade (demo)</span>} />
        <Stat label="Open orders" value={data.openOrders} />
        <Stat label="Markets listed" value={`${data.listed} / ${data.assets}`} sub={<span className="text-sub">{data.adjustments} price adjustments</span>} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="System status">
          <ul className="divide-y divide-edge/40">
            {checks.map(([k, ok, v]) => (
              <li key={k} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className={clsx('h-2 w-2 rounded-full', ok ? 'bg-up' : 'bg-gold')} />
                <span className="w-44 text-sub">{k}</span>
                <span className="text-ink">{v}</span>
              </li>
            ))}
          </ul>
          {data.settings.tradingHalted ? <div className="m-3 rounded bg-down/15 px-3 py-2 text-xs text-down">Exchange-wide trading halt is ON.</div> : null}
          {data.halted.length ? <div className="m-3 text-xs text-sub">Halted markets: {data.halted.join(', ')}</div> : null}
        </Panel>
        <Panel title="Latest trades on the exchange" bodyClass="max-h-[340px] overflow-auto">
          <TradesTable rows={data.recentTrades} />
        </Panel>
      </div>
    </div>
  );
}

function AssetsAdmin() {
  const { state, refresh } = useMarket();
  const allAssets = useMarket().assets;
  const toast = useToast();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<string | null>(null);
  const [listing, setListing] = useState(false);
  const hiddenSyms = Object.entries(state.overrides).filter(([, o]) => o.hidden).map(([s]) => s);
  const rows = allAssets.filter((a) => {
    const s = q.trim().toLowerCase();
    return !s || a.symbol.toLowerCase().includes(s) || a.name.toLowerCase().includes(s) || a.org.toLowerCase().includes(s);
  });
  const unhide = async (symbol: string) => {
    await api('/api/admin/assets', { method: 'PATCH', body: { symbol, patch: { hidden: false } } });
    toast({ kind: 'success', title: `${symbol} is listed again` });
    await refresh();
  };
  return (
    <Panel
      title={`${allAssets.length} listed markets`}
      right={
        <div className="flex items-center gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="w-48 rounded border border-edge bg-base px-2 py-1 text-xs outline-none focus:border-gold" />
          <Button className="px-3 py-1 text-xs" onClick={() => setListing(true)}>
            + List new model
          </Button>
        </div>
      }
    >
      {hiddenSyms.length ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-edge/60 px-3 py-2 text-xs text-sub">
          Delisted:
          {hiddenSyms.map((s) => (
            <button key={s} onClick={() => unhide(s)} className="rounded bg-hover px-2 py-0.5 text-ink hover:text-gold" title="Relist">
              {s} ↺
            </button>
          ))}
        </div>
      ) : null}
      <div className="max-h-[640px] overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-panel text-faint">
            <tr>
              {['Symbol', 'Name', 'Developer', 'Released', 'Category', 'Base price', 'Daily vol.', 'Peak popularity', 'Status', ''].map((h) => (
                <th key={h} className="px-3 py-2 text-left font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.symbol} className="border-t border-edge/40 hover:bg-raised/50">
                <td className="px-3 py-1.5 font-semibold">{a.symbol}</td>
                <td className="px-3 py-1.5">{a.name}</td>
                <td className="px-3 py-1.5 text-sub">{a.org}</td>
                <td className="px-3 py-1.5 text-sub">{a.released}</td>
                <td className="px-3 py-1.5">{CATEGORY_LABEL[a.category]}</td>
                <td className="num px-3 py-1.5">£{fmtPrice(a.base)}</td>
                <td className="num px-3 py-1.5">{(a.vol * 100).toFixed(2)}%</td>
                <td className="num px-3 py-1.5">{a.hype}</td>
                <td className="px-3 py-1.5">
                  {a.halted ? <Badge tone="down">Halted</Badge> : <Badge tone="up">Trading</Badge>} {a.custom ? <Badge tone="gold">Custom</Badge> : null}
                </td>
                <td className="px-3 py-1.5 text-right">
                  <button onClick={() => setEdit(a.symbol)} className="text-gold hover:underline">
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edit ? <EditAsset symbol={edit} onClose={() => setEdit(null)} /> : null}
      {listing ? <NewListing onClose={() => setListing(false)} /> : null}
    </Panel>
  );
}

function EditAsset({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const { map, refresh } = useMarket();
  const toast = useToast();
  const a = map.get(symbol)!;
  const [f, setF] = useState({ name: a.name, desc: a.desc, category: a.category, base: String(a.base), vol: String(a.vol * 100), elasticity: String(a.elasticity), hype: String(a.hype), halted: a.halted, hidden: a.hidden });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/admin/assets', {
        method: 'PATCH',
        body: {
          symbol,
          patch: { name: f.name, desc: f.desc, category: f.category, base: Number(f.base), vol: Number(f.vol) / 100, elasticity: Number(f.elasticity), hype: Number(f.hype), halted: f.halted, hidden: f.hidden },
        },
      });
      toast({ kind: 'success', title: `${symbol} updated` });
      await refresh();
      onClose();
    } catch (e) {
      toast({ kind: 'error', title: 'Update failed', desc: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Edit ${symbol}`} wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Name">
          <input className={inputClass} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Category">
          <select className={inputClass} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Category })}>
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        <div className="md:col-span-2">
          <Field label="Description">
            <textarea className={inputClass} rows={2} value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} />
          </Field>
        </div>
        <Field label="Base price at popularity 50 (GBP)" hint="Rescales the whole price history.">
          <input className={inputClass} value={f.base} onChange={(e) => setF({ ...f, base: e.target.value })} />
        </Field>
        <Field label="Daily volatility (%)">
          <input className={inputClass} value={f.vol} onChange={(e) => setF({ ...f, vol: e.target.value })} />
        </Field>
        <Field label="Popularity elasticity" hint="How strongly price follows popularity (default 1.1).">
          <input className={inputClass} value={f.elasticity} onChange={(e) => setF({ ...f, elasticity: e.target.value })} />
        </Field>
        <Field label="Peak popularity (1–100)">
          <input className={inputClass} value={f.hype} onChange={(e) => setF({ ...f, hype: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="range-gold" checked={f.halted} onChange={(e) => setF({ ...f, halted: e.target.checked })} /> Trading halted
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="range-gold" checked={f.hidden} onChange={(e) => setF({ ...f, hidden: e.target.checked })} /> Delisted (hidden from traders)
        </label>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save} disabled={busy}>
          Save changes
        </Button>
      </div>
    </Modal>
  );
}

function NewListing({ onClose }: { onClose: () => void }) {
  const { refresh } = useMarket();
  const toast = useToast();
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ symbol: '', name: '', org: '', released: today, category: 'llm' as Category, kind: 'model' as CatalogEntry['kind'], open: false, desc: '', hype: '50', base: '', aliases: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/admin/assets', {
        body: {
          symbol: f.symbol.toUpperCase(),
          name: f.name,
          org: f.org,
          released: f.released,
          category: f.category,
          kind: f.kind,
          open: f.open,
          desc: f.desc,
          hype: Number(f.hype),
          base: f.base ? Number(f.base) : undefined,
          aliases: f.aliases ? f.aliases.split(',').map((s) => s.trim()).filter((s) => s.length >= 3) : undefined,
        },
      });
      toast({ kind: 'success', title: `${f.symbol.toUpperCase()} listed`, desc: 'It is now tradable on the exchange.' });
      await refresh();
      onClose();
    } catch (e) {
      toast({ kind: 'error', title: 'Listing failed', desc: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="List a new AI model or tool" wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Ticker symbol" hint="2–10 letters/digits, e.g. GPT7">
          <input className={inputClass} value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value.toUpperCase() })} maxLength={10} />
        </Field>
        <Field label="Name">
          <input className={inputClass} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Developer">
          <input className={inputClass} value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })} />
        </Field>
        <Field label="Release date" hint="YYYY-MM-DD (or YYYY-MM)">
          <input className={inputClass} value={f.released} onChange={(e) => setF({ ...f, released: e.target.value })} />
        </Field>
        <Field label="Category">
          <select className={inputClass} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as Category })}>
            {CATEGORY_ORDER.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Type">
          <select className={inputClass} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as CatalogEntry['kind'] })}>
            <option value="model">Model</option>
            <option value="product">Product / app</option>
            <option value="framework">Framework / tool</option>
            <option value="milestone">Milestone</option>
          </select>
        </Field>
        <div className="md:col-span-2">
          <Field label="Short description">
            <textarea className={inputClass} rows={2} value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} maxLength={300} />
          </Field>
        </div>
        <Field label="Expected peak popularity (1–100)">
          <input className={inputClass} value={f.hype} onChange={(e) => setF({ ...f, hype: e.target.value })} />
        </Field>
        <Field label="Base price (optional, GBP)">
          <input className={inputClass} value={f.base} onChange={(e) => setF({ ...f, base: e.target.value })} />
        </Field>
        <Field label="News keywords (comma-separated, optional)">
          <input className={inputClass} value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} placeholder="e.g. gpt-7, openai gpt-7" />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="range-gold" checked={f.open} onChange={(e) => setF({ ...f, open: e.target.checked })} /> Open weights
        </label>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={save} disabled={busy || !f.symbol || !f.name || !f.org || !f.desc}>
          List on exchange
        </Button>
      </div>
    </Modal>
  );
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  createdAt: number;
  lastLoginAt: number | null;
  cash: number;
  equity: number;
  returnPct: number;
  trades: number;
  feesPaid: number;
  openOrders: number;
  resets: number;
}

function UsersAdmin() {
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const { data, error, reload } = useLoad<{ users: UserRow[]; total: number }>(`/api/admin/users?q=${encodeURIComponent(query)}`);
  const [sel, setSel] = useState<string | null>(null);
  return (
    <Panel
      title={data ? `${data.total} accounts` : 'Accounts'}
      right={
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(q);
          }}
          className="flex gap-2"
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email or name" className="w-56 rounded border border-edge bg-base px-2 py-1 text-xs outline-none focus:border-gold" />
          <Button className="px-3 py-1 text-xs">Search</Button>
        </form>
      }
    >
      {!data ? (
        <Loading error={error} />
      ) : data.users.length ? (
        <div className="max-h-[640px] overflow-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-panel text-faint">
              <tr>
                {['Name', 'Email', 'Role', 'Status', 'Joined', 'Last login', 'Cash', 'Equity', 'Return', 'Trades', 'Commission', ''].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.users.map((u) => (
                <tr key={u.id} className="border-t border-edge/40 hover:bg-raised/50">
                  <td className="px-3 py-1.5 font-medium">{u.name}</td>
                  <td className="px-3 py-1.5 text-sub">{u.email}</td>
                  <td className="px-3 py-1.5">{u.role === 'admin' ? <Badge tone="gold">Admin</Badge> : 'Trader'}</td>
                  <td className="px-3 py-1.5">{u.status === 'active' ? <span className="text-up">Active</span> : <span className="text-down">Suspended</span>}</td>
                  <td className="px-3 py-1.5 text-sub">{new Date(u.createdAt).toLocaleDateString('en-GB')}</td>
                  <td className="px-3 py-1.5 text-sub">{u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : '—'}</td>
                  <td className="num px-3 py-1.5">{fmtGBP(u.cash)}</td>
                  <td className="num px-3 py-1.5">{fmtGBP(u.equity)}</td>
                  <td className={clsx('num px-3 py-1.5', isDown(u.returnPct) ? 'text-down' : 'text-up')}>{fmtPct(u.returnPct)}</td>
                  <td className="num px-3 py-1.5">{u.trades}</td>
                  <td className="num px-3 py-1.5">{fmtGBP(u.feesPaid, 4)}</td>
                  <td className="px-3 py-1.5 text-right">
                    <button onClick={() => setSel(u.id)} className="text-gold hover:underline">
                      Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No accounts found.</Empty>
      )}
      {sel ? (
        <UserDetail
          id={sel}
          onClose={() => {
            setSel(null);
            void reload();
          }}
        />
      ) : null}
    </Panel>
  );
}

function UserDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error, reload } = useLoad<{
    user: PublicUser & { lastLoginAt: number | null; tradeCount: number; volume: number; feesPaid: number };
    account: AccountSnapshot;
    openOrders: OrderDoc[];
    trades: TradeDoc[];
  }>(`/api/admin/users/${id}`);
  const toast = useToast();
  const [amount, setAmount] = useState('100');
  const act = async (action: string, extra: Record<string, unknown> = {}, confirmMsg?: string) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    try {
      await api(`/api/admin/users/${id}`, { method: 'PATCH', body: { action, ...extra } });
      toast({ kind: 'success', title: 'Done', desc: action });
      await reload();
    } catch (e) {
      toast({ kind: 'error', title: 'Action failed', desc: e instanceof Error ? e.message : undefined });
    }
  };
  const cancelOrder = async (o: OrderDoc) => {
    try {
      await api(`/api/admin/orders/${o.id}?uid=${o.userId}`, { method: 'DELETE' });
      toast({ kind: 'info', title: 'Order cancelled' });
      await reload();
    } catch (e) {
      toast({ kind: 'error', title: 'Cancel failed', desc: e instanceof Error ? e.message : undefined });
    }
  };
  return (
    <Modal open onClose={onClose} title={data ? `${data.user.name} · ${data.user.email}` : 'Account'} wide>
      {!data ? (
        <Loading error={error} />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-4">
            <Stat label="Equity" value={fmtGBP(data.account.equity)} />
            <Stat label="Cash" value={fmtGBP(data.account.cash)} />
            <Stat label="Return" value={<span className={isDown(data.account.returnPct) ? 'text-down' : 'text-up'}>{fmtPct(data.account.returnPct)}</span>} />
            <Stat label="Commission paid" value={fmtGBP(data.user.feesPaid, 4)} />
          </div>
          <div className="flex flex-wrap items-end gap-2 rounded-md border border-edge/60 p-3">
            <Field label="Demo funds (GBP)">
              <input className={`${inputClass} w-32`} value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <Button variant="up" className="px-3 py-2 text-xs" onClick={() => act('credit', { amount: Number(amount) })}>
              Credit
            </Button>
            <Button variant="down" className="px-3 py-2 text-xs" onClick={() => act('debit', { amount: Number(amount) })}>
              Debit
            </Button>
            <span className="mx-1 h-8 w-px bg-edge" />
            <Button variant="outline" className="px-3 py-2 text-xs" onClick={() => act('reset', {}, 'Reset this account to the starting balance?')}>
              Reset account
            </Button>
            {data.user.status === 'active' ? (
              <Button variant="outline" className="px-3 py-2 text-xs text-down" onClick={() => act('suspend', {}, 'Suspend this account? The user is logged out everywhere.')}>
                Suspend
              </Button>
            ) : (
              <Button variant="outline" className="px-3 py-2 text-xs text-up" onClick={() => act('activate')}>
                Reactivate
              </Button>
            )}
            {data.user.role === 'admin' ? <span className="self-center rounded bg-gold/15 px-2 py-1 text-xs text-gold">Admin</span> : null}
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-sub">Holdings</div>
            <div className="max-h-48 overflow-auto rounded border border-edge/60">
              <HoldingsTable rows={data.account.holdings} />
            </div>
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-sub">Open orders</div>
            {data.openOrders.length ? (
              <ul className="rounded border border-edge/60 text-xs">
                {data.openOrders.map((o) => (
                  <li key={o.id} className="flex items-center gap-3 border-b border-edge/40 px-3 py-1.5 last:border-0">
                    <span className={o.side === 'buy' ? 'text-up' : 'text-down'}>{o.side}</span>
                    <span>{o.symbol}</span>
                    <span className="num">
                      {fmtQty(o.qty)} @ £{fmtPrice(o.price)}
                    </span>
                    <span className="text-sub">{o.type}</span>
                    <button onClick={() => cancelOrder(o)} className="ml-auto text-gold hover:underline">
                      Cancel
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="text-xs text-faint">None</div>
            )}
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold text-sub">Recent trades</div>
            <div className="max-h-56 overflow-auto rounded border border-edge/60">
              <TradesTable rows={data.trades} />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

function OrdersAdmin() {
  const { data, error, reload } = useLoad<{ openOrders: OrderDoc[]; trades: TradeDoc[]; users: Record<string, { email: string; name: string }> }>('/api/admin/orders');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const cancel = async (o: OrderDoc) => {
    if (!confirm(`Cancel ${o.side} ${o.symbol} order?`)) return;
    try {
      await api(`/api/admin/orders/${o.id}?uid=${o.userId}`, { method: 'DELETE' });
      toast({ kind: 'info', title: 'Order cancelled' });
      await reload();
    } catch (e) {
      toast({ kind: 'error', title: 'Cancel failed', desc: e instanceof Error ? e.message : undefined });
    }
  };
  const match = async () => {
    setBusy(true);
    try {
      const r = await api<{ users: number; fills: number }>('/api/admin/match', { body: {} });
      toast({ kind: 'success', title: 'Matching complete', desc: `${r.fills} fills across ${r.users} accounts` });
      await reload();
    } catch (e) {
      toast({ kind: 'error', title: 'Matching failed', desc: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <Loading error={error} />;
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel
        title={`Open orders (${data.openOrders.length})`}
        right={
          <Button className="px-3 py-1 text-xs" onClick={match} disabled={busy}>
            {busy ? 'Matching…' : 'Run matching now'}
          </Button>
        }
        bodyClass="max-h-[620px] overflow-auto"
      >
        {data.openOrders.length ? (
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-panel text-faint">
              <tr>
                {['Placed', 'Trader', 'Pair', 'Type', 'Side', 'Price', 'Amount', ''].map((h) => (
                  <th key={h} className="px-3 py-2 text-left font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.openOrders.map((o) => (
                <tr key={o.id} className="border-t border-edge/40">
                  <td className="px-3 py-1.5 text-sub">{fmtDateTime(o.createdAt)}</td>
                  <td className="px-3 py-1.5">{data.users[o.userId]?.email ?? o.userId}</td>
                  <td className="px-3 py-1.5">{o.symbol}</td>
                  <td className="px-3 py-1.5">{o.type}</td>
                  <td className={clsx('px-3 py-1.5', o.side === 'buy' ? 'text-up' : 'text-down')}>{o.side}</td>
                  <td className="num px-3 py-1.5">{fmtPrice(o.price)}</td>
                  <td className="num px-3 py-1.5">{fmtQty(o.qty)}</td>
                  <td className="px-3 py-1.5 text-right">
                    <button onClick={() => cancel(o)} className="text-gold hover:underline">
                      Cancel
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No open orders on the exchange.</Empty>
        )}
      </Panel>
      <Panel title="Trade tape (latest 300)" bodyClass="max-h-[620px] overflow-auto">
        <TradesTable rows={data.trades} />
      </Panel>
    </div>
  );
}

function SettingsAdmin() {
  const { data, error, reload } = useLoad<{ settings: Settings; newsSources: { id: string; name: string; category: string; kind: string }[] }>('/api/admin/settings');
  if (!data) return <Loading error={error} />;
  return <SettingsForm key={JSON.stringify(data.settings)} data={data} reload={reload} />;
}

function SettingsForm({ data, reload }: { data: { settings: Settings; newsSources: { id: string; name: string; category: string; kind: string }[] }; reload: () => void }) {
  const { refresh } = useMarket();
  const toast = useToast();
  const [f, setF] = useState(() => ({
    fee: String(+(data.settings.feeRate * 100).toFixed(4)),
    start: String(data.settings.startingBalance),
    min: String(data.settings.minOrderGBP),
    halted: data.settings.tradingHalted,
    newsImpact: data.settings.newsImpact,
    text: data.settings.announcement?.text ?? '',
    level: (data.settings.announcement?.level ?? 'info') as 'info' | 'warn',
    active: data.settings.announcement?.active ?? false,
    disabled: data.settings.disabledNewsSources ?? [],
  }));
  const [feeds, setFeeds] = useState<NewsFeedStatus[] | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api('/api/admin/settings', {
        method: 'PATCH',
        body: {
          feeRate: Number(f.fee) / 100,
          startingBalance: Number(f.start),
          minOrderGBP: Number(f.min),
          tradingHalted: f.halted,
          newsImpact: f.newsImpact,
          announcement: { text: f.text, level: f.level, active: f.active },
          disabledNewsSources: f.disabled,
        },
      });
      toast({ kind: 'success', title: 'Settings saved' });
      await refresh();
      reload();
    } catch (e) {
      toast({ kind: 'error', title: 'Save failed', desc: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  const refreshNews = async () => {
    setFeeds(null);
    try {
      const r = await api<{ feeds: NewsFeedStatus[]; items: number; fetchedAt: number }>('/api/admin/news', { body: {} });
      setFeeds(r.feeds);
      toast({
        kind: 'success',
        title: `${r.items} stories loaded`,
        desc: r.fetchedAt ? `Built ${fmtDateTime(r.fetchedAt)}. GitHub Actions rebuilds the news every hour.` : 'GitHub Actions builds the news every hour.',
      });
    } catch (e) {
      toast({ kind: 'error', title: 'News refresh failed', desc: e instanceof Error ? e.message : undefined });
    }
  };
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      <Panel title="Trading">
        <div className="grid gap-3 p-4 md:grid-cols-3">
          <Field label="Commission per trade (%)" hint="0.1 = 0.1% of every buy and sell">
            <input className={inputClass} value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} />
          </Field>
          <Field label="Demo funds for new accounts (GBP)">
            <input className={inputClass} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          </Field>
          <Field label="Minimum order (GBP)">
            <input className={inputClass} value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 text-sm md:col-span-3">
            <input type="checkbox" className="range-gold" checked={f.halted} onChange={(e) => setF({ ...f, halted: e.target.checked })} />
            <span>
              <span className="font-semibold text-down">Halt all trading</span> <span className="text-sub">(exchange-wide circuit breaker)</span>
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm md:col-span-3">
            <input type="checkbox" className="range-gold" checked={f.newsImpact} onChange={(e) => setF({ ...f, newsImpact: e.target.checked })} />
            <span>
              News-driven moves <span className="text-sub">(the daily job nudges prices of heavily covered models by up to ±8% for a day)</span>
            </span>
          </label>
        </div>
      </Panel>
      <Panel title="Announcement banner">
        <div className="space-y-3 p-4">
          <Field label="Message">
            <input className={inputClass} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} maxLength={400} />
          </Field>
          <div className="flex items-center gap-4 text-sm">
            <select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value as 'info' | 'warn' })} className="rounded border border-edge bg-base px-2 py-1.5">
              <option value="info">Info (blue)</option>
              <option value="warn">Warning (gold)</option>
            </select>
            <label className="flex items-center gap-2">
              <input type="checkbox" className="range-gold" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Show banner
            </label>
          </div>
        </div>
      </Panel>
      <Panel title="News sources" right={<Button variant="outline" className="px-3 py-1 text-xs" onClick={refreshNews}>Refresh news now</Button>} className="xl:col-span-2">
        <div className="grid gap-1 p-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.newsSources.map((s) => {
            const st = feeds?.find((x) => x.id === s.id);
            return (
              <label key={s.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-raised">
                <input
                  type="checkbox"
                  className="range-gold"
                  checked={!f.disabled.includes(s.id)}
                  onChange={(e) => setF({ ...f, disabled: e.target.checked ? f.disabled.filter((x) => x !== s.id) : [...f.disabled, s.id] })}
                />
                <span className="truncate">{s.name}</span>
                {st ? <span className={clsx('ml-auto text-[11px]', st.ok ? 'text-up' : 'text-down')}>{st.ok ? `${st.items} items` : st.error}</span> : null}
              </label>
            );
          })}
        </div>
      </Panel>
      <div className="xl:col-span-2">
        <Button onClick={save} disabled={busy} className="px-6">
          {busy ? 'Saving…' : 'Save settings'}
        </Button>
      </div>
    </div>
  );
}

function BackupsAdmin() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const data = await api<{ exportedAt: number; users: unknown[] }>('/api/admin/backups/export');
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = SITE_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'site';
      a.href = url;
      a.download = `${slug}-backup-${new Date(data.exportedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast({ kind: 'success', title: 'Backup downloaded', desc: `${data.users.length} accounts with their orders and trades.` });
    } catch (e) {
      toast({ kind: 'error', title: 'Backup failed', desc: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      title="Backups"
      right={
        <Button className="px-3 py-1 text-xs" onClick={download} disabled={busy}>
          {busy ? 'Preparing…' : 'Download a copy'}
        </Button>
      }
    >
      <div className="space-y-2 p-4 text-sm text-sub">
        <p>
          <span className="font-semibold text-ink">Download a copy</span> saves a full JSON backup of every account, order, trade, setting and audit entry to your computer. Keep it
          somewhere private: it contains e-mail addresses.
        </p>
        <p>
          Automatic nightly backups run in GitHub Actions (the “Jobs” workflow). They are encrypted with your <code className="text-ink">BACKUP_PASSPHRASE</code> secret and kept for 30 days as
          a workflow artifact.
        </p>
      </div>
    </Panel>
  );
}

function AuditAdmin() {
  const { data, error } = useLoad<{ entries: AuditEntry[] }>('/api/admin/audit?limit=500');
  if (!data) return <Loading error={error} />;
  return (
    <Panel title="Audit log" bodyClass="max-h-[700px] overflow-auto">
      {data.entries.length ? (
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-panel text-faint">
            <tr>
              {['Time', 'Actor', 'Action', 'Target', 'Details'].map((h) => (
                <th key={h} className="px-3 py-2 text-left font-normal">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.entries.map((e) => (
              <tr key={e.id} className="border-t border-edge/40 align-top">
                <td className="whitespace-nowrap px-3 py-1.5 text-sub">{fmtDateTime(e.ts)}</td>
                <td className="px-3 py-1.5">{e.actorEmail}</td>
                <td className="px-3 py-1.5 font-medium text-gold">{e.action}</td>
                <td className="px-3 py-1.5">{e.target ?? '—'}</td>
                <td className="max-w-[560px] break-words px-3 py-1.5 font-mono text-[11px] text-sub">{e.details ? JSON.stringify(e.details) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <Empty>No entries yet.</Empty>
      )}
    </Panel>
  );
}
