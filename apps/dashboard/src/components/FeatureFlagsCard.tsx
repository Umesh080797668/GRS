'use client';

import React, { useEffect, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../lib/api';

interface Row { id: string; label: string; flag: 'export' | 'import' | 'form'; enabled: boolean }

export default function FeatureFlagsCard() {
  const { t } = useLanguage();
  const [rows, setRows] = useState<Row[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [cfg, forms] = await Promise.all([api.getConfig(), api.getForms()]);
      setRows([
        { id: 'export', flag: 'export', label: t('flags.export'), enabled: cfg.features.export },
        { id: 'import', flag: 'import', label: t('flags.import'), enabled: cfg.features.import },
        ...forms
          .filter((f) => f.status === 'pilot' || f.status === 'national')
          .map((f): Row => ({ id: f.id, flag: 'form', label: `${f.title} (v${f.version})`, enabled: !cfg.pausedForms.includes(f.id) })),
      ]);
    } catch (err: any) {
      setError(err.message || t('flags.failed'));
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  const toggle = async (row: Row) => {
    setBusy(true);
    setError(null);
    try {
      await api.updateFeatureFlag({ flag: row.flag, formId: row.flag === 'form' ? row.id : undefined, enabled: !row.enabled, reason: reason.trim() });
      setReason('');
      await load();
    } catch (err: any) {
      setError(err.message || t('flags.failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="dash-card dash-stack">
      <h2>{t('flags.title')}</h2>
      <p className="dash-note">{t('flags.intro')}</p>
      {error && <p role="alert" className="dash-alert bad">{error}</p>}
      <label className="dash-field">{t('flags.reason')}
        <input type="text" className="input-field" maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {rows.map((row) => (
        <div key={row.id} className="dash-toolbar">
          <div className="dash-main">
            {row.label} <span className={`dash-pill ${row.enabled ? 'ok' : 'bad'}`}>{row.enabled ? t('flags.on') : t('flags.off')}</span>
          </div>
          <button type="button" className={row.enabled ? 'btn-danger' : 'btn-secondary'} disabled={busy || reason.trim().length < 5} onClick={() => void toggle(row)}>
            {row.enabled ? t('flags.turn_off') : t('flags.turn_on')}
          </button>
        </div>
      ))}
    </section>
  );
}
