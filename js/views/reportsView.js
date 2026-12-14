import { store } from '../data/store.js';
import { formatMinor } from '../utils/money.js';
import { currentMonthISO, shiftMonth, formatMonthLabel, formatFriendlyDate } from '../utils/date.js';
import { escapeHTML, sanitizeColor } from '../utils/dom.js';
import { icon } from '../ui/icons.js';
import { openQuickAdd } from '../ui/quickAdd.js';
import {
  renderDonutChart,
  renderIncomeExpenseBarChart,
  renderDailyTrendChart,
} from '../charts/charts.js';

let selectedMonth = null;

export function renderReportsView(container, { navigate } = {}) {
  const base = store.settings.baseCurrency;
  const activeMonth = selectedMonth || currentMonthISO();
  const isCurrent = activeMonth === currentMonthISO();
  const report = store.getMonthlyReport(activeMonth);
  const catsMap = store.getCategoriesMap();
  const accsMap = store.getAccountsMap();

  const changeBadge = report.expenseChangePct === null
    ? 'No expenses last month'
    : report.expenseChangePct > 0
      ? `+${report.expenseChangePct}% vs last month`
      : `${report.expenseChangePct}% vs last month`;

  const savingsRateDisplay = report.savingsRate === null ? '—' : `${report.savingsRate}%`;
  const savingsRateColor = report.savingsRate !== null && report.savingsRate < 0 ? 'color:var(--expense)' : '';
  const savingsRateSub = report.savingsRate === null ? 'No income recorded' : 'Of monthly income';
  const incCount = report.incomeCount ?? 0;

  container.innerHTML = `
    <div class="print-only">
      <h1 class="print-report-title">Mizan — Monthly Report</h1>
      <p class="print-report-sub">${escapeHTML(formatMonthLabel(activeMonth))} · Amounts in ${escapeHTML(base)}</p>
    </div>
    <div class="month-switcher no-print">
      <button type="button" class="icon-btn" id="rep-prev-month" aria-label="Previous month">${icon('chevronLeft', 20)}</button>
      <div style="display:flex;align-items:center;gap:8px;min-width:0">
        <div class="month-switcher-label" aria-live="polite">${escapeHTML(formatMonthLabel(activeMonth))}</div>
        ${!isCurrent ? `<button type="button" class="btn btn-secondary btn-sm" id="rep-today-month">This Month</button>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:2px">
        <button type="button" class="icon-btn" id="rep-print-btn" aria-label="Print or save monthly report as PDF" title="Print / Save PDF">${icon('download', 18)}</button>
        <button type="button" class="icon-btn" id="rep-next-month" aria-label="Next month">${icon('chevronRight', 20)}</button>
      </div>
    </div>

    ${report.transactionCount === 0 && report.incomeBase === 0 && report.expenseBase === 0 ? `
      <div class="card empty-state" style="margin-bottom:14px">
        <div class="empty-state-icon">${icon('chart', 24)}</div>
        <h2 style="margin:0 0 6px;font-size:1rem;color:var(--text)">No activity in ${escapeHTML(formatMonthLabel(activeMonth))}</h2>
        <p>Log an income or expense, or jump back to another month to inspect your spending trends.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          <button type="button" class="btn btn-primary btn-sm" id="rep-empty-add">${icon('plus', 15)} Add Entry</button>
          ${!isCurrent ? `<button type="button" class="btn btn-secondary btn-sm" id="rep-empty-today">Back to This Month</button>` : ''}
        </div>
      </div>
    ` : ''}

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Income</div>
        <div class="kpi-value money money-sensitive" style="color:var(--income)">${escapeHTML(formatMinor(report.incomeBase, base, { hideDecimalsWhenWhole: true }))}</div>
        <div class="kpi-sub">${incCount} income entr${incCount === 1 ? 'y' : 'ies'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Expenses</div>
        <div class="kpi-value money money-sensitive" style="color:var(--expense)">${escapeHTML(formatMinor(report.expenseBase, base, { hideDecimalsWhenWhole: true }))}</div>
        <div class="kpi-sub">${escapeHTML(changeBadge)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Net Saved</div>
        <div class="kpi-value money money-sensitive" style="color:${report.netBase >= 0 ? 'var(--income)' : 'var(--expense)'}">${escapeHTML(formatMinor(report.netBase, base, { showSign: true, hideDecimalsWhenWhole: true }))}</div>
        <div class="kpi-sub">${report.netBase >= 0 ? 'Positive cashflow' : 'Spent more than income'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Savings Rate</div>
        <div class="kpi-value money" style="${savingsRateColor}">${escapeHTML(savingsRateDisplay)}</div>
        <div class="kpi-sub">${escapeHTML(savingsRateSub)}</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="card-header">
        <h2 class="card-title">Spending by Category</h2>
        <span class="field-hint">${escapeHTML(base)}</span>
      </div>
      ${renderDonutChart(report.categoryBreakdown, report.expenseBase, base)}
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="card-header">
        <h2 class="card-title">6-Month Income vs Expenses</h2>
        <span class="field-hint">${escapeHTML(base)}</span>
      </div>
      ${renderIncomeExpenseBarChart(report.monthlySeries, base)}
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="card-header">
        <h2 class="card-title">Daily Spending Trend</h2>
        <span class="field-hint">${escapeHTML(formatMonthLabel(activeMonth))}</span>
      </div>
      ${renderDailyTrendChart(report.dailyExpenses, base)}
    </div>

    ${report.largestExpenses.length > 0 ? `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Biggest Expenses This Month</h2>
        </div>
        <div>
          ${report.largestExpenses.map(({ tx, amtBase }) => {
            const cat = catsMap.get(tx.categoryId);
            const acc = accsMap.get(tx.accountId);
            return `
              <div class="setting-row">
                <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1">
                  <span class="avatar-circle" style="background:${sanitizeColor(cat?.color, '#64748b')}">${icon(cat?.icon || 'tag', 16)}</span>
                  <div style="min-width:0">
                    <div class="tx-title">${escapeHTML(tx.note || cat?.name || 'Expense')}</div>
                    <div class="tx-sub">${escapeHTML(cat?.name || 'Other')} · ${escapeHTML(acc?.name || '')} · ${escapeHTML(formatFriendlyDate(tx.date))}</div>
                  </div>
                </div>
                <div class="money money-sensitive" style="font-weight:800;color:var(--expense);white-space:nowrap">
                  −${escapeHTML(formatMinor(amtBase, base))}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : ''}
  `;

  container.querySelector('#rep-prev-month').addEventListener('click', () => {
    selectedMonth = shiftMonth(activeMonth, -1);
    renderReportsView(container, { navigate });
    container.querySelector('#rep-prev-month')?.focus();
  });

  container.querySelector('#rep-next-month').addEventListener('click', () => {
    const next = shiftMonth(activeMonth, 1);
    selectedMonth = next === currentMonthISO() ? null : next;
    renderReportsView(container, { navigate });
    container.querySelector('#rep-next-month')?.focus();
  });

  const jumpToday = () => {
    selectedMonth = null;
    renderReportsView(container, { navigate });
  };
  container.querySelector('#rep-today-month')?.addEventListener('click', jumpToday);
  container.querySelector('#rep-empty-today')?.addEventListener('click', jumpToday);
  container.querySelector('#rep-empty-add')?.addEventListener('click', () =>
    openQuickAdd({ initialType: 'expense', onOpenSettings: navigate ? () => navigate('settings') : null })
  );
  container.querySelector('#rep-print-btn')?.addEventListener('click', () => window.print());
}
