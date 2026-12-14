import { store } from '../data/store.js';
import { getCurrency } from '../data/currencies.js';
import {
  evaluateExpressionDetailed,
  formatMinor,
  minorToInputString,
  convertMinor,
  parseAmountToMinor,
} from '../utils/money.js';
import { todayISO, nowTimeHHMM } from '../utils/date.js';
import { escapeHTML, sanitizeColor, haptic } from '../utils/dom.js';
import { icon } from './icons.js';
import { openModal, confirmDialog } from './modal.js';
import { showToast } from './toast.js';

/**
 * Return up to 3 recent distinct expenses for 1-tap quick repeat (<2s logging).
 */
function getQuickRepeatTemplates() {
  const seen = new Set();
  const templates = [];
  const catsMap = store.getCategoriesMap();
  const activeAccountIds = new Set(store.getActiveAccounts().map((a) => a.id));
  for (const tx of store.transactions) {
    if (tx.type !== 'expense' || tx.goalId || tx.debtId || !tx.categoryId) continue;
    if (!activeAccountIds.has(tx.accountId)) continue;
    const cat = catsMap.get(tx.categoryId);
    if (!cat || cat.archived) continue;
    const key = `${tx.categoryId}|${tx.amount}|${(tx.note || '').toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    templates.push({
      label: tx.note || cat.name,
      amount: tx.amount,
      currency: tx.currency,
      categoryId: tx.categoryId,
      accountId: tx.accountId,
      note: tx.note || '',
      color: cat.color,
    });
    if (templates.length >= 3) break;
  }
  return templates;
}

/**
 * Under-5-second transaction entry & editor sheet.
 * - Fits comfortably above the fold on 390×844 phones
 * - Top-right header Save button (remains reachable even when mobile OS keyboard is up)
 * - 1-tap Recent quick-repeat chips for 2-second repeat logging
 * - "All ▾" category grid toggle + smart frequency sorting + archived category preservation
 * - Built-in tactile calculator keypad + exact BigInt rational expression evaluation
 */
export function openQuickAdd({ initialType = 'expense', editTx = null, defaultAccountId = null, onOpenSettings = null } = {}) {
  const activeAccounts = store.getActiveAccounts();
  // Editing/deleting an existing entry must stay possible even if every
  // account has since been archived; only new entries need an active account.
  if (activeAccounts.length === 0 && !editTx) {
    showToast('Add an account first before logging transactions.', {
      variant: 'warn',
      duration: 5000,
      actionLabel: onOpenSettings ? 'Add Account' : null,
      onAction: onOpenSettings,
    });
    return;
  }

  const isEdit = Boolean(editTx);
  const isLinkedEdit = isEdit && Boolean(editTx.goalId || editTx.debtId);

  let type = isEdit ? editTx.type : initialType;
  if (!isEdit && type === 'transfer' && activeAccounts.length < 2) {
    type = 'expense';
    showToast('Add a 2nd account in Settings to transfer money.', {
      variant: 'warn',
      actionLabel: onOpenSettings ? 'Add Account' : null,
      onAction: onOpenSettings,
    });
  }

  let accountId = isEdit
    ? editTx.accountId
    : (defaultAccountId || store.settings.lastAccountId || activeAccounts[0].id);

  // Never silently save a new transaction into an archived account!
  const validAccountPool = isEdit ? store.accounts : activeAccounts;
  if (!validAccountPool.some((a) => a.id === accountId)) {
    accountId = (activeAccounts[0] || store.accounts[0])?.id;
  }

  let toAccountId = isEdit && editTx.toAccountId
    ? editTx.toAccountId
    : (activeAccounts.find((a) => a.id !== accountId)?.id || activeAccounts[0]?.id || accountId);

  let categoryId = isEdit
    ? editTx.categoryId
    : (store.getSmartCategories(type === 'income' ? 'income' : 'expense')[0]?.id || null);

  let expr = isEdit ? minorToInputString(editTx.amount, editTx.currency) : '';
  let showAllCategories = false;

  let customToAmountStr = '';
  let userEditedToAmount = false;
  if (isEdit && editTx.type === 'transfer' && editTx.toAmount != null && editTx.toCurrency && editTx.toCurrency !== editTx.currency) {
    const autoConverted = convertMinor(editTx.amount, editTx.currency, editTx.toCurrency, store.settings.exchangeRates);
    if (editTx.toAmount !== autoConverted) {
      customToAmountStr = minorToInputString(editTx.toAmount, editTx.toCurrency);
      userEditedToAmount = true;
    }
  }

  let date = isEdit ? editTx.date : todayISO();
  let note = isEdit ? (editTx.note || '') : '';
  let saving = false;

  const getSelectedAccount = () => store.accounts.find((a) => a.id === accountId) || activeAccounts[0] || store.accounts[0];
  const getToAccount = () => store.accounts.find((a) => a.id === toAccountId) || activeAccounts[0] || store.accounts[0];

  const getPreviewText = (acc) => {
    if (!expr) return '';
    const res = evaluateExpressionDetailed(expr, acc.currency);
    if (res.error === 'divide_by_zero') return 'Cannot divide by zero';
    if (res.error === 'negative') return 'Amount must be greater than 0';
    if (res.error === 'overflow') return 'Amount is too large';
    const hasOp = /[+\-×÷*/]/.test(expr.slice(1));
    if (hasOp && res.minor !== null) {
      return `= ${formatMinor(res.minor, acc.currency)}`;
    }
    return '';
  };

  let onKeyDownRef = null;
  let triggerSave = null;

  const modal = openModal({
    title: isEdit ? 'Edit Transaction' : 'Quick Add',
    headerActionHTML: `<button type="button" class="btn btn-primary btn-sm" id="qa-header-save">${isEdit ? 'Save' : 'Save'}</button>`,
    contentHTML: `<div id="quick-add-container"></div>`,
    onClose: () => {
      if (onKeyDownRef) {
        document.removeEventListener('keydown', onKeyDownRef);
        onKeyDownRef = null;
      }
    },
    onMount: ({ body, sheet, close }) => {
      const container = body.querySelector('#quick-add-container');
      const headerSaveBtn = sheet.querySelector('#qa-header-save');
      if (headerSaveBtn) {
        headerSaveBtn.addEventListener('click', () => {
          if (triggerSave) triggerSave();
        });
      }

      const render = () => {
        const acc = getSelectedAccount();
        const toAcc = getToAccount();
        const curr = getCurrency(acc.currency);
        const isCrossCurrency = type === 'transfer' && toAcc && acc.currency !== toAcc.currency;

        let cats = type === 'transfer' ? [] : store.getSmartCategories(type);
        // Preserve an archived category when editing an older transaction
        if (isEdit && type !== 'transfer' && categoryId && !cats.some((c) => c.id === categoryId)) {
          const archivedCat = store.categories.find((c) => c.id === categoryId && c.type === type);
          if (archivedCat) {
            cats = [{ ...archivedCat, name: `${archivedCat.name} (Archived)` }, ...cats];
          }
        }
        if (type !== 'transfer' && (!categoryId || !cats.some((c) => c.id === categoryId))) {
          categoryId = cats[0]?.id || null;
        }

        const evalRes = evaluateExpressionDetailed(expr || '0', acc.currency);
        const previewText = getPreviewText(acc);
        const previewIsErr = evalRes.error !== null;

        const accountsForSelect = isEdit
          ? store.accounts.filter((a) => !a.archived || a.id === accountId || a.id === toAccountId)
          : activeAccounts;

        const autoPlaceholder = isCrossCurrency && evalRes.minor
          ? minorToInputString(convertMinor(evalRes.minor, acc.currency, toAcc.currency, store.settings.exchangeRates), toAcc.currency)
          : '0';

        const recentTemplates = !isEdit && type === 'expense' && !expr ? getQuickRepeatTemplates() : [];

        container.innerHTML = `
          ${isLinkedEdit ? `
            <div class="badge badge-info" style="margin-bottom:6px;width:100%;justify-content:center;padding:6px 10px;white-space:normal;text-align:center">
              Linked to a Goal/Debt — edit note/date here, or delete to revert cleanly.
            </div>
          ` : ''}

          <div class="segmented" role="tablist" aria-label="Transaction type">
            <button type="button" class="segmented-btn type-expense ${type === 'expense' ? 'active' : ''}" data-type="expense" role="tab" aria-selected="${type === 'expense'}" ${isLinkedEdit ? 'disabled' : ''}>Expense</button>
            <button type="button" class="segmented-btn type-income ${type === 'income' ? 'active' : ''}" data-type="income" role="tab" aria-selected="${type === 'income'}" ${isLinkedEdit ? 'disabled' : ''}>Income</button>
            <button type="button" class="segmented-btn type-transfer ${type === 'transfer' ? 'active' : ''}" data-type="transfer" role="tab" aria-selected="${type === 'transfer'}" ${isLinkedEdit ? 'disabled' : ''}>Transfer</button>
          </div>

          <div class="quick-amount-box">
            <span class="quick-amount-currency">${escapeHTML(curr.code)}</span>
            <div class="quick-amount-display money type-${type}" id="qa-amount-display" aria-live="polite">${escapeHTML(expr || '0')}</div>
          </div>
          <div class="quick-amount-preview money" id="qa-amount-preview" role="status" aria-live="polite" style="${previewIsErr ? 'color:var(--danger)' : ''}">${escapeHTML(previewText)}</div>

          ${recentTemplates.length > 0 ? `
            <div class="quick-recent-row" aria-label="Repeat recent expense">
              ${recentTemplates.map((tpl, idx) => `
                <button type="button" class="recent-chip" data-recent-idx="${idx}">
                  <span style="width:8px;height:8px;border-radius:99px;background:${sanitizeColor(tpl.color, '#64748b')};flex-shrink:0"></span>
                  <span>${escapeHTML(tpl.label.slice(0, 16))} · ${store.settings.privacyMode ? '•••' : escapeHTML(formatMinor(tpl.amount, tpl.currency, { hideDecimalsWhenWhole: true, showCode: false }))}</span>
                </button>
              `).join('')}
            </div>
          ` : ''}

          ${type === 'transfer' ? `
            <div class="form-row" style="margin-bottom:6px">
              <div class="field">
                <label for="qa-from-acc">From Account</label>
                <select id="qa-from-acc" class="select" ${isLinkedEdit ? 'disabled' : ''}>
                  ${accountsForSelect.map((a) => `<option value="${escapeHTML(a.id)}" ${a.id === accountId ? 'selected' : ''}>${escapeHTML(a.name)} (${escapeHTML(a.currency)})</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="qa-to-acc">To Account</label>
                <select id="qa-to-acc" class="select" ${isLinkedEdit ? 'disabled' : ''}>
                  ${accountsForSelect.map((a) => `<option value="${escapeHTML(a.id)}" ${a.id === toAccountId ? 'selected' : ''}>${escapeHTML(a.name)} (${escapeHTML(a.currency)})</option>`).join('')}
                </select>
              </div>
            </div>
            ${isCrossCurrency ? `
              <div class="field" style="margin-bottom:6px">
                <label for="qa-to-amount">Amount received in ${escapeHTML(toAcc.currency)} (auto-converted if empty)</label>
                <input id="qa-to-amount" class="input money" inputmode="decimal" placeholder="${escapeHTML(autoPlaceholder)}" value="${escapeHTML(customToAmountStr)}">
              </div>
            ` : ''}
          ` : `
            <div class="cat-pills-wrap">
              <div class="${showAllCategories ? 'cat-grid-expanded' : 'cat-pills-scroll'}" role="radiogroup" aria-label="Choose category">
                ${cats.map((c) => `
                  <button type="button" class="cat-pill ${c.id === categoryId ? 'selected' : ''}" data-cat="${escapeHTML(c.id)}" role="radio" aria-checked="${c.id === categoryId}">
                    <span class="cat-pill-dot" style="background:${sanitizeColor(c.color, '#64748b')}">${icon(c.icon, 13)}</span>
                    <span>${escapeHTML(c.name)}</span>
                  </button>
                `).join('')}
                ${cats.length > 4 ? `
                  <button type="button" class="cat-pill" id="qa-toggle-cats" aria-expanded="${showAllCategories}">
                    <span>${showAllCategories ? 'Less ▴' : 'All ▾'}</span>
                  </button>
                ` : ''}
              </div>
            </div>

            <div class="quick-meta-row">
              <select id="qa-acc-select" class="select" aria-label="Account" ${isLinkedEdit ? 'disabled' : ''}>
                ${accountsForSelect.map((a) => `<option value="${escapeHTML(a.id)}" ${a.id === accountId ? 'selected' : ''}>${escapeHTML(a.name)}${store.settings.privacyMode ? '' : ` · ${escapeHTML(formatMinor(store.getAccountBalance(a.id), a.currency, { hideDecimalsWhenWhole: true }))}`}</option>`).join('')}
              </select>
              <input id="qa-date" type="date" class="input" aria-label="Transaction date" value="${escapeHTML(date)}" style="width:138px">
            </div>
          `}

          <div class="quick-meta-row" style="grid-template-columns:${type === 'transfer' ? '1fr 138px' : '1fr'}">
            <input id="qa-note" type="text" class="input" aria-label="Optional transaction note" placeholder="Optional note (e.g. Coffee, Groceries...)" value="${escapeHTML(note)}" maxlength="140">
            ${type === 'transfer' ? `<input id="qa-date" type="date" class="input" aria-label="Transaction date" value="${escapeHTML(date)}">` : ''}
          </div>

          <div class="calc-keypad" aria-label="Calculator keypad">
            <button type="button" class="calc-key" data-key="7" ${isLinkedEdit ? 'disabled' : ''}>7</button>
            <button type="button" class="calc-key" data-key="8" ${isLinkedEdit ? 'disabled' : ''}>8</button>
            <button type="button" class="calc-key" data-key="9" ${isLinkedEdit ? 'disabled' : ''}>9</button>
            <button type="button" class="calc-key calc-key-op" data-key="÷" aria-label="Divide" ${isLinkedEdit ? 'disabled' : ''}>÷</button>

            <button type="button" class="calc-key" data-key="4" ${isLinkedEdit ? 'disabled' : ''}>4</button>
            <button type="button" class="calc-key" data-key="5" ${isLinkedEdit ? 'disabled' : ''}>5</button>
            <button type="button" class="calc-key" data-key="6" ${isLinkedEdit ? 'disabled' : ''}>6</button>
            <button type="button" class="calc-key calc-key-op" data-key="×" aria-label="Multiply" ${isLinkedEdit ? 'disabled' : ''}>×</button>

            <button type="button" class="calc-key" data-key="1" ${isLinkedEdit ? 'disabled' : ''}>1</button>
            <button type="button" class="calc-key" data-key="2" ${isLinkedEdit ? 'disabled' : ''}>2</button>
            <button type="button" class="calc-key" data-key="3" ${isLinkedEdit ? 'disabled' : ''}>3</button>
            <button type="button" class="calc-key calc-key-op" data-key="-" aria-label="Subtract" ${isLinkedEdit ? 'disabled' : ''}>−</button>

            <button type="button" class="calc-key" data-key="." ${isLinkedEdit || curr.decimals === 0 ? 'disabled' : ''}>.</button>
            <button type="button" class="calc-key" data-key="0" ${isLinkedEdit ? 'disabled' : ''}>0</button>
            <button type="button" class="calc-key" data-key="BACK" aria-label="Backspace" ${isLinkedEdit ? 'disabled' : ''}>${icon('backspace', 20)}</button>
            <button type="button" class="calc-key calc-key-op" data-key="+" aria-label="Add" ${isLinkedEdit ? 'disabled' : ''}>+</button>

            <button type="button" class="calc-key calc-key-op" data-key="C" ${isLinkedEdit ? 'disabled' : ''}>C</button>
            <button type="button" class="calc-key calc-key-op" data-key="=" ${isLinkedEdit ? 'disabled' : ''}>=</button>
            <button type="button" class="calc-key calc-key-save" data-key="SAVE">${isEdit ? 'Save Changes' : 'Save'}</button>
          </div>

          ${isEdit ? `
            <div style="margin-top:10px;display:flex;justify-content:center">
              <button type="button" class="btn btn-danger btn-sm" id="qa-delete-btn">${icon('trash', 16)} Delete Transaction</button>
            </div>
          ` : ''}
        `;

        bindEvents(recentTemplates);
        const amtDisp = container.querySelector('#qa-amount-display');
        if (amtDisp) amtDisp.scrollLeft = amtDisp.scrollWidth;
        // Ensure selected category pill is scrolled into view on edit
        const selectedPill = container.querySelector('.cat-pill.selected');
        if (selectedPill && !showAllCategories) {
          selectedPill.scrollIntoView({ inline: 'center', block: 'nearest' });
        }
      };

      const updateAmountDisplayOnly = () => {
        const acc = getSelectedAccount();
        const toAcc = getToAccount();
        const disp = container.querySelector('#qa-amount-display');
        const prev = container.querySelector('#qa-amount-preview');
        if (disp) {
          disp.textContent = expr || '0';
          disp.scrollLeft = disp.scrollWidth;
        }

        const evalRes = evaluateExpressionDetailed(expr || '0', acc.currency);
        if (prev) {
          prev.textContent = getPreviewText(acc);
          prev.style.color = evalRes.error ? 'var(--danger)' : '';
        }

        const toAmtInput = container.querySelector('#qa-to-amount');
        if (toAmtInput && type === 'transfer' && toAcc && acc.currency !== toAcc.currency) {
          if (!userEditedToAmount) {
            customToAmountStr = '';
            toAmtInput.value = '';
          }
          toAmtInput.placeholder = evalRes.minor
            ? minorToInputString(convertMinor(evalRes.minor, acc.currency, toAcc.currency, store.settings.exchangeRates), toAcc.currency)
            : '0';
        }
      };

      const handleKey = (key) => {
        if (key === 'SAVE') {
          handleSave();
          return;
        }
        if (isLinkedEdit) return;
        haptic(8);
        const acc = getSelectedAccount();
        const curr = getCurrency(acc.currency);

        if (key === 'C') {
          expr = '';
          updateAmountDisplayOnly();
          return;
        }
        if (key === 'BACK') {
          expr = expr.slice(0, -1);
          updateAmountDisplayOnly();
          return;
        }
        if (key === '=') {
          const res = evaluateExpressionDetailed(expr, acc.currency);
          if (res.minor !== null) {
            expr = minorToInputString(res.minor, acc.currency);
            updateAmountDisplayOnly();
          } else if (res.error === 'divide_by_zero') {
            showToast('Cannot divide by zero.', { variant: 'warn' });
          } else if (res.error === 'negative') {
            showToast('Result must be greater than 0.', { variant: 'warn' });
          }
          return;
        }

        const isOp = ['+', '-', '×', '÷'].includes(key);
        if (isOp) {
          if (!expr) return;
          if (/[+\-×÷]$/.test(expr)) {
            expr = expr.slice(0, -1) + key;
          } else {
            if (expr.length >= 24) return;
            expr += key;
          }
          updateAmountDisplayOnly();
          return;
        }

        if (key === '.') {
          if (curr.decimals === 0 || expr.length >= 24) return;
          const lastSegment = expr.split(/[+\-×÷]/).pop() || '';
          if (lastSegment.includes('.')) return;
          expr += lastSegment === '' ? '0.' : '.';
          updateAmountDisplayOnly();
          return;
        }

        if (expr.length >= 24) return;
        const segments = expr.split(/([+\-×÷])/);
        const lastSeg = segments[segments.length - 1] || '';
        if (lastSeg === '0') {
          segments[segments.length - 1] = key;
          expr = segments.join('');
        } else {
          expr += key;
        }
        updateAmountDisplayOnly();
      };

      const showSavedToast = (tx, warnings, wasEdit) => {
        const undoAction = wasEdit ? null : {
          actionLabel: 'Undo',
          onAction: async () => {
            await store.deleteTransaction(tx.id);
            showToast('Entry undone');
          },
        };

        if (warnings && warnings.length > 0) {
          const top = warnings[0];
          const msg = top.level === 'danger'
            ? `Over budget! ${top.label} is at ${top.percent}%`
            : `Budget alert: ${top.label} reached ${top.percent}%`;
          showToast(msg, {
            variant: top.level === 'danger' ? 'danger' : 'warn',
            duration: 6000,
            ...(undoAction || {}),
          });
        } else if (wasEdit) {
          showToast('Transaction updated');
        } else {
          const label = store.settings.privacyMode ? 'Transaction saved' : `Saved ${formatMinor(tx.amount, tx.currency)}`;
          showToast(label, undoAction || {});
        }
      };

      const handleSave = async () => {
        if (saving) return;
        const acc = getSelectedAccount();
        const toAcc = getToAccount();
        const evalRes = evaluateExpressionDetailed(expr, acc.currency);
        if (evalRes.error === 'divide_by_zero') {
          showToast('Cannot divide by zero.', { variant: 'warn' });
          return;
        }
        if (evalRes.error === 'overflow') {
          showToast('Amount is too large.', { variant: 'warn' });
          return;
        }
        if (!evalRes.minor || evalRes.minor <= 0) {
          showToast('Enter an amount greater than 0.', { variant: 'warn' });
          return;
        }
        const amountMinor = evalRes.minor;

        let toAmountMinor = null;
        if (type === 'transfer') {
          if (!toAcc || toAcc.id === acc.id) {
            showToast('Choose two different accounts for a transfer.', { variant: 'warn' });
            return;
          }
          if (acc.currency !== toAcc.currency && customToAmountStr.trim()) {
            const parsed = parseAmountToMinor(customToAmountStr, toAcc.currency);
            if (!parsed || parsed <= 0) {
              showToast('Enter a valid received transfer amount.', { variant: 'warn' });
              return;
            }
            toAmountMinor = parsed;
          }
        }

        saving = true;
        const saveBtn = container.querySelector('[data-key="SAVE"]');
        if (saveBtn) saveBtn.disabled = true;
        if (headerSaveBtn) headerSaveBtn.disabled = true;

        try {
          if (isEdit) {
            const { transaction, warnings } = await store.updateTransaction(editTx.id, {
              type,
              amount: amountMinor,
              accountId,
              toAccountId: type === 'transfer' ? toAccountId : null,
              toAmount: toAmountMinor,
              categoryId: type === 'transfer' ? null : categoryId,
              date,
              note,
            });
            close();
            showSavedToast(transaction, warnings, true);
          } else {
            const { transaction, warnings } = await store.addTransaction({
              type,
              amount: amountMinor,
              accountId,
              toAccountId: type === 'transfer' ? toAccountId : null,
              toAmount: toAmountMinor,
              categoryId: type === 'transfer' ? null : categoryId,
              date,
              time: nowTimeHHMM(),
              note,
            });
            close();
            showSavedToast(transaction, warnings, false);
          }
        } catch (err) {
          showToast(err.message || 'Could not save transaction', { variant: 'danger' });
        } finally {
          saving = false;
          if (saveBtn) saveBtn.disabled = false;
          if (headerSaveBtn) headerSaveBtn.disabled = false;
        }
      };
      triggerSave = handleSave;

      const bindEvents = (recentTemplates) => {
        container.querySelectorAll('[data-type]').forEach((btn) => {
          btn.addEventListener('click', () => {
            if (isLinkedEdit) return;
            const next = btn.dataset.type;
            if (next === type) return;
            if (next === 'transfer' && activeAccounts.length < 2) {
              showToast('Add a 2nd account in Settings to transfer money.', {
                variant: 'warn',
                actionLabel: onOpenSettings ? 'Add Account' : null,
                onAction: () => {
                  close();
                  if (onOpenSettings) onOpenSettings();
                },
              });
              return;
            }
            type = next;
            if (type === 'transfer' && toAccountId === accountId) {
              toAccountId = activeAccounts.find((a) => a.id !== accountId)?.id || accountId;
            }
            customToAmountStr = '';
            userEditedToAmount = false;
            render();
          });
        });

        container.querySelectorAll('[data-recent-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tpl = recentTemplates[Number(btn.dataset.recentIdx)];
            if (!tpl) return;
            haptic(10);
            categoryId = tpl.categoryId;
            if (activeAccounts.some((a) => a.id === tpl.accountId)) {
              accountId = tpl.accountId;
            }
            // Amount was recorded in tpl.currency on tpl's account; keep that
            // pairing instead of reinterpreting it in another currency.
            expr = minorToInputString(tpl.amount, tpl.currency);
            note = tpl.note;
            render();
          });
        });

        container.querySelector('#qa-toggle-cats')?.addEventListener('click', () => {
          showAllCategories = !showAllCategories;
          render();
        });

        container.querySelectorAll('[data-cat]').forEach((btn) => {
          btn.addEventListener('click', () => {
            haptic(6);
            categoryId = btn.dataset.cat;
            container.querySelectorAll('[data-cat]').forEach((el) => {
              const sel = el.dataset.cat === categoryId;
              el.classList.toggle('selected', sel);
              el.setAttribute('aria-checked', String(sel));
            });
          });
        });

        const accSelect = container.querySelector('#qa-acc-select');
        if (accSelect) {
          accSelect.addEventListener('change', (e) => {
            accountId = e.target.value;
            render();
          });
        }

        const fromSelect = container.querySelector('#qa-from-acc');
        if (fromSelect) {
          fromSelect.addEventListener('change', (e) => {
            accountId = e.target.value;
            if (toAccountId === accountId) {
              toAccountId = activeAccounts.find((a) => a.id !== accountId)?.id || accountId;
            }
            customToAmountStr = '';
            userEditedToAmount = false;
            render();
          });
        }

        const toSelect = container.querySelector('#qa-to-acc');
        if (toSelect) {
          toSelect.addEventListener('change', (e) => {
            toAccountId = e.target.value;
            customToAmountStr = '';
            userEditedToAmount = false;
            render();
          });
        }

        const toAmtInput = container.querySelector('#qa-to-amount');
        if (toAmtInput) {
          toAmtInput.addEventListener('input', (e) => {
            customToAmountStr = e.target.value;
            userEditedToAmount = e.target.value.trim().length > 0;
          });
        }

        const dateInput = container.querySelector('#qa-date');
        if (dateInput) {
          dateInput.addEventListener('change', (e) => {
            date = e.target.value || todayISO();
          });
        }

        const noteInput = container.querySelector('#qa-note');
        if (noteInput) {
          noteInput.addEventListener('input', (e) => {
            note = e.target.value;
          });
        }

        container.querySelectorAll('[data-key]').forEach((btn) => {
          btn.addEventListener('click', () => handleKey(btn.dataset.key));
        });

        const delBtn = container.querySelector('#qa-delete-btn');
        if (delBtn) {
          delBtn.addEventListener('click', async () => {
            const ok = await confirmDialog({
              title: 'Delete transaction?',
              message: isLinkedEdit
                ? 'This will also revert the linked Goal or Debt payment. You can undo right after deleting.'
                : 'Your account balance will update automatically. You can undo right after deleting.',
              confirmLabel: 'Delete',
              danger: true,
            });
            if (!ok) return;
            try {
              const deletedSnap = await store.deleteTransaction(editTx.id);
              close();
              if (deletedSnap) {
                showToast('Transaction deleted', {
                  duration: 6000,
                  actionLabel: 'Undo',
                  onAction: async () => {
                    await store.restoreTransaction(deletedSnap);
                    showToast('Transaction restored');
                  },
                });
              }
            } catch (err) {
              showToast(err.message || 'Could not delete transaction', { variant: 'danger' });
            }
          });
        }
      };

      onKeyDownRef = (e) => {
        if (document.getElementById('confirm-modal-overlay')) return;
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
          if (e.key === 'Enter' && document.activeElement?.id === 'qa-note') {
            e.preventDefault();
            handleSave();
          }
          return;
        }
        if (/^[0-9]$/.test(e.key)) { e.preventDefault(); handleKey(e.key); }
        else if (e.key === '.') { e.preventDefault(); handleKey('.'); }
        else if (e.key === '+') { e.preventDefault(); handleKey('+'); }
        else if (e.key === '-') { e.preventDefault(); handleKey('-'); }
        else if (e.key === '*') { e.preventDefault(); handleKey('×'); }
        else if (e.key === '/') { e.preventDefault(); handleKey('÷'); }
        else if (e.key === 'Backspace') { e.preventDefault(); handleKey('BACK'); }
        else if (e.key === '=') { e.preventDefault(); handleKey('='); }
        else if (e.key === 'Enter') { e.preventDefault(); handleSave(); }
      };

      document.addEventListener('keydown', onKeyDownRef);
      render();
    },
  });

  return modal;
}
