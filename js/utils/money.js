import { getCurrency, DEFAULT_CURRENCY } from '../data/currencies.js';

// Max safe amount in minor units: ~90 trillion minor units (leaves headroom for sums)
export const MAX_SAFE_MINOR = 900_000_000_000_00; // 900 billion EGP in piasters
const MAX_SAFE_MINOR_BIG = BigInt(MAX_SAFE_MINOR);

/**
 * Return minor unit multiplier (1, 100, or 1000) for a currency code.
 */
export function getMinorFactor(currencyCode = DEFAULT_CURRENCY) {
  const { decimals } = getCurrency(currencyCode);
  return 10 ** decimals;
}

/**
 * Convert Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) and Persian digits to ASCII 0-9.
 */
export function normalizeDigits(str) {
  if (typeof str !== 'string') return String(str ?? '');
  return str
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/\u066B/g, '.') // Arabic decimal separator
    .replace(/\u066C/g, ','); // Arabic thousands separator
}

function bigAbs(n) {
  return n < 0n ? -n : n;
}

function bigGcd(a, b) {
  let x = bigAbs(a);
  let y = bigAbs(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

/**
 * Parse a validated decimal string (e.g. "19.99", "-0.33", "50") into an exact reduced BigInt rational { num, den }.
 * Never uses IEEE-754 floats.
 */
function decimalStringToRational(rawStr) {
  const s = String(rawStr).trim();
  if (!/^[+-]?\d*(\.\d*)?$/.test(s) || s === '' || s === '.' || s === '+' || s === '-' || s === '+.' || s === '-.') {
    return null;
  }
  let sign = 1n;
  let clean = s;
  if (clean.startsWith('-')) {
    sign = -1n;
    clean = clean.slice(1);
  } else if (clean.startsWith('+')) {
    clean = clean.slice(1);
  }
  const [ipRaw = '0', fpRaw = ''] = clean.split('.');
  const ip = ipRaw.replace(/^0+(?=\d)/, '') || '0';
  if (ip.length > 18 || fpRaw.length > 18) return null;
  const den = 10n ** BigInt(fpRaw.length);
  const num = sign * (BigInt(ip) * den + (fpRaw ? BigInt(fpRaw) : 0n));
  const g = bigGcd(num, den);
  return { num: num / g, den: den / g };
}

/**
 * Convert a finite positive number/string exchange rate into an exact BigInt rational.
 */
function rateToRational(rate) {
  if (typeof rate === 'string') {
    const r = decimalStringToRational(rate);
    return r && r.num > 0n ? r : null;
  }
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) return null;
  // Use up to 10 significant decimal digits cleanly without exponential notation
  const str = rate.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
  return decimalStringToRational(str);
}

/**
 * Round a BigInt rational (num / den) scaled by 10^decimals half-away-from-zero to a BigInt integer.
 */
function rationalToMinorBigInt(num, den, decimals) {
  const factor = 10n ** BigInt(decimals);
  const scaledNum = num * factor;
  const neg = scaledNum < 0n;
  const absNum = neg ? -scaledNum : scaledNum;
  // Half-away-from-zero: floor((absNum * 2 + den) / (2 * den))
  const roundedAbs = (absNum * 2n + den) / (den * 2n);
  return neg ? -roundedAbs : roundedAbs;
}

/**
 * Deterministically parse a user-typed decimal string (or number) into integer minor units.
 * Never uses parseFloat(x) * 100 to avoid IEEE-754 rounding errors (e.g., 19.99 * 100).
 * Rounds half-away-from-zero if extra decimal digits are provided.
 * Returns null if input is invalid or exceeds safe bounds.
 */
export function parseAmountToMinor(input, currencyCode = DEFAULT_CURRENCY, { allowNegative = false } = {}) {
  if (input === null || input === undefined) return null;
  let raw = normalizeDigits(String(input)).trim();
  if (!raw) return null;

  raw = raw.replace(/[\s,_]/g, '');

  let sign = 1n;
  if (raw.startsWith('-')) {
    if (!allowNegative) return null;
    sign = -1n;
    raw = raw.slice(1);
  } else if (raw.startsWith('+')) {
    raw = raw.slice(1);
  }

  if (!raw || !/^\d*(\.\d*)?$/.test(raw) || raw === '.') return null;

  const { decimals } = getCurrency(currencyCode);
  const [intPartRaw = '0', fracPartRaw = ''] = raw.split('.');
  const intPart = intPartRaw.replace(/^0+(?=\d)/, '') || '0';

  if (intPart.length > 16) return null;

  const factor = 10n ** BigInt(decimals);
  let minorBig = BigInt(intPart) * factor;

  if (decimals > 0) {
    const padded = fracPartRaw.padEnd(decimals + 1, '0');
    const mainFrac = BigInt(padded.slice(0, decimals));
    const nextDigit = Number(padded[decimals]);
    minorBig += mainFrac + (nextDigit >= 5 ? 1n : 0n);
  } else if (fracPartRaw.length > 0) {
    const nextDigit = Number(fracPartRaw[0]);
    if (nextDigit >= 5) minorBig += 1n;
  }

  minorBig = sign * minorBig;
  if (bigAbs(minorBig) > MAX_SAFE_MINOR_BIG) return null;

  const result = Number(minorBig);
  if (!Number.isSafeInteger(result)) return null;
  return result === 0 ? 0 : result;
}

/**
 * Safely evaluate simple calculator expressions typed in Quick Add (e.g. "120+45.5*2")
 * using exact BigInt rational arithmetic (zero float drift, zero intermediate truncation).
 * Returns { minor: number | null, error: null | 'divide_by_zero' | 'negative' | 'overflow' | 'invalid' }.
 */
export function evaluateExpressionDetailed(expr, currencyCode = DEFAULT_CURRENCY) {
  if (expr === null || expr === undefined) return { minor: null, error: 'invalid' };
  const normalized = normalizeDigits(String(expr))
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/[\s,]/g, '');

  if (!normalized) return { minor: null, error: 'invalid' };

  // Fast path: plain unsigned/signed number
  if (/^[+-]?\d*(\.\d*)?$/.test(normalized)) {
    if (normalized.startsWith('-')) {
      const negVal = parseAmountToMinor(normalized, currencyCode, { allowNegative: true });
      if (negVal === null) return { minor: null, error: 'invalid' };
      return negVal < 0 ? { minor: null, error: 'negative' } : { minor: 0, error: null };
    }
    const minor = parseAmountToMinor(normalized, currencyCode, { allowNegative: false });
    if (minor === null) {
      return { minor: null, error: normalized.length > 15 ? 'overflow' : 'invalid' };
    }
    return { minor, error: null };
  }

  if (!/^[\d.+\-*/]+$/.test(normalized)) return { minor: null, error: 'invalid' };

  // Tokenize decimal strings & operators without touching IEEE-754 floats
  const tokens = [];
  let i = 0;
  while (i < normalized.length) {
    const ch = normalized[i];
    if ('+-*/'.includes(ch)) {
      if ((ch === '-' || ch === '+') && (tokens.length === 0 || typeof tokens[tokens.length - 1] === 'string')) {
        let numStr = ch;
        let dots = 0;
        i++;
        while (i < normalized.length && /[\d.]/.test(normalized[i])) {
          if (normalized[i] === '.') dots++;
          if (dots > 1) return { minor: null, error: 'invalid' };
          numStr += normalized[i++];
        }
        const rat = decimalStringToRational(numStr);
        if (!rat) return { minor: null, error: 'invalid' };
        tokens.push(rat);
        continue;
      }
      tokens.push(ch);
      i++;
    } else {
      let numStr = '';
      let dots = 0;
      while (i < normalized.length && /[\d.]/.test(normalized[i])) {
        if (normalized[i] === '.') dots++;
        if (dots > 1) return { minor: null, error: 'invalid' };
        numStr += normalized[i++];
      }
      const rat = decimalStringToRational(numStr);
      if (!rat) return { minor: null, error: 'invalid' };
      tokens.push(rat);
    }
  }

  while (tokens.length > 0 && typeof tokens[tokens.length - 1] === 'string') {
    tokens.pop();
  }
  if (tokens.length === 0) return { minor: null, error: 'invalid' };

  for (let idx = 0; idx < tokens.length; idx++) {
    if (idx % 2 === 0 && typeof tokens[idx] !== 'object') return { minor: null, error: 'invalid' };
    if (idx % 2 === 1 && typeof tokens[idx] !== 'string') return { minor: null, error: 'invalid' };
  }

  const reduce = (num, den) => {
    if (den < 0n) {
      num = -num;
      den = -den;
    }
    const g = bigGcd(num, den);
    return { num: num / g, den: den / g };
  };

  // Pass 1: * and /
  const pass1 = [tokens[0]];
  for (let idx = 1; idx < tokens.length; idx += 2) {
    const op = tokens[idx];
    const rhs = tokens[idx + 1];
    if (op === '*') {
      const lhs = pass1.pop();
      pass1.push(reduce(lhs.num * rhs.num, lhs.den * rhs.den));
    } else if (op === '/') {
      if (rhs.num === 0n) return { minor: null, error: 'divide_by_zero' };
      const lhs = pass1.pop();
      pass1.push(reduce(lhs.num * rhs.den, lhs.den * rhs.num));
    } else {
      pass1.push(op, rhs);
    }
  }

  // Pass 2: + and -
  let total = pass1[0];
  for (let idx = 1; idx < pass1.length; idx += 2) {
    const op = pass1[idx];
    const rhs = pass1[idx + 1];
    const num = op === '+'
      ? total.num * rhs.den + rhs.num * total.den
      : total.num * rhs.den - rhs.num * total.den;
    total = reduce(num, total.den * rhs.den);
  }

  if (total.num < 0n) return { minor: null, error: 'negative' };

  const { decimals } = getCurrency(currencyCode);
  const minorBig = rationalToMinorBigInt(total.num, total.den, decimals);
  if (minorBig > MAX_SAFE_MINOR_BIG) return { minor: null, error: 'overflow' };

  const minor = Number(minorBig);
  if (!Number.isSafeInteger(minor)) return { minor: null, error: 'overflow' };
  return { minor: minor === 0 ? 0 : minor, error: null };
}

export function evaluateExpressionToMinor(expr, currencyCode = DEFAULT_CURRENCY) {
  return evaluateExpressionDetailed(expr, currencyCode).minor;
}

/**
 * Format integer minor units into a plain editable decimal string (no currency symbol or commas).
 */
export function minorToInputString(minorInt, currencyCode = DEFAULT_CURRENCY) {
  if (!Number.isSafeInteger(minorInt)) return '0';
  const { decimals } = getCurrency(currencyCode);
  const neg = minorInt < 0 ? '-' : '';
  const abs = Math.abs(minorInt);
  if (decimals === 0) return `${neg}${abs}`;
  const factor = 10 ** decimals;
  const whole = Math.floor(abs / factor);
  const frac = String(abs % factor).padStart(decimals, '0');
  const trimmedFrac = frac.replace(/0+$/, '');
  return trimmedFrac ? `${neg}${whole}.${trimmedFrac}` : `${neg}${whole}`;
}

function stripTrailingDecimalZeros(str) {
  return str.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

/**
 * Format integer minor units into a display string like "EGP 1,250.50" or "+EGP 500".
 */
export function formatMinor(
  minorInt,
  currencyCode = DEFAULT_CURRENCY,
  { showSign = false, compact = false, hideDecimalsWhenWhole = false, showCode = true } = {}
) {
  const safeVal = Number.isSafeInteger(minorInt) ? minorInt : Math.round(Number(minorInt) || 0);
  const curr = getCurrency(currencyCode);
  const isNeg = safeVal < 0;
  const abs = Math.abs(safeVal);
  const factor = 10 ** curr.decimals;

  let signPrefix = '';
  if (isNeg) signPrefix = '−';
  else if (showSign && safeVal > 0) signPrefix = '+';

  let numberStr;
  if (compact && abs >= 1000 * factor) {
    const major = abs / factor;
    if (major >= 999_500_000) {
      numberStr = `${stripTrailingDecimalZeros((major / 1_000_000_000).toFixed(major >= 10_000_000_000 ? 1 : 2))}B`;
    } else if (major >= 999_500) {
      numberStr = `${stripTrailingDecimalZeros((major / 1_000_000).toFixed(major >= 10_000_000 ? 1 : 2))}M`;
    } else {
      numberStr = `${stripTrailingDecimalZeros((major / 1_000).toFixed(major >= 100_000 ? 0 : 1))}K`;
    }
  } else if (curr.decimals === 0) {
    numberStr = abs.toLocaleString('en-US');
  } else {
    const whole = Math.floor(abs / factor);
    const frac = abs % factor;
    const wholeStr = whole.toLocaleString('en-US');
    if (hideDecimalsWhenWhole && frac === 0) {
      numberStr = wholeStr;
    } else {
      numberStr = `${wholeStr}.${String(frac).padStart(curr.decimals, '0')}`;
    }
  }

  if (!showCode) return `${signPrefix}${numberStr}`;

  const sym = curr.symbol;
  const tightSymbols = new Set(['$', '€', '£', '¥', '₺', 'CA$']);
  if (tightSymbols.has(sym)) {
    return `${signPrefix}${sym}${numberStr}`;
  }
  return `${signPrefix}${sym} ${numberStr}`;
}

/**
 * Convert an integer minor amount from one currency to another using exact BigInt rational math.
 * rates[code] = how many EGP equal 1 major unit of `code`.
 * Rounds half-away-from-zero with zero float64 precision loss.
 */
export function convertMinor(minorInt, fromCode, toCode, rates) {
  if (!Number.isSafeInteger(minorInt)) {
    throw new TypeError(`convertMinor expects a safe integer, got ${minorInt}`);
  }
  if (fromCode === toCode || minorInt === 0) return minorInt;

  const fromCurr = getCurrency(fromCode);
  const toCurr = getCurrency(toCode);
  const fromRat = rateToRational(rates?.[fromCode] ?? fromCurr.defaultRateToEGP) || rateToRational(fromCurr.defaultRateToEGP);
  const toRat = rateToRational(rates?.[toCode] ?? toCurr.defaultRateToEGP) || rateToRational(toCurr.defaultRateToEGP);

  if (!fromRat || !toRat) return minorInt;

  const fromFactor = 10n ** BigInt(fromCurr.decimals);
  // exact major target = (minorInt / fromFactor) * (fromRat.num / fromRat.den) / (toRat.num / toRat.den)
  const num = BigInt(minorInt) * fromRat.num * toRat.den;
  const den = fromFactor * fromRat.den * toRat.num;
  const roundedBig = rationalToMinorBigInt(num, den, toCurr.decimals);

  if (bigAbs(roundedBig) > MAX_SAFE_MINOR_BIG) {
    throw new RangeError('Converted monetary amount exceeds safe integer limits.');
  }
  const rounded = Number(roundedBig);
  return rounded === 0 ? 0 : rounded;
}

/**
 * Sum an array of integer minor values safely.
 */
export function sumMinor(values) {
  let total = 0;
  for (const v of values) {
    if (!Number.isSafeInteger(v)) {
      throw new TypeError(`Expected safe integer in sumMinor, received ${v}`);
    }
    total += v;
  }
  return total;
}

/**
 * Calculate integer percentage (0..Infinity) of part / total.
 * Never rounds up to 100% while part < total (clamps to 99%), preventing false "100% / Over" badges.
 */
export function calcPercent(partMinor, totalMinor) {
  if (!totalMinor || totalMinor <= 0 || partMinor <= 0) return 0;
  const pct = Math.round((partMinor / totalMinor) * 100);
  if (partMinor < totalMinor && pct >= 100) return 99;
  return pct;
}
