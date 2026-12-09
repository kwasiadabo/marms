/**
 * Search and filter inputs for list pages.
 *
 * @author Kwasi Adabo Boakye
 */

import { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { useDebounce } from '../../hooks/useDebounce.js';
import { cn } from '../ui/index.js';

/**
 * Search box that reports changes after the user pauses typing, and can be cleared.
 *
 * @param {object} props
 * @param {string} [props.value] Current search text.
 * @param {(value: string) => void} props.onChange Called with the new text.
 * @returns {JSX.Element|null}
 */
export function SearchInput({ value = '', onChange, placeholder = 'Search…', className, label = 'Search' }) {
  const [v, setV] = useState(value);
  const d = useDebounce(v, 350);
  useEffect(() => {
    setV(value);
  }, [value]);
  useEffect(() => {
    if (d !== value) onChange(d);
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={cn('relative w-full sm:max-w-xs', className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft"
        aria-hidden
      />
      <input
        type="search"
        aria-label={label}
        value={v}
        onChange={(e) => setV(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-md border border-line bg-white pl-9 pr-8 text-sm placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-[3px] focus:ring-brand-600/25"
      />
      {v && (
        <button
          type="button"
          onClick={() => setV('')}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-ink-soft hover:bg-canvas"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/**
 * Labelled drop-down filter with an "All" option.
 *
 * @param {object} props
 * @param {string} props.label Label.
 * @param {Array<{ value: string, label: string }>} props.options Choices.
 * @param {(value: string) => void} props.onChange Called with the selected value.
 * @returns {JSX.Element|null}
 */
export function FilterSelect({ label, value, onChange, options, className }) {
  return (
    <select
      aria-label={label}
      value={value || ''}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        // On a phone filters share the row (two to a line) and never grow past it; a select is otherwise as wide as
        // its longest option.
        'h-9 min-w-0 max-w-full flex-1 basis-36 rounded-md border border-line bg-white px-2.5 text-[13px] font-medium text-ink shadow-[0_1px_2px_rgb(16_24_40/0.04)] hover:border-slate-300 sm:flex-none sm:basis-auto',
        className,
      )}
    >
      <option value="">{label}: all</option>
      {options.map((o) => (
        <option key={o.value ?? o} value={o.value ?? o}>
          {o.label ?? o}
        </option>
      ))}
    </select>
  );
}
