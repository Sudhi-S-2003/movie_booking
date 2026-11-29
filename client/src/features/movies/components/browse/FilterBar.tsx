import type { ReactNode } from 'react';
import { Dropdown, SearchInput } from '../../../../components/ui/index.js';

interface SelectOption { value: string; label: string }

interface FilterSelect {
  value: string;
  onChange: (val: string) => void;
  options: SelectOption[];
  /** Accessible name; defaults to the selected option's label. */
  label?: string;
  /** @deprecated ignored — colours come from the theme. */
  accentClass?: string;
}

interface FilterBarProps {
  /** Search */
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  /** Optional dropdown filters */
  selects?: FilterSelect[];
  /** Right-side slot: count badge, city badge, etc. */
  right?: ReactNode;
}

export const FilterBar = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search…',
  selects = [],
  right,
}: FilterBarProps) => (
  <div className="flex flex-col items-start justify-between gap-4 rounded-card border border-line bg-surface p-4 md:flex-row md:items-center">
    <div className="flex flex-1 flex-wrap items-center gap-3">
      <SearchInput
        className="sm:w-60"
        placeholder={searchPlaceholder}
        value={searchValue}
        onChange={onSearchChange}
      />
      {selects.map((s, i) => (
        <Dropdown<string>
          key={i}
          className="w-full sm:w-44"
          label={s.label ?? s.options.find((o) => o.value === s.value)?.label ?? 'Filter'}
          value={s.value}
          options={s.options}
          onChange={s.onChange}
        />
      ))}
    </div>
    {right && <div className="flex flex-shrink-0 items-center gap-3">{right}</div>}
  </div>
);
