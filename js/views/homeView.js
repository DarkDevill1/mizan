import { store } from '../data/store.js';
import { formatMinor } from '../utils/money.js';
import { currentMonthISO, formatFriendlyDate, formatMonthLabel, diffDaysISO, todayISO } from '../utils/date.js';
import { escapeHTML, sanitizeColor } from '../utils/dom.js';
import { icon } from '../ui/icons.js';
import { openQuickAdd } from '../ui/quickAdd.js';

function isBannerDismissed(key) {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}
function dismissBanner(key) {
  try { localStorage.setItem(key, '1'); } catch { /* ignore */ }
}

export function renderHomeView(container, { navigate, canInstallPWA, promptInstallPWA }) {
  const base = store.settings.baseCurrency;
  const monthISO = currentMonthISO();
  const netWorth = store.getTotalNetWorthBase();
  const monthTotals = store.getMonthTotals ? store.getMonthTotals(monthISO) : store.getMonthlyReport(monthISO);
  const activeAccounts = store.getActiveAccounts();
  const balances = store.getAccountBalancesMap();
  const budgetStatuses = store.getBudgetStatuses(monthISO);
  const debtSummary = store.getDebtSummaryBase();
  const catsMap = store.getCategoriesMap();
  const accsMap = store.getAccountsMap();
  const recentTx = store.transactions.slice(0, 6);

  // Surface the most urgent budget (over > warn > overall) so an over-limit category is never hidden
  const primaryBudget =
    budgetStatuses.find((b) => b.status === 'over') ||
    budgetStatuses.find((b) => b.status === 'warn') ||
    budgetStatuses[0] ||
    null;
  const overCount = budgetStatuses.filter((b) => b.status === 'over').length;
  const hasDebts = debtSummary.owedToMe > 0 || debtSummary.iOwe > 0;

  // Show install banner on Android Chrome if available and not dismissed
  const showInstallBanner = Boolean(canInstallPWA && canInstallPWA() && !isBannerDismissed('mizan_dismiss_install'));

  // Gentle offline backup nudge if >=10 entries and never backed up (or >30d ago)
  const lastBackupDate = typeof store.settings.lastBackupAt === 'string' ? store.settings.lastBackupAt.slice(0, 10) : null;
  const backupStale = !lastBackupDate || diffDaysISO(lastBackupDate, todayISO()) > 30;
  const showBackupNudge = store.transactions.length >= 10 && backupStale && !isBannerDismissed('mizan_dismiss_backup');

  container.innerHTML = `
    ${showInstallBanner ? `
      <div class="card" style="margin-bottom:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;border-color:var(--primary-border);background:var(--primary-soft)">
        <div style="min-width:0">
          <div style="font-weight:750;font-size:0.9rem">Install Mizan on your phone</div>
          <div class="field-hint">Launch from your home screen for instant offline access.</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0">
          <button type="button" class="btn btn-primary btn-sm" id="home-install-btn">Install</button>
          <button type="button" class="icon-btn" id="home-install-dismiss" aria-label="Dismiss install banner">${icon('close', 17)}</button>
        </div>
      </div>
    ` : ''}

    <section class="hero-card" aria-label="Total balance overview">
      <div class="hero-label">
        <span>Total Balance (${escapeHTML(base)})</span>
        <span>${escapeHTML(formatMonthLabel(monthISO))}</span>
      </div>
      <div class="hero-balance money money-sensitive">${escapeHTML(formatMinor(netWorth, base))}</div>
      <div class="hero-stats">
        <div class="hero-stat">
          <div class="hero-stat-label">This Month Income</div>
          <div class="hero-stat-value money money-sensitive">${escapeHTML(formatMinor(monthTotals.incomeBase, base, { hideDecimalsWhenWhole: true }))}</div>
        </div>
        <div class="hero-stat">
          <div class="hero-stat-label">This Month Spent</div>
          <div class="hero-stat-value money money-sensitive">${escapeHTML(formatMinor(monthTotals.expenseBase, base, { hideDecimalsWhenWhole: true }))}</div>
        </div>
      </div>
    </section>

    <div class="quick-strip" aria-label="Quick entry shortcuts">
      <button type="button" class="quick-strip-btn expense" data-quick="expense">${icon('arrowDown', 17)} Expense</button>
      <button type="button" class="quick-strip-btn income" data-quick="income">${icon('arrowUp', 17)} Income</button>
      <button type="button" class="quick-strip-btn transfer" data-quick="transfer">${icon('arrowLeftRight', 17)} Transfer</button>
    </div>

    <div class="section-heading">
      <h2>My Accounts</h2>
      <button type="button" class="link-btn" id="home-manage-acc">Manage</button>
    </div>
    <div class="accounts-scroll" aria-label="Accounts list">
      ${activeAccounts.length === 0 ? `
        <button type="button" class="account-chip-card" id="home-empty-add-acc">
          <div class="account-chip-top">
            <span class="avatar-circle" style="background:var(--primary)">${icon('plus', 17)}</span>
            <span class="account-chip-name">Add Account</span>
          </div>
          <div class="field-hint">Create a wallet or bank account</div>
        </button>
      ` : activeAccounts.map((acc) => {
        const bal = balances.get(acc.id) ?? 0;
        return `
          <button type="button" class="account-chip-card" data-acc-filter="${escapeHTML(acc.id)}">
            <div class="account-chip-top">
              <span class="avatar-circle" style="background:${sanitizeColor(acc.color, '#10b981')}">${icon(acc.icon, 17)}</span>
              <span class="account-chip-name">${escapeHTML(acc.name)}</span>
            </div>
            <div class="account-chip-bal money money-sensitive" style="${bal < 0 ? 'color:var(--expense)' : ''}">${escapeHTML(formatMinor(bal, acc.currency))}</div>
          </button>
        `;
      }).join('')}
    </div>

    ${primaryBudget ? `
      <div class="section-heading">
        <h2>Budget Watch${overCount > 1 ? ` <span class="badge badge-danger" style="margin-left:6px">${overCount} over limit</span>` : ''}</h2>
        <button type="button" class="link-btn" data-nav-plan="budgets">All Budgets</button>
      </div>
      <div class="card">
        <div class="plan-card-top" style="margin-bottom:8px">
          <div style="min-width:0">
            <div class="plan-card-title">${escapeHTML(primaryBudget.label)}</div>
            <div class="plan-card-sub">
              ${primaryBudget.remainingBase >= 0
                ? `<span class="money money-sensitive">${escapeHTML(formatMinor(primaryBudget.safePerDay, base, { hideDecimalsWhenWhole: true }))}</span>/day safe for ${primaryBudget.daysLeft}d`
                : `Over limit by <span class="money money-sensitive">${escapeHTML(formatMinor(Math.abs(primaryBudget.remainingBase), base))}</span>`}
            </div>
          </div>
          <span class="badge ${primaryBudget.status === 'over' ? 'badge-danger' : primaryBudget.status === 'warn' ? 'badge-warn' : 'badge-ok'}">${primaryBudget.percent}%</span>
        </div>
        <div class="progress-track" role="progressbar" aria-label="${escapeHTML(primaryBudget.label)} used" aria-valuenow="${Math.min(100, primaryBudget.percent)}" aria-valuemin="0" aria-valuemax="100">
          <div class="progress-fill ${primaryBudget.status === 'over' ? 'status-over' : primaryBudget.status === 'warn' ? 'status-warn' : ''}" style="width:${Math.min(100, primaryBudget.percent)}%"></div>
        </div>
        <div class="plan-card-numbers money money-sensitive" style="margin-top:8px">
          <span>Spent: <strong>${escapeHTML(formatMinor(primaryBudget.spentBase, base, { hideDecimalsWhenWhole: true }))}</strong></span>
          <span style="color:var(--text-muted)">Limit: ${escapeHTML(formatMinor(primaryBudget.limitBase, base, { hideDecimalsWhenWhole: true }))}</span>
        </div>
      </div>
    ` : ''}

    ${hasDebts ? `
      <div class="section-heading">
        <h2>Open Debts</h2>
        <button type="button" class="link-btn" data-nav-plan="debts">View Debts</button>
      </div>
      <div class="form-row">
        <div class="card" style="padding:12px;min-width:0">
          <div class="kpi-label">Owed to Me</div>
          <div class="kpi-value money money-sensitive" style="color:var(--income)">${escapeHTML(formatMinor(debtSummary.owedToMe, base, { hideDecimalsWhenWhole: true }))}</div>
        </div>
        <div class="card" style="padding:12px;min-width:0">
          <div class="kpi-label">I Owe</div>
          <div class="kpi-value money money-sensitive" style="color:var(--expense)">${escapeHTML(formatMinor(debtSummary.iOwe, base, { hideDecimalsWhenWhole: true }))}</div>
        </div>
      </div>
    ` : ''}

    ${showBackupNudge ? `
      <div class="card" style="margin-top:14px;display:flex;align-items:center;justify-content:space-between;gap:10px">
        <div style="min-width:0">
          <div style="font-weight:700;font-size:0.88rem">Save a backup copy?</div>
          <div class="field-hint">Your data lives only on this device. Save a quick backup file in Settings.</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0">
          <button type="button" class="btn btn-secondary btn-sm" id="home-backup-go">Backup</button>
          <button type="button" class="icon-btn" id="home-backup-dismiss" aria-label="Dismiss backup reminder">${icon('close', 16)}</button>
        </div>
      </div>
    ` : ''}

    <div class="section-heading">
      <h2>Recent Activity</h2>
      <button type="button" class="link-btn" id="home-see-all">See All</button>
    </div>

    ${recentTx.length === 0 ? `
      <div class="card empty-state">
        <div class="empty-state-icon">${icon('wallet', 24)}</div>
        <h3>No transactions yet</h3>
        <p>Log your first coffee, grocery run, or income in under 5 seconds.</p>
        <button type="button" class="btn btn-primary" id="home-first-add">${icon('plus', 18)} Add First Entry</button>
      </div>
    ` : `
      <div class="tx-card" id="home-recent-list">
        ${recentTx.map((tx) => renderTxRowHTML(tx, accsMap, catsMap)).join('')}
      </div>
    `}
  `;

  container.querySelector('#home-install-btn')?.addEventListener('click', () => promptInstallPWA && promptInstallPWA());
  container.querySelector('#home-install-dismiss')?.addEventListener('click', () => {
    dismissBanner('mizan_dismiss_install');
    renderHomeView(container, { navigate, canInstallPWA, promptInstallPWA });
  });

  container.querySelector('#home-backup-go')?.addEventListener('click', () => navigate('settings'));
  container.querySelector('#home-backup-dismiss')?.addEventListener('click', () => {
    dismissBanner('mizan_dismiss_backup');
    renderHomeView(container, { navigate, canInstallPWA, promptInstallPWA });
  });

  container.querySelectorAll('[data-quick]').forEach((btn) => {
    btn.addEventListener('click', () =>
      openQuickAdd({ initialType: btn.dataset.quick, onOpenSettings: () => navigate('settings') })
    );
  });

  container.querySelector('#home-manage-acc')?.addEventListener('click', () => navigate('settings'));
  container.querySelector('#home-empty-add-acc')?.addEventListener('click', () => navigate('settings'));
  container.querySelector('#home-see-all')?.addEventListener('click', () => navigate('transactions'));
  container.querySelector('#home-first-add')?.addEventListener('click', () =>
    openQuickAdd({ initialType: 'expense', onOpenSettings: () => navigate('settings') })
  );

  container.querySelectorAll('[data-nav-plan]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('planning', { tab: btn.dataset.navPlan }));
  });

  container.querySelectorAll('[data-acc-filter]').forEach((btn) => {
    btn.addEventListener('click', () => navigate('transactions', { accountId: btn.dataset.accFilter }));
  });

  container.querySelector('#home-recent-list')?.addEventListener('click', (e) => {
    const row = e.target.closest('[data-tx-id]');
    if (!row) return;
    const tx = store.getTransactionById ? store.getTransactionById(row.dataset.txId) : store.transactions.find((t) => t.id === row.dataset.txId);
    if (tx) openQuickAdd({ editTx: tx });
  });
}

export function renderTxRowHTML(tx, accsMap, catsMap) {
  const acc = accsMap.get(tx.accountId);
  const toAcc = tx.toAccountId ? accsMap.get(tx.toAccountId) : null;
  const cat = tx.categoryId ? catsMap.get(tx.categoryId) : null;

  const isTransfer = tx.type === 'transfer';
  const title = isTransfer
    ? `${acc?.name || 'Account'} → ${toAcc?.name || 'Account'}`
    : (tx.note || cat?.name || 'Transaction');

  const subParts = [];
  if (!isTransfer && tx.note && cat) subParts.push(cat.name);
  if (!isTransfer && acc) subParts.push(acc.name);
  if (isTransfer && tx.note) subParts.push(tx.note);
  subParts.push(formatFriendlyDate(tx.date));

  const circleColor = isTransfer ? 'var(--transfer)' : (cat?.color || '#64748b');
  const circleIcon = isTransfer ? 'arrowLeftRight' : (cat?.icon || 'tag');

  const signPrefix = tx.type === 'expense' ? '−' : tx.type === 'income' ? '+' : '';
  const amtText = `${signPrefix}${formatMinor(tx.amount, tx.currency)}`;
  const crossSub = isTransfer && tx.toCurrency && tx.toCurrency !== tx.currency && Number.isSafeInteger(tx.toAmount)
    ? `<div style="font-size:0.74rem;color:var(--text-muted)">→ ${escapeHTML(formatMinor(tx.toAmount, tx.toCurrency))}</div>`
    : '';

  const ariaAmt = store.settings.privacyMode ? 'hidden amount' : amtText;
  const ariaLabel = `Edit ${tx.type}: ${title}, ${ariaAmt}, ${formatFriendlyDate(tx.date)}`;

  return `
    <button type="button" class="tx-row" data-tx-id="${escapeHTML(tx.id)}" aria-label="${escapeHTML(ariaLabel)}">
      <span class="avatar-circle" style="background:${sanitizeColor(circleColor, '#64748b')}">${icon(circleIcon, 17)}</span>
      <div class="tx-main">
        <div class="tx-title">${escapeHTML(title)}</div>
        <div class="tx-sub">${escapeHTML(subParts.join(' · '))}</div>
      </div>
      <div class="tx-amount money money-sensitive ${tx.type}">
        <div>${escapeHTML(amtText)}</div>
        ${crossSub}
      </div>
    </button>
  `;
}
