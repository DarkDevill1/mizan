import { store } from '../data/store.js';
import { CURRENCY_LIST } from '../data/currencies.js';
import { ACCOUNT_TYPES, CATEGORY_COLORS, CATEGORY_ICONS } from '../data/defaults.js';
import { formatMinor, parseAmountToMinor, minorToInputString } from '../utils/money.js';
import { transactionsToCSV } from '../utils/csv.js';
import { hashPin } from '../utils/crypto.js';
import { todayISO } from '../utils/date.js';
import { escapeHTML, sanitizeColor, downloadTextFile } from '../utils/dom.js';
import { icon } from '../ui/icons.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';
import { lockAppNow, requirePinVerification } from '../ui/lockScreen.js';

export function renderSettingsView(container, { applyTheme, refreshShell, canInstallPWA, isStandalonePWA, promptInstallPWA } = {}) {
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent || '');
  const showInstallCard = !(isStandalonePWA && isStandalonePWA());
  const s = store.settings;
  const balances = store.getAccountBalancesMap();

  container.innerHTML = `
    <div class="settings-group">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Accounts</h2>
          <button type="button" class="btn btn-primary btn-sm" id="set-add-acc">${icon('plus', 15)} Add Account</button>
        </div>
        ${store.accounts.map((acc) => `
          <div class="setting-row">
            <div style="display:flex;align-items:center;gap:10px;min-width:0">
              <span class="avatar-circle" style="background:${sanitizeColor(acc.color, '#10b981')}">${icon(acc.icon, 16)}</span>
              <div class="setting-info">
                <div class="setting-label">${escapeHTML(acc.name)} ${acc.archived ? '<span class="badge badge-muted">Archived</span>' : ''}</div>
                <div class="setting-desc money money-sensitive">${escapeHTML(formatMinor(balances.get(acc.id) ?? 0, acc.currency))} · ${escapeHTML(acc.currency)}</div>
              </div>
            </div>
            <div style="display:flex;gap:4px">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-acc="${escapeHTML(acc.id)}">Edit</button>
            </div>
          </div>
        `).join('')}
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Categories</h2>
          <button type="button" class="btn btn-primary btn-sm" id="set-add-cat">${icon('plus', 15)} Add Category</button>
        </div>
        <div class="field-hint" style="margin-bottom:10px">Tap any category to edit name, icon, color, or archive it.</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          ${store.categories.filter((c) => !c.archived).map((c) => `
            <button type="button" class="cat-pill" data-edit-cat="${escapeHTML(c.id)}">
              <span class="cat-pill-dot" style="background:${sanitizeColor(c.color, '#64748b')}">${icon(c.icon, 12)}</span>
              <span>${escapeHTML(c.name)}</span>
              <span style="font-size:0.7rem;color:var(--text-muted)">(${c.type === 'income' ? 'In' : 'Out'})</span>
            </button>
          `).join('')}
        </div>
        ${store.categories.some((c) => c.archived) ? `
          <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)">
            <div class="field-hint" style="margin-bottom:8px">Archived Categories (tap to restore):</div>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              ${store.categories.filter((c) => c.archived).map((c) => `
                <button type="button" class="cat-pill" style="opacity:0.72" data-restore-cat="${escapeHTML(c.id)}">
                  <span class="cat-pill-dot" style="background:${sanitizeColor(c.color, '#64748b')}">${icon(c.icon, 12)}</span>
                  <span>${escapeHTML(c.name)}</span>
                  <span style="font-size:0.7rem;color:var(--primary)">Restore</span>
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Currency & Exchange Rates</h2>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Main Display Currency</div>
            <div class="setting-desc">Used for net worth, budgets, and reports.</div>
          </div>
          <select id="set-base-curr" class="select" style="width:120px" aria-label="Main display currency">
            ${CURRENCY_LIST.map((c) => `<option value="${escapeHTML(c.code)}" ${s.baseCurrency === c.code ? 'selected' : ''}>${escapeHTML(c.code)} (${escapeHTML(c.symbol)})</option>`).join('')}
          </select>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Offline Exchange Rates</div>
            <div class="setting-desc">Rates are stored on this device and used to convert other currencies into your main currency.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="set-edit-rates">Edit Rates</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Appearance & Privacy</h2>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Theme</div>
            <div class="setting-desc">Match your phone or pick Light / Dark mode.</div>
          </div>
          <select id="set-theme" class="select" style="width:130px" aria-label="Color theme">
            <option value="system" ${s.theme === 'system' ? 'selected' : ''}>System</option>
            <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light</option>
            <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark</option>
          </select>
        </div>

        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">App PIN Lock</div>
            <div class="setting-desc">${s.lockEnabled ? 'A PIN is required to open Mizan on this device. Note: this locks the app screen only — it does not encrypt the data stored on the device.' : 'Require a 4–6 digit PIN to open Mizan on this device.'}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
            ${s.lockEnabled ? `
              <button type="button" class="btn btn-secondary btn-sm" id="set-lock-now">Lock</button>
              <button type="button" class="btn btn-secondary btn-sm" id="set-change-pin">Change</button>
              <button type="button" class="btn btn-danger btn-sm" id="set-disable-pin">Disable</button>
            ` : `
              <button type="button" class="btn btn-primary btn-sm" id="set-enable-pin">Set PIN</button>
            `}
          </div>
        </div>

        ${s.lockEnabled ? `
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-label">Auto-Lock Timeout</div>
              <div class="setting-desc">Lock automatically after leaving the app.</div>
            </div>
            <select id="set-autolock" class="select" style="width:130px" aria-label="Auto lock timeout">
              <option value="0" ${s.autoLockMinutes === 0 ? 'selected' : ''}>Immediately</option>
              <option value="1" ${s.autoLockMinutes === 1 ? 'selected' : ''}>1 minute</option>
              <option value="5" ${s.autoLockMinutes === 5 ? 'selected' : ''}>5 minutes</option>
              <option value="15" ${s.autoLockMinutes === 15 ? 'selected' : ''}>15 minutes</option>
            </select>
          </div>
        ` : ''}
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Backup & Export</h2>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Full JSON Backup</div>
            <div class="setting-desc">${typeof s.lastBackupAt === 'string' && s.lastBackupAt ? `Last backup: ${escapeHTML(s.lastBackupAt.slice(0, 10))}` : 'Export everything (accounts, budgets, goals, bills, debts) to one backup file.'}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="set-export-json">${icon('download', 15)} Export</button>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Restore from Backup</div>
            <div class="setting-desc">Validated before restoring so broken files never harm your data.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="set-import-json">${icon('upload', 15)} Import</button>
          <input type="file" id="set-import-file" accept="application/json,.json" class="hidden">
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Export Transactions to CSV</div>
            <div class="setting-desc">Opens in Excel and Google Sheets (${store.transactions.length} rows). Arabic text is preserved.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="set-export-csv">${icon('download', 15)} CSV</button>
        </div>
      </div>

      ${showInstallCard ? `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Install App</h2>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Add Mizan to your home screen</div>
            <div class="setting-desc">${isIOS
              ? 'In Safari, tap the Share button, then choose "Add to Home Screen". Mizan then opens full-screen and works offline.'
              : canInstallPWA && canInstallPWA()
                ? 'Install Mizan for instant, full-screen offline access from your home screen.'
                : 'Open your browser menu and choose "Install app" or "Add to Home Screen" for instant offline access.'}</div>
          </div>
          ${!isIOS && canInstallPWA && canInstallPWA() ? `<button type="button" class="btn btn-primary btn-sm" id="set-install-btn">Install</button>` : ''}
        </div>
      </div>` : ''}

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Data & Demo</h2>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Load Sample Data</div>
            <div class="setting-desc">Replace current data with realistic demo entries to explore all features.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="set-load-sample">Load Demo</button>
        </div>
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">Reset Everything</div>
            <div class="setting-desc">Erase all local data and return to the guided first setup.</div>
          </div>
          <button type="button" class="btn btn-danger btn-sm" id="set-reset-all">Reset App</button>
        </div>
      </div>
    </div>
  `;

  // Bindings
  container.querySelector('#set-add-acc').addEventListener('click', () => openAccountForm());
  container.querySelectorAll('[data-edit-acc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const acc = store.accounts.find((a) => a.id === btn.dataset.editAcc);
      if (acc) openAccountForm(acc);
    });
  });

  container.querySelector('#set-add-cat').addEventListener('click', () => openCategoryForm());
  container.querySelectorAll('[data-edit-cat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = store.categories.find((c) => c.id === btn.dataset.editCat);
      if (cat) openCategoryForm(cat);
    });
  });
  container.querySelectorAll('[data-restore-cat]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cat = store.categories.find((c) => c.id === btn.dataset.restoreCat);
      if (!cat) return;
      try {
        await store.saveCategory({ ...cat, archived: false });
        showToast(`Restored "${cat.name}"`);
      } catch (err) {
        showToast(err.message || 'Could not restore category', { variant: 'danger' });
      }
    });
  });

  container.querySelector('#set-base-curr').addEventListener('change', async (e) => {
    await store.setSetting('baseCurrency', e.target.value);
    showToast(`Main currency set to ${e.target.value}`);
  });

  container.querySelector('#set-edit-rates').addEventListener('click', () => openExchangeRatesModal());
  container.querySelector('#set-install-btn')?.addEventListener('click', () => promptInstallPWA && promptInstallPWA());

  container.querySelector('#set-theme').addEventListener('change', async (e) => {
    await store.setSetting('theme', e.target.value);
    applyTheme(e.target.value);
  });

  container.querySelector('#set-enable-pin')?.addEventListener('click', () => openSetPinModal(refreshShell, false));
  container.querySelector('#set-change-pin')?.addEventListener('click', async () => {
    const verified = await requirePinVerification('change your PIN');
    if (verified) openSetPinModal(refreshShell, true);
  });
  container.querySelector('#set-lock-now')?.addEventListener('click', () => lockAppNow());
  container.querySelector('#set-disable-pin')?.addEventListener('click', async () => {
    const verified = await requirePinVerification('disable App PIN Lock');
    if (!verified) return;
    const ok = await confirmDialog({ title: 'Disable PIN lock?', message: 'Anyone using this device will be able to open Mizan without a PIN.', confirmLabel: 'Disable PIN', danger: true });
    if (!ok) return;
    await store.setSettings({ lockEnabled: false, pinHash: null, pinSalt: null, pinFailedAttempts: 0, pinLockoutUntil: 0 });
    refreshShell();
    showToast('App PIN lock disabled');
  });

  container.querySelector('#set-autolock')?.addEventListener('change', async (e) => {
    await store.setSetting('autoLockMinutes', Number(e.target.value));
    showToast('Auto-lock updated');
  });

  container.querySelector('#set-export-json').addEventListener('click', async () => {
    const verified = await requirePinVerification('export a full JSON backup');
    if (!verified) return;
    try {
      const json = await store.exportBackupJSON();
      downloadTextFile(`mizan-backup-${todayISO()}.json`, json, 'application/json;charset=utf-8');
      showToast('Backup file exported');
    } catch (err) {
      showToast(err.message || 'Could not export backup', { variant: 'danger' });
    }
  });

  const fileInp = container.querySelector('#set-import-file');
  container.querySelector('#set-import-json').addEventListener('click', async () => {
    const verified = await requirePinVerification('import a backup');
    if (verified) fileInp.click();
  });
  fileInp.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    fileInp.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const preview = await store.previewBackupJSON(text);
      const dateNote = preview.exportedAt ? ` exported on ${preview.exportedAt.slice(0, 10)}` : '';
      const ok = await confirmDialog({
        title: 'Restore validated backup?',
        message: `This backup file looks valid! It${dateNote} contains ${preview.counts.accounts} accounts, ${preview.counts.transactions} transactions, ${preview.counts.budgets} budgets, ${preview.counts.goals} goals, ${preview.counts.recurring} bills, and ${preview.counts.debts} debts. Restoring will replace your current local data.`,
        confirmLabel: 'Restore Backup',
      });
      if (!ok) return;
      const counts = await store.importBackupJSON(text);
      showToast(`Restored ${counts.transactions} transactions & ${counts.accounts} accounts!`);
    } catch (err) {
      showToast(err.message || 'Invalid backup file', { variant: 'danger', duration: 4800 });
    }
  });

  container.querySelector('#set-export-csv').addEventListener('click', async () => {
    if (store.transactions.length === 0) {
      showToast('No transactions to export yet.', { variant: 'warn' });
      return;
    }
    const verified = await requirePinVerification('export transactions to CSV');
    if (!verified) return;
    const csv = transactionsToCSV(store.transactions, {
      accountsById: store.getAccountsMap(),
      categoriesById: store.getCategoriesMap(),
    });
    downloadTextFile(`mizan-all-transactions-${todayISO()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(`Exported ${store.transactions.length} transactions to CSV`);
  });

  container.querySelector('#set-load-sample').addEventListener('click', async () => {
    const verified = await requirePinVerification('replace data with sample demo');
    if (!verified) return;
    const ok = await confirmDialog({
      title: 'Load sample data?',
      message: `This replaces current local records with sample ${store.settings.baseCurrency} accounts, budgets, goals, bills, and debts.`,
      confirmLabel: 'Load Sample Data',
    });
    if (!ok) return;
    await store.loadSampleData(store.settings.baseCurrency);
    showToast('Sample dataset loaded');
  });

  container.querySelector('#set-reset-all').addEventListener('click', async () => {
    const verified = await requirePinVerification('erase all local data');
    if (!verified) return;
    const ok = await confirmDialog({
      title: 'Erase all data?',
      message: 'This permanently deletes all local transactions, accounts, budgets, goals, bills, and debts. Your PIN lock (if enabled) stays active. Export a backup first if needed.',
      confirmLabel: 'Erase Everything',
      danger: true,
    });
    if (!ok) return;
    await store.resetAllData();
    showToast('All local data erased');
  });
}

function openAccountForm(existing = null) {
  const base = store.settings.baseCurrency;
  let color = existing?.color || '#10b981';
  const currencyLocked = Boolean(existing && store.accountHasActivity(existing.id));

  openModal({
    title: existing ? 'Edit Account' : 'Add Account',
    contentHTML: `
      <form id="acc-form" class="form-stack">
        <div class="field">
          <label for="acc-name">Account Name</label>
          <input id="acc-name" type="text" class="input" required placeholder="e.g. Cash Wallet, CIB Bank, Vodafone Cash" value="${escapeHTML(existing?.name || '')}" maxlength="40">
        </div>
        <div class="form-row">
          <div class="field">
            <label for="acc-type">Account Type</label>
            <select id="acc-type" class="select">
              ${ACCOUNT_TYPES.map((t) => `<option value="${t.id}" ${(existing?.type || 'cash') === t.id ? 'selected' : ''}>${escapeHTML(t.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="acc-curr">Currency</label>
            <select id="acc-curr" class="select" ${currencyLocked ? 'disabled' : ''}>
              ${CURRENCY_LIST.map((c) => `<option value="${escapeHTML(c.code)}" ${(existing?.currency || base) === c.code ? 'selected' : ''}>${escapeHTML(c.code)}</option>`).join('')}
            </select>
          </div>
        </div>
        ${currencyLocked ? `<span class="field-hint">Currency is locked because this account already has transactions or recurring bills.</span>` : ''}
        <div class="field">
          <label for="acc-init">Starting Balance</label>
          <input id="acc-init" type="text" inputmode="decimal" class="input money" value="${existing ? escapeHTML(minorToInputString(existing.initialBalance, existing.currency)) : '0'}">
          <span class="field-hint">Current balance = starting balance + all transactions in this account.</span>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.88rem;cursor:pointer">
          <input id="acc-nw" type="checkbox" ${existing?.includeInNetWorth !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--primary)">
          <span>Include in Total Net Worth</span>
        </label>
        <div class="field">
          <label>Color</label>
          <div class="swatch-grid">
            ${CATEGORY_COLORS.map((c) => `<button type="button" class="color-swatch ${c === color ? 'selected' : ''}" data-acolor="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Account' : 'Create Account'}</button>
        ${existing ? `
          <div style="display:flex;gap:8px;justify-content:center;margin-top:4px">
            <button type="button" class="btn btn-secondary btn-sm" id="acc-archive-btn">${existing.archived ? 'Restore Account' : 'Archive Account'}</button>
            <button type="button" class="btn btn-danger btn-sm" id="acc-del-btn">Delete</button>
          </div>
        ` : ''}
      </form>
    `,
    onMount: ({ body, close }) => {
      body.querySelectorAll('[data-acolor]').forEach((sw) => {
        sw.addEventListener('click', () => {
          color = sw.dataset.acolor;
          body.querySelectorAll('[data-acolor]').forEach((x) => x.classList.toggle('selected', x === sw));
        });
      });

      let accSubmitting = false;
      body.querySelector('#acc-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (accSubmitting) return;
        const accName = body.querySelector('#acc-name').value.trim();
        if (!accName) {
          showToast('Please enter an account name.', { variant: 'warn' });
          return;
        }
        const type = body.querySelector('#acc-type').value;
        const typeInfo = ACCOUNT_TYPES.find((t) => t.id === type) || ACCOUNT_TYPES[0];
        const curr = currencyLocked ? existing.currency : body.querySelector('#acc-curr').value;
        const initBal = parseAmountToMinor(body.querySelector('#acc-init').value || '0', curr, { allowNegative: true });
        if (initBal === null) {
          showToast('Enter a valid starting balance.', { variant: 'warn' });
          return;
        }
        accSubmitting = true;
        try {
          await store.saveAccount({
            id: existing?.id,
            name: accName,
            type,
            currency: curr,
            initialBalance: initBal,
            color,
            icon: typeInfo.icon,
            archived: existing?.archived || false,
            includeInNetWorth: body.querySelector('#acc-nw').checked,
          });
          close();
          showToast('Account saved');
        } catch (err) {
          showToast(err.message || 'Could not save account', { variant: 'danger' });
        } finally {
          accSubmitting = false;
        }
      });

      body.querySelector('#acc-archive-btn')?.addEventListener('click', async () => {
        await store.archiveAccount(existing.id, !existing.archived);
        close();
        showToast(existing.archived ? 'Account restored' : 'Account archived');
      });

      body.querySelector('#acc-del-btn')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Delete "${existing.name}"?`,
          message: 'This account will be removed permanently. Accounts with transactions or bills cannot be deleted — archive them instead.',
          confirmLabel: 'Delete Account',
          danger: true,
        });
        if (!ok) return;
        try {
          await store.deleteAccount(existing.id);
          close();
          showToast('Account deleted');
        } catch (err) {
          showToast(err.message, { variant: 'warn', duration: 4200 });
        }
      });
    },
  });
}

function openCategoryForm(existing = null) {
  let color = existing?.color || '#0ea5e9';
  let selIcon = existing?.icon || 'tag';
  const typeLocked = Boolean(existing && (
    store.transactions.some((t) => t.categoryId === existing.id) ||
    store.budgets.some((b) => b.categoryId === existing.id) ||
    store.recurring.some((r) => r.categoryId === existing.id)
  ));

  openModal({
    title: existing ? 'Edit Category' : 'New Custom Category',
    contentHTML: `
      <form id="cat-form" class="form-stack">
        <div class="form-row">
          <div class="field">
            <label for="cat-name">Category Name</label>
            <input id="cat-name" type="text" class="input" required placeholder="e.g. Gym, Pets, Subscriptions" value="${escapeHTML(existing?.name || '')}" maxlength="35">
          </div>
          <div class="field">
            <label for="cat-type">Type</label>
            <select id="cat-type" class="select" ${typeLocked ? 'disabled' : ''}>
              <option value="expense" ${(existing?.type || 'expense') === 'expense' ? 'selected' : ''}>Expense</option>
              <option value="income" ${existing?.type === 'income' ? 'selected' : ''}>Income</option>
            </select>
          </div>
        </div>
        ${typeLocked ? '<span class="field-hint">Type cannot be changed because this category is already used by transactions, budgets, or bills.</span>' : ''}
        <div class="field">
          <label>Color</label>
          <div class="swatch-grid">
            ${CATEGORY_COLORS.map((c) => `<button type="button" class="color-swatch ${c === color ? 'selected' : ''}" data-ccolor="${c}" style="background:${c}" aria-label="Color ${c}"></button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label>Icon</label>
          <div class="swatch-grid">
            ${CATEGORY_ICONS.map((ic) => `<button type="button" class="icon-swatch ${ic === selIcon ? 'selected' : ''}" data-cicon="${ic}" aria-label="Icon ${ic}">${icon(ic, 18)}</button>`).join('')}
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Category' : 'Create Category'}</button>
        ${existing ? `<div style="display:flex;gap:8px;justify-content:center;margin-top:4px">
          <button type="button" class="btn btn-secondary btn-sm" id="cat-archive-btn">Archive Category</button>
          ${!existing.isSystem ? `<button type="button" class="btn btn-danger btn-sm" id="cat-del-btn">Delete Category</button>` : ''}
        </div>` : ''}
      </form>
    `,
    onMount: ({ body, close }) => {
      body.querySelectorAll('[data-ccolor]').forEach((sw) => {
        sw.addEventListener('click', () => {
          color = sw.dataset.ccolor;
          body.querySelectorAll('[data-ccolor]').forEach((x) => x.classList.toggle('selected', x === sw));
        });
      });
      body.querySelectorAll('[data-cicon]').forEach((sw) => {
        sw.addEventListener('click', () => {
          selIcon = sw.dataset.cicon;
          body.querySelectorAll('[data-cicon]').forEach((x) => x.classList.toggle('selected', x === sw));
        });
      });

      let catSubmitting = false;
      body.querySelector('#cat-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (catSubmitting) return;
        const catName = body.querySelector('#cat-name').value.trim();
        if (!catName) {
          showToast('Please enter a category name.', { variant: 'warn' });
          return;
        }
        catSubmitting = true;
        try {
          await store.saveCategory({
            id: existing?.id,
            name: catName,
            type: typeLocked ? existing.type : body.querySelector('#cat-type').value,
            color,
            icon: selIcon,
            archived: existing?.archived || false,
          });
          close();
          showToast('Category saved');
        } catch (err) {
          showToast(err.message || 'Could not save category', { variant: 'danger' });
        } finally {
          catSubmitting = false;
        }
      });

      body.querySelector('#cat-archive-btn')?.addEventListener('click', async () => {
        try {
          await store.saveCategory({ ...existing, archived: true });
          close();
          showToast(`Archived "${existing.name}" — restore it anytime in Settings`);
        } catch (err) {
          showToast(err.message || 'Could not archive category', { variant: 'danger' });
        }
      });

      body.querySelector('#cat-del-btn')?.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Delete "${existing.name}"?`,
          message: 'If this category is used by past transactions, budgets, or bills, it will be archived instead so your history stays intact.',
          confirmLabel: 'Delete Category',
          danger: true,
        });
        if (!ok) return;
        try {
          await store.deleteCategory(existing.id);
          close();
          showToast('Category removed');
        } catch (err) {
          showToast(err.message || 'Could not delete category', { variant: 'danger' });
        }
      });
    },
  });
}

function openExchangeRatesModal() {
  const rates = { ...store.settings.exchangeRates };
  const others = CURRENCY_LIST.filter((c) => c.code !== 'EGP');

  openModal({
    title: 'Offline Exchange Rates',
    contentHTML: `
      <form id="rates-form" class="form-stack">
        <p class="field-hint" style="margin:0">Enter how many Egyptian Pounds (EGP) equal 1 unit of each currency. Mizan uses these rates offline to show totals in your main currency.</p>
        ${others.map((c) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <label for="rate-${c.code}" style="font-weight:700;font-size:0.9rem">1 ${escapeHTML(c.code)} (${escapeHTML(c.name)})</label>
            <input id="rate-${c.code}" type="number" step="any" min="0.0001" class="input money" style="width:120px" value="${escapeHTML(String(Number(rates[c.code] ?? c.defaultRateToEGP)))}">
          </div>
        `).join('')}
        <button type="submit" class="btn btn-primary btn-block">Save Exchange Rates</button>
      </form>
    `,
    onMount: ({ body, close }) => {
      body.querySelector('#rates-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const nextRates = { EGP: 1 };
        for (const c of others) {
          const val = Number(body.querySelector(`#rate-${c.code}`).value);
          if (!Number.isFinite(val) || val <= 0) {
            showToast(`Invalid rate for ${c.code}`, { variant: 'warn' });
            return;
          }
          nextRates[c.code] = val;
        }
        await store.setSetting('exchangeRates', nextRates);
        close();
        showToast('Exchange rates updated');
      });
    },
  });
}

function openSetPinModal(refreshShell, isChange = false) {
  openModal({
    title: isChange ? 'Change App Lock PIN' : 'Set App Lock PIN',
    contentHTML: `
      <form id="pin-setup-form" class="form-stack">
        <p class="field-hint" style="margin:0">Choose a 4 to 6 digit PIN. It is stored only on this device in a protected (hashed) form — never as plain digits.</p>
        <div class="field">
          <label for="pin-new">New PIN (4–6 digits)</label>
          <input id="pin-new" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{4,6}" minlength="4" maxlength="6" class="input" required placeholder="••••">
        </div>
        <div class="field">
          <label for="pin-confirm">Confirm PIN</label>
          <input id="pin-confirm" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{4,6}" minlength="4" maxlength="6" class="input" required placeholder="••••">
        </div>
        <button type="submit" class="btn btn-primary btn-block">${isChange ? 'Save New PIN' : 'Enable PIN Lock'}</button>
      </form>
    `,
    onMount: ({ body, close }) => {
      let saving = false;
      body.querySelector('#pin-setup-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (saving) return;
        const p1 = body.querySelector('#pin-new').value.trim();
        const p2 = body.querySelector('#pin-confirm').value.trim();
        if (!/^\d{4,6}$/.test(p1)) {
          showToast('PIN must be 4 to 6 digits.', { variant: 'warn' });
          return;
        }
        if (p1 !== p2) {
          showToast('PINs do not match.', { variant: 'warn' });
          return;
        }
        saving = true;
        try {
          const { hash, salt, iterations } = await hashPin(p1);
          await store.setSettings({
            lockEnabled: true,
            pinHash: hash,
            pinSalt: salt,
            pinIterations: iterations,
            pinFailedAttempts: 0,
            pinLockoutUntil: 0,
          });
          close();
          refreshShell();
          showToast(isChange ? 'PIN updated!' : 'App PIN lock enabled!');
        } catch (err) {
          showToast(err.message || 'Could not enable PIN lock', { variant: 'danger' });
        } finally {
          saving = false;
        }
      });
    },
  });
}
