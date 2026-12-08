/**
 * Multi-currency aware formatting utilities.
 *
 * `formatCurrency` now accepts an optional currency code (ISO 4217).
 * The Indian numbering system (Lakhs/Crores) is used for INR;
 * Western grouping is used for everything else.
 */

export type SupportedCurrency = 'INR' | 'USD' | 'EUR' | 'GBP' | 'SGD' | 'AED' | 'JPY' | 'AUD' | 'CAD' | 'CHF';

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹', USD: '$', EUR: '€', GBP: '£', SGD: 'S$', AED: 'د.إ',
  JPY: '¥', AUD: 'A$', CAD: 'C$', CHF: 'CHF ',
};

const CURRENCY_LOCALES: Record<string, string> = {
  INR: 'en-IN', USD: 'en-US', EUR: 'de-DE', GBP: 'en-GB',
  SGD: 'en-SG', AED: 'ar-AE', JPY: 'ja-JP', AUD: 'en-AU',
  CAD: 'en-CA', CHF: 'de-CH',
};

export const getCurrencySymbol = (code: string): string => {
  if (CURRENCY_SYMBOLS[code]) return CURRENCY_SYMBOLS[code];
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((part) => part.type === 'currency')?.value ?? `${code} `;
  } catch { return `${code} `; }
};

export interface CurrencyMetadata {
  code: string;
  label: string;
  symbol: string;
  flag: string;
  region: string | null;
  country: string;
  kind: 'fiat' | 'shared' | 'instrument';
}

const COUNTRY_CODE_OVERRIDES: Record<string, string> = {
  EUR: 'EU', GBP: 'GB', CHF: 'CH', XAF: 'CM', XOF: 'SN', XCD: 'AG', XPF: 'PF', XCG: 'CW', XDR: 'UN',
};
const SHARED_CURRENCIES = new Set(['XAF', 'XOF', 'XCD', 'XPF', 'XCG', 'XDR']);
const NON_COUNTRY_CODES = new Set(['ADA', 'APT', 'ARB', 'AXS', 'BCH', 'BTC', 'CHZ', 'CRV', 'DOT', 'ENA', 'ETC', 'ETH', 'FIL', 'ICP', 'LTC', 'POL', 'SNX', 'SOL', 'SUI', 'UNI', 'XAG', 'XAU', 'XLM', 'XPD', 'XPT', 'XRP', 'XTZ', 'ZEC']);

const displayName = (type: 'currency' | 'region', code: string): string | null => {
  try { return new Intl.DisplayNames(['en'], { type }).of(code) ?? null; } catch { return null; }
};

const flagFromRegion = (region: string): string => {
  if (!/^[A-Z]{2}$/.test(region)) return '🌐';
  return String.fromCodePoint(...[...region].map((letter) => 0x1F1A5 + letter.charCodeAt(0)));
};

/** Resolves a live FX code to a country flag and readable label. ISO national
 * currency codes normally start with their ISO 3166 country code (INR → IN).
 * Multi-country currencies and crypto/metals are deliberately labelled rather
 * than being given a misleading national flag. */
export const getCurrencyMetadata = (rawCode: string): CurrencyMetadata => {
  const code = rawCode.toUpperCase();
  const kind = NON_COUNTRY_CODES.has(code) ? 'instrument' : SHARED_CURRENCIES.has(code) ? 'shared' : 'fiat';
  if (kind === 'instrument') return { code, label: displayName('currency', code) ?? code, symbol: getCurrencySymbol(code).trim(), flag: '◈', region: null, country: 'Digital asset / metal', kind };
  if (kind === 'shared') return { code, label: displayName('currency', code) ?? code, symbol: getCurrencySymbol(code).trim(), flag: '🌍', region: null, country: 'Multi-country currency', kind };
  const region = COUNTRY_CODE_OVERRIDES[code] ?? code.slice(0, 2);
  return {
    code,
    label: displayName('currency', code) ?? code,
    symbol: getCurrencySymbol(code).trim(),
    flag: flagFromRegion(region),
    region,
    country: displayName('region', region) ?? 'Country / region',
    kind,
  };
};

export const formatCurrency = (
  val: any,
  fractionDigitsOrIndex: any = 0,
  currencyStr?: any,
): string => {
  const fractionDigits = typeof fractionDigitsOrIndex === 'number' ? fractionDigitsOrIndex : 0;
  const currency = typeof currencyStr === 'string' ? currencyStr : (typeof fractionDigitsOrIndex === 'string' ? fractionDigitsOrIndex : 'INR');
  const numericVal = typeof val === 'number' ? val : Number(val);

  if (numericVal === undefined || numericVal === null || Number.isNaN(numericVal))
    return `${getCurrencySymbol(currency)}0`;

  const locale = CURRENCY_LOCALES[currency] ?? 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: fractionDigits,
      minimumFractionDigits: fractionDigits,
    }).format(numericVal);
  } catch {
    // Fallback for unknown currency codes
    return `${getCurrencySymbol(currency)}${numericVal.toFixed(fractionDigits)}`;
  }
};

export const formatCurrencyCompact = (
  val: any,
  currencyOrIndex?: any,
): string => {
  const currency = typeof currencyOrIndex === 'string' ? currencyOrIndex : 'INR';
  const numericVal = typeof val === 'number' ? val : Number(val);

  if (numericVal === undefined || numericVal === null || Number.isNaN(numericVal))
    return `${getCurrencySymbol(currency)}0`;

  const sym = getCurrencySymbol(currency);
  const sign = numericVal < 0 ? '-' : '';
  const abs = Math.abs(numericVal);

  // Indian system for INR, Western for everything else
  if (currency === 'INR') {
    if (abs >= 1_00_00_000) return `${sign}${sym}${(abs / 1_00_00_000).toFixed(2)}Cr`;
    if (abs >= 1_00_000) return `${sign}${sym}${(abs / 1_00_000).toFixed(2)}L`;
    if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(2)}K`;
  } else {
    if (abs >= 1_000_000_000) return `${sign}${sym}${(abs / 1_000_000_000).toFixed(2)}B`;
    if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(2)}M`;
    if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(2)}K`;
  }
  return formatCurrency(numericVal, 0, currency);
};

// Alias matching the audit-plan naming; same Lakhs/Crores-by-magnitude logic.
export const formatCompactCurrency = formatCurrencyCompact;

type FxRateMap = Record<string, { spotRate?: number }>;

/** Converts a native amount to the INR planning base using the active reference-rate set. */
export const toInr = (amount: number, currency: string | undefined, fx: FxRateMap): number =>
  amount * (fx[currency || 'INR']?.spotRate ?? (currency === 'INR' || !currency ? 1 : 0));

/** Converts an INR planning result into the selected reporting currency. */
export const fromInr = (amount: number, currency: string | undefined, fx: FxRateMap): number => {
  const code = currency || 'INR';
  const rate = fx[code]?.spotRate ?? (code === 'INR' ? 1 : 0);
  return rate > 0 ? amount / rate : 0;
};

/** Formats an INR-normalized plan output in its selected reporting currency. */
export const formatReportingCurrency = (
  amountInInr: number,
  reportingCurrency: string | undefined,
  fx: FxRateMap,
  compact = false,
): string => {
  const currency = reportingCurrency || 'INR';
  const amount = fromInr(amountInInr, currency, fx);
  return compact ? formatCurrencyCompact(amount, currency) : formatCurrency(amount, currency);
};

export const formatPercent = (val: number, fractionDigits = 1): string => {
  if (val === undefined || val === null || Number.isNaN(val)) return '0%';
  return `${val.toFixed(fractionDigits)}%`;
};

export const formatNumber = (val: number, fractionDigits = 0): string => {
  if (val === undefined || val === null || Number.isNaN(val)) return '0';
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: fractionDigits,
    minimumFractionDigits: fractionDigits,
  }).format(val);
};

export const formatDate = (val: Date | string | number, withTime = false): string => {
  const date = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
};

export const parseCurrencyInput = (val: string): number => {
  const cleaned = val.replace(/[^0-9.]/g, '');
  const parsed = parseFloat(cleaned);
  return Number.isNaN(parsed) ? 0 : parsed;
};

/** Available currencies for dropdown selectors */
export const SUPPORTED_CURRENCIES: { code: SupportedCurrency; label: string; symbol: string; flag: string; country: string }[] = [
  { code: 'INR', label: 'Indian Rupee', symbol: '₹', flag: '🇮🇳', country: 'India' },
  { code: 'USD', label: 'US Dollar', symbol: '$', flag: '🇺🇸', country: 'United States' },
  { code: 'EUR', label: 'Euro', symbol: '€', flag: '🇪🇺', country: 'Eurozone' },
  { code: 'GBP', label: 'British Pound', symbol: '£', flag: '🇬🇧', country: 'United Kingdom' },
  { code: 'SGD', label: 'Singapore Dollar', symbol: 'S$', flag: '🇸🇬', country: 'Singapore' },
  { code: 'AED', label: 'UAE Dirham', symbol: 'د.إ', flag: '🇦🇪', country: 'United Arab Emirates' },
  { code: 'JPY', label: 'Japanese Yen', symbol: '¥', flag: '🇯🇵', country: 'Japan' },
  { code: 'AUD', label: 'Australian Dollar', symbol: 'A$', flag: '🇦🇺', country: 'Australia' },
  { code: 'CAD', label: 'Canadian Dollar', symbol: 'C$', flag: '🇨🇦', country: 'Canada' },
  { code: 'CHF', label: 'Swiss Franc', symbol: 'CHF', flag: '🇨🇭', country: 'Switzerland' },
];
