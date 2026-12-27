'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import type { NavGroup } from '../lib/navigation';

interface Props {
  groups: NavGroup[];
  onSelect: (href: string) => void;
  onClose: () => void;
}

/** Ctrl/⌘+K page finder. Mounted only while open, so its state starts fresh each time. */
export default function CommandPalette({ groups, onSelect, onClose }: Props) {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const q = query.trim().toLowerCase();
  const results = groups.flatMap((group) =>
    group.items
      .filter((item) => !q || `${t(item.key)} ${t(group.key)} ${item.href}`.toLowerCase().includes(q))
      .map((item) => ({ ...item, group: t(group.key) })),
  );

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[index]) {
      e.preventDefault();
      onSelect(results[index].href);
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  };

  return (
    <div className="modal-backdrop cmdk-backdrop" onMouseDown={onClose}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label={t('shell.search')} onMouseDown={(e) => e.stopPropagation()}>
        <div className="cmdk-input">
          <Search size={16} />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="cmdk-list"
            aria-activedescendant={results[index] ? `cmdk-${index}` : undefined}
            aria-label={t('shell.search')}
            placeholder={t('shell.search_placeholder')}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={onKeyDown}
          />
          <kbd>Esc</kbd>
        </div>
        <ul id="cmdk-list" role="listbox" ref={listRef}>
          {results.map((item, i) => (
            <li
              key={item.key}
              id={`cmdk-${i}`}
              role="option"
              aria-selected={i === index}
              onMouseMove={() => setIndex(i)}
              onClick={() => onSelect(item.href)}
            >
              {item.icon}
              <span>{t(item.key)}</span>
              <small>{item.group}</small>
            </li>
          ))}
        </ul>
        {results.length === 0 && <p className="cmdk-empty">{t('shell.no_results')}</p>}
      </div>
    </div>
  );
}
