# Mizan — Ranked Audit Backlog

Tracked across Phase 2 continuous audit cycles. Severities: `P0` (Critical), `P1` (High), `P2` (Medium), `P3` (Low).

---

## Cycle 1 — Calculation Accuracy (Completed)
| ID | Sev | Area | Summary | Status |
|---|---|---|---|---|
| CALC-01 | P0 | Calculation | Editing an account's currency after transactions/recurring exist silently corrupts balances & net worth (`store.js`, `settingsView.js`) | Done |
| CALC-02 | P0 | Calculation | Goal withdrawal overdraft creates phantom money in linked account (`store.js`, `planningView.js`) | Done |
| CALC-03 | P0 | Calculation | `evaluateExpressionToMinor` throws uncaught `SyntaxError` on `1e+21` and malformed unary decimals (`-1.2.3+10`), and loses precision on `*`/`/` (`money.js`) | Done |
| CALC-04 | P0 | Calculation | Deleting/restoring linked debt/goal transactions desyncs debt `paidAmount` / goal `savedAmount` (`store.js`) | Done |
| CALC-05 | P0 | Calculation | Goal savings & debt lending/borrowing pollute Monthly Budgets, Expenses, Income & Savings Rate (`store.js`) | Done |
| CALC-06 | P1 | Calculation | `convertMinor` float64 arithmetic causes wrong half-up rounding (`EGP 7.25 -> USD` returns 14¢ instead of 15¢) (`money.js`) | Done |
| CALC-07 | P1 | Calculation | Editing `amount` or `From Account` on cross-currency transfer keeps stale `toAmount` (`quickAdd.js`) | Done |
| CALC-08 | P1 | Calculation | Editing a budget after changing `baseCurrency` pre-fills old-currency value under new currency label (`planningView.js`) | Done |
| CALC-09 | P1 | Calculation | `payRecurringNow` copies raw `rec.amount` without currency conversion on fallback/mismatched account; `processAutoRecurring` posts overdue bills on today instead of `nextDueDate` (`store.js`, `planningView.js`) | Done |
| CALC-10 | P1 | Calculation | `queryTransactions` amount search hardcodes `tx.amount / 100`, breaking KWD (3 decimals) & JPY (0 decimals) (`store.js`) | Done |
| CALC-11 | P1 | Calculation | Rounded `calcPercent` triggers false red "Over budget! 100%" while balance remains (`money.js`, `store.js`, `planningView.js`) | Done |
| CALC-12 | P1 | Calculation | `checkBudgetWarningsForTransaction` hides Undo on every subsequent expense, fires on old months, masks `danger` behind `warn`, and skips `updateTransaction` (`store.js`, `quickAdd.js`) | Done |
| CALC-13 | P1 | Calculation | Editing debt `principalAmount` below `paidAmount` or changing currency/direction corrupts `paidAmount` & `payments[]` (`store.js`, `planningView.js`) | Done |
| CALC-14 | P1 | Calculation | CSV export prepends `'` to negative expense numbers (`-845.5` → `'-845.5`), breaking Excel `SUM()` (`csv.js`) | Done |
| CALC-15 | P1 | Calculation | Exchange rates `<input min="0.001" step="0.01">` rejects all default rates via HTML5 `stepMismatch` (`settingsView.js`) | Done |
| CALC-16 | P1 | Calculation | `savingsRate` shows `0%` when `incomeBase === 0`; `dayNetBase` ignores transfers when filtering by single account (`store.js`, `reportsView.js`, `transactionsView.js`) | Done |
| CALC-17 | P1 | Calculation | `buildSampleDataset` hardcodes 2-decimal minor units regardless of `baseCurrency` (`defaults.js`) | Done |
| CALC-18 | P2 | Calculation | Keypad edge cases (negative results/`÷0` silent no-op, leading zeros after ops, decimals on JPY, uncapped ops), future-month budget `daysLeft`, timestamp sort consistency, `this_month` end-of-month, goal `<30d` pace, flat list for largest/smallest sort, duplicate category budgets, compact `1000K`/`1.50M` formatting | Done |

---

## Cycle 2 — Data Loss & Durability (Completed)
| ID | Sev | Area | Summary | Status |
|---|---|---|---|---|
| DATA-01 | P0 | Data Loss | Strict schema validation for all 8 stores in `backup.js` (settings allowlist, categories, duplicate IDs, ISO dates, numeric bounds, required 64-hex checksum, unknown currencies) | Done |
| DATA-02 | P0 | Data Loss | Service Worker update safety: network-first for navigation, versioned cache, clean update prompt / `controllerchange` without stale JS mismatch (`sw.js`, `app.js`) | Done |
| DATA-03 | P0 | Data Loss | Non-secure context `crypto.subtle` guard & `try/finally` in `lockScreen.js` + PBKDF2 param validation (`crypto.js`, `lockScreen.js`) | Done |
| DATA-04 | P1 | Data Loss | IndexedDB `onblocked`, `onclose` recovery, `navigator.storage.persist()`, write-before-mutate settings, and `try/catch` + `QuotaExceededError` handling (`db.js`, `store.js`, views) | Done |
| DATA-05 | P1 | Data Loss | Quick Add delete `MutationObserver` leak + stacked confirmation so canceling delete never discards edits (`quickAdd.js`, `modal.js`) | Done |
| DATA-06 | P1 | Data Loss | In-flight double-tap guards on all Save/Pay/Add/Payment async buttons (`quickAdd.js`, `planningView.js`, `settingsView.js`, `onboarding.js`) | Done |
| DATA-07 | P2 | Data Loss | Dangling refs on `deleteCategory`/`deleteAccount`, archived categories restore UI, `BroadcastChannel` multi-tab sync, 60s `ObjectURL` revoke, `onboarding` file input reset & 0-account backup edge case | Done |

---

## Cycle 3 — Privacy & Security (Completed)
| ID | Sev | Area | Summary | Status |
|---|---|---|---|---|
| PRIV-01 | P0 | Privacy | PIN Lock bypass: hide/inert `#app-shell`, close modals, don't render `#main-content` while locked, trap focus on lock screen, and cover screen immediately on `document.hidden` (`index.html`, `app.js`, `lockScreen.js`) | Done |
| PRIV-02 | P0 | Security | Stored XSS sinks in `planningView.js` & `settingsView.js` (`remindDaysBefore`, `warnAtPercent`, `exchangeRates`) + strict CSP in `index.html` | Done |
| PRIV-03 | P0 | Privacy | Require current PIN verification before disabling PIN, changing PIN, exporting/importing backups, loading demo, or resetting app (`settingsView.js`) | Done |
| PRIV-04 | P1 | Security | Stored CSS injection via `.color` fields → strict `sanitizeColor` validator at ingest & render (`dom.js`, `backup.js`, `store.js`, views, charts) | Done |
| PRIV-05 | P1 | Privacy | Suppress/redact OS Web Notifications and `#reminder-banner` when locked or in Privacy Mode (`reminders.js`) | Done |
| PRIV-06 | P1 | Privacy | Privacy Mode leaks in Budget Watch, Goals pacing, SVG `<title>` tooltips, dropdown balances, and toast messages (`homeView.js`, `planningView.js`, `charts.js`, `quickAdd.js`, `reminders.js`) | Done |
| PRIV-07 | P2 | Security | Prototype pollution guard in `_hydrateFromRaw` & `Object.hasOwn` in `icons.js`; Lock screen hardware keyboard support, `escapeHTML(errorMsg)`, non-thrashing lockout countdown, Change PIN & Forgot PIN guidance | Done |

---

## Cycle 4 — Usability, Edge Cases & Mobile Visual Design (Completed)
| ID | Sev | Area | Summary | Status |
|---|---|---|---|---|
| UX-01 | P0 | Edge Cases | Quick Add silently saves into archived account; editing tx/recurring/budget with archived category silently overwrites it (`quickAdd.js`, `planningView.js`) | Done |
| UX-02 | P0 | Edge Cases | 0-account crash in `openRecurringForm`; Bill↔Income switch wipes draft; missing Pause toggle; Goal currency & Category type mutation bugs; missing delete confirms & whitespace name checks (`planningView.js`, `settingsView.js`) | Done |
| UX-03 | P0 | Usability | Android Back button exits PWA instead of closing modal or navigating back (`app.js`, `modal.js`) | Done |
| UX-04 | P0 | Design/A11y | Dark mode primary button contrast (2.54:1), missing `color-scheme` (invisible date picker icons), light-mode sub-AA muted/badge contrast (`css/tokens.css`, `css/base.css`, `css/components.css`) | Done |
| UX-05 | P0 | Design | `.fullscreen-overlay` clips top of Onboarding/Lock on short phones (`css/views.css`) | Done |
| UX-06 | P1 | Usability | Quick Add `<5s` fit on 390×844, header Save button, Recent 1-tap quick-repeat chips, `"All"` category grid toggle, amount auto-scroll right, `touch-action: manipulation` (`quickAdd.js`, `css/components.css`) | Done |
| UX-07 | P1 | Design | Touch targets < 44px on mobile + card/grid overflow on 360px–390px screens for long names & billion balances (`css/components.css`, `css/views.css`, `charts.js`) | Done |
| UX-08 | P1 | Usability | Activity search replaces full DOM on every keystroke (breaks mobile IME / Arabic input) (`transactionsView.js`) | Done |
| UX-09 | P1 | Usability | Onboarding drops TRY/JPY, defers Step 2 validation to Step 3, lacks visible labels, resets step on store emit (`onboarding.js`) | Done |
| UX-10 | P2 | Polish | Android `beforeinstallprompt` install CTA + iOS guide, Reports `@media print` & Print/PDF button, empty bar chart & Y-axis labels, plain-language copy (remove PBKDF2/UTF-8/hardcoded EGP), Debt payment history, Home highest-severity budget watch (`app.js`, views, `charts.js`, `css/base.css`) | Done |

---

## Final audit pass (2026-12-14)
Verified the uncommitted Cycle 4 work end to end and fixed the remaining gaps:
confirm-dialog promise hanging on Android Back, modal history-entry reuse,
Quick Add editing with all accounts archived, recent-repeat currency pairing,
goal/debt/category mutation locks (UI + store guards), whitespace-name and
double-submit guards, account/category delete confirmations, system-category
archiving, Settings install card (Android prompt + iOS guide), plain-language
copy, print report title, 44px touch targets, granular settings updates
(theme/snooze/last-account), auto-post failure isolation at boot, and
service-worker cache bump to v3. Added store-guard unit tests (11/11 passing).
