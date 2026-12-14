import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseAmountToMinor,
  evaluateExpressionToMinor,
  evaluateExpressionDetailed,
  formatMinor,
  minorToInputString,
  convertMinor,
  sumMinor,
  calcPercent,
} from '../js/utils/money.js';
import {
  advanceRecurrenceDate,
  diffDaysISO,
  shiftMonth,
  daysInMonth,
  endOfMonthISO,
  parseISODate,
} from '../js/utils/date.js';
import { escapeCsvCell, transactionsToCSV } from '../js/utils/csv.js';
import { hashPin, verifyPin, sha256Hex } from '../js/utils/crypto.js';
import { createBackupPayload, validateBackupPayload } from '../js/data/backup.js';
import { buildSampleDataset } from '../js/data/defaults.js';
import { escapeHTML, sanitizeColor } from '../js/utils/dom.js';
import { icon } from '../js/ui/icons.js';
import { store } from '../js/data/store.js';

test('money: exact integer parsing avoids IEEE-754 float errors', () => {
  assert.equal(parseAmountToMinor('19.99', 'EGP'), 1999);
  assert.equal(parseAmountToMinor('0.1', 'EGP'), 10);
  assert.equal(parseAmountToMinor('0.29', 'EGP'), 29);
  assert.equal(parseAmountToMinor('1,250.50', 'EGP'), 125050);
  assert.equal(parseAmountToMinor('1250.555', 'EGP'), 125056); // half-up
  assert.equal(parseAmountToMinor('100', 'JPY'), 100);
  assert.equal(parseAmountToMinor('1.234', 'KWD'), 1234);
  assert.equal(parseAmountToMinor('١٢٥٫٥٠', 'EGP'), 12550); // Arabic-Indic digits
  assert.equal(parseAmountToMinor('-50', 'EGP'), null);
  assert.equal(parseAmountToMinor('-50.25', 'EGP', { allowNegative: true }), -5025);
  assert.equal(parseAmountToMinor('abc', 'EGP'), null);
  assert.equal(parseAmountToMinor('90000000000000', 'JPY'), 90000000000000);
});

test('money: calculator expression evaluation uses exact BigInt rationals without crashes', () => {
  assert.equal(evaluateExpressionToMinor('19.99+0.01', 'EGP'), 2000);
  assert.equal(evaluateExpressionToMinor('120+45.5×2', 'EGP'), 21100);
  assert.equal(evaluateExpressionToMinor('100÷3', 'EGP'), 3333);
  assert.equal(evaluateExpressionToMinor('500-125.75', 'EGP'), 37425);
  assert.equal(evaluateExpressionToMinor('50+', 'EGP'), 5000);

  // Regression tests for exact rational arithmetic (no 10^6 intermediate truncation)
  assert.equal(evaluateExpressionToMinor('1/3*30000', 'EGP'), 1000000);
  assert.equal(evaluateExpressionToMinor('1/3*3000', 'KWD'), 1000000);
  assert.equal(evaluateExpressionToMinor('100000*0.0000005', 'EGP'), 5);

  // Regression tests for uncaught SyntaxError crashes
  assert.deepEqual(evaluateExpressionDetailed('1000000000000000000000+1', 'EGP'), { minor: null, error: 'invalid' });
  assert.deepEqual(evaluateExpressionDetailed('-1.2.3+10', 'EGP'), { minor: null, error: 'invalid' });
  assert.deepEqual(evaluateExpressionDetailed('100÷0', 'EGP'), { minor: null, error: 'divide_by_zero' });
  assert.deepEqual(evaluateExpressionDetailed('50-100', 'EGP'), { minor: null, error: 'negative' });
});

test('money: formatting, compact tiers, and calcPercent boundary', () => {
  assert.equal(formatMinor(125050, 'EGP'), 'EGP 1,250.50');
  assert.equal(formatMinor(125000, 'EGP', { hideDecimalsWhenWhole: true }), 'EGP 1,250');
  assert.equal(formatMinor(-5000, 'USD'), '−$50.00');
  assert.equal(formatMinor(5000, 'USD', { showSign: true }), '+$50.00');
  assert.equal(formatMinor(1500, 'JPY'), '¥1,500');
  assert.equal(formatMinor(1250, 'KWD'), 'KWD 1.250');
  assert.equal(minorToInputString(1999, 'EGP'), '19.99');
  assert.equal(minorToInputString(2000, 'EGP'), '20');

  // Compact mode regressions
  assert.equal(formatMinor(999_999_00, 'EGP', { compact: true }), 'EGP 1M');
  assert.equal(formatMinor(1_500_000_00, 'EGP', { compact: true }), 'EGP 1.5M');
  assert.equal(formatMinor(2_500_000_000_00, 'EGP', { compact: true }), 'EGP 2.5B');

  // calcPercent must not round up to 100% while money remains
  assert.equal(calcPercent(9960, 10000), 99);
  assert.equal(calcPercent(10000, 10000), 100);
  assert.equal(calcPercent(10500, 10000), 105);
});

test('money: multi-currency conversion uses exact BigInt rationals (no float64 half-up drift)', () => {
  const rates = { EGP: 1, USD: 50, EUR: 54, KWD: 160, JPY: 0.33 };
  assert.equal(convertMinor(1000, 'USD', 'EGP', rates), 50000);
  assert.equal(convertMinor(50000, 'EGP', 'USD', rates), 1000);
  assert.equal(convertMinor(1000, 'KWD', 'EGP', rates), 16000);
  assert.equal(convertMinor(100, 'JPY', 'EGP', rates), 3300);
  // Exact half-up regressions (previously failed in float64)
  assert.equal(convertMinor(725, 'EGP', 'USD', rates), 15); // 7.25 / 50 = $0.145 -> 15 cents
  assert.equal(convertMinor(189, 'EGP', 'EUR', rates), 4);  // 1.89 / 54 = €0.035 -> 4 cents
  assert.equal(sumMinor([1999, 1, 500]), 2500);
});

test('date: month-end recurrence clamping, anchorDay preservation, and leap years', () => {
  assert.equal(advanceRecurrenceDate('2026-01-31', 'monthly', 1, 31), '2026-02-28');
  assert.equal(advanceRecurrenceDate('2026-02-28', 'monthly', 1, 31), '2026-03-31'); // anchor preserved!
  assert.equal(advanceRecurrenceDate('2028-01-31', 'monthly', 1, 31), '2028-02-29'); // leap year
  assert.equal(advanceRecurrenceDate('2028-02-29', 'yearly', 1, 29), '2029-02-28');
  assert.equal(advanceRecurrenceDate('2026-12-14', 'weekly', 1), '2026-12-21');
  assert.equal(diffDaysISO('2026-12-10', '2026-12-14'), 4);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(endOfMonthISO('2028-02'), '2028-02-29');
  assert.equal(parseISODate('2026-02-30'), null);
});

test('csv: RFC-4180 quoting keeps negative numbers numeric while blocking formula injection', () => {
  assert.equal(escapeCsvCell('-145.5'), '-145.5');
  assert.equal(escapeCsvCell('-100'), '-100');
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell(' =1+1'), "' =1+1");
  assert.equal(escapeCsvCell('+1+1'), "'+1+1");
  assert.equal(escapeCsvCell('-1+1'), "'-1+1");
  assert.equal(escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');

  const accountsById = new Map([['a1', { name: 'Cash' }]]);
  const categoriesById = new Map([['c1', { name: 'Food' }]]);
  const csv = transactionsToCSV([
    {
      date: '2026-12-14',
      time: '09:30',
      type: 'expense',
      amount: 12550,
      currency: 'EGP',
      accountId: 'a1',
      categoryId: 'c1',
      note: '=HYPERLINK("bad")',
      tags: ['coffee'],
    },
  ], { accountsById, categoriesById });
  assert.ok(csv.startsWith('\uFEFFDate,Time,Type,'));
  assert.ok(csv.includes(',-125.5,EGP,'));
  assert.ok(csv.includes('"\'=HYPERLINK(""bad"")"'));
});

test('defaults: sample dataset scales properly for JPY (0 decimals) and KWD (3 decimals)', () => {
  const jpy = buildSampleDataset('JPY');
  assert.equal(jpy.accounts[0].initialBalance, 1500);
  const kwd = buildSampleDataset('KWD');
  assert.equal(kwd.accounts[0].initialBalance, 1500000);
});

test('crypto: PBKDF2 PIN hashing & verification + SHA-256 checksum', async () => {
  const { hash, salt, iterations } = await hashPin('1234', undefined, 20_000);
  assert.equal(hash.length, 64);
  assert.equal(await verifyPin('1234', hash, salt, iterations), true);
  assert.equal(await verifyPin('1235', hash, salt, iterations), false);
  const digest = await sha256Hex('mizan');
  assert.equal(digest.length, 64);
});

test('backup: strict 8-store schema validation, mandatory checksum, duplicate ID & CSS injection protection', async () => {
  const sampleRaw = {
    settings: [
      { key: 'baseCurrency', value: 'EGP' },
      { key: 'pinHash', value: 'secret-should-not-export' },
    ],
    accounts: [{ id: 'a1', name: 'Cash', initialBalance: 50000, currency: 'EGP', color: 'red;background:url(https://evil.test)' }],
    categories: [{ id: 'c1', name: 'Food', type: 'expense', color: '#10b981' }],
    transactions: [{ id: 't1', type: 'expense', amount: 1500, currency: 'EGP', accountId: 'a1', date: '2026-12-14' }],
    budgets: [{ id: 'b1', categoryId: '__all__', amount: 10000, currency: 'EGP', warnAtPercent: 80 }],
    goals: [{ id: 'g1', name: 'Trip', targetAmount: 10000, savedAmount: 1000, currency: 'EGP', deadline: null }],
    recurring: [{ id: 'r1', title: 'Net', amount: 35000, currency: 'EGP', nextDueDate: '2026-12-20', remindDaysBefore: 2 }],
    debts: [{ id: 'd1', personName: 'Ali', direction: 'owed_to_me', principalAmount: 5000, paidAmount: 1000, currency: 'EGP' }],
  };

  const payload = await createBackupPayload(sampleRaw);
  assert.equal(payload.data.settings.some((s) => s.key === 'pinHash'), false);

  const valid = await validateBackupPayload(payload);
  assert.equal(valid.ok, true);
  assert.equal(valid.counts.transactions, 1);
  // Malicious CSS color sanitized to safe default
  assert.equal(valid.data.accounts[0].color, '#10b981');

  // Tamper with amount -> checksum rejects
  const tampered = structuredClone(payload);
  tampered.data.transactions[0].amount = 999999;
  assert.equal((await validateBackupPayload(tampered)).ok, false);

  // Missing checksum -> rejected (no bypass!)
  const noCheck = structuredClone(payload);
  delete noCheck.checksum;
  const noCheckRes = await validateBackupPayload(noCheck);
  assert.equal(noCheckRes.ok, false);
  assert.match(noCheckRes.error, /checksum/i);

  // Helper to re-sign a mutated backup to test schema rules
  const resign = async (mutator) => {
    const raw = structuredClone(sampleRaw);
    mutator(raw);
    return createBackupPayload(raw);
  };

  // Duplicate transaction ID -> rejected
  assert.equal((await validateBackupPayload(await resign((r) => r.transactions.push({ ...r.transactions[0] })))).ok, false);
  // Invalid date -> rejected
  assert.equal((await validateBackupPayload(await resign((r) => { r.transactions[0].date = '2026-02-30'; }))).ok, false);
  // Unknown currency -> rejected
  assert.equal((await validateBackupPayload(await resign((r) => { r.accounts[0].currency = 'FAKE'; }))).ok, false);
  // Orphan accountId -> rejected
  assert.equal((await validateBackupPayload(await resign((r) => { r.transactions[0].accountId = 'missing'; }))).ok, false);
  // Negative goal target -> rejected
  assert.equal((await validateBackupPayload(await resign((r) => { r.goals[0].targetAmount = -100; }))).ok, false);
  // Debt paidAmount > principalAmount -> rejected
  assert.equal((await validateBackupPayload(await resign((r) => { r.debts[0].paidAmount = 99999; }))).ok, false);
  // Corrupted recurring remindDaysBefore XSS payload -> rejected
  assert.equal((await validateBackupPayload(await resign((r) => { r.recurring[0].remindDaysBefore = '<img src=x onerror=1>'; }))).ok, false);
  // Null settings entry in a signed payload -> rejected
  const nullSettingPayload = structuredClone(payload);
  nullSettingPayload.data.settings.push(null);
  nullSettingPayload.checksum = await sha256Hex(JSON.stringify(nullSettingPayload.data));
  assert.equal((await validateBackupPayload(nullSettingPayload)).ok, false);
});

test('dom & icons: XSS escaping, CSS color sanitization, and prototype-safe icon lookup', () => {
  assert.equal(escapeHTML('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(sanitizeColor('#10b981'), '#10b981');
  assert.equal(sanitizeColor('var(--primary)'), 'var(--primary)');
  assert.equal(sanitizeColor('red;background:url(https://evil.test)', '#64748b'), '#64748b');
  assert.equal(sanitizeColor('expression(alert(1))', '#64748b'), '#64748b');
  // Prototype-chain icon lookup must fall back cleanly to tag icon, never inject [native code]
  const protoIcon = icon('constructor');
  assert.ok(!protoIcon.includes('native code'));
  assert.ok(protoIcon.includes('<svg'));
});


test('store guards: whitespace names and history-breaking mutations are rejected', async () => {
  // Seed in-memory state only; every case below must throw before any
  // IndexedDB write is attempted, so no database is needed in Node.
  store.accounts = [{ id: 'acc1', name: 'Cash', currency: 'EGP', archived: true, initialBalance: 0 }];
  store.categories = [{ id: 'cat1', name: 'Food', type: 'expense', archived: false }];
  store.transactions = [{ id: 'tx1', type: 'expense', categoryId: 'cat1', accountId: 'acc1', goalId: 'goal1', debtId: 'debt1' }];
  store.budgets = [];
  store.goals = [{ id: 'goal1', name: 'Trip', currency: 'EGP', targetAmount: 100000, savedAmount: 5000 }];
  store.debts = [{ id: 'debt1', personName: 'Omar', direction: 'owed_to_me', currency: 'EGP', principalAmount: 10000, paidAmount: 0, payments: [] }];
  store.recurring = [{ id: 'rec1', title: 'Rent', type: 'expense', amount: 100000, currency: 'EGP', accountId: 'acc1', categoryId: 'cat1', frequency: 'monthly', nextDueDate: '2026-01-01', active: true, autoPost: false }];

  await assert.rejects(() => store.saveAccount({ name: '   ', currency: 'EGP' }), /account name/);
  await assert.rejects(() => store.saveCategory({ name: ' ', type: 'expense' }), /category name/);
  await assert.rejects(
    () => store.saveCategory({ id: 'cat1', name: 'Food', type: 'income' }),
    /type cannot be changed/
  );
  await assert.rejects(
    () => store.saveGoal({ id: 'goal1', name: 'Trip', targetAmount: 100000, savedAmount: 5000, currency: 'USD' }),
    /Cannot change the currency/
  );
  await assert.rejects(
    () => store.saveDebt({ id: 'debt1', personName: 'Omar', direction: 'i_owe', principalAmount: 10000, currency: 'EGP' }),
    /Cannot change currency or direction/
  );
  await assert.rejects(() => store.payRecurringNow('rec1'), /archived/);
});
