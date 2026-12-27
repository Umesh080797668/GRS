'use client';

import React from 'react';
import Link from 'next/link';
import { useLanguage } from '../context/LanguageContext';
import type { NavItem } from '../lib/navigation';

/** Links between Home and the sibling pages of the current section, inside the content area. */
export default function SectionTabs({ items, current }: { items: NavItem[]; current: string }) {
  const { t } = useLanguage();
  return (
    <nav className="section-tabs no-print" aria-label={t('home.section_pages')}>
      <Link href="/home" className="section-tab section-tab-home">{t('nav.home')}</Link>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          className="section-tab"
          aria-current={item.href === current ? 'page' : undefined}
        >
          {t(item.key)}
        </Link>
      ))}
    </nav>
  );
}
