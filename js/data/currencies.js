// Currency registry: EGP default + widely used currencies.
// All amounts in Mizan are stored as safe integers in minor units (10 ** decimals).

export const DEFAULT_CURRENCY = 'EGP';

export const CURRENCIES = {
  EGP: { code: 'EGP', name: 'Egyptian Pound', symbol: 'EGP', shortSymbol: 'E£', decimals: 2, defaultRateToEGP: 1 },
  USD: { code: 'USD', name: 'US Dollar', symbol: '$', shortSymbol: '$', decimals: 2, defaultRateToEGP: 50 },
  EUR: { code: 'EUR', name: 'Euro', symbol: '€', shortSymbol: '€', decimals: 2, defaultRateToEGP: 54 },
  GBP: { code: 'GBP', name: 'British Pound', symbol: '£', shortSymbol: '£', decimals: 2, defaultRateToEGP: 63 },
  SAR: { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', shortSymbol: 'SR', decimals: 2, defaultRateToEGP: 13.33 },
  AED: { code: 'AED', name: 'UAE Dirham', symbol: 'AED', shortSymbol: 'AED', decimals: 2, defaultRateToEGP: 13.61 },
  KWD: { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KWD', shortSymbol: 'KD', decimals: 3, defaultRateToEGP: 162 },
  CAD: { code: 'CAD', name: 'Canadian Dollar', symbol: 'CA$', shortSymbol: 'C$', decimals: 2, defaultRateToEGP: 36 },
  TRY: { code: 'TRY', name: 'Turkish Lira', symbol: '₺', shortSymbol: '₺', decimals: 2, defaultRateToEGP: 1.45 },
  JPY: { code: 'JPY', name: 'Japanese Yen', symbol: '¥', shortSymbol: '¥', decimals: 0, defaultRateToEGP: 0.33 },
};

export const CURRENCY_LIST = Object.values(CURRENCIES);

export function getCurrency(code) {
  return CURRENCIES[code] || CURRENCIES[DEFAULT_CURRENCY];
}

export function getDefaultExchangeRates() {
  const rates = {};
  for (const c of CURRENCY_LIST) {
    rates[c.code] = c.defaultRateToEGP;
  }
  return rates;
}
