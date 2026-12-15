# Mizan — Personal Money Manager

A fast, private, **offline-first** personal money manager that runs entirely in
your browser. No account, no server, no ads, and no third-party network
dependencies — your financial data never leaves your device.

Built as a vanilla HTML / CSS / JavaScript Progressive Web App (PWA), so it can
be installed on Android, iOS (via Safari's *Add to Home Screen*), and desktop
browsers, then launched full-screen and used with no connection at all.

## Features

- **Under-5-second logging** — a persistent **+** button, built-in calculator
  keypad (`+`, `−`, `×`, `÷`, `=`), frequent-category pills, one-tap
  "repeat recent expense" chips, and an Undo toast after every entry.
- **Accounts & transfers** — cash, bank, card, mobile wallet (e.g. Vodafone
  Cash / InstaPay) and savings accounts, each with its own currency, colour,
  starting balance, net-worth toggle, and archive support. Transfers move
  money between accounts without inflating income or expenses.
- **Exact money math** — every amount is stored as an integer in minor units
  (e.g. `100` = EGP 1.00) and parsed/converted with exact rational arithmetic,
  so balances never drift from floating-point rounding. Balances are always
  derived as *starting balance + sum of transactions*.
- **Multi-currency** — EGP by default, plus USD, EUR, GBP, SAR, AED, KWD
  (3 decimals), CAD, TRY, and JPY (0 decimals), with editable offline exchange
  rates. Cross-currency transfers store both the sent and received amounts, so
  history never changes when rates do.
- **Budgets with warnings** — an overall monthly budget and per-category
  budgets with a configurable warning threshold, safe-spending-per-day pace,
  remaining amount, and an instant alert toast when an expense crosses a limit.
- **Savings goals** — named goals with target amount/date, progress bar,
  required daily/monthly pace, and contribute/withdraw flows that can
  optionally move money in a linked account.
- **Recurring bills & income** — daily, weekly, every-2-weeks, monthly, and
  yearly schedules with lead-time reminders, an actionable in-app banner
  (Pay Now / Skip / Snooze), optional auto-posting, and pause support.
- **Debts** — track who owes you and whom you owe, with due dates, notes,
  partial-payment history, optional linked account transactions, and
  automatic settled status.
- **Reports & charts** — zero-dependency SVG charts: spending-by-category
  donut, 6-month income-vs-expenses bars, and a daily spending trend, plus
  monthly income/expenses/net/savings-rate, month-over-month comparison,
  biggest expenses, and a print/PDF-friendly report layout.
- **Search & filters** — full-text search across notes, categories, accounts,
  and amounts, with type/account/category/date/amount filters, sorting, live
  filtered totals, and CSV export of the filtered set.
- **Privacy & lock** — a privacy mode that hides amounts on screen, and an
  optional 4–6 digit PIN lock (salted, hashed locally) with lockout backoff
  and a configurable auto-lock timeout. Note: the PIN locks the app screen;
  it does not encrypt the browser storage itself.
- **Backup & export** — full JSON backup with an integrity checksum and
  validated, previewed restore; spreadsheet-friendly CSV export (Arabic text
  preserved) with formula-injection protection.
- **Guided first setup** — a plain-language 3-step onboarding (currency,
  starting accounts/balances, optional monthly budget), with sample-data and
  backup-restore shortcuts.
- **Light / dark / system theme**, mobile-first responsive layout with a
  desktop sidebar, keyboard shortcuts (`N` for Quick Add), and
  accessibility support (focus trapping, ARIA labels, reduced motion,
  44px touch targets).

## Tech Stack

| Layer | Choice |
|---|---|
| Markup / styles | Vanilla HTML5, modern CSS (custom properties, light/dark tokens) |
| Logic | Vanilla JavaScript ES modules — no framework, no build step |
| Storage | IndexedDB (all data local to the device) |
| Offline | Service worker precache + web app manifest (installable PWA) |
| Charts | Hand-rolled inline SVG |
| Tests | Node's built-in test runner (`node --test`) |

There are **zero runtime dependencies** and nothing to compile.

## How to Run

Because the app uses ES modules and a service worker, serve it over HTTP(S)
rather than opening `index.html` as a `file://` URL:

```bash
# from this folder
python3 -m http.server 8000
# then open http://localhost:8000
```

Any static host works for deployment (GitHub Pages, Cloudflare Pages, Netlify,
etc.) — just publish this folder as-is. HTTPS (or `localhost`) is required for
installation and offline mode.

### Install as an app

- **Android / desktop Chrome:** use the in-app *Install* prompt/banner, or the
  browser menu's **Install app**.
- **iPhone / iPad:** open in Safari, tap **Share → Add to Home Screen**.

### Run the tests

```bash
node --test tests/unit.test.mjs
```

## Project Structure

```
index.html                  App shell (sidebar, topbar, bottom nav, overlays)
manifest.webmanifest        PWA manifest (icons, shortcuts, theme)
sw.js                       Offline-first service worker
assets/                     App icons (SVG + PNG, incl. maskable)
css/
  tokens.css                Design tokens, light/dark themes
  base.css                  Layout, navigation, print styles
  components.css            Buttons, forms, modal, keypad, toasts
  views.css                 Home / Plan / Reports / Settings / overlays
js/
  app.js                    Router, shell, install prompt, Back-button handling
  utils/                    Money, dates, CSV, crypto (PIN), DOM helpers, IDs
  data/                     Currencies, defaults/sample data, IndexedDB, store, backup
  charts/charts.js          SVG donut / bar / trend charts
  ui/                       Icons, toast, modal, Quick Add, onboarding, PIN lock, reminders
  views/                    Home, Activity, Planning, Reports, Settings
tests/unit.test.mjs         Unit tests for money/date/CSV/crypto/backup logic
PLAN.md / BACKLOG.md / PROGRESS.md   Design plan, audit backlog, progress log
```

## Data & Privacy

- All records live in your browser's IndexedDB on this device only.
- Nothing is sent to a server; there is no analytics or tracking.
- Clearing browser site data deletes your records — export a JSON backup from
  **Settings → Backup & Export** regularly and keep it somewhere safe.

## Screenshots

Real screens from the app on a phone-sized viewport, using the built-in sample data.

**Home** — total balance, this month's income and spending, accounts, and budget watch.

![Mizan home screen](screenshots/home.png)

**Quick Add** — the fast entry sheet: calculator keypad, frequent-category pills, account picker, and the amount already typed.

![Mizan Quick Add sheet](screenshots/quick-add.png)

**Plan** — budgets with remaining amount and safe daily pace, plus goals, bills, and debts in one place.

![Mizan planning screen](screenshots/planning.png)

**Reports** — monthly income, expenses, net saved and savings rate, with the spending-by-category breakdown.

![Mizan reports screen](screenshots/reports.png)

## Known Limitations

- Reminders and auto-posting run while the app is open (on launch, on resume,
  and once a minute); there is no background push server, by design.
- Exchange rates are manual/offline values you maintain in Settings; they are
  not fetched live.
- The PIN lock protects the app screen, not the underlying browser storage.
- Data is per-browser/per-device; use JSON backup export/import to move
  between devices.
