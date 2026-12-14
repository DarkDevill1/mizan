import { store } from '../data/store.js';
import { CURRENCY_LIST, DEFAULT_CURRENCY, getCurrency } from '../data/currencies.js';
import { parseAmountToMinor } from '../utils/money.js';
import { escapeHTML, trapFocus } from '../utils/dom.js';
import { showToast } from './toast.js';

let onboardingMounted = false;
let releaseOnboardingTrap = null;

function setAppShellHiddenForOnboarding(hidden) {
  const shell = document.getElementById('app-shell');
  if (shell) {
    shell.inert = hidden;
    shell.setAttribute('aria-hidden', String(hidden));
  }
}

/**
 * Plain-language 3-step guided setup for complete beginners.
 * Shows all 10 supported currencies, validates Step 2 balances before advancing,
 * uses clear visible labels, and traps focus cleanly.
 */
export function renderOnboardingIfNeeded() {
  const root = document.getElementById('onboarding-root');
  if (!root) return;

  if (store.settings.onboardingDone) {
    if (releaseOnboardingTrap) {
      releaseOnboardingTrap();
      releaseOnboardingTrap = null;
    }
    onboardingMounted = false;
    root.classList.add('hidden');
    root.setAttribute('aria-hidden', 'true');
    root.innerHTML = '';
    setAppShellHiddenForOnboarding(false);
    return;
  }

  // Never reset step state if onboarding is already mounted and a background store event fires
  if (onboardingMounted && !root.classList.contains('hidden')) {
    return;
  }
  onboardingMounted = true;

  let step = 1;
  let baseCurrency = store.settings.baseCurrency || DEFAULT_CURRENCY;
  let starterAccounts = [
    { enabled: true, name: 'Cash Wallet', type: 'cash', icon: 'wallet', color: '#10b981', balanceText: '' },
    { enabled: true, name: 'Bank Account', type: 'bank', icon: 'bank', color: '#3b82f6', balanceText: '' },
    { enabled: false, name: 'Mobile Wallet', type: 'mobile_wallet', icon: 'smartphone', color: '#ef4444', balanceText: '' },
  ];
  let budgetText = '';

  const render = (focusHeading = false) => {
    if (releaseOnboardingTrap) {
      releaseOnboardingTrap();
      releaseOnboardingTrap = null;
    }

    const curr = getCurrency(baseCurrency);
    root.classList.remove('hidden');
    root.setAttribute('aria-hidden', 'false');
    setAppShellHiddenForOnboarding(true);

    const stepBars = [1, 2, 3]
      .map((s) => `<div class="onboarding-step-bar ${s <= step ? 'done' : ''}"></div>`)
      .join('');

    let stepBody = '';

    if (step === 1) {
      stepBody = `
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px">
          <img src="./assets/icon.svg" alt="Mizan logo" width="46" height="46" style="border-radius:12px">
          <div>
            <h1 id="ob-heading" tabindex="-1" style="margin:0;font-size:1.35rem;letter-spacing:-0.02em">Welcome to Mizan</h1>
            <p style="margin:2px 0 0;color:var(--text-secondary);font-size:0.88rem">Simple money tracking — private & 100% offline.</p>
          </div>
        </div>
        <p style="margin:0 0 14px;color:var(--text-secondary);font-size:0.9rem">
          Everything stays on your device. No account, no bank login, no ads. Pick the main currency you spend in every day:
        </p>

        <div class="currency-grid" role="radiogroup" aria-label="Choose main currency">
          ${CURRENCY_LIST.map((c) => `
            <button type="button" class="currency-option ${c.code === baseCurrency ? 'selected' : ''}" data-curr="${escapeHTML(c.code)}" role="radio" aria-checked="${c.code === baseCurrency}">
              <strong style="font-size:0.95rem">${escapeHTML(c.code)} (${escapeHTML(c.symbol)})</strong>
              <span style="font-size:0.78rem;color:var(--text-muted)">${escapeHTML(c.name)}</span>
            </button>
          `).join('')}
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;margin-top:16px">
          <button type="button" class="btn btn-primary btn-block" id="ob-next-1">Continue with ${escapeHTML(baseCurrency)}</button>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <button type="button" class="btn btn-secondary btn-sm" id="ob-sample-btn">Explore Sample Data</button>
            <button type="button" class="btn btn-secondary btn-sm" id="ob-restore-btn">Restore Backup</button>
          </div>
          <input type="file" id="ob-restore-input" accept="application/json,.json" class="hidden">
        </div>
      `;
    } else if (step === 2) {
      stepBody = `
        <h2 id="ob-heading" tabindex="-1" style="margin:0 0 6px;font-size:1.2rem">Where do you keep your money?</h2>
        <p style="margin:0 0 14px;color:var(--text-secondary);font-size:0.88rem">
          Pick the spots you use and enter rough starting amounts (leave blank for 0 — you can edit anytime).
        </p>

        <div class="form-stack">
          ${starterAccounts.map((acc, idx) => `
            <div class="card" style="padding:12px;border-color:${acc.enabled ? 'var(--primary-border)' : 'var(--border)'}">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:${acc.enabled ? '10px' : '0'}">
                <label style="display:flex;align-items:center;gap:8px;font-weight:700;cursor:pointer">
                  <input type="checkbox" data-acc-toggle="${idx}" ${acc.enabled ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--primary)">
                  <span data-acc-label="${idx}">${escapeHTML(acc.name || 'Account')}</span>
                </label>
                <span class="badge badge-muted">${escapeHTML(baseCurrency)}</span>
              </div>
              ${acc.enabled ? `
                <div class="form-row">
                  <div class="field">
                    <label for="ob-acc-name-${idx}">Account Name</label>
                    <input id="ob-acc-name-${idx}" type="text" class="input" data-acc-name="${idx}" value="${escapeHTML(acc.name)}" placeholder="Account name" maxlength="40">
                  </div>
                  <div class="field">
                    <label for="ob-acc-bal-${idx}">Starting Balance</label>
                    <input id="ob-acc-bal-${idx}" type="text" inputmode="decimal" class="input money" data-acc-bal="${idx}" value="${escapeHTML(acc.balanceText)}" placeholder="0">
                  </div>
                </div>
              ` : ''}
            </div>
          `).join('')}
        </div>

        <div style="display:flex;gap:10px;margin-top:18px">
          <button type="button" class="btn btn-secondary" id="ob-back-2">Back</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="ob-next-2">Next</button>
        </div>
      `;
    } else {
      stepBody = `
        <h2 id="ob-heading" tabindex="-1" style="margin:0 0 6px;font-size:1.2rem">Set a gentle monthly limit?</h2>
        <p style="margin:0 0 14px;color:var(--text-secondary);font-size:0.88rem">
          Optional: Tell Mizan roughly how much you want to spend each month. We'll gently warn you when you hit 80%.
        </p>

        <div class="field">
          <label for="ob-budget-input">Monthly spending target (${escapeHTML(curr.code)}) — optional</label>
          <input id="ob-budget-input" type="text" inputmode="decimal" class="input money" placeholder="e.g. 10000" value="${escapeHTML(budgetText)}">
          <span class="field-hint">Leave blank if you want to just observe your spending for a month first.</span>
        </div>

        <div class="card" style="margin-top:14px;background:var(--primary-soft);border-color:var(--primary-border)">
          <div style="font-weight:750;font-size:0.9rem;margin-bottom:4px">Quick tip for beginners</div>
          <p style="margin:0;font-size:0.84rem;color:var(--text-secondary)">
            Tap the green <strong>+</strong> button anytime you buy coffee, groceries, or get paid. Amount → Category → Save takes under 5 seconds!
          </p>
        </div>

        <div style="display:flex;gap:10px;margin-top:18px">
          <button type="button" class="btn btn-secondary" id="ob-back-3">Back</button>
          <button type="button" class="btn btn-primary" style="flex:1" id="ob-finish-btn">Start Tracking</button>
        </div>
      `;
    }

    root.innerHTML = `
      <div class="onboarding-card" role="dialog" aria-modal="true" aria-labelledby="ob-heading">
        <div class="onboarding-steps" role="progressbar" aria-label="Setup progress" aria-valuenow="${step}" aria-valuemin="1" aria-valuemax="3">${stepBars}</div>
        ${stepBody}
      </div>
    `;

    const card = root.querySelector('.onboarding-card');
    if (card) releaseOnboardingTrap = trapFocus(card);
    if (focusHeading) {
      root.querySelector('#ob-heading')?.focus({ preventScroll: true });
    }

    if (step === 1) {
      root.querySelectorAll('[data-curr]').forEach((btn) => {
        btn.addEventListener('click', () => {
          baseCurrency = btn.dataset.curr;
          root.querySelectorAll('[data-curr]').forEach((el) => {
            const sel = el.dataset.curr === baseCurrency;
            el.classList.toggle('selected', sel);
            el.setAttribute('aria-checked', String(sel));
          });
          const nextBtn = root.querySelector('#ob-next-1');
          if (nextBtn) nextBtn.textContent = `Continue with ${baseCurrency}`;
        });
      });
      root.querySelector('#ob-next-1').addEventListener('click', () => {
        step = 2;
        render(true);
      });
      let busy = false;
      root.querySelector('#ob-sample-btn').addEventListener('click', async (e) => {
        if (busy) return;
        busy = true;
        e.currentTarget.disabled = true;
        try {
          await store.loadSampleData(baseCurrency);
          showToast('Sample data loaded! Feel free to explore or reset anytime in Settings.');
          renderOnboardingIfNeeded();
        } catch (err) {
          showToast(err.message || 'Could not load sample data', { variant: 'danger' });
          e.currentTarget.disabled = false;
        } finally {
          busy = false;
        }
      });
      const fileInput = root.querySelector('#ob-restore-input');
      root.querySelector('#ob-restore-btn').addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        fileInput.value = '';
        if (!file) return;
        try {
          const text = await file.text();
          const counts = await store.importBackupJSON(text);
          showToast(`Restored ${counts.transactions} transactions & ${counts.accounts} accounts!`);
          renderOnboardingIfNeeded();
        } catch (err) {
          showToast(err.message || 'Backup restore failed', { variant: 'danger' });
        }
      });
    } else if (step === 2) {
      root.querySelectorAll('[data-acc-toggle]').forEach((cb) => {
        cb.addEventListener('change', () => {
          starterAccounts[Number(cb.dataset.accToggle)].enabled = cb.checked;
          render(false);
        });
      });
      root.querySelectorAll('[data-acc-name]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const idx = Number(inp.dataset.accName);
          starterAccounts[idx].name = inp.value;
          const lbl = root.querySelector(`[data-acc-label="${idx}"]`);
          if (lbl) lbl.textContent = inp.value.trim() || 'Account';
        });
      });
      root.querySelectorAll('[data-acc-bal]').forEach((inp) => {
        inp.addEventListener('input', () => {
          starterAccounts[Number(inp.dataset.accBal)].balanceText = inp.value;
        });
      });
      root.querySelector('#ob-back-2').addEventListener('click', () => {
        step = 1;
        render(true);
      });
      root.querySelector('#ob-next-2').addEventListener('click', () => {
        const selected = starterAccounts.filter((a) => a.enabled);
        if (selected.length === 0) {
          showToast('Keep at least one account selected.', { variant: 'warn' });
          return;
        }
        for (const a of selected) {
          if (!a.name.trim()) {
            showToast('Please give every selected account a name.', { variant: 'warn' });
            return;
          }
          if (a.balanceText.trim()) {
            const parsed = parseAmountToMinor(a.balanceText, baseCurrency, { allowNegative: true });
            if (parsed === null) {
              showToast(`Invalid starting balance for "${a.name}".`, { variant: 'warn' });
              return;
            }
          }
        }
        step = 3;
        render(true);
      });
    } else {
      const bdgInput = root.querySelector('#ob-budget-input');
      bdgInput.addEventListener('input', () => {
        budgetText = bdgInput.value;
      });
      root.querySelector('#ob-back-3').addEventListener('click', () => {
        step = 2;
        render(true);
      });
      let finishing = false;
      root.querySelector('#ob-finish-btn').addEventListener('click', async (e) => {
        if (finishing) return;
        const selected = starterAccounts.filter((a) => a.enabled && a.name.trim());
        const accounts = [];
        for (const a of selected) {
          const bal = a.balanceText.trim()
            ? parseAmountToMinor(a.balanceText, baseCurrency, { allowNegative: true })
            : 0;
          if (bal === null) {
            showToast(`Invalid starting balance for "${a.name}".`, { variant: 'warn' });
            return;
          }
          accounts.push({
            name: a.name.trim(),
            type: a.type,
            currency: baseCurrency,
            initialBalance: bal,
            icon: a.icon,
            color: a.color,
          });
        }

        let budgetMinor = null;
        if (budgetText.trim()) {
          budgetMinor = parseAmountToMinor(budgetText, baseCurrency);
          if (!budgetMinor || budgetMinor <= 0) {
            showToast('Enter a valid monthly budget or leave it blank.', { variant: 'warn' });
            return;
          }
        }

        finishing = true;
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          await store.completeOnboarding({
            baseCurrency,
            accounts,
            monthlyBudgetMinor: budgetMinor,
          });
          showToast('All set! Tap + to log your first entry.');
          renderOnboardingIfNeeded();
        } catch (err) {
          showToast(err.message || 'Could not finish setup', { variant: 'danger' });
          btn.disabled = false;
        } finally {
          finishing = false;
        }
      });
    }
  };

  render(false);
}
