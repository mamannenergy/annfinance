# ANN Finance — the AI model exchange

**https://annfinance.annenergy.uk** · a static site on **GitHub Pages**, with accounts and data in
**Firebase** (Authentication + Cloud Firestore). There is no server to run or pay for.

A Binance / TradingView-style trading simulator where every AI model and tool — from the 1958
Perceptron to GPT-6.3, Claude Fable 5.2 and Gemini 4 (December 2026) — trades as a market priced
by its popularity since launch. Traders sign up, receive **£1,000 in demo funds**, and trade with
a **0.1% commission** on every buy and sell. Admins can correct prices and steer charts from a
full console.

> **Simulator only.** Balances are virtual demo funds with no cash value. Real-money deposits,
> withdrawals and bank linking are deliberately not included — see “Real money” at the end.

---

## Features

**Markets (261 listings, 1958 → Dec 2026)**
- LLMs, assistants, coding tools, agents, image, video, audio, science, robotics, frameworks,
  research milestones and legacy systems — with developer, release date, open-weights flag and
  retirement date (e.g. Sora, Bard, Galactica).
- Each asset follows a modelled **AI Popularity Index** (0–100) from launch day: launch hype,
  decay, supersession by newer models in the same family, shutdowns. Price =
  `base × popularity^elasticity × market noise × admin adjustments`.
- Market table with sparklines, sorting, watchlist, category tabs, and a **market-cap heatmap**.

**Trading terminal**
- TradingView Lightweight Charts™: 1m / 5m / 15m / 1H / 4H / 1D / 1W, candles, Heikin Ashi, bars,
  line, area, MA 7/25/99, EMA 20, Bollinger Bands, VWAP, RSI, MACD, volume, popularity pane,
  comparison against another model, log scale, full screen, PNG export, your orders and alerts
  drawn on the chart, buy/sell markers for your fills.
- Order book with depth bars (click a level to set your price), live market trades.
- **Market, limit and stop-limit** orders. Funds/units are reserved on placement, spread and
  slippage apply, commission is charged on every fill. Resting orders are matched against the
  exact price path (10-second ticks) whenever the account is polled, by the daily job, or by an
  admin.
- Price alerts with browser notifications, Ctrl/Cmd+K quick search.

**News terminal** — Google News searches plus TechCrunch, The Verge, WIRED, MIT Technology
Review, Ars Technica, VentureBeat, The Guardian, BBC, Sky News, Financial Times, NYT, CNBC,
Bloomberg, The Register, ZDNET, IEEE Spectrum, OpenAI, Google DeepMind, Google AI, Microsoft,
NVIDIA, Hugging Face, Nature Machine Intelligence, arXiv and Hacker News. Stories are
categorised, scored for sentiment and tagged to tickers. Optional news-driven price moves.

**Accounts** — registration window with £1,000 demo funds, Firebase Authentication (password
reset and email verification by email, built-in protection against password guessing), portfolio
with equity curve (replayed from fills), allocation chart, realised/unrealised P&L, commission
paid, order/trade history, demo reset when funds run out, opt-in alias leaderboard scheduled every six hours.

**Admin console** (`/admin`)
- **Price control** with live preview: set the price now, steer it to a target over time,
  correct a historical window by a percentage, change volatility, halt/resume a market.
  Optional public market notice. Everything is audit-logged and can be removed.
- Assets & listings (edit base price, volatility, popularity, delist; list new models), users
  (credit/debit demo funds, reset, suspend), all open orders and the trade tape, commission rate /
  starting balance / exchange-wide halt / announcement banner / news sources, backups (download a
  copy any time; encrypted nightly backups once configured and verified in GitHub Actions), full audit log.

---

## How it works

```
Browser ── static files ──────────── GitHub Pages (annfinance.annenergy.uk)
   │
   └── Firebase web SDK ──► Firebase Authentication (sign-up, sign-in, password reset)
                        └─► Cloud Firestore (accounts, orders, trades, market state)
                              ▲ every read and write checked by firestore.rules
GitHub Actions (service account) ─┘ match resting orders · balance audit · leaderboard ·
                                    news-driven moves · encrypted backups · hourly news build
```

- **The site is static.** `npm run build` exports plain files to `out/`; GitHub Actions publishes
  them to GitHub Pages on every push to `main` and every hour (to refresh the news).
- **The "API" runs in the browser.** `src/lib/backend` handles the same requests the old server
  did (`/api/orders`, `/api/admin/…`), reading and writing Firestore through the Firebase SDK. In
  development without Firebase it keeps everything in the browser's local storage instead.
- **`firestore.rules` is the security boundary.** People can read and change only their own
  account; identity, status and audit fields are locked; commission must be charged on every
  trade; only admins (verified e-mails listed in the rules) can change prices, settings, listings
  or other people's accounts. The market data is public.
- **Trades are calculated in the browser**, so a determined user could edit their own demo balance.
  The scheduled audit replays every changed account against its trade history and the market price
  at each fill; accounts that don't add up are flagged and left off the leaderboard.
- **Scheduled jobs** (`.github/workflows/jobs.yml`) use the service account in the
  `GCP_SERVICE_ACCOUNT_JSON` secret: every 6 hours they fill resting orders, audit accounts and
  rebuild the leaderboard; daily they also apply news-driven price moves and write an encrypted
  backup kept for 30 days.

## Set-up (one time)

1. **Firebase** — open <https://console.firebase.google.com>, *Add project* → choose the existing
   Google Cloud project `annfinance` (Spark plan, free). Then:
   - *Authentication → Get started → Email/Password → Enable*.
   - *Authentication → Settings → Authorised domains → Add* `annfinance.annenergy.uk`.
   - *Project settings → Your apps → Web app* → copy the config into `"firebase"` in
     `src/config/site.json`.
   - *Firestore Database → Rules* → paste `firestore.rules` → *Publish*.
2. **GitHub** — a **public** repository (GitHub Pages is free for public repositories).
   - *Settings → Pages → Source: GitHub Actions*.
   - *Settings → Secrets and variables → Actions*: `GCP_SERVICE_ACCOUNT_JSON` (the whole JSON key
     file) and `BACKUP_PASSPHRASE` (a long random passphrase — keep a copy).
   - *Settings → Advanced Security*: turn on Dependabot alerts and security updates.
3. **Domain** — in the DNS for `annenergy.uk` (managed in Hostinger per the December 2026 runbook), add a `CNAME` record
   `annfinance` → `<github-user>.github.io`. Then *Settings → Pages → Custom domain*:
   `annfinance.annenergy.uk`, and tick *Enforce HTTPS* once the certificate is issued.
4. **Admin** — sign up on the site with the e-mail in `site.json`/`firestore.rules`, open the
   verification link Firebase emails you, then use */admin/*.

To add or change an admin, edit the list in **both** `src/config/site.json` and `firestore.rules`
(CI checks they match), merge, and publish the rules in the Firebase console.

---

## Local development
```bash
npm install
npm run dev            # http://localhost:3000 — with no Firebase config, data stays in this browser
```
Checks (the same as CI): `npm run typecheck`, `npm run lint`, `npm run check-config`, `npm test`
(the backend end to end: accounts, orders, commission, matching, admin, the balance audit),
`npm run build`, and `npm run test:rules` — the site's own trading code run against the Firestore
emulator with `firestore.rules` loaded, as visitors, traders and admins, plus the writes a cheat
would try (needs Java 25+ for Firebase CLI 16).

Preview the exported site the way GitHub Pages serves it, and run the browser test:
```bash
NEXT_PUBLIC_DATA_MODE=local NEXT_PUBLIC_ADMIN_EMAILS=admin@aixchange.test npm run build
python3 scripts/tests/serve_static.py out 3100 &
python3 scripts/tests/ui_test.py         # pip install playwright && playwright install chromium
```

---

## Prices

- **Deterministic prices.** Every price is a pure function of `(symbol, time, adjustments)`
  (`src/lib/market/engine.ts`). Browsers compute ticks locally every second; the server uses the
  same code to execute orders, so the chart and fills always agree. All noise breakpoints sit on
  a 10-second grid, which makes candle highs/lows and limit-order matching exact.
- **Popularity curves** (`src/lib/catalog/data.ts`) are modelled estimates of public attention
  (keyframes for major products, a launch/peak/decay template for models). Edit them freely.
- **Admin adjustments** are stored in one Firestore document (`market/state`) and multiply the
  price from their start time; every open browser receives changes live and recomputes the chart.
- **Data**: `users/{uid}` (+ `orders`, `trades` sub-collections), `openOrders`, `trades`,
  `market/state`, `leaderboard/current`, `audit`. Account changes run in Firestore transactions.

## Known limits
- Popularity curves are modelled, not measured; prices are not real market data. The price path is
  deterministic and its code is public, so it is a game of skill only in spirit.
- Trades run in the browser; the scheduled audit catches edited balances within six hours, not
  instantly.
- GitHub Pages can't send custom security headers (such as X-Frame-Options); the site has no
  server-side secrets to protect, and Firebase's own pages are protected by Google.
- News refreshes hourly; resting orders fill when their owner opens the site, or every six hours.
- Free tiers: Firestore 50,000 reads and 20,000 writes a day; GitHub Pages about 100 GB of traffic
  a month. Watch Firebase console → Firestore → Usage as the site grows.
- GitHub pauses scheduled workflows in a public repository after 60 days without a commit. Merging
  the weekly check-up keeps them running; if they stop, re-enable them under the repository's Actions tab.

## Real money
Real-money deposits, withdrawals, bank linking and commission on real trades are not part of this
build. Operating a platform that takes customer money to trade instruments in the UK requires
FCA authorisation (and anti-money-laundering, KYC and client-money controls), and a market whose
prices an operator can set by hand cannot be run with real customer funds. If you want revenue,
legitimate options include a premium subscription for advanced tools while demo funds stay
virtual — or partnering with an FCA-authorised firm, with manual price control removed for any
real-money market.

## December 2026 update

Released 19 Dec 2026. Guided mode is the initial layout; Pro keeps the advanced terminal. Search, sorting and page state are reflected in the URL. The leaderboard now requires an explicit public alias, so existing accounts are private by default. The ranking document (`leaderboard/current`, format 2) is written by the Jobs workflow, so the leaderboard stays empty until the `GCP_SERVICE_ACCOUNT_JSON` secret is set and the audit job has run (Actions → Jobs → Run workflow → `match audit`). The Firestore rules in this release add validation for `rankingAlias`; publish them in the Firebase console. Operating procedures, accounts, DNS and backups are in the ANN Finance runbook kept with the owner's backups.

Run the automated release checks with a local build and disposable test credentials. The test intercepts requests and serves files from the specified folder.

```bash
npm ci
NEXT_PUBLIC_DATA_MODE=local npm run build
python -m pip install playwright pyyaml
python -m playwright install chromium
python scripts/tests/release_smoke.py
python scripts/tests/workflow_check.py
```

Clear any local overrides before the production build. Run npm run check-config before publishing. The deployment workflow rejects local mode. The browser App Check integration is off until a reCAPTCHA Enterprise site key is configured in the repository variable NEXT_PUBLIC_APP_CHECK_SITE_KEY. Register the site, review privacy implications and monitor legitimate traffic before considering enforcement.
