'use client';

import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Asset } from '@/lib/market/assets';
import { buildCandles, popularity, popularitySeries, priceAt, TICK_MS } from '@/lib/market/engine';
import { clsx, fmtCompact, fmtPct, fmtPrice, isDown, priceDecimals } from '@/lib/market/format';
import { bollinger, ema, heikinAshi, macd, rsi, sma, vwap } from '@/lib/market/indicators';
import { TIMEFRAMES, tfSeconds, type Adjustment, type Candle, type Timeframe } from '@/lib/market/types';
import { useStoredJSON } from '@/hooks/useClientState';
import { useMarket } from './providers/market';

export type ChartType = 'candles' | 'bars' | 'heikin' | 'line' | 'area';
export type IndicatorId = 'volume' | 'ma7' | 'ma25' | 'ma99' | 'ema20' | 'bb' | 'vwap' | 'rsi' | 'macd' | 'pop';

const INDICATORS: { id: IndicatorId; label: string }[] = [
  { id: 'volume', label: 'Volume' },
  { id: 'ma7', label: 'MA 7' },
  { id: 'ma25', label: 'MA 25' },
  { id: 'ma99', label: 'MA 99' },
  { id: 'ema20', label: 'EMA 20' },
  { id: 'bb', label: 'Bollinger Bands (20, 2)' },
  { id: 'vwap', label: 'VWAP' },
  { id: 'rsi', label: 'RSI (14)' },
  { id: 'macd', label: 'MACD (12, 26, 9)' },
  { id: 'pop', label: 'AI Popularity Index' },
];

const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: 'candles', label: 'Candles' },
  { id: 'heikin', label: 'Heikin Ashi' },
  { id: 'bars', label: 'Bars' },
  { id: 'line', label: 'Line' },
  { id: 'area', label: 'Area' },
];

const MAX_BARS: Record<Timeframe, number> = { '1m': 720, '5m': 576, '15m': 480, '1h': 720, '4h': 540, '1d': 3000, '1w': 3200 };
const UP = '#0ecb81';
const DOWN = '#f6465d';

const t = (s: number) => s as UTCTimestamp;

interface Prefs {
  tf: Timeframe;
  type: ChartType;
  ind: IndicatorId[];
  log: boolean;
}
const DEFAULT_PREFS: Prefs = { tf: '1h', type: 'candles', ind: ['volume', 'ma7', 'ma25', 'pop'], log: false };

interface Legend {
  time: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  pop: number;
}

export interface ChartMarker {
  ts: number;
  side: 'buy' | 'sell';
  price: number;
  qty: number;
}

export interface ChartLine {
  price: number;
  color: string;
  title: string;
}

interface Props {
  symbol: string;
  className?: string;
  defaultTf?: Timeframe;
  compact?: boolean;
  /** Admin preview: draw the price path with these extra adjustments applied. */
  previewAdjustments?: Adjustment[];
  lines?: ChartLine[];
  markers?: ChartMarker[];
  prefsKey?: string;
}

export function TradingChart({ symbol, className, defaultTf, compact, previewAdjustments, lines, markers, prefsKey = 'aix.chart' }: Props) {
  const { map, adj, assets, serverNow, ready } = useMarket();
  const asset = map.get(symbol);
  const wrapRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const fallbackPrefs = useMemo<Prefs>(() => ({ ...DEFAULT_PREFS, tf: defaultTf ?? DEFAULT_PREFS.tf }), [defaultTf]);
  const [prefs, savePrefs] = useStoredJSON<Prefs>(prefsKey, fallbackPrefs);
  const [search, searchFor] = useState('');
  const [compare, setCompare] = useState<string>('');
  const [menu, setMenu] = useState<'ind' | 'type' | 'cmp' | null>(null);
  const [legend, setLegend] = useState<Legend | null>(null);
  const [fs, setFs] = useState(false);

  const update = (p: Partial<Prefs>) => savePrefs({ ...prefs, ...p });

  const adjs = adj.get(symbol);
  const compareAsset = compare ? map.get(compare) : undefined;
  const previewKey = previewAdjustments ? JSON.stringify(previewAdjustments) : '';
  const linesKey = lines ? JSON.stringify(lines) : '';
  const markersKey = markers ? markers.map((m) => `${m.ts}${m.side}`).join(',') : '';

  const chartRef = useRef<IChartApi | null>(null);
  const liveRef = useRef<{ tick: () => void } | null>(null);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || !asset || !ready) return;
    const now = serverNow();
    if (now < asset.launch) return;
    const tf = prefs.tf;
    const tfMs = tfSeconds(tf) * 1000;
    const d = priceDecimals(priceAt(asset, now, adjs));
    const chart = createChart(box, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#0b0e11' },
        textColor: '#848e9c',
        fontSize: 11,
        panes: { separatorColor: '#2b3139', separatorHoverColor: '#3b4149' },
      },
      grid: { vertLines: { color: '#161a1e' }, horzLines: { color: '#161a1e' } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#5e6673', labelBackgroundColor: '#2b3139' },
        horzLine: { color: '#5e6673', labelBackgroundColor: '#2b3139' },
      },
      rightPriceScale: {
        borderColor: '#2b3139',
        mode: compareAsset ? PriceScaleMode.Percentage : prefs.log ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
      },
      timeScale: { borderColor: '#2b3139', timeVisible: tfMs < 86_400_000, secondsVisible: false, rightOffset: 6 },
    });
    chartRef.current = chart;
    const priceFormat = { type: 'price' as const, precision: d, minMove: 10 ** -d };

    let main: ISeriesApi<SeriesType>;
    if (prefs.type === 'line') main = chart.addSeries(LineSeries, { color: '#f5b83d', lineWidth: 2, priceFormat });
    else if (prefs.type === 'area')
      main = chart.addSeries(AreaSeries, {
        lineColor: '#2962ff',
        topColor: 'rgba(41,98,255,0.35)',
        bottomColor: 'rgba(41,98,255,0)',
        lineWidth: 2,
        priceFormat,
      });
    else if (prefs.type === 'bars') main = chart.addSeries(BarSeries, { upColor: UP, downColor: DOWN, priceFormat });
    else
      main = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN, priceFormat });

    const ind = new Set(prefs.ind);
    const vol = ind.has('volume')
      ? chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false })
      : null;
    if (vol) chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    const overlay = (color: string, width: 1 | 2 = 1, style: LineStyle = LineStyle.Solid) =>
      chart.addSeries(LineSeries, {
        color,
        lineWidth: width,
        lineStyle: style,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceFormat,
      });
    const ma7 = ind.has('ma7') ? overlay('#f5b83d') : null;
    const ma25 = ind.has('ma25') ? overlay('#e040fb') : null;
    const ma99 = ind.has('ma99') ? overlay('#29b6f6') : null;
    const ema20 = ind.has('ema20') ? overlay('#ff9800') : null;
    const bbU = ind.has('bb') ? overlay('#7e57c2') : null;
    const bbM = ind.has('bb') ? overlay('#7e57c2', 1, LineStyle.Dashed) : null;
    const bbL = ind.has('bb') ? overlay('#7e57c2') : null;
    const vw = ind.has('vwap') ? overlay('#26c6da', 2) : null;
    const preview = previewAdjustments?.length
      ? chart.addSeries(LineSeries, { color: '#f5b83d', lineWidth: 2, lineStyle: LineStyle.Dashed, title: 'Preview', priceFormat })
      : null;
    const cmp = compareAsset ? chart.addSeries(LineSeries, { color: '#29b6f6', lineWidth: 2, title: compareAsset.symbol, priceFormat }) : null;

    let pane = 1;
    const paneOf = () => pane++;
    let rsiS: ISeriesApi<'Line'> | null = null;
    let macdH: ISeriesApi<'Histogram'> | null = null;
    let macdL: ISeriesApi<'Line'> | null = null;
    let macdS: ISeriesApi<'Line'> | null = null;
    let popS: ISeriesApi<'Area'> | null = null;
    if (ind.has('rsi')) {
      const p = paneOf();
      rsiS = chart.addSeries(LineSeries, { color: '#b388ff', lineWidth: 1, priceFormat: { type: 'price', precision: 1, minMove: 0.1 } }, p);
      rsiS.createPriceLine({ price: 70, color: '#5e6673', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
      rsiS.createPriceLine({ price: 30, color: '#5e6673', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
    }
    if (ind.has('macd')) {
      const p = paneOf();
      macdH = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat }, p);
      macdL = chart.addSeries(LineSeries, { color: '#29b6f6', lineWidth: 1, priceLineVisible: false, priceFormat }, p);
      macdS = chart.addSeries(LineSeries, { color: '#ff9800', lineWidth: 1, priceLineVisible: false, priceFormat }, p);
    }
    if (ind.has('pop')) {
      const p = paneOf();
      popS = chart.addSeries(
        AreaSeries,
        {
          lineColor: '#f5b83d',
          topColor: 'rgba(245,184,61,0.28)',
          bottomColor: 'rgba(245,184,61,0.02)',
          lineWidth: 1,
          title: 'Popularity',
          priceFormat: { type: 'price', precision: 1, minMove: 0.1 },
        },
        p,
      );
    }
    const panes = chart.panes();
    if (panes.length > 1) {
      panes[0].setStretchFactor(compact ? 2.2 : 3);
      for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(1);
    }

    const priceLines = (lines ?? []).map((l) =>
      main.createPriceLine({ price: l.price, color: l.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: l.title }),
    );
    void priceLines;

    let raw: Candle[] = [];
    let haPrev: Candle | null = null;
    let lastTick = 0;
    let futureBars = 0;

    const toDisplay = (c: Candle[]) => (prefs.type === 'heikin' ? heikinAshi(c) : c);
    const mainBar = (c: Candle) =>
      prefs.type === 'line' || prefs.type === 'area'
        ? { time: t(c.time), value: c.close }
        : { time: t(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
    const volBar = (c: Candle) => ({ time: t(c.time), value: c.volume, color: c.close >= c.open ? 'rgba(14,203,129,0.45)' : 'rgba(246,70,93,0.45)' });

    const apply = (candles: Candle[]) => {
      raw = candles;
      const disp = toDisplay(candles);
      haPrev = prefs.type === 'heikin' && disp.length > 1 ? disp[disp.length - 2] : null;
      main.setData(disp.map(mainBar) as never);
      vol?.setData(candles.map(volBar));
      const pts = (xs: { time: number; value: number }[]) => xs.map((x) => ({ time: t(x.time), value: x.value }));
      ma7?.setData(pts(sma(candles, 7)));
      ma25?.setData(pts(sma(candles, 25)));
      ma99?.setData(pts(sma(candles, 99)));
      ema20?.setData(pts(ema(candles, 20)));
      if (bbU && bbM && bbL) {
        const b = bollinger(candles, 20, 2);
        bbU.setData(pts(b.upper));
        bbM.setData(pts(b.middle));
        bbL.setData(pts(b.lower));
      }
      vw?.setData(pts(vwap(candles)));
      rsiS?.setData(pts(rsi(candles, 14)));
      if (macdH && macdL && macdS) {
        const m = macd(candles);
        macdL.setData(pts(m.macd));
        macdS.setData(pts(m.signal));
        macdH.setData(m.hist.map((x) => ({ time: t(x.time), value: x.value, color: x.value >= 0 ? 'rgba(14,203,129,0.6)' : 'rgba(246,70,93,0.6)' })));
      }
      popS?.setData(
        pts(
          popularitySeries(
            asset,
            candles.map((c) => c.time),
          ),
        ),
      );
      if (cmp && compareAsset) {
        const times = candles.map((c) => c.time);
        const cadj = adj.get(compareAsset.symbol);
        cmp.setData(
          times
            .map((s) => ({ time: t(s), value: priceAt(compareAsset, Math.min(s * 1000 + tfMs, serverNow()), cadj) }))
            .filter((x) => Number.isFinite(x.value)),
        );
      }
      if (preview && previewAdjustments) {
        const all = [...(adjs ?? []), ...previewAdjustments];
        const pStart = Math.min(...previewAdjustments.map((a) => a.start));
        const end = Math.max(...previewAdjustments.map((a) => a.end ?? a.start)) + 4 * tfMs;
        const pts2: { time: UTCTimestamp; value: number }[] = [];
        // Draw the preview from just before the change, then on into the future until it completes.
        for (const c of candles) {
          if (c.time * 1000 + tfMs < pStart - 3 * tfMs) continue;
          pts2.push({ time: t(c.time), value: priceAt(asset, Math.min(c.time * 1000 + tfMs, serverNow()), all) });
        }
        let s = (candles.length ? candles[candles.length - 1].time * 1000 : now) + tfMs;
        for (let i = 0; s <= end && i < 400; s += tfMs, i++) pts2.push({ time: t(s / 1000), value: priceAt(asset, s, all) });
        preview.setData(pts2);
        futureBars = Math.max(0, Math.ceil((Math.min(end, now + 400 * tfMs) - now) / tfMs));
      }
      const last = candles[candles.length - 1];
      lastTick = last ? Math.floor(serverNow() / TICK_MS) * TICK_MS : 0;
      if (last)
        setLegend({ time: last.time, o: last.open, h: last.high, l: last.low, c: last.close, v: last.volume, pop: popularity(asset, serverNow()) });
    };

    apply(buildCandles(asset, tf, now, adjs, MAX_BARS[tf]));
    const n = raw.length;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - (compact ? 90 : 140)), to: n + 4 + futureBars });

    if (markers?.length) {
      const barTimes = new Set(raw.map((c) => c.time));
      const ms: SeriesMarker<Time>[] = markers
        .filter((m) => m.ts >= asset.launch && barTimes.has(Math.floor(m.ts / tfMs) * (tfMs / 1000)))
        .map((m) => ({
          time: t(Math.floor(m.ts / tfMs) * (tfMs / 1000)),
          position: m.side === 'buy' ? ('belowBar' as const) : ('aboveBar' as const),
          color: m.side === 'buy' ? UP : DOWN,
          shape: m.side === 'buy' ? ('arrowUp' as const) : ('arrowDown' as const),
          text: m.side === 'buy' ? 'B' : 'S',
        }))
        .sort((a, b) => (a.time as number) - (b.time as number));
      createSeriesMarkers(main, ms);
    }

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !raw.length) {
        const last = raw[raw.length - 1];
        if (last)
          setLegend({ time: last.time, o: last.open, h: last.high, l: last.low, c: last.close, v: last.volume, pop: popularity(asset, serverNow()) });
        return;
      }
      const tm = param.time as number;
      const c = raw.find((x) => x.time === tm);
      if (c) setLegend({ time: c.time, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume, pop: popularity(asset, c.time * 1000) });
    });

    // Live updates: extend the last candle tick by tick, roll over to a new one when due.
    liveRef.current = {
      tick: () => {
        const nowT = serverNow();
        const last = raw[raw.length - 1];
        if (!last) return;
        const bucket = Math.floor(nowT / tfMs) * tfMs;
        if (bucket / 1000 > last.time) {
          apply(buildCandles(asset, tf, nowT, adjs, MAX_BARS[tf]));
          return;
        }
        let hi = last.high;
        let lo = last.low;
        for (let s = lastTick + TICK_MS; s <= nowT; s += TICK_MS) {
          const p = priceAt(asset, s, adjs);
          if (p > hi) hi = p;
          if (p < lo) lo = p;
          lastTick = s;
        }
        const close = priceAt(asset, nowT, adjs);
        const updated: Candle = { ...last, high: Math.max(hi, close), low: Math.min(lo, close), close };
        raw[raw.length - 1] = updated;
        let disp = updated;
        if (prefs.type === 'heikin') {
          const c = (updated.open + updated.high + updated.low + updated.close) / 4;
          const o = haPrev ? (haPrev.open + haPrev.close) / 2 : (updated.open + updated.close) / 2;
          disp = { ...updated, open: o, close: c, high: Math.max(updated.high, o, c), low: Math.min(updated.low, o, c) };
        }
        main.update(mainBar(disp) as never);
        vol?.update(volBar(updated));
        setLegend((lg) =>
          lg && lg.time === updated.time ? { ...lg, h: updated.high, l: updated.low, c: updated.close, pop: popularity(asset, nowT) } : lg,
        );
      },
    };

    return () => {
      liveRef.current = null;
      chartRef.current = null;
      chart.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset, adjs, prefs.tf, prefs.type, prefs.log, prefs.ind.join(','), compareAsset, previewKey, linesKey, markersKey, compact, ready]);

  useEffect(() => {
    const id = setInterval(() => document.visibilityState === 'visible' && liveRef.current?.tick(), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onFs = () => setFs(document.fullscreenElement === wrapRef.current);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const compareOptions = useMemo(
    () =>
      [...assets]
        .filter((a) => a.symbol !== symbol && [a.name, a.symbol, a.org].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
        .sort((a, b) => b.hype - a.hype),
    [assets, symbol, search],
  );

  if (!asset) return <div className={clsx('flex items-center justify-center text-sm text-faint', className)}>Unknown market</div>;
  const up = legend ? !isDown(legend.o > 0 ? legend.c / legend.o - 1 : 0) : true;

  return (
    <div ref={wrapRef} className={clsx('flex h-full min-h-0 flex-col bg-base', fs && 'h-screen', className)}>
      <div className="flex flex-wrap items-center gap-1 border-b border-edge/60 px-2 py-1.5 text-xs">
        {TIMEFRAMES.map((x) => (
          <button
            key={x.id}
            onClick={() => update({ tf: x.id })}
            className={clsx('rounded px-2 py-1 font-medium', prefs.tf === x.id ? 'bg-hover text-gold' : 'text-sub hover:text-ink')}
          >
            {x.label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-edge" />
        <ToolbarMenu
          label={CHART_TYPES.find((c) => c.id === prefs.type)?.label ?? 'Candles'}
          open={menu === 'type'}
          onToggle={() => setMenu(menu === 'type' ? null : 'type')}
        >
          {CHART_TYPES.map((c) => (
            <button
              key={c.id}
              onClick={() => (update({ type: c.id }), setMenu(null))}
              className={clsx('block w-full px-3 py-1.5 text-left hover:bg-hover', prefs.type === c.id ? 'text-gold' : 'text-ink')}
            >
              {c.label}
            </button>
          ))}
        </ToolbarMenu>
        <ToolbarMenu label={`Indicators (${prefs.ind.length})`} open={menu === 'ind'} onToggle={() => setMenu(menu === 'ind' ? null : 'ind')}>
          {INDICATORS.map((i) => (
            <label key={i.id} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 hover:bg-hover">
              <input
                type="checkbox"
                className="range-gold"
                checked={prefs.ind.includes(i.id)}
                onChange={(e) => update({ ind: e.target.checked ? [...prefs.ind, i.id] : prefs.ind.filter((x) => x !== i.id) })}
              />
              <span className="text-ink">{i.label}</span>
            </label>
          ))}
        </ToolbarMenu>
        {!compact ? (
          <ToolbarMenu label={compare ? `vs ${compare}` : 'Compare'} open={menu === 'cmp'} onToggle={() => setMenu(menu === 'cmp' ? null : 'cmp')}>
            <div className="max-h-72 overflow-y-auto">
              <input
                aria-label="Find comparison"
                placeholder="Find a model"
                value={search}
                onChange={(e) => searchFor(e.target.value)}
                className="sticky top-0 w-full bg-panel p-2"
              />
              {compare ? (
                <button onClick={() => (setCompare(''), setMenu(null))} className="block w-full px-3 py-1.5 text-left text-down hover:bg-hover">
                  Remove comparison
                </button>
              ) : null}
              {compareOptions.map((a) => (
                <button
                  key={a.symbol}
                  onClick={() => (setCompare(a.symbol), setMenu(null))}
                  className="block w-full px-3 py-1.5 text-left text-ink hover:bg-hover"
                >
                  {a.symbol} <span className="text-sub">· {a.name}</span>
                </button>
              ))}
            </div>
          </ToolbarMenu>
        ) : null}
        <button
          onClick={() => update({ log: !prefs.log })}
          disabled={!!compare}
          className={clsx('rounded px-2 py-1', prefs.log ? 'text-gold' : 'text-sub hover:text-ink')}
          title="Logarithmic scale"
        >
          Log
        </button>
        <div className="ml-auto flex items-center gap-1">
          <IconBtn title="Fit all data" onClick={() => chartRef.current?.timeScale().fitContent()}>
            ⤢
          </IconBtn>
          <IconBtn
            title="Download chart image"
            onClick={() => {
              const c = chartRef.current?.takeScreenshot(true, true);
              if (!c) return;
              const a = document.createElement('a');
              a.href = c.toDataURL('image/png');
              a.download = `${symbol}-${prefs.tf}.png`;
              a.click();
            }}
          >
            ⇩
          </IconBtn>
          <IconBtn
            title={fs ? 'Exit full screen' : 'Full screen'}
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void wrapRef.current?.requestFullscreen?.();
            }}
          >
            {fs ? '⤡' : '⛶'}
          </IconBtn>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        {legend ? (
          <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex flex-wrap gap-x-3 text-[11px]">
            <span className="font-semibold text-ink">
              {asset.symbol}/GBP · {TIMEFRAMES.find((x) => x.id === prefs.tf)?.label}
            </span>
            <span className="text-sub">
              O <b className={clsx('num font-normal', up ? 'text-up' : 'text-down')}>{fmtPrice(legend.o)}</b>
            </span>
            <span className="text-sub">
              H <b className={clsx('num font-normal', up ? 'text-up' : 'text-down')}>{fmtPrice(legend.h)}</b>
            </span>
            <span className="text-sub">
              L <b className={clsx('num font-normal', up ? 'text-up' : 'text-down')}>{fmtPrice(legend.l)}</b>
            </span>
            <span className="text-sub">
              C <b className={clsx('num font-normal', up ? 'text-up' : 'text-down')}>{fmtPrice(legend.c)}</b>
            </span>
            <span className={clsx('num', up ? 'text-up' : 'text-down')}>{fmtPct(legend.o > 0 ? legend.c / legend.o - 1 : 0)}</span>
            <span className="text-sub">
              Vol <b className="num font-normal text-ink">{fmtCompact(legend.v, false)}</b>
            </span>
            <span className="text-sub">
              Popularity <b className="num font-normal text-gold">{Number.isFinite(legend.pop) ? legend.pop.toFixed(1) : '—'}</b>
            </span>
          </div>
        ) : null}
        <div ref={boxRef} className="absolute inset-0" />
      </div>
    </div>
  );
}

function ToolbarMenu({ label, open, onToggle, children }: { label: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onToggle();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, onToggle]);
  return (
    <div className="relative" ref={ref}>
      <button onClick={onToggle} className={clsx('rounded px-2 py-1', open ? 'bg-hover text-ink' : 'text-sub hover:text-ink')} aria-expanded={open}>
        {label} ▾
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-30 mt-1 w-56 rounded-md border border-edge bg-raised py-1 text-xs shadow-xl">{children}</div>
      ) : null}
    </div>
  );
}

function IconBtn({ children, title, onClick }: { children: React.ReactNode; title: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={title}
      className="flex h-6 w-6 items-center justify-center rounded text-sub hover:bg-hover hover:text-ink"
    >
      {children}
    </button>
  );
}

/** Small read-only line/area chart used for the market index and equity curves. */
export function MiniAreaChart({
  data,
  className,
  color = '#f5b83d',
  percent,
}: {
  data: { time: number; value: number }[];
  className?: string;
  color?: string;
  percent?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current || data.length < 2) return;
    const chart = createChart(ref.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#848e9c', fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: '#1a1e24' } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: false },
      crosshair: { mode: CrosshairMode.Magnet },
      localization: { priceFormatter: (p: number) => (percent ? `${p.toFixed(1)}%` : fmtCompact(p)) },
      handleScroll: false,
      handleScale: false,
    });
    const s = chart.addSeries(AreaSeries, { lineColor: color, topColor: `${color}55`, bottomColor: `${color}05`, lineWidth: 2, priceLineVisible: false });
    s.setData(data.map((d) => ({ time: t(d.time), value: d.value })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [data, color, percent]);
  return <div ref={ref} className={className} />;
}

export type { Asset };
