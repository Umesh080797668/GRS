'use client';

import { useLanguage } from '../context/LanguageContext';
import { TRANSLATIONS, type Language } from '../lib/translations';

const LANGUAGES: Language[] = ['en', 'si', 'ta'];

/**
 * A label that is exactly as wide in English, Sinhala and Tamil: all three are laid out
 * in one grid cell, so the widest sets the width, and only the chosen one is shown.
 */
export function T({ k }: { k: string }) {
  const { lang } = useLanguage();
  return (
    <span className="t-same">
      {LANGUAGES.map((l) => (
        <span key={l} lang={l} className={l === lang ? undefined : 't-hidden'} aria-hidden={l === lang ? undefined : true}>
          {TRANSLATIONS[l][k] || TRANSLATIONS.en[k] || k}
        </span>
      ))}
    </span>
  );
}
