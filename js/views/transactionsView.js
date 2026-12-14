import { store } from '../data/store.js';
import { formatMinor, parseAmountToMinor } from '../utils/money.js';
import { formatFriendlyDate, todayISO, addDaysISO, endOfMonthISO } from '../utils/date.js';
import { transactionsToCSV } from '../utils/csv.js';
import { escapeHTML, downloadTextFile } from '../utils/dom.js';
import { icon } from '../ui/icons.js';
import { openQuickAdd } from '../ui/quickAdd.js';
import { showToast } from '../ui/toast.js';
import { renderTxRowHTML } from './homeView.js';

const PAGE_SIZE = 60;

const filterState = {
  search: '',
  type: 'all',
  accountId: 'all',
  categoryId: 'all',
  range: 'all', // all | 7d | 30d | this_month | custom
  dateFrom: '',
  dateTo: '',
  minStr: '',
  maxStr: '',
  sort: 'newest',
  showFilters: false,
  visibleLimit: PAGE_SIZE,
};

let searchDebounceTimer = null;

export function setTransactionsFilter(partial) {
  Object.assign(filterState, partial);
  filterState.visibleLimit = PAGE_SIZE;
  if (partial.accountId && partial.accountId !== 'all') {
    filterState.showFilters = true;
  }
}

function getActiveFilterCount() {
  return [
    filterState.type !== 'all',
    filterState.accountId !== 'all',
    filterState.categoryId !== 'all',
    filterState.range !== 'all',
    Boolean(filterState.minStr.trim()),
    Boolean(filterState.maxStr.trim()),
  ].filter(Boolean).length;
}

function renderResultsOnly(resultsRoot, filterBtnEl) {
  const base = store.settings.baseCurrency;
  const accsMap = store.getAccountsMap();
  const catsMap = store.getCategoriesMap();

  const today = todayISO();
  let effectiveFrom = filterState.dateFrom;
  let effectiveTo = filterState.dateTo;
  if (filterState.range === '7d') {
    effectiveFrom = addDaysISO(today, -6);
    effectiveTo = today;
  } else if (filterState.range === '30d') {
    effectiveFrom = addDaysISO(today, -29);
    effectiveTo = today;
  } else if (filterState.range === 'this_month') {
    const monthKey = today.slice(0, 7);
    effectiveFrom = `${monthKey}-01`;
    effectiveTo = endOfMonthISO(monthKey);
  } else if (filterState.range === 'all') {
    effectiveFrom = '';
    effectiveTo = '';
  }

  const minMinor = filterState.minStr.trim() ? parseAmountToMinor(filterState.minStr, base) : null;
  const maxMinor = filterState.maxStr.trim() ? parseAmountToMinor(filterState.maxStr, base) : null;

  const result = store.queryTransactions({
    search: filterState.search,
    type: filterState.type,
    accountId: filterState.accountId,
    categoryId: filterState.categoryId,
    dateFrom: effectiveFrom,
    dateTo: effectiveTo,
    minAmountBase: minMinor ?? undefined,
    maxAmountBase: maxMinor ?? undefined,
    sort: filterState.sort,
  });

  const activeFilterCount = getActiveFilterCount();
  if (filterBtnEl) {
    filterBtnEl.className = `btn ${filterState.showFilters || activeFilterCount ? 'btn-primary' : 'btn-secondary'}`;
    filterBtnEl.setAttribute('aria-expanded', String(filterState.showFilters));
    const span = filterBtnEl.querySelector('span');
    if (span) span.textContent = `Filter${activeFilterCount ? ` (${activeFilterCount})` : ''}`;
  }

  const totalCount = result.items.length;
  // Slice BEFORE date-grouping & HTML building so 5,000+ transactions render instantaneously
  let sliceEnd = Math.min(totalCount, filterState.visibleLimit);
  const isFlatAmountSort = filterState.sort === 'largest' || filterState.sort === 'smallest';

  // Extend slightly to finish the current day group cleanly so a day isn't split mid-group
  if (!isFlatAmountSort && sliceEnd > 0 && sliceEnd < totalCount) {
    const boundaryDate = result.items[sliceEnd - 1].date;
    let extra = 0;
    while (sliceEnd < totalCount && result.items[sliceEnd].date === boundaryDate && extra < 20) {
      sliceEnd++;
      extra++;
    }
  }

  const visibleItems = result.items.slice(0, sliceEnd);
  const hasMore = sliceEnd < totalCount;
  const filteredAccId = filterState.accountId !== 'all' ? filterState.accountId : null;

  const groups = [];
  if (!isFlatAmountSort) {
    const groupMap = new Map();
    for (const tx of visibleItems) {
      if (!groupMap.has(tx.date)) {
        const grp = { date: tx.date, items: [], dayNetBase: 0, hasCashflow: false };
        groupMap.set(tx.date, grp);
        groups.push(grp);
      }
      const grp = groupMap.get(tx.date);
      grp.items.push(tx);
      if (tx.type === 'income') {
        grp.dayNetBase += store.toBaseCurrency(tx.amount, tx.currency);
        grp.hasCashflow = true;
      } else if (tx.type === 'expense') {
        grp.dayNetBase -= store.toBaseCurrency(tx.amount, tx.currency);
        grp.hasCashflow = true;
      } else if (tx.type === 'transfer' && filteredAccId) {
        if (tx.toAccountId === filteredAccId) {
          grp.dayNetBase += store.toBaseCurrency(Number.isSafeInteger(tx.toAmount) ? tx.toAmount : tx.amount, tx.toCurrency || tx.currency);
          grp.hasCashflow = true;
        } else if (tx.accountId === filteredAccId) {
          grp.dayNetBase -= store.toBaseCurrency(tx.amount, tx.currency);
          grp.hasCashflow = true;
        }
      }
    }
  }

  resultsRoot.innerHTML = `
    <div class="filter-summary-bar" aria-live="polite">
      <span>${totalCount} transaction${totalCount === 1 ? '' : 's'}</span>
      <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <span class="money money-sensitive" style="color:var(--income)">+${escapeHTML(formatMinor(result.totalIncomeBase, base, { hideDecimalsWhenWhole: true }))}</span>
        <span class="money money-sensitive" style="color:var(--expense)">−${escapeHTML(formatMinor(result.totalExpenseBase, base, { hideDecimalsWhenWhole: true }))}</span>
        ${totalCount > 0 ? `<button type="button" class="link-btn" id="tx-export-csv">${icon('download', 14)} CSV</button>` : ''}
      </div>
    </div>

    ${totalCount === 0 ? `
      <div class="card empty-state">
        <div class="empty-state-icon">${icon('search', 24)}</div>
        <h2 style="margin:0 0 6px;font-size:1rem;color:var(--text)">No matching transactions</h2>
        <p>${store.transactions.length === 0 ? 'Add your first transaction using the + button.' : 'Try adjusting your search or clearing filters.'}</p>
        ${activeFilterCount || filterState.search ? `<button type="button" class="btn btn-secondary" id="tx-empty-clear">Clear Search & Filters</button>` : ''}
      </div>
    ` : isFlatAmountSort ? `
      <div class="tx-card">
        ${visibleItems.map((tx) => renderTxRowHTML(tx, accsMap, catsMap)).join('')}
      </div>
    ` : groups.map((grp) => `
      <section class="tx-date-group" aria-label="${escapeHTML(grp.date)}">
        <h2 class="tx-date-header" style="margin:0">
          <span>${escapeHTML(formatFriendlyDate(grp.date))} · ${escapeHTML(grp.date)}</span>
          ${grp.hasCashflow ? `<span class="money money-sensitive">${escapeHTML(formatMinor(grp.dayNetBase, base, { showSign: true, hideDecimalsWhenWhole: true }))}</span>` : ''}
        </h2>
        <div class="tx-card">
          ${grp.items.map((tx) => renderTxRowHTML(tx, accsMap, catsMap)).join('')}
        </div>
      </section>
    `).join('')}

    ${hasMore ? `
      <div style="margin-top:12px;text-align:center">
        <button type="button" class="btn btn-secondary btn-block" id="tx-load-more">
          Show More (showing ${sliceEnd} of ${totalCount})
        </button>
      </div>
    ` : ''}
  `;

  resultsRoot.querySelector('#tx-export-csv')?.addEventListener('click', () => {
    const csv = transactionsToCSV(result.items, { accountsById: accsMap, categoriesById: catsMap });
    downloadTextFile(`mizan-transactions-${todayISO()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(`Exported ${result.items.length} transactions to CSV`);
  });

  resultsRoot.querySelector('#tx-load-more')?.addEventListener('click', () => {
    filterState.visibleLimit += PAGE_SIZE;
    renderResultsOnly(resultsRoot, filterBtnEl);
  });
}

export function renderTransactionsView(container) {
  const base = store.settings.baseCurrency;
  const accounts = store.accounts;
  const categories = store.categories;
  const activeFilterCount = getActiveFilterCount();

  container.innerHTML = `
    <div class="search-bar">
      <div class="search-input-wrap">
        ${icon('search', 18)}
        <input id="tx-search-input" type="search" class="input" placeholder="Search notes, category, account, amount..." value="${escapeHTML(filterState.search)}" aria-label="Search transactions">
      </div>
      <button type="button" class="btn ${filterState.showFilters || activeFilterCount ? 'btn-primary' : 'btn-secondary'}" id="tx-filter-toggle" aria-expanded="${filterState.showFilters}" aria-controls="tx-filter-panel">
        ${icon('filter', 17)}
        <span>Filter${activeFilterCount ? ` (${activeFilterCount})` : ''}</span>
      </button>
    </div>

    <div id="tx-filter-panel" class="filter-panel ${filterState.showFilters ? '' : 'hidden'}" aria-label="Transaction filters">
      <div class="field">
        <label for="flt-type">Type</label>
        <select id="flt-type" class="select">
          <option value="all" ${filterState.type === 'all' ? 'selected' : ''}>All types</option>
          <option value="expense" ${filterState.type === 'expense' ? 'selected' : ''}>Expenses</option>
          <option value="income" ${filterState.type === 'income' ? 'selected' : ''}>Income</option>
          <option value="transfer" ${filterState.type === 'transfer' ? 'selected' : ''}>Transfers</option>
        </select>
      </div>
      <div class="field">
        <label for="flt-account">Account</label>
        <select id="flt-account" class="select">
          <option value="all">All accounts</option>
          ${accounts.map((a) => `<option value="${escapeHTML(a.id)}" ${filterState.accountId === a.id ? 'selected' : ''}>${escapeHTML(a.name)}${a.archived ? ' (Archived)' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="flt-cat">Category</label>
        <select id="flt-cat" class="select">
          <option value="all">All categories</option>
          ${categories.map((c) => `<option value="${escapeHTML(c.id)}" ${filterState.categoryId === c.id ? 'selected' : ''}>${escapeHTML(c.name)}${c.archived ? ' (Archived)' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="flt-range">Date Range</label>
        <select id="flt-range" class="select">
          <option value="all" ${filterState.range === 'all' ? 'selected' : ''}>All time</option>
          <option value="this_month" ${filterState.range === 'this_month' ? 'selected' : ''}>This month</option>
          <option value="7d" ${filterState.range === '7d' ? 'selected' : ''}>Last 7 days</option>
          <option value="30d" ${filterState.range === '30d' ? 'selected' : ''}>Last 30 days</option>
          <option value="custom" ${filterState.range === 'custom' ? 'selected' : ''}>Custom dates</option>
        </select>
      </div>
      <div class="field ${filterState.range === 'custom' ? '' : 'hidden'}" id="flt-from-wrap">
        <label for="flt-from">From</label>
        <input id="flt-from" type="date" class="input" value="${escapeHTML(filterState.dateFrom)}">
      </div>
      <div class="field ${filterState.range === 'custom' ? '' : 'hidden'}" id="flt-to-wrap">
        <label for="flt-to">To</label>
        <input id="flt-to" type="date" class="input" value="${escapeHTML(filterState.dateTo)}">
      </div>
      <div class="field">
        <label for="flt-min">Min (${escapeHTML(base)})</label>
        <input id="flt-min" type="text" inputmode="decimal" class="input money" placeholder="0" value="${escapeHTML(filterState.minStr)}">
      </div>
      <div class="field">
        <label for="flt-max">Max (${escapeHTML(base)})</label>
        <input id="flt-max" type="text" inputmode="decimal" class="input money" placeholder="Any" value="${escapeHTML(filterState.maxStr)}">
      </div>
      <div class="field">
        <label for="flt-sort">Sort by</label>
        <select id="flt-sort" class="select">
          <option value="newest" ${filterState.sort === 'newest' ? 'selected' : ''}>Newest first</option>
          <option value="oldest" ${filterState.sort === 'oldest' ? 'selected' : ''}>Oldest first</option>
          <option value="largest" ${filterState.sort === 'largest' ? 'selected' : ''}>Largest amount</option>
          <option value="smallest" ${filterState.sort === 'smallest' ? 'selected' : ''}>Smallest amount</option>
        </select>
      </div>
      <div style="display:flex;align-items:flex-end;gap:8px">
        <button type="button" class="btn btn-secondary btn-sm btn-block" id="flt-reset-btn">Reset Filters</button>
      </div>
    </div>

    <div id="tx-results-root"></div>
  `;

  const resultsRoot = container.querySelector('#tx-results-root');
  const filterPanel = container.querySelector('#tx-filter-panel');
  const filterBtn = container.querySelector('#tx-filter-toggle');
  const searchInp = container.querySelector('#tx-search-input');

  const refresh = () => {
    filterState.visibleLimit = PAGE_SIZE;
    renderResultsOnly(resultsRoot, filterBtn);
  };

  // Delegated click handler on results container (1 listener instead of 5,000!)
  resultsRoot.addEventListener('click', (e) => {
    if (e.target.closest('#tx-empty-clear')) {
      resetAll();
      return;
    }
    const row = e.target.closest('[data-tx-id]');
    if (!row) return;
    const tx = store.getTransactionById ? store.getTransactionById(row.dataset.txId) : store.transactions.find((t) => t.id === row.dataset.txId);
    if (tx) openQuickAdd({ editTx: tx });
  });

  // Search input NEVER rebuilds itself — preserves mobile IME / Arabic composition & focus!
  searchInp.addEventListener('input', (e) => {
    filterState.search = e.target.value;
    clearTimeout(searchDebounceTimer);
    if (!filterState.search) {
      refresh();
    } else {
      searchDebounceTimer = setTimeout(refresh, 150);
    }
  });

  filterBtn.addEventListener('click', () => {
    filterState.showFilters = !filterState.showFilters;
    filterPanel.classList.toggle('hidden', !filterState.showFilters);
    filterBtn.setAttribute('aria-expanded', String(filterState.showFilters));
    filterBtn.className = `btn ${filterState.showFilters || getActiveFilterCount() ? 'btn-primary' : 'btn-secondary'}`;
  });

  const bindSelect = (id, key) => {
    const el = container.querySelector(id);
    if (!el) return;
    el.addEventListener('change', (e) => {
      filterState[key] = e.target.value;
      if (key === 'range') {
        const isCustom = filterState.range === 'custom';
        container.querySelector('#flt-from-wrap')?.classList.toggle('hidden', !isCustom);
        container.querySelector('#flt-to-wrap')?.classList.toggle('hidden', !isCustom);
      }
      refresh();
    });
  };
  bindSelect('#flt-type', 'type');
  bindSelect('#flt-account', 'accountId');
  bindSelect('#flt-cat', 'categoryId');
  bindSelect('#flt-range', 'range');
  bindSelect('#flt-from', 'dateFrom');
  bindSelect('#flt-to', 'dateTo');
  bindSelect('#flt-sort', 'sort');

  const bindInput = (id, key) => {
    const el = container.querySelector(id);
    if (!el) return;
    el.addEventListener('change', (e) => {
      filterState[key] = e.target.value;
      refresh();
    });
  };
  bindInput('#flt-min', 'minStr');
  bindInput('#flt-max', 'maxStr');

  const resetAll = () => {
    Object.assign(filterState, {
      search: '',
      type: 'all',
      accountId: 'all',
      categoryId: 'all',
      range: 'all',
      dateFrom: '',
      dateTo: '',
      minStr: '',
      maxStr: '',
      sort: 'newest',
      visibleLimit: PAGE_SIZE,
    });
    renderTransactionsView(container);
  };
  container.querySelector('#flt-reset-btn')?.addEventListener('click', resetAll);

  renderResultsOnly(resultsRoot, filterBtn);
}
