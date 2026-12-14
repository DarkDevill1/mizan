# Mizan — Personal Money Manager PWA Plan

## Vision & Principles
**Mizan** is a fast, private, offline-first Personal Money Manager Progressive Web App (HTML, CSS, vanilla ES Module JavaScript, IndexedDB) installable on Android and desktop browsers with zero server, zero accounts, and zero third-party network dependencies.

Design principles:
- **Beginner-friendly**: plain language, guided 3-step setup, sensible defaults, zero accounting jargon.
- **Under-5-second logging**: persistent quick-add `+` button, built-in calculator keypad, smart frequent-category pills, remembered default account.
- **Exact integer money math**: every monetary value is stored as a safe integer in minor units (e.g., piasters for EGP: `100` = `EGP 1.00`) parsed via string arithmetic—never floating-point multiplication.
- **Zero balance drift**: account balances are derived deterministically from `initialBalance + sum(transactions)`.
- **Offline-first & private**: all assets precached by `sw.js`, all data stored locally in IndexedDB, optional salted PBKDF2 PIN lock, and one-tap privacy blur mode.

## Feature Map & Architecture Decisions
1. **Default Currency & Multi-Currency**:
   - Default currency: **EGP (Egyptian Pound)** (`decimals: 2`, symbol `EGP`).
   - Built-in support for USD, EUR, GBP, SAR, AED, KWD (3 decimals), CAD, TRY, JPY (0 decimals).
   - Editable offline exchange rates relative to EGP for net-worth, reports, and budget aggregation.
   - Cross-currency transfers persist both source `amount` and destination `toAmount` as integers so historical records never shift if rates change.
2. **Accounts & Transfers**:
   - Account types: Cash, Bank Account, Debit/Credit Card, Mobile Wallet (e.g. Vodafone Cash / InstaPay), Savings.
   - Multiple accounts with custom color, icon, currency, initial balance, net-worth toggle, and archive support (archiving preserves transaction history).
   - Transfers move funds cleanly between accounts without inflating income or expenses.
3. **Custom Categories**:
   - Curated default Expense and Income categories with clean SVG icons and distinct color tokens.
   - Full CRUD: create custom categories, edit name/icon/color, archive/restore without breaking historical transactions.
4. **Under-5-Second Expense / Income / Transfer Entry (`js/ui/quickAdd.js`)**:
   - Floating action button on mobile bottom navigation + keyboard shortcut (`n`).
   - Built-in calculator keypad (`+`, `-`, `×`, `÷`, `=`) + hardware keyboard support.
   - Top/recent categories shown as one-tap pills; tap amount → tap category → tap Save.
   - Instant budget warning feedback when an expense reaches or exceeds a budget limit.
5. **Budgets with Warnings**:
   - Monthly overall budget and per-category budgets.
   - Configurable warning threshold (default 80%).
   - Safe daily spending pace, remaining amount, projected month-end spend, and visual traffic-light indicators (green/amber/red).
   - Real-time budget check toast on expense entry.
6. **Savings Goals**:
   - Named goals with target amount, optional target date, color/icon, progress visualization, required monthly/daily pace.
   - Contribute or withdraw money with optional linked account transaction so balances remain consistent.
7. **Recurring Bills & In-App Reminders**:
   - Daily, weekly, biweekly, monthly, and yearly schedules with lead-time reminder days and optional auto-post.
   - Active in-app reminder engine checks on app load, visibility resume, and every 60s while open.
   - Actionable banner on Home & Planning with **Pay Now**, **Skip**, and **Snooze** actions.
8. **Debts (Owed to Me / I Owe)**:
   - Track receivables (`owed_to_me`) and payables (`i_owe`) per person with due date, notes, partial payment history, optional linked account transactions, and automatic settlement status.
9. **Charts, Monthly Reports, Search & Filters**:
   - Crisp custom SVG charts (no external CDN dependencies): Category Donut Chart, 6-Month Income vs Expense Bar Chart, Daily Spending Trend Area/Line Chart.
   - Monthly report with month navigation, net savings, savings rate, month-over-month comparison, top categories, and largest expenses.
   - Full-text search across notes/categories/accounts/tags + multi-criteria filters (type, account, category, date range, min/max amount, sort) with live filtered totals.
10. **App Lock, Dark Mode, Backup & CSV Export**:
    - 4–6 digit PIN lock hashed with PBKDF2-SHA256 (150,000 iterations, random 16-byte salt) + exponential lockout backoff after 5 failed tries + configurable auto-lock timeout.
    - System / Light / Dark theme with dynamic Android `<meta name="theme-color">`.
    - Full JSON backup export with SHA-256 integrity checksum and atomic validated restore.
    - RFC-4180 CSV export with UTF-8 BOM and spreadsheet formula-injection protection.
11. **Guided First Setup**:
    - Plain-language 3-step onboarding: pick currency (EGP default), add starting accounts & balances, optional monthly budget or sample data / backup restore.

## File Structure
```
index.html
manifest.webmanifest
sw.js
assets/
  icon.svg, icon-192.png, icon-512.png, icon-maskable-512.png
css/
  tokens.css, base.css, components.css, views.css
js/
  utils/   (money.js, date.js, csv.js, crypto.js, dom.js, id.js)
  data/    (currencies.js, defaults.js, db.js, store.js, backup.js)
  charts/  (charts.js)
  ui/      (icons.js, toast.js, modal.js, quickAdd.js, onboarding.js, lockScreen.js, reminders.js)
  views/   (homeView.js, transactionsView.js, planningView.js, reportsView.js, settingsView.js)
  app.js
tests/
  unit.test.mjs
```

## Phase 2 Continuous Audit Plan
After Phase 1 delivers a complete, verified v1.0 with zero placeholders or TODOs, we enter repeating audit cycles across:
1. Calculation accuracy (rounding, multi-currency, transfers, debt/goal links, month boundaries)
2. Data loss & durability (atomic IDB writes, backup/restore edge cases, SW cache invalidation, undo)
3. Privacy & security (XSS escaping, PIN brute-force/lockout, lock screen overlay, CSV injection, privacy blur)
4. Edge cases (empty states, huge numbers, leap years, month-end recurrence, deleted accounts/categories)
5. Usability & <5s entry flow (phone-sized viewport testing, touch targets, keyboard ergonomics, plain copy)
6. Accessibility (ARIA landmarks, focus management, contrast ratios, reduced motion, screen-reader labels)
7. Speed & performance (render profiling, IndexedDB query efficiency, large dataset stress test)
8. Visual design & polish (Android PWA ergonomics, safe-area insets, dark mode contrast, micro-interactions)
9. Automated test coverage (unit + browser E2E phone-viewport regression suite)
