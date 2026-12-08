import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { getCurrencyMetadata, SUPPORTED_CURRENCIES } from '../../lib/formatters';
import { cn } from '../../lib/utils';

interface CurrencySelectProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  helper?: string;
  disabled?: boolean;
  className?: string;
  compact?: boolean;
  /** Live FX codes for asset-level entries. Omit to use reporting currencies. */
  options?: string[];
  /** Use a centered overlay so table overflow never clips the search menu. */
  tableMode?: boolean;
}

function CurrencyFlag({ currency }: { currency: ReturnType<typeof getCurrencyMetadata> }) {
  if (!currency.region) return <span className="currency-select__flag" aria-hidden="true">{currency.flag}</span>;
  return <span className="currency-select__flag"><img src={`https://flagcdn.com/w40/${currency.region.toLowerCase()}.png`} srcSet={`https://flagcdn.com/w80/${currency.region.toLowerCase()}.png 2x`} width="20" height="15" alt={`${currency.country} flag`} /></span>;
}

/** Searchable selector for the plan-wide reporting currency. */
export function CurrencySelect({ value, onChange, label = 'Reporting currency', helper, disabled, className, compact = false, options, tableMode = false }: CurrencySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const currencyOptions = useMemo(() => options?.map(getCurrencyMetadata) ?? SUPPORTED_CURRENCIES.map((currency) => getCurrencyMetadata(currency.code)), [options]);
  const selected = currencyOptions.find((currency) => currency.code === value) ?? getCurrencyMetadata(value);
  const results = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return currencyOptions;
    return currencyOptions.filter((currency) => [currency.label, currency.code, currency.symbol, currency.country].join(' ').toLocaleLowerCase().includes(needle));
  }, [currencyOptions, query]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const closeWhenOutside = (event: MouseEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', closeWhenOutside);
    window.addEventListener('keydown', closeOnEscape);
    return () => { window.removeEventListener('mousedown', closeWhenOutside); window.removeEventListener('keydown', closeOnEscape); };
  }, [open]);

  const choose = (code: string) => { onChange(code); setOpen(false); setQuery(''); };

  return <div ref={rootRef} className={cn('currency-select', compact && 'currency-select--compact', tableMode && 'currency-select--table', className)}>
    {label && <span className="currency-select__label" id={`${id}-label`}>{label}</span>}
    <button type="button" className="currency-select__trigger" aria-labelledby={label ? `${id}-label` : undefined} aria-label={label ? undefined : `Currency: ${selected.label} (${selected.code})`} aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => setOpen((current) => !current)}>
      <CurrencyFlag currency={selected} />
      <span className="currency-select__selected"><b>{tableMode ? selected.code : <>{selected.label} <em>({selected.code})</em></>}</b><small>{selected.country}</small></span>
      <span className="currency-select__symbol">{selected.symbol}</span>
      <ChevronDown size={15} aria-hidden="true" className={cn('currency-select__chevron', open && 'is-open')} />
    </button>
    {helper && <small className="currency-select__helper">{helper}</small>}
    {open && <div className="currency-select__menu" role="dialog" aria-label="Choose currency">
      <label className="currency-select__search"><Search size={15} aria-hidden="true" /><input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search currency or country" aria-label="Search currency or country" /></label>
      <div className="currency-select__options" role="listbox" aria-label="Supported currencies">
        {results.map((currency) => <button key={currency.code} type="button" role="option" aria-selected={currency.code === selected.code} className={cn('currency-select__option', currency.code === selected.code && 'is-selected')} onClick={() => choose(currency.code)}>
          <CurrencyFlag currency={currency} />
          <span><b>{currency.label} <em>({currency.code})</em></b><small>{currency.country}</small></span>
          <strong>{currency.symbol}</strong>
          {currency.code === selected.code && <Check size={15} aria-hidden="true" />}
        </button>)}
        {!results.length && <p className="currency-select__empty">No supported currency matches “{query}”.</p>}
      </div>
    </div>}
  </div>;
}
