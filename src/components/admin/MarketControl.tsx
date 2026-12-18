'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/client/api';
import { priceAt } from '@/lib/market/engine';
import { clsx, fmtDateTime, fmtPct, fmtPrice } from '@/lib/market/format';
import type { Adjustment } from '@/lib/market/types';
import { useMarket, useNow } from '../providers/market';
import { useToast } from '../providers/toast';
import { TradingChart } from '../TradingChart';
import { AssetIcon, Badge, Button, Empty, Field, inputClass, Panel, Tabs } from '../ui';

type Mode = 'shift' | 'glide' | 'correction' | 'volatility';

const toLocalInput = (ms: number) => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const KIND_LABEL: Record<Adjustment['kind'], string> = { shift: 'Set price', glide: 'Steer', correction: 'Correction', volatility: 'Volatility' };

export function MarketControl() {
  const { assets, map, adj, serverNow, refresh } = useMarket();
  const now = useNow();
  const toast = useToast();
  const [symbol, setSymbol] = useState('CHATGPT');
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<Mode>('shift');
  const [target, setTarget] = useState('');
  const [duration, setDuration] = useState(60);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [pct, setPct] = useState('-5');
  const [volMult, setVolMult] = useState(2);
  const [volDur, setVolDur] = useState(240);
  const [note, setNote] = useState('');
  const [publicNote, setPublicNote] = useState('');
  const [preview, setPreview] = useState<Adjustment[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState<Adjustment[]>([]);
  const [showAll, setShowAll] = useState(false);
  const a = map.get(symbol);
  const current = a && now ? priceAt(a, now, adj.get(symbol)) : NaN;

  const [listVersion, setListVersion] = useState(0);
  const loadList = useCallback(() => setListVersion((v) => v + 1), []);
  useEffect(() => {
    let alive = true;
    api<{ adjustments: Adjustment[] }>('/api/admin/adjustments')
      .then((r) => alive && setList(r.adjustments))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [listVersion]);

  const changeSymbol = (s: string) => {
    setSymbol(s);
    setPreview(null);
    setTarget('');
  };
  const changeMode = (m: Mode) => {
    setMode(m);
    setPreview(null);
    setTarget('');
    if (m === 'correction') {
      const t = serverNow();
      setFrom(toLocalInput(t - 2 * 3_600_000));
      setTo(toLocalInput(t - 3_600_000));
    }
  };

  const build = (): Adjustment | null => {
    const t = serverNow();
    const base = { id: 'preview', symbol, by: 'preview', createdAt: t };
    if (!(current > 0)) return null;
    if (mode === 'shift' || mode === 'glide') {
      const tp = Number(target);
      if (!(tp > 0)) return null;
      return mode === 'shift' ? { ...base, kind: 'shift', start: t, factor: tp / current } : { ...base, kind: 'glide', start: t, end: t + duration * 60_000, factor: tp / current };
    }
    if (mode === 'correction') {
      const f = Date.parse(from);
      const e = Date.parse(to);
      const p = Number(pct);
      if (!(e > f) || !Number.isFinite(p)) return null;
      return { ...base, kind: 'correction', start: f, end: e, factor: 1 + p / 100 };
    }
    return { ...base, kind: 'volatility', start: t, end: volDur ? t + volDur * 60_000 : undefined, vol: volMult };
  };

  const doPreview = () => {
    const x = build();
    if (!x) return toast({ kind: 'error', title: 'Fill in the fields to preview' });
    setPreview([x]);
  };

  const apply = async () => {
    const x = build();
    if (!x) return toast({ kind: 'error', title: 'Fill in the fields first' });
    const body: Record<string, unknown> = { kind: mode, symbol, note: note || undefined, publicNote: publicNote || undefined };
    if (mode === 'shift') body.targetPrice = Number(target);
    if (mode === 'glide') Object.assign(body, { targetPrice: Number(target), durationMinutes: duration });
    if (mode === 'correction') Object.assign(body, { from: Date.parse(from), to: Date.parse(to), percent: Number(pct) });
    if (mode === 'volatility') Object.assign(body, { multiplier: volMult, durationMinutes: volDur || undefined });
    setBusy(true);
    try {
      const r = await api<{ priceBefore: number; priceAfter: number }>('/api/admin/adjustments', { body });
      toast({ kind: 'success', title: `${KIND_LABEL[mode]} applied to ${symbol}`, desc: mode === 'shift' ? `£${fmtPrice(r.priceBefore)} → £${fmtPrice(r.priceAfter)}` : undefined });
      setPreview(null);
      setNote('');
      setPublicNote('');
      loadList();
      await refresh();
    } catch (e) {
      toast({ kind: 'error', title: 'Adjustment failed', desc: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm('Remove this adjustment? The chart will be recomputed as if it never happened.')) return;
    try {
      await api(`/api/admin/adjustments/${id}`, { method: 'DELETE' });
      toast({ kind: 'info', title: 'Adjustment removed' });
      loadList();
      await refresh();
    } catch (e) {
      toast({ kind: 'error', title: 'Remove failed', desc: e instanceof Error ? e.message : undefined });
    }
  };

  const toggleHalt = async () => {
    if (!a) return;
    try {
      await api('/api/admin/assets', { method: 'PATCH', body: { symbol, patch: { halted: !a.halted } } });
      toast({ kind: 'info', title: a.halted ? `${symbol} trading resumed` : `${symbol} trading halted` });
      await refresh();
    } catch (e) {
      toast({ kind: 'error', title: 'Update failed', desc: e instanceof Error ? e.message : undefined });
    }
  };

  const options = useMemo(() => {
    const s = search.trim().toLowerCase();
    return assets
      .filter((x) => !s || x.symbol.toLowerCase().includes(s) || x.name.toLowerCase().includes(s) || x.org.toLowerCase().includes(s))
      .sort((x, y) => y.launch - x.launch);
  }, [assets, search]);
  const shown = list.filter((x) => showAll || x.symbol === symbol);
  const previewTarget = preview?.[0] && a ? priceAt(a, Math.max(serverNow(), preview[0].end ?? preview[0].start) + 1, [...(adj.get(symbol) ?? []), ...preview]) : NaN;

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-3">
        <Panel>
          <div className="flex flex-wrap items-center gap-3 px-3 py-2">
            {a ? <AssetIcon symbol={a.symbol} org={a.org} size={28} /> : null}
            <div>
              <div className="font-semibold">
                {symbol}/GBP <span className="text-sm font-normal text-sub">{a?.name}</span>
              </div>
              <div className="num text-xs text-sub">
                Live price <span className="text-ink">£{fmtPrice(current)}</span>
                {a?.halted ? <Badge tone="down" className="ml-2">Halted</Badge> : null}
              </div>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find market…" className="w-40 rounded border border-edge bg-base px-2 py-1 text-xs outline-none focus:border-gold" />
              <select value={symbol} onChange={(e) => changeSymbol(e.target.value)} className="max-w-[220px] rounded border border-edge bg-base px-2 py-1 text-xs">
                {options.map((x) => (
                  <option key={x.symbol} value={x.symbol}>
                    {x.symbol} · {x.name}
                  </option>
                ))}
                {!options.some((x) => x.symbol === symbol) && a ? <option value={symbol}>{symbol}</option> : null}
              </select>
              <Button variant={a?.halted ? 'up' : 'down'} className="px-3 py-1 text-xs" onClick={toggleHalt}>
                {a?.halted ? 'Resume trading' : 'Halt trading'}
              </Button>
            </div>
          </div>
        </Panel>
        <div className="h-[520px] overflow-hidden rounded-md border border-edge/60">
          <TradingChart symbol={symbol} previewAdjustments={preview ?? undefined} prefsKey="aix.admin.chart" defaultTf="5m" compact />
        </div>
        {preview ? (
          <div className="rounded-md border border-gold/40 bg-gold/10 px-3 py-2 text-xs text-gold">
            Previewing the dashed gold line. Expected price after the change: <span className="num font-semibold">£{fmtPrice(previewTarget)}</span>. Nothing is saved until you apply it.
          </div>
        ) : null}
      </div>
      <div className="space-y-3">
        <Panel title="Price control">
          <div className="space-y-3 p-3">
            <Tabs
              size="sm"
              value={mode}
              onChange={changeMode}
              tabs={[
                { id: 'shift', label: 'Set price' },
                { id: 'glide', label: 'Steer chart' },
                { id: 'correction', label: 'Correct history' },
                { id: 'volatility', label: 'Volatility' },
              ]}
            />
            <p className="text-xs leading-relaxed text-sub">
              {mode === 'shift'
                ? 'Instantly correct the price to a new level. The chart continues from the new price.'
                : mode === 'glide'
                  ? 'Move the price smoothly to a target over a period of time.'
                  : mode === 'correction'
                    ? 'Raise or lower the price over a past (or upcoming) window — for example to remove a bad spike.'
                    : 'Make the price calmer (below 1×) or wilder (above 1×) for a while.'}
            </p>
            {mode === 'shift' || mode === 'glide' ? (
              <>
                <Field label="Target price (GBP)">
                  <input className={inputClass} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder={fmtPrice(current)} />
                </Field>
                <div className="flex gap-1">
                  {[-20, -10, -5, 5, 10, 20].map((p) => (
                    <button key={p} onClick={() => setTarget((current * (1 + p / 100)).toFixed(4))} className={clsx('flex-1 rounded border border-edge py-1 text-[11px] hover:border-sub', p < 0 ? 'text-down' : 'text-up')}>
                      {p > 0 ? '+' : ''}
                      {p}%
                    </button>
                  ))}
                </div>
                {target && current > 0 ? <div className="num text-xs text-sub">Change: {fmtPct(Number(target) / current - 1)}</div> : null}
                {mode === 'glide' ? (
                  <Field label="Over">
                    <select className={inputClass} value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                      {[
                        [5, '5 minutes'],
                        [15, '15 minutes'],
                        [60, '1 hour'],
                        [240, '4 hours'],
                        [1440, '1 day'],
                        [10080, '7 days'],
                        [43200, '30 days'],
                      ].map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}
              </>
            ) : mode === 'correction' ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="From">
                    <input type="datetime-local" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
                  </Field>
                  <Field label="To">
                    <input type="datetime-local" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} />
                  </Field>
                </div>
                <Field label="Adjust prices in this window by (%)">
                  <input className={inputClass} inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
                </Field>
              </>
            ) : (
              <>
                <Field label={`Volatility multiplier: ${volMult.toFixed(2)}×`}>
                  <input type="range" min={0} max={5} step={0.05} value={volMult} onChange={(e) => setVolMult(Number(e.target.value))} className="range-gold w-full" />
                </Field>
                <Field label="Duration">
                  <select className={inputClass} value={volDur} onChange={(e) => setVolDur(Number(e.target.value))}>
                    {[
                      [60, '1 hour'],
                      [240, '4 hours'],
                      [1440, '1 day'],
                      [10080, '7 days'],
                      [0, 'Until removed'],
                    ].map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </Field>
              </>
            )}
            <Field label="Internal note (admins only)">
              <input className={inputClass} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Reason for the change" />
            </Field>
            <Field label="Public market notice (optional)" hint="Shown to traders on the market page.">
              <input className={inputClass} value={publicNote} onChange={(e) => setPublicNote(e.target.value)} maxLength={300} />
            </Field>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={doPreview}>
                Preview
              </Button>
              <Button className="flex-1" onClick={apply} disabled={busy}>
                {busy ? 'Applying…' : 'Apply'}
              </Button>
            </div>
            {preview ? (
              <button onClick={() => setPreview(null)} className="w-full text-center text-xs text-sub hover:text-ink">
                Clear preview
              </button>
            ) : null}
          </div>
        </Panel>
        <Panel
          title="Adjustments"
          right={
            <label className="flex items-center gap-1 text-[11px] text-sub">
              <input type="checkbox" className="range-gold" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> All markets
            </label>
          }
          bodyClass="max-h-[420px] overflow-y-auto"
        >
          {shown.length ? (
            <ul>
              {shown.map((x) => (
                <li key={x.id} className="border-b border-edge/40 px-3 py-2 text-xs last:border-0">
                  <div className="flex items-center gap-2">
                    <Badge tone={x.by === 'news-engine' ? 'blue' : 'gold'}>{KIND_LABEL[x.kind]}</Badge>
                    <span className="font-semibold">{x.symbol}</span>
                    <span className="num text-sub">
                      {x.kind === 'volatility' ? `${x.vol}× vol` : x.factor ? fmtPct(x.factor - 1) : ''}
                      {x.toPrice ? ` → £${fmtPrice(x.toPrice)}` : ''}
                    </span>
                    <button onClick={() => remove(x.id)} className="ml-auto text-sub hover:text-down">
                      Remove
                    </button>
                  </div>
                  <div className="mt-0.5 text-faint">
                    {fmtDateTime(x.start)}
                    {x.end ? ` → ${fmtDateTime(x.end)}` : ''} · by {x.by}
                  </div>
                  {x.publicNote || x.note ? <div className="mt-0.5 text-sub">{x.publicNote ? `Public notice: ${x.publicNote}` : x.note}</div> : null}
                  {x.publicNote ? <div className="mt-0.5 text-gold">Notice: {x.publicNote}</div> : null}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No adjustments {showAll ? 'yet' : `on ${symbol}`}.</Empty>
          )}
        </Panel>
      </div>
    </div>
  );
}
