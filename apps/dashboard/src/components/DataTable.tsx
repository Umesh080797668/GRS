'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Search } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export interface Column<T> {
  key: string;
  label: string;
  /** Value used to sort and search. */
  value: (row: T) => string | number;
  render?: (row: T) => ReactNode;
  numeric?: boolean;
}

/** Searchable, sortable table that renders one page of rows at a time. */
export default function DataTable<T>({ rows, columns, rowKey, empty, title, initialSort, pageSize = 25, layout = 'table', searchLabel, icon, countLabel, children }: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  empty: ReactNode;
  title: string;
  initialSort?: { key: string; desc: boolean };
  pageSize?: number;
  /** 'grid' shows each row as a card. */
  layout?: 'table' | 'grid';
  searchLabel?: string;
  /** Shown before the title. */
  icon?: ReactNode;
  /** Text of the row count badge; the bare number by default. */
  countLabel?: (count: number) => string;
  /** Extra filters shown beside the search box. */
  children?: ReactNode;
}) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(0);

  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    const found = needle
      ? rows.filter((r) => columns.some((c) => String(c.value(r)).toLocaleLowerCase().includes(needle)))
      : rows.slice();
    const column = columns.find((c) => c.key === sort?.key);
    if (column) {
      found.sort((a, b) => {
        const [x, y] = [column.value(a), column.value(b)];
        const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return sort?.desc ? -order : order;
      });
    }
    return found;
  }, [rows, columns, query, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages - 1);

  return (
    <section className="dash-card">
      <div className="dash-card-head">
        <h2>{icon}{title} <span className="dash-count">{countLabel ? countLabel(shown.length) : shown.length}</span></h2>
        <div className="dash-tools">
          {children}
          <label className="dash-search">
            <Search size={14} aria-hidden="true" />
            <input type="search" value={query} placeholder={searchLabel ?? t('dash.search')} aria-label={searchLabel ?? t('dash.search')}
              onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
          </label>
        </div>
      </div>
      {layout === 'grid' ? (
        <ul className="dash-grid">
          {shown.length === 0 && <li className="dash-empty">{empty}</li>}
          {shown.slice(current * pageSize, (current + 1) * pageSize).map((row) => (
            <li key={rowKey(row)}>
              <dl>
                {columns.map((c) => (
                  <div key={c.key}><dt>{c.label}</dt><dd>{c.render ? c.render(row) : c.value(row)}</dd></div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      ) : <div className="dash-scroll">
        <table className="dash-table">
          <thead>
            <tr>
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} className={c.numeric ? 'numeric' : undefined} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}>
                    <button type="button" onClick={() => setSort({ key: c.key, desc: active ? !sort.desc : !!c.numeric })}>
                      {c.label}
                      {active && (sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={columns.length} className="dash-empty">{empty}</td></tr>
            )}
            {shown.slice(current * pageSize, (current + 1) * pageSize).map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((c) => (
                  <td key={c.key} className={c.numeric ? 'numeric' : undefined}>{c.render ? c.render(row) : c.value(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>}
      {pages > 1 && (
        <div className="dash-pager">
          <span>{current * pageSize + 1}–{Math.min((current + 1) * pageSize, shown.length)} / {shown.length}</span>
          <button type="button" className="btn-secondary" disabled={current === 0} onClick={() => setPage(current - 1)}>{t('dash.prev')}</button>
          <button type="button" className="btn-secondary" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>{t('dash.next')}</button>
        </div>
      )}
    </section>
  );
}
