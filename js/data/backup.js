import { sha256Hex } from '../utils/crypto.js';
import { STORES } from './db.js';
import { CURRENCIES } from './currencies.js';
import { MAX_SAFE_MINOR } from '../utils/money.js';
import { parseISODate } from '../utils/date.js';
import { sanitizeColor } from '../utils/dom.js';

export const BACKUP_FORMAT = 'mizan-backup';
export const BACKUP_VERSION = 1;

// Sensitive lock settings are excluded from plain JSON exports so backups remain portable
// and never expose PIN hashes unnecessarily.
const EXCLUDED_SETTING_KEYS = new Set([
  'pinHash',
  'pinSalt',
  'pinIterations',
  'lockEnabled',
  'pinFailedAttempts',
  'pinLockoutUntil',
]);

const ALLOWED_BACKUP_SETTINGS = new Set([
  'onboardingDone',
  'baseCurrency',
  'theme',
  'privacyMode',
  'exchangeRates',
  'lastAccountId',
  'lastBackupAt',
  'snoozedReminders',
]);

function isKnownCurrency(code) {
  return typeof code === 'string' && Object.hasOwn(CURRENCIES, code);
}

function isSafeNonNegativeMinor(val) {
  return Number.isSafeInteger(val) && val >= 0 && val <= MAX_SAFE_MINOR;
}

function isSafeSignedMinor(val) {
  return Number.isSafeInteger(val) && Math.abs(val) <= MAX_SAFE_MINOR;
}

/**
 * Build a deterministic, checksummed JSON backup object from raw store arrays.
 */
export async function createBackupPayload(rawDbData) {
  const data = {};
  for (const storeName of STORES) {
    const records = Array.isArray(rawDbData[storeName]) ? rawDbData[storeName] : [];
    if (storeName === 'settings') {
      data[storeName] = records.filter((r) => r && !EXCLUDED_SETTING_KEYS.has(r.key));
    } else {
      data[storeName] = records;
    }
  }

  const serializedData = JSON.stringify(data);
  const checksum = await sha256Hex(serializedData);

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    checksum,
    counts: {
      accounts: data.accounts.length,
      categories: data.categories.length,
      transactions: data.transactions.length,
      budgets: data.budgets.length,
      goals: data.goals.length,
      recurring: data.recurring.length,
      debts: data.debts.length,
    },
    data,
  };
}

/**
 * Validate a parsed backup JSON object thoroughly before touching IndexedDB.
 * Enforces mandatory 64-char SHA-256 checksum, unique IDs, strict schemas on all 8 stores,
 * currency allowlists, integer bounds, valid ISO dates, and safe color values.
 * Returns { ok: true, data, counts, exportedAt } or { ok: false, error }.
 */
export async function validateBackupPayload(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup file is not a valid JSON object.' };
  }
  if (parsed.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'This file is not a Mizan backup file.' };
  }
  if (!Number.isInteger(parsed.version) || parsed.version < 1 || parsed.version > BACKUP_VERSION) {
    return { ok: false, error: `Unsupported backup version (${parsed.version}).` };
  }
  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    return { ok: false, error: 'Backup file is missing data records.' };
  }

  for (const storeName of STORES) {
    if (!Array.isArray(parsed.data[storeName])) {
      return { ok: false, error: `Backup file is missing "${storeName}" records.` };
    }
  }

  // Mandatory SHA-256 integrity checksum verification
  if (typeof parsed.checksum !== 'string' || !/^[0-9a-f]{64}$/i.test(parsed.checksum)) {
    return { ok: false, error: 'Backup is missing a valid SHA-256 integrity checksum.' };
  }
  const computed = await sha256Hex(JSON.stringify(parsed.data));
  if (computed !== parsed.checksum.toLowerCase()) {
    return { ok: false, error: 'Backup checksum mismatch — the file may be corrupted or edited.' };
  }

  // 1. Validate settings (reject nulls, unknown/polluting keys, duplicate keys, bad types)
  const seenSettingKeys = new Set();
  const cleanSettings = [];
  for (const item of parsed.data.settings) {
    if (!item || typeof item !== 'object' || typeof item.key !== 'string' || !item.key) {
      return { ok: false, error: 'Backup contains an invalid setting entry.' };
    }
    if (seenSettingKeys.has(item.key)) {
      return { ok: false, error: `Backup contains duplicate setting key "${item.key}".` };
    }
    seenSettingKeys.add(item.key);
    if (EXCLUDED_SETTING_KEYS.has(item.key) || !ALLOWED_BACKUP_SETTINGS.has(item.key)) {
      continue;
    }
    if (item.key === 'baseCurrency' && !isKnownCurrency(item.value)) {
      return { ok: false, error: `Backup uses unsupported base currency "${item.value}".` };
    }
    if (item.key === 'theme' && !['system', 'light', 'dark'].includes(item.value)) {
      return { ok: false, error: 'Backup contains an invalid theme setting.' };
    }
    if (item.key === 'lastBackupAt' && item.value !== null && typeof item.value !== 'string') {
      return { ok: false, error: 'Backup contains an invalid lastBackupAt value.' };
    }
    if (item.key === 'exchangeRates') {
      if (!item.value || typeof item.value !== 'object' || Array.isArray(item.value)) {
        return { ok: false, error: 'Backup contains invalid exchangeRates.' };
      }
      const safeRates = {};
      for (const [k, v] of Object.entries(item.value)) {
        if (isKnownCurrency(k)) {
          if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
            return { ok: false, error: `Backup contains invalid exchange rate for ${k}.` };
          }
          safeRates[k] = v;
        }
      }
      cleanSettings.push({ key: 'exchangeRates', value: safeRates });
      continue;
    }
    cleanSettings.push({ key: item.key, value: item.value });
  }

  // 2. Validate accounts
  const accountIds = new Set();
  const cleanAccounts = [];
  for (const acc of parsed.data.accounts) {
    if (!acc || typeof acc !== 'object' || typeof acc.id !== 'string' || !acc.id || typeof acc.name !== 'string' || !acc.name.trim()) {
      return { ok: false, error: 'Backup contains an invalid account record.' };
    }
    if (accountIds.has(acc.id)) {
      return { ok: false, error: 'Backup contains duplicate account IDs.' };
    }
    if (!isSafeSignedMinor(acc.initialBalance)) {
      return { ok: false, error: `Account "${acc.name}" has an invalid starting balance.` };
    }
    const curr = acc.currency || 'EGP';
    if (!isKnownCurrency(curr)) {
      return { ok: false, error: `Account "${acc.name}" uses unsupported currency "${curr}".` };
    }
    accountIds.add(acc.id);
    cleanAccounts.push({
      ...acc,
      currency: curr,
      color: sanitizeColor(acc.color, '#10b981'),
    });
  }

  // 3. Validate categories
  const categoryIds = new Set();
  const cleanCategories = [];
  for (const cat of parsed.data.categories) {
    if (
      !cat ||
      typeof cat !== 'object' ||
      typeof cat.id !== 'string' ||
      !cat.id ||
      typeof cat.name !== 'string' ||
      !cat.name.trim() ||
      !['expense', 'income'].includes(cat.type)
    ) {
      return { ok: false, error: 'Backup contains an invalid category record.' };
    }
    if (categoryIds.has(cat.id)) {
      return { ok: false, error: 'Backup contains duplicate category IDs.' };
    }
    categoryIds.add(cat.id);
    cleanCategories.push({
      ...cat,
      color: sanitizeColor(cat.color, '#64748b'),
    });
  }

  // 4. Validate transactions
  const txIds = new Set();
  for (const tx of parsed.data.transactions) {
    if (
      !tx ||
      typeof tx !== 'object' ||
      typeof tx.id !== 'string' ||
      !tx.id ||
      !['expense', 'income', 'transfer'].includes(tx.type) ||
      !isSafeNonNegativeMinor(tx.amount) ||
      typeof tx.accountId !== 'string' ||
      !accountIds.has(tx.accountId) ||
      !parseISODate(tx.date)
    ) {
      return { ok: false, error: 'Backup contains an invalid transaction record.' };
    }
    if (txIds.has(tx.id)) {
      return { ok: false, error: 'Backup contains duplicate transaction IDs.' };
    }
    const txCurr = tx.currency || 'EGP';
    if (!isKnownCurrency(txCurr)) {
      return { ok: false, error: `Backup transaction uses unsupported currency "${txCurr}".` };
    }
    if (tx.type === 'transfer') {
      if (typeof tx.toAccountId !== 'string' || !accountIds.has(tx.toAccountId) || tx.toAccountId === tx.accountId) {
        return { ok: false, error: 'Backup contains a transfer with an invalid destination account.' };
      }
      if (tx.toAmount !== null && tx.toAmount !== undefined && !isSafeNonNegativeMinor(tx.toAmount)) {
        return { ok: false, error: 'Backup contains an invalid transfer amount.' };
      }
      if (tx.toCurrency && !isKnownCurrency(tx.toCurrency)) {
        return { ok: false, error: `Backup transfer uses unsupported currency "${tx.toCurrency}".` };
      }
    }
    txIds.add(tx.id);
  }

  // 5. Validate budgets
  const budgetIds = new Set();
  const cleanBudgets = [];
  for (const bdg of parsed.data.budgets) {
    if (!bdg || typeof bdg !== 'object' || typeof bdg.id !== 'string' || !bdg.id || !isSafeNonNegativeMinor(bdg.amount)) {
      return { ok: false, error: 'Backup contains an invalid budget record.' };
    }
    if (budgetIds.has(bdg.id)) {
      return { ok: false, error: 'Backup contains duplicate budget IDs.' };
    }
    const bCurr = bdg.currency || 'EGP';
    if (!isKnownCurrency(bCurr)) {
      return { ok: false, error: `Backup budget uses unsupported currency "${bCurr}".` };
    }
    const warnPct = Number(bdg.warnAtPercent ?? 80);
    if (!Number.isFinite(warnPct) || warnPct < 1 || warnPct > 100) {
      return { ok: false, error: 'Backup contains an invalid budget warning percentage.' };
    }
    budgetIds.add(bdg.id);
    cleanBudgets.push({
      ...bdg,
      currency: bCurr,
      warnAtPercent: Math.min(99, Math.max(50, Math.round(warnPct))),
    });
  }

  // 6. Validate goals
  const goalIds = new Set();
  const cleanGoals = [];
  for (const goal of parsed.data.goals) {
    if (
      !goal ||
      typeof goal !== 'object' ||
      typeof goal.id !== 'string' ||
      !goal.id ||
      typeof goal.name !== 'string' ||
      !isSafeNonNegativeMinor(goal.targetAmount) ||
      !isSafeNonNegativeMinor(goal.savedAmount)
    ) {
      return { ok: false, error: 'Backup contains an invalid goal record.' };
    }
    if (goalIds.has(goal.id)) {
      return { ok: false, error: 'Backup contains duplicate goal IDs.' };
    }
    const gCurr = goal.currency || 'EGP';
    if (!isKnownCurrency(gCurr)) {
      return { ok: false, error: `Backup goal uses unsupported currency "${gCurr}".` };
    }
    if (goal.deadline !== null && goal.deadline !== undefined && goal.deadline !== '' && !parseISODate(goal.deadline)) {
      return { ok: false, error: 'Backup goal contains an invalid target date.' };
    }
    goalIds.add(goal.id);
    cleanGoals.push({
      ...goal,
      currency: gCurr,
      color: sanitizeColor(goal.color, '#10b981'),
    });
  }

  // 7. Validate recurring bills
  const recIds = new Set();
  const cleanRecurring = [];
  for (const rec of parsed.data.recurring) {
    if (
      !rec ||
      typeof rec !== 'object' ||
      typeof rec.id !== 'string' ||
      !rec.id ||
      typeof rec.title !== 'string' ||
      !isSafeNonNegativeMinor(rec.amount) ||
      !parseISODate(rec.nextDueDate)
    ) {
      return { ok: false, error: 'Backup contains an invalid recurring bill record.' };
    }
    if (recIds.has(rec.id)) {
      return { ok: false, error: 'Backup contains duplicate recurring bill IDs.' };
    }
    const rCurr = rec.currency || 'EGP';
    if (!isKnownCurrency(rCurr)) {
      return { ok: false, error: `Backup recurring bill uses unsupported currency "${rCurr}".` };
    }
    const remDays = Number(rec.remindDaysBefore ?? 1);
    if (!Number.isFinite(remDays) || remDays < 0 || remDays > 60) {
      return { ok: false, error: 'Backup contains an invalid reminder lead-time.' };
    }
    recIds.add(rec.id);
    cleanRecurring.push({
      ...rec,
      currency: rCurr,
      remindDaysBefore: Math.min(14, Math.max(0, Math.round(remDays))),
    });
  }

  // 8. Validate debts
  const debtIds = new Set();
  for (const debt of parsed.data.debts) {
    if (
      !debt ||
      typeof debt !== 'object' ||
      typeof debt.id !== 'string' ||
      !debt.id ||
      typeof debt.personName !== 'string' ||
      !['owed_to_me', 'i_owe'].includes(debt.direction) ||
      !isSafeNonNegativeMinor(debt.principalAmount) ||
      !isSafeNonNegativeMinor(debt.paidAmount) ||
      debt.paidAmount > debt.principalAmount
    ) {
      return { ok: false, error: 'Backup contains an invalid debt record.' };
    }
    if (debtIds.has(debt.id)) {
      return { ok: false, error: 'Backup contains duplicate debt IDs.' };
    }
    const dCurr = debt.currency || 'EGP';
    if (!isKnownCurrency(dCurr)) {
      return { ok: false, error: `Backup debt uses unsupported currency "${dCurr}".` };
    }
    if (debt.dueDate !== null && debt.dueDate !== undefined && debt.dueDate !== '' && !parseISODate(debt.dueDate)) {
      return { ok: false, error: 'Backup debt contains an invalid due date.' };
    }
    debtIds.add(debt.id);
  }

  return {
    ok: true,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
    data: {
      settings: cleanSettings,
      accounts: cleanAccounts,
      categories: cleanCategories,
      transactions: parsed.data.transactions,
      budgets: cleanBudgets,
      goals: cleanGoals,
      recurring: cleanRecurring,
      debts: parsed.data.debts,
    },
    counts: {
      accounts: cleanAccounts.length,
      categories: cleanCategories.length,
      transactions: parsed.data.transactions.length,
      budgets: cleanBudgets.length,
      goals: cleanGoals.length,
      recurring: cleanRecurring.length,
      debts: parsed.data.debts.length,
    },
  };
}
