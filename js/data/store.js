import * as db from './db.js';
import { DEFAULT_CURRENCY, getDefaultExchangeRates } from './currencies.js';
import { getDefaultCategories, buildSampleDataset } from './defaults.js';
import { convertMinor, calcPercent, minorToInputString, formatMinor } from '../utils/money.js';
import {
  todayISO,
  nowTimeHHMM,
  currentMonthISO,
  getMonthKey,
  shiftMonth,
  daysInMonth,
  advanceRecurrenceDate,
  diffDaysISO,
  getRecentMonths,
  makeLocalTimestamp,
} from '../utils/date.js';
import { createId } from '../utils/id.js';
import { createBackupPayload, validateBackupPayload } from './backup.js';
import { sanitizeColor } from '../utils/dom.js';

const DEFAULT_SETTINGS = {
  onboardingDone: false,
  baseCurrency: DEFAULT_CURRENCY,
  theme: 'system', // 'system' | 'light' | 'dark'
  privacyMode: false,
  lockEnabled: false,
  pinHash: null,
  pinSalt: null,
  pinIterations: 150_000,
  autoLockMinutes: 1, // 0 = immediate on hide, 1, 5, 15
  pinFailedAttempts: 0,
  pinLockoutUntil: 0,
  exchangeRates: getDefaultExchangeRates(),
  lastAccountId: null,
  lastBackupAt: null,
  snoozedReminders: {}, // { [recurringId]: YYYY-MM-DD }
};

function compareTxDesc(a, b) {
  if (b.date !== a.date) return String(b.date || '').localeCompare(String(a.date || ''));
  if ((b.timestamp || 0) !== (a.timestamp || 0)) return (b.timestamp || 0) - (a.timestamp || 0);
  return (b.createdAt || 0) - (a.createdAt || 0);
}

class MoneyStore {
  constructor() {
    this.settings = { ...DEFAULT_SETTINGS };
    this.accounts = [];
    this.categories = [];
    this.transactions = [];
    this.budgets = [];
    this.goals = [];
    this.recurring = [];
    this.debts = [];
    this.listeners = new Set();
    this._balanceCache = null;
    this._initialized = false;
    this._tabId = createId('tab');
    this._channel = null;
    this._initSyncChannel();
  }

  _initSyncChannel() {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this._channel = new BroadcastChannel('mizan-sync');
        this._channel.unref?.(); // Node only: don't keep test processes alive
        this._channel.onmessage = async (ev) => {
          if (ev.data?.sender === this._tabId) return;
          if (ev.data?.type === 'reload' && this._initialized) {
            const raw = await db.loadEntireDatabase();
            this._hydrateFromRaw(raw);
            this._emitLocal('sync');
          }
        };
      }
    } catch {
      this._channel = null;
    }
  }

  _emitLocal(event = 'change', meta = null) {
    this._balanceCache = null;
    for (const fn of this.listeners) {
      try {
        fn(event, this, meta);
      } catch (err) {
        console.error('Store listener error:', err);
      }
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(event = 'change', meta = null) {
    this._emitLocal(event, meta);
    if (event !== 'init' && event !== 'sync' && this._channel) {
      try {
        this._channel.postMessage({ type: 'reload', sender: this._tabId });
      } catch { /* ignore */ }
    }
  }

  async init() {
    if (this._initialized) return;
    const raw = await db.loadEntireDatabase();
    this._hydrateFromRaw(raw);

    if (this.categories.length === 0) {
      const defaults = getDefaultCategories();
      await db.putMany('categories', defaults);
      this.categories = defaults;
    }

    this._initialized = true;
    await this.processAutoRecurring();
    this.emit('init');
  }

  _hydrateFromRaw(raw) {
    const mergedSettings = {
      ...DEFAULT_SETTINGS,
      exchangeRates: getDefaultExchangeRates(),
    };
    for (const item of raw.settings || []) {
      if (!item || typeof item.key !== 'string' || !Object.hasOwn(DEFAULT_SETTINGS, item.key)) continue;
      if (item.key === 'exchangeRates' && item.value && typeof item.value === 'object') {
        const cleanRates = getDefaultExchangeRates();
        for (const [k, v] of Object.entries(item.value)) {
          if (Object.hasOwn(cleanRates, k) && typeof v === 'number' && Number.isFinite(v) && v > 0) {
            cleanRates[k] = v;
          }
        }
        mergedSettings.exchangeRates = cleanRates;
      } else {
        mergedSettings[item.key] = item.value;
      }
    }
    this.settings = mergedSettings;
    this.accounts = (raw.accounts || []).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    this.categories = (raw.categories || []).slice().sort((a, b) => (a.sortOrder ?? 50) - (b.sortOrder ?? 50));
    this.transactions = (raw.transactions || []).slice().sort(compareTxDesc);
    this.budgets = raw.budgets || [];
    this.goals = raw.goals || [];
    this.recurring = raw.recurring || [];
    this.debts = raw.debts || [];
    this._balanceCache = null;
  }

  _insertSortedTx(tx) {
    this.transactions = [tx, ...this.transactions.filter((t) => t.id !== tx.id)].sort(compareTxDesc);
  }

  // ---------- Settings ----------
  async setSetting(key, value) {
    if (!Object.hasOwn(DEFAULT_SETTINGS, key)) return;
    await db.putOne('settings', { key, value });
    this.settings[key] = value;
    this.emit('settings', { keys: [key] });
  }

  async setSettings(obj) {
    const ops = [];
    const validEntries = [];
    for (const [key, value] of Object.entries(obj)) {
      if (!Object.hasOwn(DEFAULT_SETTINGS, key)) continue;
      ops.push({ store: 'settings', action: 'put', value: { key, value } });
      validEntries.push([key, value]);
    }
    await db.runAtomic(ops);
    for (const [key, value] of validEntries) {
      this.settings[key] = value;
    }
    this.emit('settings', { keys: validEntries.map(([k]) => k) });
  }

  // ---------- Lookup Maps ----------
  getAccountsMap() {
    return new Map(this.accounts.map((a) => [a.id, a]));
  }

  getCategoriesMap() {
    return new Map(this.categories.map((c) => [c.id, c]));
  }

  getActiveAccounts() {
    return this.accounts.filter((a) => !a.archived);
  }

  getActiveCategories(type = null) {
    return this.categories.filter((c) => !c.archived && (!type || c.type === type));
  }

  accountHasActivity(accountId) {
    return (
      this.transactions.some((t) => t.accountId === accountId || t.toAccountId === accountId) ||
      this.recurring.some((r) => r.accountId === accountId)
    );
  }

  /**
   * Sort active categories by usage frequency & recency so Quick Add puts
   * the user's favorite categories right under their thumb.
   */
  getSmartCategories(type) {
    const counts = new Map();
    const recentBoost = new Map();
    let idx = 0;
    for (const tx of this.transactions) {
      if (tx.type !== type || !tx.categoryId || tx.goalId || tx.debtId) continue;
      counts.set(tx.categoryId, (counts.get(tx.categoryId) || 0) + 1);
      if (idx < 15 && !recentBoost.has(tx.categoryId)) {
        recentBoost.set(tx.categoryId, 15 - idx);
      }
      idx++;
    }
    return this.getActiveCategories(type).sort((a, b) => {
      const scoreA = (counts.get(a.id) || 0) * 3 + (recentBoost.get(a.id) || 0);
      const scoreB = (counts.get(b.id) || 0) * 3 + (recentBoost.get(b.id) || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return (a.sortOrder ?? 50) - (b.sortOrder ?? 50);
    });
  }

  // ---------- Deterministic Balances (Zero Drift) ----------
  getAccountBalancesMap() {
    if (this._balanceCache) return this._balanceCache;
    const accMap = this.getAccountsMap();
    const map = new Map();
    for (const acc of this.accounts) {
      map.set(acc.id, Number.isSafeInteger(acc.initialBalance) ? acc.initialBalance : 0);
    }
    for (const tx of this.transactions) {
      if (tx.type === 'expense') {
        if (map.has(tx.accountId)) {
          map.set(tx.accountId, map.get(tx.accountId) - tx.amount);
        }
      } else if (tx.type === 'income') {
        if (map.has(tx.accountId)) {
          map.set(tx.accountId, map.get(tx.accountId) + tx.amount);
        }
      } else if (tx.type === 'transfer') {
        if (map.has(tx.accountId)) {
          map.set(tx.accountId, map.get(tx.accountId) - tx.amount);
        }
        if (tx.toAccountId && map.has(tx.toAccountId)) {
          const toAcc = accMap.get(tx.toAccountId);
          const credit = Number.isSafeInteger(tx.toAmount)
            ? tx.toAmount
            : convertMinor(tx.amount, tx.currency, toAcc?.currency || tx.currency, this.settings.exchangeRates);
          map.set(tx.toAccountId, map.get(tx.toAccountId) + credit);
        }
      }
    }
    this._balanceCache = map;
    return map;
  }

  getAccountBalance(accountId) {
    return this.getAccountBalancesMap().get(accountId) ?? 0;
  }

  getTotalNetWorthBase() {
    const base = this.settings.baseCurrency;
    const rates = this.settings.exchangeRates;
    const balances = this.getAccountBalancesMap();
    // Sum by currency first to minimize rounding drift across accounts
    const byCurrency = new Map();
    for (const acc of this.accounts) {
      if (acc.archived || acc.includeInNetWorth === false) continue;
      const bal = balances.get(acc.id) ?? 0;
      byCurrency.set(acc.currency, (byCurrency.get(acc.currency) || 0) + bal);
    }
    let total = 0;
    for (const [curr, sumMinor] of byCurrency.entries()) {
      total += convertMinor(sumMinor, curr, base, rates);
    }
    return total;
  }

  toBaseCurrency(minorInt, fromCurrency) {
    return convertMinor(minorInt, fromCurrency, this.settings.baseCurrency, this.settings.exchangeRates);
  }

  _sumCurrencyMapToBase(currMap) {
    let total = 0;
    for (const [curr, sum] of currMap.entries()) {
      total += this.toBaseCurrency(sum, curr);
    }
    return total;
  }

  // ---------- Accounts CRUD ----------
  async saveAccount(input) {
    const now = Date.now();
    const existing = input.id ? this.accounts.find((a) => a.id === input.id) : null;
    const nextCurrency = input.currency || existing?.currency || this.settings.baseCurrency;

    if (existing && existing.currency !== nextCurrency && this.accountHasActivity(existing.id)) {
      throw new Error('Cannot change currency on an account that already has transactions or recurring bills. Create a new account in the new currency instead.');
    }

    if (!String(input.name || '').trim()) throw new Error('Please enter an account name.');
    const record = {
      id: existing ? existing.id : createId('acc'),
      name: String(input.name).trim(),
      type: input.type || 'cash',
      currency: nextCurrency,
      initialBalance: Number.isSafeInteger(input.initialBalance) ? input.initialBalance : 0,
      color: sanitizeColor(input.color, '#10b981'),
      icon: input.icon || 'wallet',
      archived: Boolean(input.archived),
      includeInNetWorth: input.includeInNetWorth !== false,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };
    await db.putOne('accounts', record);
    if (existing) {
      this.accounts = this.accounts.map((a) => (a.id === record.id ? record : a));
    } else {
      this.accounts = [...this.accounts, record];
    }
    this.emit('accounts');
    return record;
  }

  async archiveAccount(id, archived = true) {
    const acc = this.accounts.find((a) => a.id === id);
    if (!acc) return;
    return this.saveAccount({ ...acc, archived });
  }

  async deleteAccount(id) {
    if (this.accountHasActivity(id)) {
      throw new Error('This account has transactions or recurring bills. Archive it instead to keep your history intact.');
    }
    await db.deleteOne('accounts', id);
    this.accounts = this.accounts.filter((a) => a.id !== id);
    if (this.settings.lastAccountId === id) {
      const fallbackId = this.getActiveAccounts()[0]?.id || null;
      await this.setSetting('lastAccountId', fallbackId);
    }
    this.emit('accounts');
  }

  // ---------- Categories CRUD ----------
  async saveCategory(input) {
    const existing = input.id ? this.categories.find((c) => c.id === input.id) : null;
    if (!String(input.name || '').trim()) throw new Error('Please enter a category name.');
    const nextType = input.type === 'income' ? 'income' : 'expense';
    if (existing && existing.type !== nextType) {
      const used =
        this.transactions.some((t) => t.categoryId === existing.id) ||
        this.budgets.some((b) => b.categoryId === existing.id) ||
        this.recurring.some((r) => r.categoryId === existing.id);
      if (used) {
        throw new Error('This category is already used by transactions, budgets, or bills, so its type cannot be changed. Create a new category instead.');
      }
    }
    const record = {
      id: existing ? existing.id : createId('cat'),
      name: String(input.name).trim(),
      type: nextType,
      icon: input.icon || 'tag',
      color: sanitizeColor(input.color, '#6366f1'),
      isSystem: existing ? Boolean(existing.isSystem) : false,
      archived: Boolean(input.archived),
      sortOrder: existing ? existing.sortOrder : this.categories.length + 1,
    };
    await db.putOne('categories', record);
    if (existing) {
      this.categories = this.categories.map((c) => (c.id === record.id ? record : c));
    } else {
      this.categories = [...this.categories, record];
    }
    this.emit('categories');
    return record;
  }

  async deleteCategory(id) {
    const used =
      this.transactions.some((t) => t.categoryId === id) ||
      this.budgets.some((b) => b.categoryId === id) ||
      this.recurring.some((r) => r.categoryId === id);

    if (used) {
      const cat = this.categories.find((c) => c.id === id);
      if (cat) return this.saveCategory({ ...cat, archived: true });
      return;
    }
    await db.deleteOne('categories', id);
    this.categories = this.categories.filter((c) => c.id !== id);
    this.emit('categories');
  }

  // ---------- Transactions CRUD ----------
  async addTransaction(input) {
    const now = Date.now();
    const account = this.accounts.find((a) => a.id === input.accountId);
    if (!account) throw new Error('Please choose a valid account.');
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new Error('Amount must be greater than zero.');
    }

    const type = ['expense', 'income', 'transfer'].includes(input.type) ? input.type : 'expense';
    let toAccount = null;
    let toAmount = null;
    let toCurrency = null;

    if (type === 'transfer') {
      toAccount = this.accounts.find((a) => a.id === input.toAccountId);
      if (!toAccount) throw new Error('Please choose a destination account.');
      if (toAccount.id === account.id) throw new Error('Source and destination accounts must be different.');
      toCurrency = toAccount.currency;
      if (Number.isSafeInteger(input.toAmount) && input.toAmount > 0) {
        toAmount = input.toAmount;
      } else {
        toAmount = convertMinor(input.amount, account.currency, toAccount.currency, this.settings.exchangeRates);
        if (toAmount <= 0) throw new Error('Converted transfer amount is below 1 minor unit in the destination currency.');
      }
    }

    const date = input.date || todayISO();
    const time = input.time || nowTimeHHMM();

    // Snapshot pre-save budget statuses so we only alert on newly crossed thresholds / overages
    const isCurrentMonthExpense = type === 'expense' && !input.goalId && !input.debtId && getMonthKey(date) === currentMonthISO();
    const beforeStatuses = isCurrentMonthExpense ? this.getBudgetStatuses(currentMonthISO()) : null;

    const record = {
      id: createId('tx'),
      type,
      amount: input.amount,
      currency: account.currency,
      accountId: account.id,
      toAccountId: toAccount ? toAccount.id : null,
      toAmount,
      toCurrency,
      categoryId: type === 'transfer' ? null : (input.categoryId || (type === 'income' ? 'cat_other_inc' : 'cat_other_exp')),
      date,
      time,
      timestamp: makeLocalTimestamp(date, time),
      note: String(input.note || '').trim(),
      tags: Array.isArray(input.tags) ? input.tags.filter(Boolean) : [],
      recurringId: input.recurringId || null,
      debtId: input.debtId || null,
      debtPaymentId: input.debtPaymentId || null,
      goalId: input.goalId || null,
      goalDeltaMinor: input.goalDeltaMinor ?? null,
      createdAt: now,
      updatedAt: now,
    };

    await db.runAtomic([
      { store: 'transactions', action: 'put', value: record },
      { store: 'settings', action: 'put', value: { key: 'lastAccountId', value: account.id } },
    ]);

    this.settings.lastAccountId = account.id;
    this._insertSortedTx(record);
    this.emit('transactions');

    const warnings = isCurrentMonthExpense
      ? this.checkBudgetWarningsForTransaction(record, beforeStatuses)
      : [];
    return { transaction: record, warnings };
  }

  async updateTransaction(id, updates) {
    const existing = this.transactions.find((t) => t.id === id);
    if (!existing) throw new Error('Transaction not found.');

    const isLinked = Boolean(existing.goalId || existing.debtId);
    if (isLinked) {
      if (
        (updates.amount !== undefined && updates.amount !== existing.amount) ||
        (updates.type !== undefined && updates.type !== existing.type) ||
        (updates.accountId !== undefined && updates.accountId !== existing.accountId)
      ) {
        throw new Error('To change the amount or account of a goal/debt entry, delete it and record a new entry from Plan.');
      }
    }

    const account = this.accounts.find((a) => a.id === (updates.accountId || existing.accountId));
    if (!account) throw new Error('Please choose a valid account.');
    const amount = updates.amount ?? existing.amount;
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error('Amount must be greater than zero.');
    }

    const type = updates.type || existing.type;
    let toAccountId = null;
    let toAmount = null;
    let toCurrency = null;

    if (type === 'transfer') {
      const targetId = updates.toAccountId ?? existing.toAccountId;
      const toAccount = this.accounts.find((a) => a.id === targetId);
      if (!toAccount) throw new Error('Please choose a destination account.');
      if (toAccount.id === account.id) throw new Error('Source and destination accounts must be different.');
      toAccountId = toAccount.id;
      toCurrency = toAccount.currency;
      toAmount = Number.isSafeInteger(updates.toAmount) && updates.toAmount > 0
        ? updates.toAmount
        : convertMinor(amount, account.currency, toAccount.currency, this.settings.exchangeRates);
      if (toAmount <= 0) throw new Error('Converted transfer amount is below 1 minor unit in the destination currency.');
    }

    const date = updates.date || existing.date;
    const time = updates.time || existing.time || '12:00';
    const isCurrentMonthExpense = type === 'expense' && !isLinked && getMonthKey(date) === currentMonthISO();
    const beforeStatuses = isCurrentMonthExpense ? this.getBudgetStatuses(currentMonthISO()) : null;

    const updated = {
      ...existing,
      type,
      amount,
      currency: account.currency,
      accountId: account.id,
      toAccountId,
      toAmount,
      toCurrency,
      categoryId: type === 'transfer' ? null : (updates.categoryId ?? existing.categoryId),
      date,
      time,
      timestamp: date === existing.date && time === existing.time ? existing.timestamp : makeLocalTimestamp(date, time),
      note: updates.note !== undefined ? String(updates.note).trim() : existing.note,
      tags: updates.tags !== undefined ? updates.tags : existing.tags,
      updatedAt: Date.now(),
    };

    await db.putOne('transactions', updated);
    this._insertSortedTx(updated);
    this.emit('transactions');

    const warnings = isCurrentMonthExpense
      ? this.checkBudgetWarningsForTransaction(updated, beforeStatuses)
      : [];
    return { transaction: updated, warnings };
  }

  /**
   * Atomically delete a transaction and reconcile any linked Goal or Debt payment.
   * Returns a snapshot object suitable for restoreTransaction() Undo.
   */
  async deleteTransaction(id) {
    const existing = this.transactions.find((t) => t.id === id);
    if (!existing) return null;

    const ops = [{ store: 'transactions', action: 'delete', key: id }];
    let updatedGoal = null;
    let updatedDebt = null;
    let undoMeta = { tx: existing, prevGoal: null, prevDebt: null };

    // Reconcile linked goal contribution/withdrawal
    if (existing.goalId && Number.isSafeInteger(existing.goalDeltaMinor)) {
      const goal = this.goals.find((g) => g.id === existing.goalId);
      if (goal) {
        undoMeta.prevGoal = structuredClone(goal);
        const nextSaved = Math.max(0, goal.savedAmount - existing.goalDeltaMinor);
        updatedGoal = {
          ...goal,
          savedAmount: nextSaved,
          completed: nextSaved >= goal.targetAmount,
          updatedAt: Date.now(),
        };
        ops.push({ store: 'goals', action: 'put', value: updatedGoal });
      }
    }

    // Reconcile linked debt payment
    if (existing.debtId && existing.debtPaymentId) {
      const debt = this.debts.find((d) => d.id === existing.debtId);
      if (debt) {
        const pay = (debt.payments || []).find((p) => p.id === existing.debtPaymentId || p.transactionId === existing.id);
        if (pay) {
          undoMeta.prevDebt = structuredClone(debt);
          const nextPayments = debt.payments.filter((p) => p.id !== pay.id);
          const nextPaid = Math.max(0, debt.paidAmount - pay.amount);
          updatedDebt = {
            ...debt,
            paidAmount: nextPaid,
            status: nextPaid >= debt.principalAmount ? 'settled' : 'open',
            payments: nextPayments,
            updatedAt: Date.now(),
          };
          ops.push({ store: 'debts', action: 'put', value: updatedDebt });
        }
      }
    }

    await db.runAtomic(ops);
    this.transactions = this.transactions.filter((t) => t.id !== id);
    if (updatedGoal) this.goals = this.goals.map((g) => (g.id === updatedGoal.id ? updatedGoal : g));
    if (updatedDebt) this.debts = this.debts.map((d) => (d.id === updatedDebt.id ? updatedDebt : d));
    this.emit('transactions');
    return undoMeta;
  }

  async restoreTransaction(undoSnap) {
    if (!undoSnap) return;
    const tx = undoSnap.tx || undoSnap;
    if (!tx || !tx.id) return;

    const ops = [{ store: 'transactions', action: 'put', value: tx }];
    if (undoSnap.prevGoal) ops.push({ store: 'goals', action: 'put', value: undoSnap.prevGoal });
    if (undoSnap.prevDebt) ops.push({ store: 'debts', action: 'put', value: undoSnap.prevDebt });

    await db.runAtomic(ops);
    this._insertSortedTx(tx);
    if (undoSnap.prevGoal) {
      this.goals = this.goals.map((g) => (g.id === undoSnap.prevGoal.id ? undoSnap.prevGoal : g));
    }
    if (undoSnap.prevDebt) {
      this.debts = this.debts.map((d) => (d.id === undoSnap.prevDebt.id ? undoSnap.prevDebt : d));
    }
    this.emit('transactions');
  }

  // ---------- Budgets ----------
  async saveBudget(input) {
    const now = Date.now();
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new Error('Budget limit must be greater than zero.');
    }
    const categoryId = input.categoryId || '__all__';
    const existing = input.id
      ? this.budgets.find((b) => b.id === input.id)
      : this.budgets.find((b) => b.categoryId === categoryId);

    // Prevent duplicate budgets for the same category when editing
    const duplicate = this.budgets.find((b) => b.categoryId === categoryId && b.id !== existing?.id);
    if (duplicate) {
      throw new Error('A budget for this category already exists. Edit the existing one instead.');
    }

    const record = {
      id: existing ? existing.id : createId('bdg'),
      categoryId,
      amount: input.amount,
      currency: input.currency || this.settings.baseCurrency,
      period: 'monthly',
      warnAtPercent: Math.min(99, Math.max(50, Math.round(Number(input.warnAtPercent) || 80))),
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    await db.putOne('budgets', record);
    if (existing) {
      this.budgets = this.budgets.map((b) => (b.id === record.id ? record : b));
    } else {
      this.budgets = [...this.budgets, record];
    }
    this.emit('budgets');
    return record;
  }

  async deleteBudget(id) {
    await db.deleteOne('budgets', id);
    this.budgets = this.budgets.filter((b) => b.id !== id);
    this.emit('budgets');
  }

  getBudgetStatuses(monthISO = currentMonthISO()) {
    const catsMap = this.getCategoriesMap();
    const base = this.settings.baseCurrency;
    const totalDays = daysInMonth(monthISO);
    const today = todayISO();
    const curMonth = currentMonthISO();
    const isCurrentMonth = monthISO === curMonth;
    const isFutureMonth = monthISO > curMonth;
    const currentDay = isCurrentMonth ? Number(today.slice(8, 10)) : totalDays;
    const daysLeft = isCurrentMonth
      ? Math.max(1, totalDays - currentDay + 1)
      : isFutureMonth
        ? totalDays
        : 0;

    // Group expenses by currency first to eliminate per-transaction conversion drift.
    // Exclude goal-linked and debt-linked entries so savings/loans never distort spending budgets.
    const totalByCurr = new Map();
    const byCategoryByCurr = new Map();

    for (const tx of this.transactions) {
      if (tx.type !== 'expense' || tx.goalId || tx.debtId) continue;
      if (getMonthKey(tx.date) !== monthISO) continue;
      totalByCurr.set(tx.currency, (totalByCurr.get(tx.currency) || 0) + tx.amount);
      let catCurrMap = byCategoryByCurr.get(tx.categoryId);
      if (!catCurrMap) {
        catCurrMap = new Map();
        byCategoryByCurr.set(tx.categoryId, catCurrMap);
      }
      catCurrMap.set(tx.currency, (catCurrMap.get(tx.currency) || 0) + tx.amount);
    }

    const totalSpentBase = this._sumCurrencyMapToBase(totalByCurr);

    return this.budgets.map((bdg) => {
      const limitBase = this.toBaseCurrency(bdg.amount, bdg.currency || base);
      const spentBase = bdg.categoryId === '__all__'
        ? totalSpentBase
        : this._sumCurrencyMapToBase(byCategoryByCurr.get(bdg.categoryId) || new Map());
      const remainingBase = limitBase - spentBase;
      const percent = calcPercent(spentBase, limitBase);
      const warnAt = bdg.warnAtPercent || 80;

      // Exact integer comparison — never misfire on rounded percentage!
      let status = 'ok';
      if (spentBase > limitBase) status = 'over';
      else if (limitBase > 0 && spentBase * 100 >= limitBase * warnAt) status = 'warn';

      const safePerDay = daysLeft > 0 && remainingBase > 0 ? Math.floor(remainingBase / daysLeft) : 0;
      const projected = isCurrentMonth && currentDay > 0
        ? Math.round((spentBase / currentDay) * totalDays)
        : spentBase;
      const category = bdg.categoryId === '__all__' ? null : catsMap.get(bdg.categoryId) || null;

      return {
        budget: bdg,
        label: bdg.categoryId === '__all__' ? 'Overall Monthly Budget' : (category?.name || 'Category Budget'),
        category,
        limitBase,
        spentBase,
        remainingBase,
        percent,
        status,
        safePerDay,
        daysLeft,
        projected,
      };
    }).sort((a, b) => {
      if (a.budget.categoryId === '__all__') return -1;
      if (b.budget.categoryId === '__all__') return 1;
      return b.percent - a.percent;
    });
  }

  checkBudgetWarningsForTransaction(tx, beforeStatuses = null) {
    if (tx.type !== 'expense' || tx.goalId || tx.debtId) return [];
    const month = getMonthKey(tx.date);
    if (month !== currentMonthISO()) return [];

    const afterStatuses = this.getBudgetStatuses(month);
    const beforeMap = beforeStatuses ? new Map(beforeStatuses.map((s) => [s.budget.id, s])) : null;
    const warnings = [];

    for (const st of afterStatuses) {
      if (st.budget.categoryId !== '__all__' && st.budget.categoryId !== tx.categoryId) continue;
      const prev = beforeMap?.get(st.budget.id);

      if (st.status === 'over') {
        // Alert when newly exceeding or deepening an overage
        if (!prev || prev.status !== 'over' || st.spentBase > prev.spentBase) {
          warnings.push({ level: 'danger', label: st.label, percent: st.percent, remainingBase: st.remainingBase });
        }
      } else if (st.status === 'warn') {
        // Only alert when crossing into warn (or crossing 100% exact limit) so Undo isn't buried on every coffee
        const crossedIntoWarn = !prev || prev.status === 'ok';
        const hitExactLimit = st.spentBase === st.limitBase && (!prev || prev.spentBase < prev.limitBase);
        if (crossedIntoWarn || hitExactLimit) {
          warnings.push({ level: 'warn', label: st.label, percent: st.percent, remainingBase: st.remainingBase });
        }
      }
    }

    // Prioritize danger over warn, then highest percent
    return warnings.sort((a, b) => {
      if (a.level !== b.level) return a.level === 'danger' ? -1 : 1;
      return b.percent - a.percent;
    });
  }

  // ---------- Savings Goals ----------
  async saveGoal(input) {
    const now = Date.now();
    if (!Number.isSafeInteger(input.targetAmount) || input.targetAmount <= 0) {
      throw new Error('Target amount must be greater than zero.');
    }
    const existing = input.id ? this.goals.find((g) => g.id === input.id) : null;
    if (!String(input.name || '').trim()) throw new Error('Please enter a goal name.');
    if (existing && input.currency && existing.currency !== input.currency &&
        (existing.savedAmount > 0 || this.transactions.some((t) => t.goalId === existing.id))) {
      throw new Error('Cannot change the currency of a goal that already has savings. Create a new goal instead.');
    }
    const savedAmount = Number.isSafeInteger(input.savedAmount)
      ? Math.max(0, input.savedAmount)
      : (existing ? existing.savedAmount : 0);

    const record = {
      id: existing ? existing.id : createId('goal'),
      name: String(input.name).trim(),
      targetAmount: input.targetAmount,
      savedAmount,
      currency: input.currency || this.settings.baseCurrency,
      deadline: input.deadline || null,
      icon: input.icon || 'piggy',
      color: sanitizeColor(input.color, '#10b981'),
      completed: savedAmount >= input.targetAmount,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    await db.putOne('goals', record);
    if (existing) {
      this.goals = this.goals.map((g) => (g.id === record.id ? record : g));
    } else {
      this.goals = [...this.goals, record];
    }
    this.emit('goals');
    return record;
  }

  async contributeGoal(goalId, amountMinor, { isWithdraw = false, accountId = null, note = '' } = {}) {
    const goal = this.goals.find((g) => g.id === goalId);
    if (!goal) throw new Error('Goal not found.');
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new Error('Amount must be greater than zero.');
    }
    if (isWithdraw && amountMinor > goal.savedAmount) {
      throw new Error(`Cannot withdraw more than saved (${formatMinor(goal.savedAmount, goal.currency)}).`);
    }

    const deltaMinor = isWithdraw ? -amountMinor : amountMinor;
    const nextSaved = goal.savedAmount + deltaMinor;

    const now = Date.now();
    const updatedGoal = {
      ...goal,
      savedAmount: nextSaved,
      completed: nextSaved >= goal.targetAmount,
      updatedAt: now,
    };

    const ops = [{ store: 'goals', action: 'put', value: updatedGoal }];
    let createdTx = null;

    if (accountId) {
      const account = this.accounts.find((a) => a.id === accountId);
      if (account) {
        const txAmount = convertMinor(amountMinor, goal.currency, account.currency, this.settings.exchangeRates);
        if (txAmount <= 0) {
          throw new Error(`Converted amount is below 1 minor unit in ${account.currency}.`);
        }
        const date = todayISO();
        const time = nowTimeHHMM();
        createdTx = {
          id: createId('tx'),
          type: isWithdraw ? 'income' : 'expense',
          amount: txAmount,
          currency: account.currency,
          accountId: account.id,
          toAccountId: null,
          toAmount: null,
          toCurrency: null,
          categoryId: isWithdraw ? 'cat_other_inc' : 'cat_other_exp',
          date,
          time,
          timestamp: makeLocalTimestamp(date, time),
          note: note || `${isWithdraw ? 'Withdraw from' : 'Saved toward'} goal: ${goal.name}`,
          tags: ['goal'],
          recurringId: null,
          debtId: null,
          debtPaymentId: null,
          goalId: goal.id,
          goalDeltaMinor: deltaMinor,
          createdAt: now,
          updatedAt: now,
        };
        ops.push({ store: 'transactions', action: 'put', value: createdTx });
        ops.push({ store: 'settings', action: 'put', value: { key: 'lastAccountId', value: account.id } });
      }
    }

    await db.runAtomic(ops);
    this.goals = this.goals.map((g) => (g.id === goalId ? updatedGoal : g));
    if (createdTx) {
      this.settings.lastAccountId = createdTx.accountId;
      this._insertSortedTx(createdTx);
    }
    this.emit('goals');
    return { goal: updatedGoal, transaction: createdTx };
  }

  async deleteGoal(id) {
    await db.deleteOne('goals', id);
    this.goals = this.goals.filter((g) => g.id !== id);
    this.emit('goals');
  }

  // ---------- Recurring Bills & Reminders ----------
  async saveRecurring(input) {
    const now = Date.now();
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new Error('Recurring amount must be greater than zero.');
    }
    const existing = input.id ? this.recurring.find((r) => r.id === input.id) : null;
    if (!String(input.title || '').trim()) throw new Error('Please enter a title.');
    const account = this.accounts.find((a) => a.id === input.accountId);
    const nextDueDate = input.nextDueDate || todayISO();
    const anchorDay = Number(nextDueDate.slice(8, 10)) || existing?.anchorDay || 1;

    const record = {
      id: existing ? existing.id : createId('rec'),
      title: String(input.title).trim(),
      type: input.type === 'income' ? 'income' : 'expense',
      amount: input.amount,
      currency: account ? account.currency : (input.currency || this.settings.baseCurrency),
      accountId: input.accountId,
      toAccountId: null,
      categoryId: input.categoryId || (input.type === 'income' ? 'cat_salary' : 'cat_bills'),
      frequency: input.frequency || 'monthly',
      interval: Math.max(1, Math.round(Number(input.interval) || 1)),
      anchorDay,
      nextDueDate,
      remindDaysBefore: Math.max(0, Math.min(14, Math.round(Number(input.remindDaysBefore ?? 1)))),
      autoPost: Boolean(input.autoPost),
      active: input.active !== false,
      note: String(input.note || '').trim(),
      lastPostedDate: existing ? existing.lastPostedDate : null,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    await db.putOne('recurring', record);
    if (existing) {
      this.recurring = this.recurring.map((r) => (r.id === record.id ? record : r));
    } else {
      this.recurring = [...this.recurring, record];
    }
    this.emit('recurring');
    return record;
  }

  async deleteRecurring(id) {
    await db.deleteOne('recurring', id);
    this.recurring = this.recurring.filter((r) => r.id !== id);
    this.emit('recurring');
  }

  getDueReminders(today = todayISO()) {
    const snoozed = this.settings.snoozedReminders || {};
    const list = [];
    for (const rec of this.recurring) {
      if (!rec.active) continue;
      if (snoozed[rec.id] === today) continue;
      const daysUntil = diffDaysISO(today, rec.nextDueDate);
      if (daysUntil <= (rec.remindDaysBefore ?? 1)) {
        list.push({ recurring: rec, daysUntil, isOverdue: daysUntil < 0, isToday: daysUntil === 0 });
      }
    }
    return list.sort((a, b) => a.daysUntil - b.daysUntil);
  }

  async payRecurringNow(recId, { postDate = todayISO() } = {}) {
    const rec = this.recurring.find((r) => r.id === recId);
    if (!rec) throw new Error('Recurring item not found.');
    const account = this.accounts.find((a) => a.id === rec.accountId) || this.getActiveAccounts()[0];
    if (!account) throw new Error('Create an account first.');
    if (account.archived) {
      throw new Error(`"${account.name}" is archived. Restore it in Settings or edit this bill to use another account.`);
    }

    const convertedAmount = rec.currency && rec.currency !== account.currency
      ? convertMinor(rec.amount, rec.currency, account.currency, this.settings.exchangeRates)
      : rec.amount;

    if (!Number.isSafeInteger(convertedAmount) || convertedAmount <= 0) {
      throw new Error(`Converted recurring amount is invalid for ${account.currency}.`);
    }

    const date = postDate || todayISO();
    const time = date === todayISO() ? nowTimeHHMM() : '09:00';
    const isCurrentMonthExpense = rec.type === 'expense' && getMonthKey(date) === currentMonthISO();
    const beforeStatuses = isCurrentMonthExpense ? this.getBudgetStatuses(currentMonthISO()) : null;

    const now = Date.now();
    const tx = {
      id: createId('tx'),
      type: rec.type,
      amount: convertedAmount,
      currency: account.currency,
      accountId: account.id,
      toAccountId: null,
      toAmount: null,
      toCurrency: null,
      categoryId: rec.categoryId,
      date,
      time,
      timestamp: makeLocalTimestamp(date, time),
      note: rec.note ? `${rec.title} — ${rec.note}` : rec.title,
      tags: ['recurring'],
      recurringId: rec.id,
      debtId: null,
      debtPaymentId: null,
      goalId: null,
      goalDeltaMinor: null,
      createdAt: now,
      updatedAt: now,
    };

    const anchorDay = rec.anchorDay || Number(rec.nextDueDate.slice(8, 10)) || 1;
    const nextDue = advanceRecurrenceDate(rec.nextDueDate, rec.frequency, rec.interval, anchorDay);
    const updatedRec = {
      ...rec,
      anchorDay,
      nextDueDate: nextDue,
      lastPostedDate: date,
      updatedAt: now,
    };

    const nextSnoozed = { ...(this.settings.snoozedReminders || {}) };
    delete nextSnoozed[rec.id];

    await db.runAtomic([
      { store: 'transactions', action: 'put', value: tx },
      { store: 'recurring', action: 'put', value: updatedRec },
      { store: 'settings', action: 'put', value: { key: 'snoozedReminders', value: nextSnoozed } },
    ]);

    this.settings.snoozedReminders = nextSnoozed;
    this.recurring = this.recurring.map((r) => (r.id === rec.id ? updatedRec : r));
    this._insertSortedTx(tx);
    this.emit('recurring');
    const warnings = isCurrentMonthExpense ? this.checkBudgetWarningsForTransaction(tx, beforeStatuses) : [];
    return { transaction: tx, recurring: updatedRec, warnings };
  }

  async skipRecurringOnce(recId) {
    const rec = this.recurring.find((r) => r.id === recId);
    if (!rec) return;
    const anchorDay = rec.anchorDay || Number(rec.nextDueDate.slice(8, 10)) || 1;
    const updatedRec = {
      ...rec,
      anchorDay,
      nextDueDate: advanceRecurrenceDate(rec.nextDueDate, rec.frequency, rec.interval, anchorDay),
      updatedAt: Date.now(),
    };
    await db.putOne('recurring', updatedRec);
    this.recurring = this.recurring.map((r) => (r.id === rec.id ? updatedRec : r));
    this.emit('recurring');
  }

  async snoozeReminderToday(recId) {
    const nextSnoozed = { ...(this.settings.snoozedReminders || {}), [recId]: todayISO() };
    await this.setSetting('snoozedReminders', nextSnoozed);
  }

  async processAutoRecurring() {
    const today = todayISO();
    let changed = false;
    for (const rec of [...this.recurring]) {
      if (!rec.active || !rec.autoPost) continue;
      let safety = 0;
      let current = rec;
      while (current.nextDueDate <= today && safety < 12) {
        try {
          const res = await this.payRecurringNow(current.id, { postDate: current.nextDueDate });
          current = res.recurring;
          changed = true;
        } catch (err) {
          // A single broken schedule (e.g. archived account) must never
          // prevent the app from starting or block other bills.
          console.warn(`Auto-post skipped for "${current.title}":`, err);
          break;
        }
        safety++;
      }
    }
    return changed;
  }

  // ---------- Debts ----------
  async saveDebt(input) {
    const now = Date.now();
    if (!Number.isSafeInteger(input.principalAmount) || input.principalAmount <= 0) {
      throw new Error('Debt amount must be greater than zero.');
    }
    const existing = input.id ? this.debts.find((d) => d.id === input.id) : null;
    if (!String(input.personName || '').trim()) throw new Error("Please enter the person's name.");
    const paidAmount = existing ? existing.paidAmount : 0;
    const nextDirection = input.direction === 'i_owe' ? 'i_owe' : 'owed_to_me';
    const nextCurrency = input.currency || existing?.currency || this.settings.baseCurrency;

    if (existing) {
      if (input.principalAmount < existing.paidAmount) {
        throw new Error(`Total debt cannot be less than already paid (${formatMinor(existing.paidAmount, existing.currency)}).`);
      }
      const hasLinkedTx = this.transactions.some((t) => t.debtId === existing.id);
      if ((existing.paidAmount > 0 || (existing.payments?.length || 0) > 0 || hasLinkedTx) && (existing.currency !== nextCurrency || existing.direction !== nextDirection)) {
        throw new Error('Cannot change currency or direction after money has been recorded for this debt.');
      }
    }

    const record = {
      id: existing ? existing.id : createId('debt'),
      personName: String(input.personName).trim(),
      direction: nextDirection,
      principalAmount: input.principalAmount,
      paidAmount,
      currency: nextCurrency,
      dueDate: input.dueDate || null,
      note: String(input.note || '').trim(),
      status: paidAmount >= input.principalAmount ? 'settled' : 'open',
      payments: existing ? existing.payments : [],
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    const ops = [{ store: 'debts', action: 'put', value: record }];
    let createdTx = null;

    if (!existing && input.recordInAccountId) {
      const account = this.accounts.find((a) => a.id === input.recordInAccountId);
      if (account) {
        const txAmount = convertMinor(record.principalAmount, record.currency, account.currency, this.settings.exchangeRates);
        if (txAmount <= 0) {
          throw new Error(`Converted amount is below 1 minor unit in ${account.currency}.`);
        }
        const date = todayISO();
        const time = nowTimeHHMM();
        createdTx = {
          id: createId('tx'),
          type: record.direction === 'owed_to_me' ? 'expense' : 'income',
          amount: txAmount,
          currency: account.currency,
          accountId: account.id,
          toAccountId: null,
          toAmount: null,
          toCurrency: null,
          categoryId: record.direction === 'owed_to_me' ? 'cat_other_exp' : 'cat_other_inc',
          date,
          time,
          timestamp: makeLocalTimestamp(date, time),
          note: record.direction === 'owed_to_me'
            ? `Lent to ${record.personName}${record.note ? ` — ${record.note}` : ''}`
            : `Borrowed from ${record.personName}${record.note ? ` — ${record.note}` : ''}`,
          tags: ['debt'],
          recurringId: null,
          debtId: record.id,
          debtPaymentId: null,
          goalId: null,
          goalDeltaMinor: null,
          createdAt: now,
          updatedAt: now,
        };
        ops.push({ store: 'transactions', action: 'put', value: createdTx });
        ops.push({ store: 'settings', action: 'put', value: { key: 'lastAccountId', value: account.id } });
      }
    }

    await db.runAtomic(ops);
    if (existing) {
      this.debts = this.debts.map((d) => (d.id === record.id ? record : d));
    } else {
      this.debts = [record, ...this.debts];
    }
    if (createdTx) {
      this.settings.lastAccountId = createdTx.accountId;
      this._insertSortedTx(createdTx);
    }
    this.emit('debts');
    return record;
  }

  async recordDebtPayment(debtId, amountMinor, { accountId = null, note = '' } = {}) {
    const debt = this.debts.find((d) => d.id === debtId);
    if (!debt) throw new Error('Debt record not found.');
    const remaining = debt.principalAmount - debt.paidAmount;
    if (remaining <= 0) throw new Error('This debt is already settled.');
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      throw new Error('Payment amount must be greater than zero.');
    }
    if (amountMinor > remaining) {
      throw new Error(`Payment exceeds remaining balance (${formatMinor(remaining, debt.currency)}).`);
    }

    const now = Date.now();
    const date = todayISO();
    const time = nowTimeHHMM();
    const paymentId = createId('pay');
    let createdTx = null;
    const ops = [];

    if (accountId) {
      const account = this.accounts.find((a) => a.id === accountId);
      if (account) {
        const txAmount = convertMinor(amountMinor, debt.currency, account.currency, this.settings.exchangeRates);
        if (txAmount <= 0) {
          throw new Error(`Converted amount is below 1 minor unit in ${account.currency}.`);
        }
        createdTx = {
          id: createId('tx'),
          type: debt.direction === 'owed_to_me' ? 'income' : 'expense',
          amount: txAmount,
          currency: account.currency,
          accountId: account.id,
          toAccountId: null,
          toAmount: null,
          toCurrency: null,
          categoryId: debt.direction === 'owed_to_me' ? 'cat_other_inc' : 'cat_other_exp',
          date,
          time,
          timestamp: makeLocalTimestamp(date, time),
          note: note || (debt.direction === 'owed_to_me'
            ? `Repayment from ${debt.personName}`
            : `Repayment to ${debt.personName}`),
          tags: ['debt'],
          recurringId: null,
          debtId: debt.id,
          debtPaymentId: paymentId,
          goalId: null,
          goalDeltaMinor: null,
          createdAt: now,
          updatedAt: now,
        };
        ops.push({ store: 'transactions', action: 'put', value: createdTx });
        ops.push({ store: 'settings', action: 'put', value: { key: 'lastAccountId', value: account.id } });
      }
    }

    const payment = {
      id: paymentId,
      amount: amountMinor,
      date,
      accountId: accountId || null,
      transactionId: createdTx ? createdTx.id : null,
      note: String(note || '').trim(),
    };

    const nextPaid = debt.paidAmount + amountMinor;
    const updatedDebt = {
      ...debt,
      paidAmount: nextPaid,
      status: nextPaid >= debt.principalAmount ? 'settled' : 'open',
      payments: [...(debt.payments || []), payment],
      updatedAt: now,
    };

    ops.push({ store: 'debts', action: 'put', value: updatedDebt });
    await db.runAtomic(ops);

    this.debts = this.debts.map((d) => (d.id === debtId ? updatedDebt : d));
    if (createdTx) {
      this.settings.lastAccountId = createdTx.accountId;
      this._insertSortedTx(createdTx);
    }
    this.emit('debts');
    return { debt: updatedDebt, transaction: createdTx };
  }

  async deleteDebt(id) {
    await db.deleteOne('debts', id);
    this.debts = this.debts.filter((d) => d.id !== id);
    this.emit('debts');
  }

  getDebtSummaryBase() {
    const owedCurr = new Map();
    const oweCurr = new Map();
    for (const d of this.debts) {
      if (d.status === 'settled') continue;
      const rem = Math.max(0, d.principalAmount - d.paidAmount);
      if (d.direction === 'owed_to_me') owedCurr.set(d.currency, (owedCurr.get(d.currency) || 0) + rem);
      else oweCurr.set(d.currency, (oweCurr.get(d.currency) || 0) + rem);
    }
    const owedToMe = this._sumCurrencyMapToBase(owedCurr);
    const iOwe = this._sumCurrencyMapToBase(oweCurr);
    return { owedToMe, iOwe, net: owedToMe - iOwe };
  }

  // ---------- Search & Filters ----------
  queryTransactions(filters = {}) {
    const accountsMap = this.getAccountsMap();
    const catsMap = this.getCategoriesMap();
    const query = (filters.search || '').trim().toLowerCase();

    let list = this.transactions.filter((tx) => {
      if (filters.type && filters.type !== 'all' && tx.type !== filters.type) return false;
      if (filters.accountId && filters.accountId !== 'all') {
        if (tx.accountId !== filters.accountId && tx.toAccountId !== filters.accountId) return false;
      }
      if (filters.categoryId && filters.categoryId !== 'all') {
        if (tx.categoryId !== filters.categoryId) return false;
      }
      if (filters.dateFrom && tx.date < filters.dateFrom) return false;
      if (filters.dateTo && tx.date > filters.dateTo) return false;
      if (filters.month && getMonthKey(tx.date) !== filters.month) return false;

      if (Number.isSafeInteger(filters.minAmountBase)) {
        const amtBase = this.toBaseCurrency(tx.amount, tx.currency);
        if (amtBase < filters.minAmountBase) return false;
      }
      if (Number.isSafeInteger(filters.maxAmountBase)) {
        const amtBase = this.toBaseCurrency(tx.amount, tx.currency);
        if (amtBase > filters.maxAmountBase) return false;
      }

      if (query) {
        const accName = (accountsMap.get(tx.accountId)?.name || '').toLowerCase();
        const toAccName = (tx.toAccountId ? (accountsMap.get(tx.toAccountId)?.name || '') : '').toLowerCase();
        const catName = (tx.categoryId ? (catsMap.get(tx.categoryId)?.name || '') : 'transfer').toLowerCase();
        const note = (tx.note || '').toLowerCase();
        const tags = Array.isArray(tx.tags) ? tx.tags.join(' ').toLowerCase() : '';
        // Currency-decimal-aware amount search (fixes KWD 3-decimal & JPY 0-decimal)
        const amtInput = minorToInputString(tx.amount, tx.currency);
        const amtFmt = formatMinor(tx.amount, tx.currency, { showCode: false }).toLowerCase();
        const toAmtInput = tx.type === 'transfer' && Number.isSafeInteger(tx.toAmount)
          ? minorToInputString(tx.toAmount, tx.toCurrency || tx.currency)
          : '';
        if (
          !note.includes(query) &&
          !catName.includes(query) &&
          !accName.includes(query) &&
          !toAccName.includes(query) &&
          !tags.includes(query) &&
          !amtInput.includes(query) &&
          !amtFmt.includes(query) &&
          !toAmtInput.includes(query)
        ) {
          return false;
        }
      }
      return true;
    });

    if (filters.sort === 'oldest') {
      list = list.slice().sort((a, b) => compareTxDesc(b, a));
    } else if (filters.sort === 'largest') {
      list = list.slice().sort((a, b) => this.toBaseCurrency(b.amount, b.currency) - this.toBaseCurrency(a.amount, a.currency));
    } else if (filters.sort === 'smallest') {
      list = list.slice().sort((a, b) => this.toBaseCurrency(a.amount, a.currency) - this.toBaseCurrency(b.amount, b.currency));
    }

    const filteredAccId = filters.accountId && filters.accountId !== 'all' ? filters.accountId : null;
    const inCurr = new Map();
    const outCurr = new Map();

    for (const tx of list) {
      if (tx.type === 'income') {
        inCurr.set(tx.currency, (inCurr.get(tx.currency) || 0) + tx.amount);
      } else if (tx.type === 'expense') {
        outCurr.set(tx.currency, (outCurr.get(tx.currency) || 0) + tx.amount);
      } else if (tx.type === 'transfer' && filteredAccId) {
        if (tx.toAccountId === filteredAccId) {
          const c = tx.toCurrency || tx.currency;
          const v = Number.isSafeInteger(tx.toAmount) ? tx.toAmount : tx.amount;
          inCurr.set(c, (inCurr.get(c) || 0) + v);
        } else if (tx.accountId === filteredAccId) {
          outCurr.set(tx.currency, (outCurr.get(tx.currency) || 0) + tx.amount);
        }
      }
    }

    const totalIncomeBase = this._sumCurrencyMapToBase(inCurr);
    const totalExpenseBase = this._sumCurrencyMapToBase(outCurr);

    return {
      items: list,
      totalIncomeBase,
      totalExpenseBase,
      netBase: totalIncomeBase - totalExpenseBase,
    };
  }

  // ---------- Monthly Report & Chart Analytics ----------
  getMonthlyReport(monthISO = currentMonthISO()) {
    const catsMap = this.getCategoriesMap();
    const prevMonth = shiftMonth(monthISO, -1);

    const incCurr = new Map();
    const expCurr = new Map();
    const prevIncCurr = new Map();
    const prevExpCurr = new Map();
    const catByCurr = new Map();
    const totalDays = daysInMonth(monthISO);
    const dailyExpMaps = Array.from({ length: totalDays }, () => new Map());
    const dailyIncMaps = Array.from({ length: totalDays }, () => new Map());
    const monthExpenses = [];
    let transactionCount = 0;

    for (const tx of this.transactions) {
      const m = getMonthKey(tx.date);
      if (m === monthISO) {
        transactionCount++;
        // Exclude goal-linked and debt-linked cash movements from P&L reports
        if (tx.goalId || tx.debtId || tx.type === 'transfer') continue;
        const parsedDay = Number(String(tx.date || '').slice(8, 10));
        const dayIdx = Number.isInteger(parsedDay) && parsedDay >= 1
          ? Math.min(totalDays - 1, parsedDay - 1)
          : 0;

        if (tx.type === 'income') {
          incCurr.set(tx.currency, (incCurr.get(tx.currency) || 0) + tx.amount);
          dailyIncMaps[dayIdx].set(tx.currency, (dailyIncMaps[dayIdx].get(tx.currency) || 0) + tx.amount);
        } else if (tx.type === 'expense') {
          expCurr.set(tx.currency, (expCurr.get(tx.currency) || 0) + tx.amount);
          dailyExpMaps[dayIdx].set(tx.currency, (dailyExpMaps[dayIdx].get(tx.currency) || 0) + tx.amount);
          let cMap = catByCurr.get(tx.categoryId);
          if (!cMap) {
            cMap = new Map();
            catByCurr.set(tx.categoryId, cMap);
          }
          cMap.set(tx.currency, (cMap.get(tx.currency) || 0) + tx.amount);
          monthExpenses.push({ tx, amtBase: this.toBaseCurrency(tx.amount, tx.currency) });
        }
      } else if (m === prevMonth) {
        if (tx.goalId || tx.debtId || tx.type === 'transfer') continue;
        if (tx.type === 'income') prevIncCurr.set(tx.currency, (prevIncCurr.get(tx.currency) || 0) + tx.amount);
        else if (tx.type === 'expense') prevExpCurr.set(tx.currency, (prevExpCurr.get(tx.currency) || 0) + tx.amount);
      }
    }

    const incomeBase = this._sumCurrencyMapToBase(incCurr);
    const expenseBase = this._sumCurrencyMapToBase(expCurr);
    const prevIncomeBase = this._sumCurrencyMapToBase(prevIncCurr);
    const prevExpenseBase = this._sumCurrencyMapToBase(prevExpCurr);

    const netBase = incomeBase - expenseBase;
    const savingsRate = incomeBase > 0 ? Math.round((netBase / incomeBase) * 100) : null;
    const expenseChangePct = prevExpenseBase > 0
      ? Math.round(((expenseBase - prevExpenseBase) / prevExpenseBase) * 100)
      : null;

    const dailyExpenses = dailyExpMaps.map((m) => this._sumCurrencyMapToBase(m));
    const dailyIncome = dailyIncMaps.map((m) => this._sumCurrencyMapToBase(m));

    const categoryBreakdown = Array.from(catByCurr.entries())
      .map(([categoryId, cMap]) => {
        const amountBase = this._sumCurrencyMapToBase(cMap);
        const cat = catsMap.get(categoryId) || { id: categoryId, name: 'Other', color: '#64748b', icon: 'tag' };
        return {
          categoryId,
          name: cat.name,
          color: cat.color,
          icon: cat.icon,
          amountBase,
          percent: expenseBase > 0 ? Math.round((amountBase / expenseBase) * 100) : 0,
        };
      })
      .sort((a, b) => b.amountBase - a.amountBase);

    const largestExpenses = monthExpenses
      .sort((a, b) => b.amtBase - a.amtBase)
      .slice(0, 5);

    const months6 = getRecentMonths(monthISO, 6);
    const seriesMaps = months6.map((m) => ({ month: m, inc: new Map(), exp: new Map() }));
    const seriesIndex = new Map(seriesMaps.map((s, i) => [s.month, i]));

    for (const tx of this.transactions) {
      if (tx.goalId || tx.debtId || tx.type === 'transfer') continue;
      const idx = seriesIndex.get(getMonthKey(tx.date));
      if (idx === undefined) continue;
      if (tx.type === 'income') {
        seriesMaps[idx].inc.set(tx.currency, (seriesMaps[idx].inc.get(tx.currency) || 0) + tx.amount);
      } else if (tx.type === 'expense') {
        seriesMaps[idx].exp.set(tx.currency, (seriesMaps[idx].exp.get(tx.currency) || 0) + tx.amount);
      }
    }

    const monthlySeries = seriesMaps.map((s) => ({
      month: s.month,
      incomeBase: this._sumCurrencyMapToBase(s.inc),
      expenseBase: this._sumCurrencyMapToBase(s.exp),
    }));

    return {
      monthISO,
      incomeBase,
      expenseBase,
      netBase,
      savingsRate,
      prevIncomeBase,
      prevExpenseBase,
      expenseChangePct,
      categoryBreakdown,
      largestExpenses,
      dailyExpenses,
      dailyIncome,
      monthlySeries,
      transactionCount,
    };
  }

  // ---------- Onboarding & Sample Data ----------
  async completeOnboarding({ baseCurrency, accounts, monthlyBudgetMinor }) {
    const ops = [
      { store: 'settings', action: 'put', value: { key: 'baseCurrency', value: baseCurrency } },
      { store: 'settings', action: 'put', value: { key: 'onboardingDone', value: true } },
    ];
    const now = Date.now();
    const createdAccounts = [];
    for (const acc of accounts) {
      const record = {
        id: createId('acc'),
        name: acc.name.trim(),
        type: acc.type || 'cash',
        currency: acc.currency || baseCurrency,
        initialBalance: Number.isSafeInteger(acc.initialBalance) ? acc.initialBalance : 0,
        color: acc.color || '#10b981',
        icon: acc.icon || 'wallet',
        archived: false,
        includeInNetWorth: true,
        createdAt: now,
        updatedAt: now,
      };
      createdAccounts.push(record);
      ops.push({ store: 'accounts', action: 'put', value: record });
    }

    if (createdAccounts[0]) {
      ops.push({ store: 'settings', action: 'put', value: { key: 'lastAccountId', value: createdAccounts[0].id } });
    }

    if (Number.isSafeInteger(monthlyBudgetMinor) && monthlyBudgetMinor > 0) {
      const bdg = {
        id: createId('bdg'),
        categoryId: '__all__',
        amount: monthlyBudgetMinor,
        currency: baseCurrency,
        period: 'monthly',
        warnAtPercent: 80,
        createdAt: now,
        updatedAt: now,
      };
      ops.push({ store: 'budgets', action: 'put', value: bdg });
    }

    await db.runAtomic(ops);
    const raw = await db.loadEntireDatabase();
    this._hydrateFromRaw(raw);
    this.emit('onboarding');
  }

  async loadSampleData(baseCurrency = DEFAULT_CURRENCY) {
    const sample = buildSampleDataset(baseCurrency);
    const categories = this.categories.length ? this.categories : getDefaultCategories();
    const settingsRecords = [
      { key: 'onboardingDone', value: true },
      { key: 'baseCurrency', value: baseCurrency },
      { key: 'theme', value: this.settings.theme },
      { key: 'privacyMode', value: this.settings.privacyMode },
      { key: 'exchangeRates', value: this.settings.exchangeRates },
      { key: 'lastAccountId', value: sample.accounts[0].id },
    ];
    if (this.settings.lockEnabled && this.settings.pinHash) {
      settingsRecords.push(
        { key: 'lockEnabled', value: true },
        { key: 'pinHash', value: this.settings.pinHash },
        { key: 'pinSalt', value: this.settings.pinSalt },
        { key: 'pinIterations', value: this.settings.pinIterations },
        { key: 'autoLockMinutes', value: this.settings.autoLockMinutes }
      );
    }

    await db.replaceEntireDatabase({
      settings: settingsRecords,
      categories,
      accounts: sample.accounts,
      transactions: sample.transactions,
      budgets: sample.budgets,
      goals: sample.goals,
      recurring: sample.recurring,
      debts: sample.debts,
    });

    const raw = await db.loadEntireDatabase();
    this._hydrateFromRaw(raw);
    this.emit('sample');
  }

  // ---------- Backup & Reset ----------
  async exportBackupJSON() {
    const raw = await db.loadEntireDatabase();
    const payload = await createBackupPayload(raw);
    await this.setSetting('lastBackupAt', payload.exportedAt);
    return JSON.stringify(payload, null, 2);
  }

  async previewBackupJSON(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('Could not read file — invalid JSON format.');
    }
    const validation = await validateBackupPayload(parsed);
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    return { counts: validation.counts, exportedAt: validation.exportedAt };
  }

  async importBackupJSON(jsonText) {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('Could not read file — invalid JSON format.');
    }

    const validation = await validateBackupPayload(parsed);
    if (!validation.ok) {
      throw new Error(validation.error);
    }

    const restoredSettings = (validation.data.settings || []).filter(
      (s) => s && !['pinHash', 'pinSalt', 'pinIterations', 'lockEnabled', 'pinFailedAttempts', 'pinLockoutUntil'].includes(s.key)
    );
    restoredSettings.push({ key: 'onboardingDone', value: true });
    if (this.settings.lockEnabled && this.settings.pinHash) {
      restoredSettings.push(
        { key: 'lockEnabled', value: true },
        { key: 'pinHash', value: this.settings.pinHash },
        { key: 'pinSalt', value: this.settings.pinSalt },
        { key: 'pinIterations', value: this.settings.pinIterations },
        { key: 'autoLockMinutes', value: this.settings.autoLockMinutes }
      );
    }

    const dataToWrite = {
      ...validation.data,
      settings: restoredSettings,
      categories: validation.data.categories.length ? validation.data.categories : getDefaultCategories(),
    };

    await db.replaceEntireDatabase(dataToWrite);
    const raw = await db.loadEntireDatabase();
    this._hydrateFromRaw(raw);
    this.emit('restore');
    return validation.counts;
  }

  async resetAllData() {
    const categories = getDefaultCategories();
    const settingsRecords = [
      { key: 'onboardingDone', value: false },
      { key: 'baseCurrency', value: DEFAULT_CURRENCY },
      { key: 'theme', value: this.settings.theme },
      { key: 'exchangeRates', value: this.settings.exchangeRates },
    ];
    if (this.settings.lockEnabled && this.settings.pinHash) {
      settingsRecords.push(
        { key: 'lockEnabled', value: true },
        { key: 'pinHash', value: this.settings.pinHash },
        { key: 'pinSalt', value: this.settings.pinSalt },
        { key: 'pinIterations', value: this.settings.pinIterations },
        { key: 'autoLockMinutes', value: this.settings.autoLockMinutes }
      );
    }
    await db.replaceEntireDatabase({
      settings: settingsRecords,
      categories,
      accounts: [],
      transactions: [],
      budgets: [],
      goals: [],
      recurring: [],
      debts: [],
    });
    const raw = await db.loadEntireDatabase();
    this._hydrateFromRaw(raw);
    this.emit('reset');
  }
}

export const store = new MoneyStore();
