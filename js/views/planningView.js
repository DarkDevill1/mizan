import { store } from '../data/store.js';
import { CATEGORY_COLORS } from '../data/defaults.js';
import { CURRENCY_LIST } from '../data/currencies.js';
import { formatMinor, parseAmountToMinor, minorToInputString, calcPercent } from '../utils/money.js';
import { currentMonthISO, todayISO, diffDaysISO, formatMonthLabel, formatFriendlyDate } from '../utils/date.js';
import { escapeHTML, sanitizeColor } from '../utils/dom.js';
import { icon } from '../ui/icons.js';
import { openModal, confirmDialog } from '../ui/modal.js';
import { showToast } from '../ui/toast.js';

const FREQ_LABELS = {
  daily: 'Daily',
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

let activeTab = 'budgets'; // budgets | goals | recurring | debts
let activeNavigate = null;

export function setPlanningTab(tab) {
  if (['budgets', 'goals', 'recurring', 'debts'].includes(tab)) {
    activeTab = tab;
  }
}

export function renderPlanningView(container, { navigate } = {}) {
  if (navigate) activeNavigate = navigate;
  const dueCount = store.getDueReminders().length;
  const openDebtsCount = store.debts.filter((d) => d.status !== 'settled').length;

  container.innerHTML = `
    <div class="segmented" role="tablist" aria-label="Planning sections">
      <button type="button" id="ptab-budgets" class="segmented-btn ${activeTab === 'budgets' ? 'active' : ''}" data-plan-tab="budgets" role="tab" aria-selected="${activeTab === 'budgets'}" aria-controls="plan-tab-content">Budgets</button>
      <button type="button" id="ptab-goals" class="segmented-btn ${activeTab === 'goals' ? 'active' : ''}" data-plan-tab="goals" role="tab" aria-selected="${activeTab === 'goals'}" aria-controls="plan-tab-content">Goals</button>
      <button type="button" id="ptab-recurring" class="segmented-btn ${activeTab === 'recurring' ? 'active' : ''}" data-plan-tab="recurring" role="tab" aria-selected="${activeTab === 'recurring'}" aria-controls="plan-tab-content">Bills${dueCount ? ` (${dueCount})` : ''}</button>
      <button type="button" id="ptab-debts" class="segmented-btn ${activeTab === 'debts' ? 'active' : ''}" data-plan-tab="debts" role="tab" aria-selected="${activeTab === 'debts'}" aria-controls="plan-tab-content">Debts${openDebtsCount ? ` (${openDebtsCount})` : ''}</button>
    </div>
    <div id="plan-tab-content" role="tabpanel" aria-labelledby="ptab-${activeTab}" style="margin-top:14px"></div>
  `;

  container.querySelectorAll('[data-plan-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.planTab;
      renderPlanningView(container, { navigate: activeNavigate });
      container.querySelector(`#ptab-${activeTab}`)?.focus();
    });
  });

  const body = container.querySelector('#plan-tab-content');
  if (activeTab === 'budgets') renderBudgetsTab(body);
  else if (activeTab === 'goals') renderGoalsTab(body);
  else if (activeTab === 'recurring') renderRecurringTab(body);
  else renderDebtsTab(body);
}

// ==================== BUDGETS ====================
function renderBudgetsTab(body) {
  const base = store.settings.baseCurrency;
  const monthISO = currentMonthISO();
  const statuses = store.getBudgetStatuses(monthISO);

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div>
        <h2 style="margin:0;font-size:1.05rem">${escapeHTML(formatMonthLabel(monthISO))} Budgets</h2>
        <div class="field-hint">Warnings trigger automatically when spending nears your limit.</div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="add-budget-btn">${icon('plus', 16)} Add Budget</button>
    </div>

    ${statuses.length === 0 ? `
      <div class="card empty-state" style="margin-top:12px">
        <div class="empty-state-icon">${icon('target', 24)}</div>
        <h3>No budgets set yet</h3>
        <p>Set an overall monthly limit or category budgets (like Food or Coffee) to stay in control effortlessly.</p>
        <button type="button" class="btn btn-primary" id="add-budget-empty">${icon('plus', 16)} Create First Budget</button>
      </div>
    ` : `
      <div class="plan-grid">
        ${statuses.map((st) => `
          <div class="plan-card">
            <div class="plan-card-top">
              <div class="plan-card-meta">
                <span class="avatar-circle" style="background:${sanitizeColor(st.category?.color || 'var(--primary)', 'var(--primary)')}">
                  ${icon(st.category?.icon || 'target', 17)}
                </span>
                <div>
                  <h3 class="plan-card-title" style="margin:0">${escapeHTML(st.label)}</h3>
                  <div class="plan-card-sub">
                    ${st.remainingBase >= 0
                      ? `<span class="money money-sensitive">${escapeHTML(formatMinor(st.remainingBase, base, { hideDecimalsWhenWhole: true }))}</span> left · <span class="money money-sensitive">${escapeHTML(formatMinor(st.safePerDay, base, { hideDecimalsWhenWhole: true }))}</span>/day`
                      : `Over by <span class="money money-sensitive">${escapeHTML(formatMinor(Math.abs(st.remainingBase), base))}</span>`}
                  </div>
                </div>
              </div>
              <span class="badge ${st.status === 'over' ? 'badge-danger' : st.status === 'warn' ? 'badge-warn' : 'badge-ok'}">${st.percent}%</span>
            </div>

            <div class="progress-track" role="progressbar" aria-label="${escapeHTML(st.label)} spent" aria-valuenow="${Math.min(100, st.percent)}" aria-valuemin="0" aria-valuemax="100">
              <div class="progress-fill ${st.status === 'over' ? 'status-over' : st.status === 'warn' ? 'status-warn' : ''}" style="width:${Math.min(100, st.percent)}%"></div>
            </div>

            <div class="plan-card-numbers money money-sensitive">
              <span>Spent: <strong>${escapeHTML(formatMinor(st.spentBase, base, { hideDecimalsWhenWhole: true }))}</strong></span>
              <span style="color:var(--text-muted)">Limit: ${escapeHTML(formatMinor(st.limitBase, base, { hideDecimalsWhenWhole: true }))}</span>
            </div>

            <div class="plan-card-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-edit-budget="${escapeHTML(st.budget.id)}">${icon('edit', 14)} Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-budget="${escapeHTML(st.budget.id)}">${icon('trash', 14)} Delete</button>
            </div>
          </div>
        `).join('')}
      </div>
    `}
  `;

  body.querySelector('#add-budget-btn')?.addEventListener('click', () => openBudgetForm());
  body.querySelector('#add-budget-empty')?.addEventListener('click', () => openBudgetForm());
  body.querySelectorAll('[data-edit-budget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const b = store.budgets.find((x) => x.id === btn.dataset.editBudget);
      if (b) openBudgetForm(b);
    });
  });
  body.querySelectorAll('[data-del-budget]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete budget?', message: 'Your transactions will not be affected.', confirmLabel: 'Delete', danger: true });
      if (ok) {
        await store.deleteBudget(btn.dataset.delBudget);
        showToast('Budget deleted');
      }
    });
  });
}

function openBudgetForm(existing = null) {
  const base = store.settings.baseCurrency;
  let expenseCats = store.getActiveCategories('expense');
  if (existing && existing.categoryId !== '__all__' && !expenseCats.some((c) => c.id === existing.categoryId)) {
    const archivedCat = store.categories.find((c) => c.id === existing.categoryId);
    if (archivedCat) expenseCats = [{ ...archivedCat, name: `${archivedCat.name} (Archived)` }, ...expenseCats];
  }
  const existingBaseMinor = existing ? store.toBaseCurrency(existing.amount, existing.currency || base) : null;

  openModal({
    title: existing ? 'Edit Budget' : 'New Monthly Budget',
    contentHTML: `
      <form id="budget-form" class="form-stack">
        <div class="field">
          <label for="bdg-cat">Applies to</label>
          <select id="bdg-cat" class="select" ${existing ? 'disabled' : ''}>
            <option value="__all__" ${(!existing || existing.categoryId === '__all__') ? 'selected' : ''}>Overall Monthly Spending (All categories)</option>
            ${expenseCats.map((c) => `<option value="${escapeHTML(c.id)}" ${existing?.categoryId === c.id ? 'selected' : ''}>${escapeHTML(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-row">
          <div class="field">
            <label for="bdg-amount">Monthly Limit (${escapeHTML(base)})</label>
            <input id="bdg-amount" type="text" inputmode="decimal" class="input money" required placeholder="e.g. 3000" value="${existingBaseMinor !== null ? escapeHTML(minorToInputString(existingBaseMinor, base)) : ''}">
          </div>
          <div class="field">
            <label for="bdg-warn">Warn at (%)</label>
            <input id="bdg-warn" type="number" min="50" max="99" class="input" value="${escapeHTML(String(Number(existing?.warnAtPercent ?? 80)))}">
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Budget' : 'Create Budget'}</button>
      </form>
    `,
    onMount: ({ body, close }) => {
      body.querySelector('#budget-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const categoryId = existing ? existing.categoryId : body.querySelector('#bdg-cat').value;
        const amtMinor = parseAmountToMinor(body.querySelector('#bdg-amount').value, base);
        const warnAtPercent = Number(body.querySelector('#bdg-warn').value) || 80;
        if (!amtMinor || amtMinor <= 0) {
          showToast('Enter a valid positive budget amount.', { variant: 'warn' });
          return;
        }
        try {
          await store.saveBudget({
            id: existing?.id,
            categoryId,
            amount: amtMinor,
            currency: base,
            warnAtPercent,
          });
          close();
          showToast('Budget saved');
        } catch (err) {
          showToast(err.message || 'Could not save budget', { variant: 'danger' });
        }
      });
    },
  });
}

// ==================== SAVINGS GOALS ====================
function renderGoalsTab(body) {
  const today = todayISO();

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
      <div>
        <h2 style="margin:0;font-size:1.05rem">Savings Goals</h2>
        <div class="field-hint">Save steadily toward an emergency fund, gadget, or trip.</div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="add-goal-btn">${icon('plus', 16)} New Goal</button>
    </div>

    ${store.goals.length === 0 ? `
      <div class="card empty-state" style="margin-top:12px">
        <div class="empty-state-icon">${icon('piggy', 24)}</div>
        <h3>No savings goals yet</h3>
        <p>Give your savings a name and target to watch your progress grow.</p>
        <button type="button" class="btn btn-primary" id="add-goal-empty">${icon('plus', 16)} Create First Goal</button>
      </div>
    ` : `
      <div class="plan-grid">
        ${store.goals.map((g) => {
          const pct = calcPercent(g.savedAmount, g.targetAmount);
          const remaining = Math.max(0, g.targetAmount - g.savedAmount);
          let deadlineHint = 'No target date';
          if (g.completed || remaining === 0) {
            deadlineHint = 'Goal reached!';
          } else if (g.deadline) {
            const days = diffDaysISO(today, g.deadline);
            if (days < 0) deadlineHint = `Target date passed (${g.deadline})`;
            else if (days === 0) deadlineHint = 'Target date is today';
            else if (days < 30) {
              const perDay = Math.ceil(remaining / days);
              deadlineHint = `${days}d left · ~${store.settings.privacyMode ? '••••' : formatMinor(perDay, g.currency, { hideDecimalsWhenWhole: true })}/day`;
            } else {
              const perMonth = Math.ceil((remaining / days) * 30);
              deadlineHint = `${days}d left · ~${store.settings.privacyMode ? '••••' : formatMinor(perMonth, g.currency, { hideDecimalsWhenWhole: true })}/mo`;
            }
          }

          return `
            <div class="plan-card">
              <div class="plan-card-top">
                <div class="plan-card-meta">
                  <span class="avatar-circle" style="background:${sanitizeColor(g.color, '#10b981')}">${icon(g.icon || 'piggy', 17)}</span>
                  <div>
                    <h3 class="plan-card-title" style="margin:0">${escapeHTML(g.name)}</h3>
                    <div class="plan-card-sub">${escapeHTML(deadlineHint)}</div>
                  </div>
                </div>
                <span class="badge ${g.completed ? 'badge-ok' : 'badge-info'}">${Math.min(100, pct)}%</span>
              </div>

              <div class="progress-track" role="progressbar" aria-label="${escapeHTML(g.name)} progress" aria-valuenow="${Math.min(100, pct)}" aria-valuemin="0" aria-valuemax="100">
                <div class="progress-fill" style="width:${Math.min(100, pct)}%;background:${sanitizeColor(g.color, 'var(--primary)')}"></div>
              </div>

              <div class="plan-card-numbers money money-sensitive">
                <span>Saved: <strong>${escapeHTML(formatMinor(g.savedAmount, g.currency, { hideDecimalsWhenWhole: true }))}</strong></span>
                <span style="color:var(--text-muted)">Target: ${escapeHTML(formatMinor(g.targetAmount, g.currency, { hideDecimalsWhenWhole: true }))}</span>
              </div>

              <div class="plan-card-actions">
                <button type="button" class="btn btn-primary btn-sm" data-goal-add="${escapeHTML(g.id)}">+ Add Money</button>
                ${g.savedAmount > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-goal-wd="${escapeHTML(g.id)}">Withdraw</button>` : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-goal-edit="${escapeHTML(g.id)}" aria-label="Edit ${escapeHTML(g.name)}">${icon('edit', 15)}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-goal-del="${escapeHTML(g.id)}" aria-label="Delete ${escapeHTML(g.name)}">${icon('trash', 15)}</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `}
  `;

  body.querySelector('#add-goal-btn')?.addEventListener('click', () => openGoalForm());
  body.querySelector('#add-goal-empty')?.addEventListener('click', () => openGoalForm());
  body.querySelectorAll('[data-goal-add]').forEach((btn) => {
    btn.addEventListener('click', () => openGoalTransferModal(btn.dataset.goalAdd, false));
  });
  body.querySelectorAll('[data-goal-wd]').forEach((btn) => {
    btn.addEventListener('click', () => openGoalTransferModal(btn.dataset.goalWd, true));
  });
  body.querySelectorAll('[data-goal-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = store.goals.find((x) => x.id === btn.dataset.goalEdit);
      if (g) openGoalForm(g);
    });
  });
  body.querySelectorAll('[data-goal-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete savings goal?', message: 'Existing transactions remain untouched.', confirmLabel: 'Delete', danger: true });
      if (ok) {
        await store.deleteGoal(btn.dataset.goalDel);
        showToast('Goal deleted');
      }
    });
  });
}

function openGoalForm(existing = null) {
  const base = store.settings.baseCurrency;
  let color = existing?.color || '#10b981';
  const currencyLocked = Boolean(existing);

  openModal({
    title: existing ? 'Edit Savings Goal' : 'New Savings Goal',
    contentHTML: `
      <form id="goal-form" class="form-stack">
        <div class="field">
          <label for="goal-name">Goal Name</label>
          <input id="goal-name" type="text" class="input" required placeholder="e.g. Emergency Fund, New Laptop" value="${escapeHTML(existing?.name || '')}" maxlength="60">
        </div>
        <div class="form-row">
          <div class="field">
            <label for="goal-target">Target Amount</label>
            <input id="goal-target" type="text" inputmode="decimal" class="input money" required placeholder="25000" value="${existing ? escapeHTML(minorToInputString(existing.targetAmount, existing.currency)) : ''}">
          </div>
          <div class="field">
            <label for="goal-currency">Currency</label>
            <select id="goal-currency" class="select" ${currencyLocked ? 'disabled' : ''}>
              ${CURRENCY_LIST.map((c) => `<option value="${escapeHTML(c.code)}" ${(existing?.currency || base) === c.code ? 'selected' : ''}>${escapeHTML(c.code)}</option>`).join('')}
            </select>
          </div>
        </div>
        ${currencyLocked ? `<span class="field-hint">Currency cannot be changed on an existing goal. Create a new goal to use another currency.</span>` : ''}
        <div class="form-row">
          <div class="field">
            <label for="goal-saved">Already Saved</label>
            <input id="goal-saved" type="text" inputmode="decimal" class="input money" placeholder="0" value="${existing ? escapeHTML(minorToInputString(existing.savedAmount, existing.currency)) : '0'}">
          </div>
          <div class="field">
            <label for="goal-deadline">Target Date (optional)</label>
            <input id="goal-deadline" type="date" class="input" value="${escapeHTML(existing?.deadline || '')}">
          </div>
        </div>
        <div class="field">
          <label>Color</label>
          <div class="swatch-grid" role="radiogroup" aria-label="Goal color">
            ${CATEGORY_COLORS.map((c) => `<button type="button" class="color-swatch ${c === color ? 'selected' : ''}" data-gcolor="${c}" style="background:${c}" role="radio" aria-checked="${c === color}" aria-label="Color ${c}"></button>`).join('')}
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Changes' : 'Create Goal'}</button>
      </form>
    `,
    onMount: ({ body, close }) => {
      body.querySelectorAll('[data-gcolor]').forEach((sw) => {
        sw.addEventListener('click', () => {
          color = sw.dataset.gcolor;
          body.querySelectorAll('[data-gcolor]').forEach((x) => {
            x.classList.toggle('selected', x === sw);
            x.setAttribute('aria-checked', String(x === sw));
          });
        });
      });

      let submitting = false;
      body.querySelector('#goal-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (submitting) return;
        const name = body.querySelector('#goal-name').value.trim();
        if (!name) {
          showToast('Please enter a goal name.', { variant: 'warn' });
          return;
        }
        const curr = currencyLocked ? existing.currency : body.querySelector('#goal-currency').value;
        const target = parseAmountToMinor(body.querySelector('#goal-target').value, curr);
        const saved = parseAmountToMinor(body.querySelector('#goal-saved').value || '0', curr);
        if (!target || target <= 0 || saved === null) {
          showToast('Please enter valid amounts.', { variant: 'warn' });
          return;
        }
        submitting = true;
        const btn = body.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        try {
          await store.saveGoal({
            id: existing?.id,
            name,
            targetAmount: target,
            savedAmount: saved,
            currency: curr,
            deadline: body.querySelector('#goal-deadline').value || null,
            color,
            icon: existing?.icon || 'piggy',
          });
          close();
          showToast('Savings goal saved');
        } catch (err) {
          showToast(err.message || 'Could not save goal', { variant: 'danger' });
          if (btn) btn.disabled = false;
        } finally {
          submitting = false;
        }
      });
    },
  });
}

function openGoalTransferModal(goalId, isWithdraw) {
  const goal = store.goals.find((g) => g.id === goalId);
  if (!goal) return;
  const activeAccounts = store.getActiveAccounts();

  openModal({
    title: isWithdraw ? `Withdraw from ${goal.name}` : `Add Money to ${goal.name}`,
    contentHTML: `
      <form id="goal-tx-form" class="form-stack">
        <div class="field">
          <label for="gt-amt">Amount (${escapeHTML(goal.currency)})</label>
          <input id="gt-amt" type="text" inputmode="decimal" class="input money" required placeholder="500" autofocus>
        </div>
        <div class="field">
          <label for="gt-acc">${isWithdraw ? 'Deposit back into account (optional)' : 'Deduct from account (optional)'}</label>
          <select id="gt-acc" class="select">
            <option value="">Track in goal only (don't change account balance)</option>
            ${activeAccounts.map((a) => `<option value="${escapeHTML(a.id)}">${escapeHTML(a.name)}${store.settings.privacyMode ? '' : ` (${escapeHTML(formatMinor(store.getAccountBalance(a.id), a.currency))})`}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="gt-note">Note (optional)</label>
          <input id="gt-note" type="text" class="input" placeholder="e.g. Monthly savings">
        </div>
        <button type="submit" class="btn btn-primary btn-block">${isWithdraw ? 'Withdraw' : 'Add to Goal'}</button>
      </form>
    `,
    onMount: ({ body, close }) => {
      let submitting = false;
      body.querySelector('#goal-tx-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (submitting) return;
        const amt = parseAmountToMinor(body.querySelector('#gt-amt').value, goal.currency);
        if (!amt || amt <= 0) {
          showToast('Enter a valid amount.', { variant: 'warn' });
          return;
        }
        if (isWithdraw && amt > goal.savedAmount) {
          showToast(`You can withdraw up to ${formatMinor(goal.savedAmount, goal.currency)}.`, { variant: 'warn' });
          return;
        }
        const accId = body.querySelector('#gt-acc').value || null;
        const note = body.querySelector('#gt-note').value;
        submitting = true;
        const btn = body.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        try {
          await store.contributeGoal(goal.id, amt, { isWithdraw, accountId: accId, note });
          close();
          showToast(isWithdraw ? 'Withdrawn from goal' : 'Added to savings goal!');
        } catch (err) {
          showToast(err.message || 'Could not update goal', { variant: 'danger' });
          if (btn) btn.disabled = false;
        } finally {
          submitting = false;
        }
      });
    },
  });
}

// ==================== RECURRING BILLS & REMINDERS ====================
function renderRecurringTab(body) {
  const today = todayISO();
  const catsMap = store.getCategoriesMap();
  const accsMap = store.getAccountsMap();
  const sorted = store.recurring.slice().sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  const notifSupported = typeof Notification !== 'undefined';
  const notifGranted = notifSupported && Notification.permission === 'granted';

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div>
        <h2 style="margin:0;font-size:1.05rem">Recurring Bills & Income</h2>
        <div class="field-hint">Reminders appear automatically while the app is open.</div>
      </div>
      <div style="display:flex;gap:8px">
        ${notifSupported && !notifGranted ? `<button type="button" class="btn btn-secondary btn-sm" id="rec-notif-btn">${icon('bell', 15)} Enable Alerts</button>` : ''}
        <button type="button" class="btn btn-primary btn-sm" id="add-rec-btn">${icon('plus', 16)} Add Bill</button>
      </div>
    </div>

    ${sorted.length === 0 ? `
      <div class="card empty-state" style="margin-top:12px">
        <div class="empty-state-icon">${icon('repeat', 24)}</div>
        <h3>No recurring bills yet</h3>
        <p>Add rent, internet, phone bills, subscriptions, or salary so you never miss a due date.</p>
        <button type="button" class="btn btn-primary" id="add-rec-empty">${icon('plus', 16)} Add First Recurring Bill</button>
      </div>
    ` : `
      <div class="plan-grid">
        ${sorted.map((rec) => {
          const cat = catsMap.get(rec.categoryId);
          const acc = accsMap.get(rec.accountId);
          const daysUntil = diffDaysISO(today, rec.nextDueDate);
          const badgeClass = daysUntil < 0 ? 'badge-danger' : daysUntil <= (rec.remindDaysBefore ?? 1) ? 'badge-warn' : 'badge-muted';
          const dueText = daysUntil < 0
            ? `Overdue ${Math.abs(daysUntil)}d`
            : daysUntil === 0
              ? 'Due today'
              : `In ${daysUntil}d`;

          return `
            <div class="plan-card" style="opacity:${rec.active ? 1 : 0.65}">
              <div class="plan-card-top">
                <div class="plan-card-meta">
                  <span class="avatar-circle" style="background:${sanitizeColor(cat?.color, '#6366f1')}">${icon(cat?.icon || 'repeat', 17)}</span>
                  <div>
                    <h3 class="plan-card-title" style="margin:0">${escapeHTML(rec.title)}</h3>
                    <div class="plan-card-sub">${escapeHTML(FREQ_LABELS[rec.frequency] || rec.frequency)} · ${escapeHTML(acc?.name || 'Account')} · Next: ${escapeHTML(formatFriendlyDate(rec.nextDueDate))}</div>
                  </div>
                </div>
                <span class="badge ${rec.active ? badgeClass : 'badge-muted'}">${rec.active ? escapeHTML(dueText) : 'Paused'}</span>
              </div>

              <div class="plan-card-numbers">
                <span class="money money-sensitive" style="font-size:1.08rem;font-weight:800;color:${rec.type === 'income' ? 'var(--income)' : 'var(--expense)'}">
                  ${rec.type === 'income' ? '+' : '−'}${escapeHTML(formatMinor(rec.amount, rec.currency))}
                </span>
                <span class="field-hint">${rec.autoPost ? 'Auto-posts on due date' : `Remind ${escapeHTML(String(Number(rec.remindDaysBefore) || 0))}d before`}</span>
              </div>

              <div class="plan-card-actions">
                <button type="button" class="btn btn-primary btn-sm" data-rec-pay="${escapeHTML(rec.id)}">${rec.type === 'income' ? 'Log Now' : 'Pay Now'}</button>
                <button type="button" class="btn btn-secondary btn-sm" data-rec-skip="${escapeHTML(rec.id)}">Skip</button>
                <button type="button" class="btn btn-ghost btn-sm" data-rec-edit="${escapeHTML(rec.id)}" aria-label="Edit ${escapeHTML(rec.title)}">${icon('edit', 15)}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-rec-del="${escapeHTML(rec.id)}" aria-label="Delete ${escapeHTML(rec.title)}">${icon('trash', 15)}</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `}
  `;

  body.querySelector('#rec-notif-btn')?.addEventListener('click', async () => {
    try {
      const perm = await Notification.requestPermission();
      showToast(perm === 'granted' ? 'Browser bill notifications enabled!' : 'Using in-app reminder banners.');
      renderRecurringTab(body);
    } catch {
      showToast('Using in-app reminder banners.');
    }
  });

  body.querySelector('#add-rec-btn')?.addEventListener('click', () => openRecurringForm());
  body.querySelector('#add-rec-empty')?.addEventListener('click', () => openRecurringForm());

  body.querySelectorAll('[data-rec-pay]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        const { warnings } = await store.payRecurringNow(btn.dataset.recPay);
        if (warnings.length > 0) {
          showToast(`Logged! Budget alert: ${warnings[0].label} at ${warnings[0].percent}%`, { variant: 'warn' });
        } else {
          showToast('Bill logged and moved to next due date');
        }
      } catch (err) {
        showToast(err.message || 'Could not log recurring bill', { variant: 'danger' });
        btn.disabled = false;
      }
    });
  });

  body.querySelectorAll('[data-rec-skip]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await store.skipRecurringOnce(btn.dataset.recSkip);
      showToast('Skipped to next due date');
    });
  });

  body.querySelectorAll('[data-rec-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = store.recurring.find((x) => x.id === btn.dataset.recEdit);
      if (rec) openRecurringForm(rec);
    });
  });

  body.querySelectorAll('[data-rec-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete recurring schedule?', message: 'Past logged transactions will remain.', confirmLabel: 'Delete', danger: true });
      if (ok) {
        await store.deleteRecurring(btn.dataset.recDel);
        showToast('Recurring bill deleted');
      }
    });
  });
}

function openRecurringForm(existing = null) {
  const accounts = store.accounts.filter((a) => !a.archived || a.id === existing?.accountId);
  if (accounts.length === 0) {
    showToast('Add an account first before creating a recurring bill.', {
      variant: 'warn',
      actionLabel: activeNavigate ? 'Add Account' : null,
      onAction: activeNavigate ? () => activeNavigate('settings') : null,
    });
    return;
  }

  const draft = {
    type: existing?.type || 'expense',
    title: existing?.title || '',
    amountStr: existing ? minorToInputString(existing.amount, existing.currency) : '',
    accountId: (accounts.find((a) => a.id === existing?.accountId) || accounts[0]).id,
    categoryId: existing?.categoryId || '',
    frequency: existing?.frequency || 'monthly',
    nextDueDate: existing?.nextDueDate || todayISO(),
    remindDaysBefore: Number(existing?.remindDaysBefore ?? 2),
    autoPost: Boolean(existing?.autoPost),
    active: existing ? existing.active !== false : true,
    note: existing?.note || '',
  };

  openModal({
    title: existing ? 'Edit Recurring Bill' : 'New Recurring Bill / Income',
    contentHTML: `<div id="rec-form-wrap"></div>`,
    onMount: ({ body, close }) => {
      const wrap = body.querySelector('#rec-form-wrap');

      const syncDraftFromDom = () => {
        const t = wrap.querySelector('#rec-title');
        if (!t) return;
        draft.title = t.value;
        draft.amountStr = wrap.querySelector('#rec-amount')?.value ?? draft.amountStr;
        draft.accountId = wrap.querySelector('#rec-account')?.value ?? draft.accountId;
        draft.categoryId = wrap.querySelector('#rec-cat')?.value ?? draft.categoryId;
        draft.frequency = wrap.querySelector('#rec-freq')?.value ?? draft.frequency;
        draft.nextDueDate = wrap.querySelector('#rec-due')?.value ?? draft.nextDueDate;
        draft.remindDaysBefore = Number(wrap.querySelector('#rec-remind')?.value ?? draft.remindDaysBefore);
        draft.autoPost = Boolean(wrap.querySelector('#rec-auto')?.checked);
        draft.active = Boolean(wrap.querySelector('#rec-active')?.checked);
        draft.note = wrap.querySelector('#rec-note')?.value ?? draft.note;
      };

      const draw = () => {
        let cats = store.getActiveCategories(draft.type);
        if (existing && draft.categoryId && !cats.some((c) => c.id === draft.categoryId)) {
          const archivedCat = store.categories.find((c) => c.id === draft.categoryId && c.type === draft.type);
          if (archivedCat) cats = [{ ...archivedCat, name: `${archivedCat.name} (Archived)` }, ...cats];
        }
        if (!cats.some((c) => c.id === draft.categoryId)) {
          draft.categoryId = cats[0]?.id || '';
        }

        wrap.innerHTML = `
          <form id="rec-form" class="form-stack">
            <div class="segmented" role="radiogroup" aria-label="Recurring type">
              <button type="button" class="segmented-btn type-expense ${draft.type === 'expense' ? 'active' : ''}" data-rtype="expense" role="radio" aria-checked="${draft.type === 'expense'}">Recurring Bill</button>
              <button type="button" class="segmented-btn type-income ${draft.type === 'income' ? 'active' : ''}" data-rtype="income" role="radio" aria-checked="${draft.type === 'income'}">Recurring Income</button>
            </div>
            <div class="field">
              <label for="rec-title">Title</label>
              <input id="rec-title" type="text" class="input" required placeholder="e.g. Home Internet, Rent, Salary" value="${escapeHTML(draft.title)}" maxlength="60">
            </div>
            <div class="form-row">
              <div class="field">
                <label for="rec-amount">Amount</label>
                <input id="rec-amount" type="text" inputmode="decimal" class="input money" required placeholder="350" value="${escapeHTML(draft.amountStr)}">
              </div>
              <div class="field">
                <label for="rec-account">Account</label>
                <select id="rec-account" class="select">
                  ${accounts.map((a) => `<option value="${escapeHTML(a.id)}" ${a.id === draft.accountId ? 'selected' : ''}>${escapeHTML(a.name)} (${escapeHTML(a.currency)})</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="form-row">
              <div class="field">
                <label for="rec-cat">Category</label>
                <select id="rec-cat" class="select">
                  ${cats.map((c) => `<option value="${escapeHTML(c.id)}" ${draft.categoryId === c.id ? 'selected' : ''}>${escapeHTML(c.name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="rec-freq">Repeats</label>
                <select id="rec-freq" class="select">
                  ${Object.entries(FREQ_LABELS).map(([val, lbl]) => `<option value="${val}" ${draft.frequency === val ? 'selected' : ''}>${lbl}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="form-row">
              <div class="field">
                <label for="rec-due">Next Due Date</label>
                <input id="rec-due" type="date" class="input" required value="${escapeHTML(draft.nextDueDate)}">
              </div>
              <div class="field">
                <label for="rec-remind">Remind days before</label>
                <input id="rec-remind" type="number" min="0" max="14" class="input" value="${escapeHTML(String(Number(draft.remindDaysBefore) || 0))}">
              </div>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-size:0.88rem;cursor:pointer">
              <input id="rec-auto" type="checkbox" ${draft.autoPost ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--primary)">
              <span>Automatically log transaction on due date when app opens</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;font-size:0.88rem;cursor:pointer">
              <input id="rec-active" type="checkbox" ${draft.active ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--primary)">
              <span>Active (show reminders & auto-post)</span>
            </label>
            <div class="field">
              <label for="rec-note">Note (optional)</label>
              <input id="rec-note" type="text" class="input" value="${escapeHTML(draft.note)}" maxlength="100">
            </div>
            <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Changes' : 'Save Recurring Bill'}</button>
          </form>
        `;

        wrap.querySelectorAll('[data-rtype]').forEach((b) => {
          b.addEventListener('click', () => {
            syncDraftFromDom();
            draft.type = b.dataset.rtype;
            draw();
          });
        });

        let submitting = false;
        wrap.querySelector('#rec-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          if (submitting) return;
          syncDraftFromDom();
          const title = draft.title.trim();
          if (!title) {
            showToast('Please enter a title.', { variant: 'warn' });
            return;
          }
          const acc = accounts.find((a) => a.id === draft.accountId) || accounts[0];
          const amt = parseAmountToMinor(draft.amountStr, acc.currency);
          if (!amt || amt <= 0) {
            showToast('Enter a valid positive amount.', { variant: 'warn' });
            return;
          }
          submitting = true;
          const btn = wrap.querySelector('button[type="submit"]');
          if (btn) btn.disabled = true;
          try {
            await store.saveRecurring({
              id: existing?.id,
              title,
              type: draft.type,
              amount: amt,
              currency: acc.currency,
              accountId: acc.id,
              categoryId: draft.categoryId,
              frequency: draft.frequency,
              nextDueDate: draft.nextDueDate,
              remindDaysBefore: draft.remindDaysBefore,
              autoPost: draft.autoPost,
              note: draft.note,
              active: draft.active,
            });
            close();
            showToast('Recurring schedule saved');
          } catch (err) {
            showToast(err.message || 'Could not save recurring bill', { variant: 'danger' });
            if (btn) btn.disabled = false;
          } finally {
            submitting = false;
          }
        });
      };

      draw();
    },
  });
}

// ==================== DEBTS (WHO OWES ME & WHOM I OWE) ====================
let debtFilter = 'owed_to_me'; // owed_to_me | i_owe | settled

function renderDebtsTab(body) {
  const base = store.settings.baseCurrency;
  const summary = store.getDebtSummaryBase();
  const filtered = store.debts.filter((d) => {
    if (debtFilter === 'settled') return d.status === 'settled';
    return d.status !== 'settled' && d.direction === debtFilter;
  });

  body.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px">
      <div>
        <h2 style="margin:0;font-size:1.05rem">Debts & Loans</h2>
        <div class="field-hint">Keep track of who owes you and whom you owe.</div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="add-debt-btn">${icon('plus', 16)} Add Debt</button>
    </div>

    <div class="form-row" style="margin-bottom:12px">
      <div class="card" style="padding:12px;min-width:0">
        <div class="kpi-label">Owed to Me</div>
        <div class="kpi-value money money-sensitive" style="color:var(--income)">${escapeHTML(formatMinor(summary.owedToMe, base, { hideDecimalsWhenWhole: true }))}</div>
      </div>
      <div class="card" style="padding:12px;min-width:0">
        <div class="kpi-label">I Owe</div>
        <div class="kpi-value money money-sensitive" style="color:var(--expense)">${escapeHTML(formatMinor(summary.iOwe, base, { hideDecimalsWhenWhole: true }))}</div>
      </div>
    </div>

    <div class="segmented" role="radiogroup" aria-label="Filter debts" style="margin-bottom:12px">
      <button type="button" class="segmented-btn ${debtFilter === 'owed_to_me' ? 'active' : ''}" data-dflt="owed_to_me" role="radio" aria-checked="${debtFilter === 'owed_to_me'}">Owed to Me</button>
      <button type="button" class="segmented-btn ${debtFilter === 'i_owe' ? 'active' : ''}" data-dflt="i_owe" role="radio" aria-checked="${debtFilter === 'i_owe'}">I Owe</button>
      <button type="button" class="segmented-btn ${debtFilter === 'settled' ? 'active' : ''}" data-dflt="settled" role="radio" aria-checked="${debtFilter === 'settled'}">Settled</button>
    </div>

    ${filtered.length === 0 ? `
      <div class="card empty-state">
        <div class="empty-state-icon">${icon('handshake', 24)}</div>
        <h3>${debtFilter === 'settled' ? 'No settled debts yet' : debtFilter === 'owed_to_me' ? 'Nobody owes you money' : 'You owe nothing right now'}</h3>
        <p>Log shared dinners, loans to friends, or personal loans with partial repayment tracking.</p>
        ${debtFilter !== 'settled' ? `<button type="button" class="btn btn-primary" id="add-debt-empty">${icon('plus', 16)} Record Debt</button>` : ''}
      </div>
    ` : `
      <div class="plan-grid">
        ${filtered.map((d) => {
          const rem = Math.max(0, d.principalAmount - d.paidAmount);
          const pct = calcPercent(d.paidAmount, d.principalAmount);
          const payments = Array.isArray(d.payments) ? d.payments : [];
          return `
            <div class="plan-card">
              <div class="plan-card-top">
                <div class="plan-card-meta">
                  <span class="avatar-circle" style="background:${d.direction === 'owed_to_me' ? 'var(--income)' : 'var(--expense)'}">${icon('handshake', 17)}</span>
                  <div>
                    <h3 class="plan-card-title" style="margin:0">${escapeHTML(d.personName)}</h3>
                    <div class="plan-card-sub">
                      ${d.direction === 'owed_to_me' ? 'Owes you' : 'You owe'}${d.dueDate ? ` · Due ${escapeHTML(formatFriendlyDate(d.dueDate))}` : ''}
                    </div>
                  </div>
                </div>
                <span class="badge ${d.status === 'settled' ? 'badge-ok' : d.direction === 'owed_to_me' ? 'badge-info' : 'badge-warn'}">
                  ${d.status === 'settled' ? 'Settled' : `${pct}% paid`}
                </span>
              </div>

              ${d.note ? `<div style="font-size:0.84rem;color:var(--text-secondary);overflow-wrap:anywhere">${escapeHTML(d.note)}</div>` : ''}

              <div class="progress-track" role="progressbar" aria-label="${escapeHTML(d.personName)} repaid" aria-valuenow="${Math.min(100, pct)}" aria-valuemin="0" aria-valuemax="100">
                <div class="progress-fill" style="width:${Math.min(100, pct)}%"></div>
              </div>

              <div class="plan-card-numbers money money-sensitive">
                <span>Remaining: <strong>${escapeHTML(formatMinor(rem, d.currency))}</strong></span>
                <span style="color:var(--text-muted)">Total: ${escapeHTML(formatMinor(d.principalAmount, d.currency))}</span>
              </div>

              ${payments.length > 0 ? `
                <details style="font-size:0.8rem;color:var(--text-secondary)">
                  <summary style="cursor:pointer;font-weight:650;padding:4px 0">Payment History (${payments.length})</summary>
                  <div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;padding-left:8px;border-left:2px solid var(--border)">
                    ${payments.map((p) => `
                      <div style="display:flex;justify-content:space-between;gap:8px">
                        <span>${escapeHTML(formatFriendlyDate(p.date))}${p.note ? ` · ${escapeHTML(p.note)}` : ''}</span>
                        <span class="money money-sensitive" style="font-weight:700">${escapeHTML(formatMinor(p.amount, d.currency))}</span>
                      </div>
                    `).join('')}
                  </div>
                </details>
              ` : ''}

              <div class="plan-card-actions">
                ${d.status !== 'settled' ? `<button type="button" class="btn btn-primary btn-sm" data-debt-pay="${escapeHTML(d.id)}">Record Payment</button>` : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-debt-edit="${escapeHTML(d.id)}" aria-label="Edit debt with ${escapeHTML(d.personName)}">${icon('edit', 15)}</button>
                <button type="button" class="btn btn-ghost btn-sm" data-debt-del="${escapeHTML(d.id)}" aria-label="Delete debt with ${escapeHTML(d.personName)}">${icon('trash', 15)}</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `}
  `;

  body.querySelectorAll('[data-dflt]').forEach((b) => {
    b.addEventListener('click', () => {
      debtFilter = b.dataset.dflt;
      renderDebtsTab(body);
    });
  });
  body.querySelector('#add-debt-btn')?.addEventListener('click', () => openDebtForm());
  body.querySelector('#add-debt-empty')?.addEventListener('click', () => openDebtForm());
  body.querySelectorAll('[data-debt-pay]').forEach((b) => {
    b.addEventListener('click', () => openDebtPaymentModal(b.dataset.debtPay));
  });
  body.querySelectorAll('[data-debt-edit]').forEach((b) => {
    b.addEventListener('click', () => {
      const d = store.debts.find((x) => x.id === b.dataset.debtEdit);
      if (d) openDebtForm(d);
    });
  });
  body.querySelectorAll('[data-debt-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      const ok = await confirmDialog({ title: 'Delete debt record?', message: 'Any linked transactions remain in Activity.', confirmLabel: 'Delete', danger: true });
      if (ok) {
        await store.deleteDebt(b.dataset.debtDel);
        showToast('Debt deleted');
      }
    });
  });
}

function openDebtForm(existing = null) {
  const base = store.settings.baseCurrency;
  const activeAccounts = store.getActiveAccounts();
  let direction = existing?.direction || (debtFilter === 'i_owe' ? 'i_owe' : 'owed_to_me');
  const lockDirAndCurr = Boolean(existing);

  openModal({
    title: existing ? 'Edit Debt' : 'Record a Debt / Loan',
    contentHTML: `
      <form id="debt-form" class="form-stack">
        <div class="segmented" role="radiogroup" aria-label="Debt direction">
          <button type="button" class="segmented-btn ${direction === 'owed_to_me' ? 'active' : ''}" data-ddir="owed_to_me" role="radio" aria-checked="${direction === 'owed_to_me'}" ${lockDirAndCurr ? 'disabled' : ''}>Someone Owes Me</button>
          <button type="button" class="segmented-btn ${direction === 'i_owe' ? 'active' : ''}" data-ddir="i_owe" role="radio" aria-checked="${direction === 'i_owe'}" ${lockDirAndCurr ? 'disabled' : ''}>I Owe Someone</button>
        </div>
        <div class="field">
          <label for="debt-person">Person's Name</label>
          <input id="debt-person" type="text" class="input" required placeholder="e.g. Omar, Salma" value="${escapeHTML(existing?.personName || '')}" maxlength="60">
        </div>
        <div class="form-row">
          <div class="field">
            <label for="debt-amt">Total Amount</label>
            <input id="debt-amt" type="text" inputmode="decimal" class="input money" required placeholder="500" value="${existing ? escapeHTML(minorToInputString(existing.principalAmount, existing.currency)) : ''}">
          </div>
          <div class="field">
            <label for="debt-curr">Currency</label>
            <select id="debt-curr" class="select" ${lockDirAndCurr ? 'disabled' : ''}>
              ${CURRENCY_LIST.map((c) => `<option value="${escapeHTML(c.code)}" ${(existing?.currency || base) === c.code ? 'selected' : ''}>${escapeHTML(c.code)}</option>`).join('')}
            </select>
          </div>
        </div>
        ${lockDirAndCurr ? `<div class="field-hint">Direction and currency cannot be changed on an existing debt.</div>` : ''}
        <div class="field">
          <label for="debt-due">Due Date (optional)</label>
          <input id="debt-due" type="date" class="input" value="${escapeHTML(existing?.dueDate || '')}">
        </div>
        ${!existing ? `
          <div class="field">
            <label for="debt-acc" id="debt-acc-label">${direction === 'owed_to_me' ? 'Deduct lent amount from account? (optional)' : 'Add borrowed amount to account? (optional)'}</label>
            <select id="debt-acc" class="select">
              <option value="">No — just record the debt</option>
              ${activeAccounts.map((a) => `<option value="${escapeHTML(a.id)}">${escapeHTML(a.name)} (${escapeHTML(a.currency)})</option>`).join('')}
            </select>
          </div>
        ` : ''}
        <div class="field">
          <label for="debt-note">What was it for? (optional)</label>
          <input id="debt-note" type="text" class="input" placeholder="e.g. Dinner split, rent help" value="${escapeHTML(existing?.note || '')}" maxlength="120">
        </div>
        <button type="submit" class="btn btn-primary btn-block">${existing ? 'Save Changes' : 'Save Debt'}</button>
      </form>
    `,
    onMount: ({ body, close }) => {
      body.querySelectorAll('[data-ddir]').forEach((b) => {
        b.addEventListener('click', () => {
          if (lockDirAndCurr) return;
          direction = b.dataset.ddir;
          body.querySelectorAll('[data-ddir]').forEach((x) => {
            x.classList.toggle('active', x === b);
            x.setAttribute('aria-checked', String(x === b));
          });
          const accLabel = body.querySelector('#debt-acc-label');
          if (accLabel) {
            accLabel.textContent = direction === 'owed_to_me'
              ? 'Deduct lent amount from account? (optional)'
              : 'Add borrowed amount to account? (optional)';
          }
        });
      });

      let submitting = false;
      body.querySelector('#debt-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (submitting) return;
        const personName = body.querySelector('#debt-person').value.trim();
        if (!personName) {
          showToast('Please enter the person\'s name.', { variant: 'warn' });
          return;
        }
        const curr = lockDirAndCurr ? existing.currency : body.querySelector('#debt-curr').value;
        const amt = parseAmountToMinor(body.querySelector('#debt-amt').value, curr);
        if (!amt || amt <= 0) {
          showToast('Enter a valid amount.', { variant: 'warn' });
          return;
        }
        submitting = true;
        const btn = body.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        try {
          await store.saveDebt({
            id: existing?.id,
            personName,
            direction,
            principalAmount: amt,
            currency: curr,
            dueDate: body.querySelector('#debt-due').value || null,
            recordInAccountId: body.querySelector('#debt-acc')?.value || null,
            note: body.querySelector('#debt-note').value,
          });
          close();
          showToast('Debt saved');
        } catch (err) {
          showToast(err.message || 'Could not save debt', { variant: 'danger' });
          if (btn) btn.disabled = false;
        } finally {
          submitting = false;
        }
      });
    },
  });
}

function openDebtPaymentModal(debtId) {
  const debt = store.debts.find((d) => d.id === debtId);
  if (!debt) return;
  const remaining = Math.max(0, debt.principalAmount - debt.paidAmount);
  const activeAccounts = store.getActiveAccounts();

  openModal({
    title: `Payment — ${debt.personName}`,
    contentHTML: `
      <form id="debt-pay-form" class="form-stack">
        <div class="field">
          <label for="dp-amt">Payment Amount (${escapeHTML(debt.currency)}) — Remaining: ${store.settings.privacyMode ? '••••' : escapeHTML(formatMinor(remaining, debt.currency))}</label>
          <input id="dp-amt" type="text" inputmode="decimal" class="input money" required value="${escapeHTML(minorToInputString(remaining, debt.currency))}">
        </div>
        <div class="field">
          <label for="dp-acc">${debt.direction === 'owed_to_me' ? 'Add payment into account (optional)' : 'Pay from account (optional)'}</label>
          <select id="dp-acc" class="select">
            <option value="">Record payment only (don't change account)</option>
            ${activeAccounts.map((a) => `<option value="${escapeHTML(a.id)}">${escapeHTML(a.name)} (${escapeHTML(a.currency)})</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="dp-note">Note (optional)</label>
          <input id="dp-note" type="text" class="input" placeholder="e.g. Cash / InstaPay">
        </div>
        <button type="submit" class="btn btn-primary btn-block">Record Payment</button>
      </form>
    `,
    onMount: ({ body, close }) => {
      let paying = false;
      body.querySelector('#debt-pay-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (paying) return;
        const amt = parseAmountToMinor(body.querySelector('#dp-amt').value, debt.currency);
        if (!amt || amt <= 0) {
          showToast('Enter a valid payment amount.', { variant: 'warn' });
          return;
        }
        if (amt > remaining) {
          showToast(`Payment cannot exceed remaining ${formatMinor(remaining, debt.currency)}.`, { variant: 'warn' });
          return;
        }
        paying = true;
        const btn = body.querySelector('button[type="submit"]');
        if (btn) btn.disabled = true;
        try {
          const { debt: updated } = await store.recordDebtPayment(debt.id, amt, {
            accountId: body.querySelector('#dp-acc').value || null,
            note: body.querySelector('#dp-note').value,
          });
          close();
          showToast(updated.status === 'settled' ? `Settled with ${debt.personName}!` : 'Partial payment recorded');
        } catch (err) {
          showToast(err.message || 'Could not record payment', { variant: 'danger' });
          if (btn) btn.disabled = false;
        } finally {
          paying = false;
        }
      });
    },
  });
}
