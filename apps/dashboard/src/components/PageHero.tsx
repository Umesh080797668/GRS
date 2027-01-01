'use client';

import type { ReactNode } from 'react';
import { ChevronRight, House } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

/** Breadcrumb, large icon title and wave backdrop shared by the report and analytics pages. */
export default function PageHero({ icon, title, current, description, children, group = 'nav.group.overview' }: {
  icon: ReactNode;
  title: string;
  /** Last breadcrumb entry. */
  current: string;
  description: ReactNode;
  /** Controls shown on the right. */
  children?: ReactNode;
  /** Menu group the page sits in (translation key). */
  group?: string;
}) {
  const { t } = useLanguage();
  return (
    <header className="page-hero no-print">
      <nav className="rp-crumbs" aria-label="Breadcrumb">
        <House size={16} aria-hidden="true" />
        <span>{t(group)}</span>
        <ChevronRight size={14} aria-hidden="true" />
        <strong aria-current="page">{current}</strong>
      </nav>
      <div className="page-hero-row">
        <span className="page-hero-icon" aria-hidden="true">{icon}</span>
        <div className="page-hero-text">
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {children && <div className="page-hero-actions">{children}</div>}
      </div>
    </header>
  );
}
