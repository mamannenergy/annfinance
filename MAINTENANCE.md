# Maintenance and security check-ups

ANN Finance is a static site on GitHub Pages; accounts and data live in Firebase
(Authentication + Cloud Firestore), protected by `firestore.rules`. It is looked after by a
weekly Claude check-up plus GitHub's own tools (CI on every change, Dependabot updates).
Each check-up follows this file.

## Ground rules
- **Never push to `main`.** Work on a branch named `claude/checkup-YYYY-MM-DD` and open a pull
  request. The owner reviews and merges; merging deploys the site.
- **Never read, print, add or change secrets** (GitHub Actions secrets, service-account keys,
  `.env*` files). The Firebase web config in `src/config/site.json` is public by design.
- **Changing `firestore.rules` is the most sensitive change.** Explain every rule change in plain
  English in the pull request and tell the owner it must be published in the Firebase console
  (Firestore Database → Rules) after merging. Keep the admin e-mails in the rules and in
  `src/config/site.json` identical (`npm run check-config`).
- Keep each pull request small, with a plain-English summary: what changed, why, the risk, and how
  it was tested. Every pull request must pass CI.
- Don't touch live data, prices, balances or admin accounts. Don't add tracking, ads, payments or
  real-money features.
- Anything urgent (exposed secret, a way around the rules, data leak): tell the owner first and
  describe the fix. Don't put exploit details in a pull request description (the repo is public).

## Weekly checklist
1. **Dependencies**: `npm ci`, `npm audit --omit=dev`, `npm outdated`. Apply safe patch and minor
   updates, review open Dependabot pull requests, flag major upgrades (Next.js, React, Firebase).
2. **Security review** of what changed since the last check-up, and one area in depth each week,
   rotating through:
   - `firestore.rules`: owners can only touch their own account; protected fields can't change;
     commission is always charged; only admins change the market, other accounts and the audit log
   - sign-up, sign-in, password reset, email verification (`src/lib/backend/auth-firebase.ts`)
   - admin gating (`src/lib/backend/session.ts`, `src/components/admin/AdminGate.tsx`)
   - trading maths and balances (`src/lib/core/trading.ts`) and the nightly audit
     (`src/lib/core/account-audit.ts`)
   - anything that renders user-supplied text (names, listings, notices) — no raw HTML
3. **Live site** (`https://annfinance.annenergy.uk`):
   - home, markets, a trade page and `/admin/` load without console errors
   - HTTPS is enforced and the certificate is valid
   - the GitHub Actions runs (Deploy site, Jobs, CI) are green; the admin overview shows the
     scheduled jobs ran within the last day and no unexpected flagged accounts
   - the scheduled workflows are still enabled (GitHub pauses them after 60 days without a commit)
4. **Checks**: `npm run typecheck`, `npm run lint`, `npm run check-config`, `npm test`, `npm run build`,
   and `npm run test:rules` (Firestore emulator; CI runs it too). Any change to `firestore.rules`
   needs a matching test in `scripts/tests/rules-test.ts`: one allowed case and one refused case.
5. **Budgets** (free tiers): Firestore's free tier is 50,000 reads and 20,000 writes a day
   (Firebase console → Firestore → Usage). Flag any change that reads or writes more documents.
6. **One improvement at most per week**: accessibility, performance, UX polish, or keeping the
   catalogue current (new AI models in `src/lib/catalog/data.ts`, with release dates checked
   against official announcements).
7. **Report**: a short summary to the owner: findings by severity, the pull request link (or "no
   changes needed"), and anything the owner must do.
