import { minorToInputString } from './money.js';

/**
 * Neutralize spreadsheet formula injection (CSV/Excel DDE & formula execution)
 * while keeping strictly numeric negative values (like "-145.5") as valid numbers for SUM().
 * Applies strict RFC-4180 quoting.
 */
export function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  const isPureNegativeNumber = /^-\d+(\.\d+)?$/.test(str);
  // Neutralize formula triggers (=, +, -, @, tab, CR), including after leading whitespace
  if (!isPureNegativeNumber && /^\s*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Export transactions array to a UTF-8 BOM RFC-4180 CSV string.
 */
export function transactionsToCSV(transactions, { accountsById, categoriesById }) {
  const headers = [
    'Date',
    'Time',
    'Type',
    'Category',
    'Account',
    'To Account',
    'Amount',
    'Currency',
    'To Amount',
    'To Currency',
    'Note',
    'Tags',
  ];

  const rows = [headers.map(escapeCsvCell).join(',')];

  for (const tx of transactions) {
    const accountName = accountsById.get(tx.accountId)?.name || 'Unknown Account';
    const toAccountName = tx.toAccountId ? (accountsById.get(tx.toAccountId)?.name || 'Unknown Account') : '';
    const categoryName = tx.type === 'transfer'
      ? 'Transfer'
      : (categoriesById.get(tx.categoryId)?.name || 'Uncategorized');

    const signedAmount = tx.type === 'expense'
      ? `-${minorToInputString(tx.amount, tx.currency)}`
      : minorToInputString(tx.amount, tx.currency);

    const toAmt = tx.type === 'transfer' && Number.isSafeInteger(tx.toAmount)
      ? minorToInputString(tx.toAmount, tx.toCurrency || tx.currency)
      : '';

    const cells = [
      tx.date || '',
      tx.time || '',
      tx.type || '',
      categoryName,
      accountName,
      toAccountName,
      signedAmount,
      tx.currency || 'EGP',
      toAmt,
      tx.type === 'transfer' ? (tx.toCurrency || tx.currency || 'EGP') : '',
      tx.note || '',
      Array.isArray(tx.tags) ? tx.tags.join('; ') : '',
    ];
    rows.push(cells.map(escapeCsvCell).join(','));
  }

  // UTF-8 BOM ensures Excel renders Arabic/Unicode notes cleanly
  return `\uFEFF${rows.join('\r\n')}\r\n`;
}
