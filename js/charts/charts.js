import { formatMinor } from '../utils/money.js';
import { formatShortMonth } from '../utils/date.js';
import { escapeHTML, sanitizeColor } from '../utils/dom.js';
import { store } from '../data/store.js';

/**
 * Crisp zero-dependency SVG charts for Mizan.
 * Works offline, scales cleanly to HiDPI phones, adapts to Dark Mode,
 * masks amounts when Privacy Mode is enabled, and includes accessible sr-only data tables.
 */

export function renderDonutChart(segments, totalMinor, currencyCode) {
  if (!segments.length || totalMinor <= 0) {
    return `<div class="empty-state" style="padding:18px"><p style="margin:0">No expenses recorded in this month yet.</p></div>`;
  }

  const size = 180;
  const stroke = 26;
  const radius = (size - stroke) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;

  const top = segments.slice(0, 6);
  const rest = segments.slice(6);
  const displaySegments = [...top];
  if (rest.length > 0) {
    const restSum = rest.reduce((acc, s) => acc + s.amountBase, 0);
    displaySegments.push({
      categoryId: '__rest__',
      name: `Other (${rest.length})`,
      color: '#94a3b8',
      amountBase: restSum,
      percent: Math.round((restSum / totalMinor) * 100),
    });
  }

  const hideAmt = Boolean(store.settings.privacyMode);
  const totalCompact = formatMinor(totalMinor, currencyCode, { compact: true });
  const centerFontSize = totalCompact.length > 10 ? 11 : totalCompact.length > 8 ? 12.5 : 14;

  let offset = 0;
  const arcs = displaySegments.map((seg) => {
    const frac = seg.amountBase / totalMinor;
    const len = Math.max(0, frac * circumference);
    const gap = displaySegments.length > 1 ? 2 : 0;
    const dash = `${Math.max(1, len - gap)} ${circumference}`;
    const dashOffset = -offset;
    offset += len;
    const safeCol = sanitizeColor(seg.color, '#94a3b8');
    const tipAmt = hideAmt ? '••••' : formatMinor(seg.amountBase, currencyCode);
    return `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${safeCol}" stroke-width="${stroke}" stroke-dasharray="${dash}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 ${cx} ${cy})"><title>${escapeHTML(seg.name)}: ${escapeHTML(tipAmt)} (${seg.percent}%)</title></circle>`;
  }).join('');

  const legend = displaySegments.map((seg) => `
    <div class="legend-row">
      <div class="legend-left">
        <span class="legend-dot" style="background:${sanitizeColor(seg.color, '#94a3b8')}"></span>
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHTML(seg.name)}</span>
      </div>
      <div class="money money-sensitive" style="white-space:nowrap;font-weight:700">
        ${escapeHTML(formatMinor(seg.amountBase, currencyCode, { hideDecimalsWhenWhole: true }))}
        <span style="color:var(--text-muted);font-weight:500;font-size:0.78rem">(${seg.percent}%)</span>
      </div>
    </div>
  `).join('');

  const topCat = displaySegments[0];
  const ariaSummary = hideAmt
    ? `Expense breakdown across ${displaySegments.length} categories. Top category: ${topCat.name} at ${topCat.percent}%. Amounts hidden in privacy mode.`
    : `Expense breakdown totaling ${formatMinor(totalMinor, currencyCode)}. Top category: ${topCat.name} at ${topCat.percent}%.`;

  return `
    <div class="donut-layout">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="${escapeHTML(ariaSummary)}" style="flex-shrink:0">
        <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="var(--surface-3)" stroke-width="${stroke}" />
        ${arcs}
        <text x="${cx}" y="${cy - 6}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-weight="600">Total Spent</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="var(--text)" font-size="${centerFontSize}" font-weight="800" class="money money-sensitive">${escapeHTML(totalCompact)}</text>
      </svg>
      <div class="chart-legend">${legend}</div>
    </div>
  `;
}

export function renderIncomeExpenseBarChart(series, currencyCode) {
  const maxVal = Math.max(0, ...series.flatMap((s) => [s.incomeBase, s.expenseBase]));
  if (maxVal === 0) {
    return `<div class="empty-state" style="padding:18px"><p style="margin:0">No income or expenses recorded across the last 6 months yet.</p></div>`;
  }

  const hideAmt = Boolean(store.settings.privacyMode);
  const width = 560;
  const height = 215;
  const padTop = 18;
  const padBottom = 32;
  const padLeft = 58;
  const padRight = 10;
  const chartH = height - padTop - padBottom;
  const chartW = width - padLeft - padRight;
  const groupW = chartW / series.length;
  const barW = Math.min(22, groupW * 0.28);

  const gridLines = [0, 0.5, 1].map((t) => {
    const y = padTop + chartH * (1 - t);
    const axisVal = Math.round(maxVal * t);
    const axisLabel = hideAmt
      ? (t === 0 ? '0' : '•••')
      : (t === 0 ? '0' : formatMinor(axisVal, currencyCode, { compact: true, showCode: false }));
    return `
      <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="var(--border)" stroke-dasharray="${t === 0 ? '' : '3 4'}" />
      <text x="${padLeft - 6}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10.5" font-weight="600" class="money">${escapeHTML(axisLabel)}</text>
    `;
  }).join('');

  const bars = series.map((item, idx) => {
    const cx = padLeft + idx * groupW + groupW / 2;
    const incH = Math.max(item.incomeBase > 0 ? 3 : 0, (item.incomeBase / maxVal) * chartH);
    const expH = Math.max(item.expenseBase > 0 ? 3 : 0, (item.expenseBase / maxVal) * chartH);
    const incY = padTop + chartH - incH;
    const expY = padTop + chartH - expH;
    const label = formatShortMonth(item.month);

    return `
      <g>
        <rect x="${cx - barW - 2}" y="${incY}" width="${barW}" height="${incH}" rx="4" fill="var(--income)">
          <title>${escapeHTML(label)} Income: ${escapeHTML(hideAmt ? '••••' : formatMinor(item.incomeBase, currencyCode))}</title>
        </rect>
        <rect x="${cx + 2}" y="${expY}" width="${barW}" height="${expH}" rx="4" fill="var(--expense)">
          <title>${escapeHTML(label)} Expenses: ${escapeHTML(hideAmt ? '••••' : formatMinor(item.expenseBase, currencyCode))}</title>
        </rect>
        <text x="${cx}" y="${height - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="11.5" font-weight="600">${escapeHTML(label)}</text>
      </g>
    `;
  }).join('');

  const srTableRows = series.map((item) => `
    <tr>
      <th scope="row">${escapeHTML(formatShortMonth(item.month))}</th>
      <td>${escapeHTML(hideAmt ? 'Hidden' : formatMinor(item.incomeBase, currencyCode))}</td>
      <td>${escapeHTML(hideAmt ? 'Hidden' : formatMinor(item.expenseBase, currencyCode))}</td>
    </tr>
  `).join('');

  return `
    <div class="chart-wrap">
      <div style="display:flex;gap:14px;justify-content:flex-end;margin-bottom:6px;font-size:0.78rem;color:var(--text-secondary)">
        <span style="display:inline-flex;align-items:center;gap:5px"><span class="legend-dot" style="background:var(--income)"></span>Income</span>
        <span style="display:inline-flex;align-items:center;gap:5px"><span class="legend-dot" style="background:var(--expense)"></span>Expenses</span>
      </div>
      <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto" role="img" aria-label="6-month income versus expense bar chart">
        ${gridLines}
        ${bars}
      </svg>
      <table class="sr-only">
        <caption>6-Month Income vs Expenses</caption>
        <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Expenses</th></tr></thead>
        <tbody>${srTableRows}</tbody>
      </table>
    </div>
  `;
}

export function renderDailyTrendChart(dailyValues, currencyCode) {
  const maxVal = Math.max(0, ...dailyValues);
  const total = dailyValues.reduce((a, b) => a + b, 0);
  if (total === 0 || maxVal === 0) {
    return `<div class="empty-state" style="padding:18px"><p style="margin:0">No daily spending to plot for this month.</p></div>`;
  }

  const hideAmt = Boolean(store.settings.privacyMode);
  const width = 560;
  const height = 180;
  const padTop = 16;
  const padBottom = 26;
  const padLeft = 56;
  const padRight = 12;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;
  const count = dailyValues.length;

  const points = dailyValues.map((v, i) => {
    const x = padLeft + (count === 1 ? chartW / 2 : (i / (count - 1)) * chartW);
    const y = padTop + chartH - (v / maxVal) * chartH;
    return { x, y, day: i + 1, v };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${points[points.length - 1].x.toFixed(1)},${(padTop + chartH).toFixed(1)} L${points[0].x.toFixed(1)},${(padTop + chartH).toFixed(1)} Z`;

  const xLabels = [1, Math.ceil(count / 3), Math.ceil((2 * count) / 3), count];
  const labelsSvg = xLabels.map((d) => {
    const p = points[d - 1];
    return `<text x="${p.x.toFixed(1)}" y="${height - 6}" text-anchor="middle" fill="var(--text-muted)" font-size="11" font-weight="600">Day ${d}</text>`;
  }).join('');

  const maxAxisLabel = hideAmt ? '•••' : formatMinor(maxVal, currencyCode, { compact: true, showCode: false });
  const dotsSvg = points
    .filter((p) => p.v > 0)
    .map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="var(--primary)"><title>Day ${p.day}: ${escapeHTML(hideAmt ? '••••' : formatMinor(p.v, currencyCode))}</title></circle>`)
    .join('');

  const srRows = points
    .filter((p) => p.v > 0)
    .map((p) => `<tr><th scope="row">Day ${p.day}</th><td>${escapeHTML(hideAmt ? 'Hidden' : formatMinor(p.v, currencyCode))}</td></tr>`)
    .join('');

  return `
    <div class="chart-wrap">
      <svg viewBox="0 0 ${width} ${height}" style="width:100%;height:auto" role="img" aria-label="Daily spending trend line chart">
        <defs>
          <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <line x1="${padLeft}" y1="${padTop}" x2="${width - padRight}" y2="${padTop}" stroke="var(--border)" stroke-dasharray="3 4" />
        <text x="${padLeft - 6}" y="${padTop + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10.5" font-weight="600" class="money">${escapeHTML(maxAxisLabel)}</text>
        <line x1="${padLeft}" y1="${padTop + chartH}" x2="${width - padRight}" y2="${padTop + chartH}" stroke="var(--border)" />
        <text x="${padLeft - 6}" y="${padTop + chartH + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10.5" font-weight="600">0</text>
        <path d="${areaPath}" fill="url(#trendGrad)" />
        <path d="${linePath}" fill="none" stroke="var(--primary)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
        ${dotsSvg}
        ${labelsSvg}
      </svg>
      <table class="sr-only">
        <caption>Daily Spending</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Spent</th></tr></thead>
        <tbody>${srRows}</tbody>
      </table>
    </div>
  `;
}
