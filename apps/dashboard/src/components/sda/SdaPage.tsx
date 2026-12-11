'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Shell } from '../Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import type { SdaContext, SdaProgramme, SdaProgrammeGroup } from '../../lib/sda';

export interface SdaPageData {
  context: SdaContext;
  programmes: SdaProgramme[];
  groups: SdaProgrammeGroup[];
  /** Reloads header context (e.g. after schools were added in Sampath Pethikada). */
  reloadContext: () => Promise<void>;
}

interface SdaPageProps {
  activePath: string;
  title: string;
  subtitle?: string;
  children: (data: SdaPageData) => React.ReactNode;
}

/**
 * Common frame for the SDA modules: Level 3 guard, header band (officer, DS division,
 * district — taken from the signed-in account, never typed), and shared lookups.
 */
export default function SdaPage({ activePath, title, subtitle, children }: SdaPageProps) {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const { t, lang } = useLanguage();
  const [data, setData] = useState<Omit<SdaPageData, 'reloadContext'> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isSda = user?.role === 'sda' || user?.role === 'dc';
  const [dsList, setDsList] = useState<{ id: string; nameEn: string }[]>([]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) return;
    if (!isSda) {
      router.replace('/progress');
      return;
    }
    let cancelled = false;
    const pickDs = async () => {
      if (user.role !== 'dc') return window.sessionStorage.removeItem('sdaDsId');
      const list = await api.getSdaDsDivisions();
      setDsList(list);
      const saved = window.sessionStorage.getItem('sdaDsId');
      if (list.length && !list.some((d) => d.id === saved)) window.sessionStorage.setItem('sdaDsId', list[0].id);
    };
    pickDs()
      .then(() => Promise.all([api.getSdaContext(), api.getSdaProgrammes()]))
      .then(([context, cat]) => {
        if (!cancelled) setData({ context, programmes: cat.programmes, groups: cat.groups });
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Failed to load');
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, isSda, router]);

  const reloadContext = async () => {
    const context = await api.getSdaContext();
    setData((prev) => (prev ? { ...prev, context } : prev));
  };

  const dsName = (c: SdaContext) => (lang === 'si' ? c.ds.nameSi : lang === 'ta' ? c.ds.nameTa : c.ds.nameEn) || c.ds.nameEn;
  const districtName = (c: SdaContext) =>
    (lang === 'si' ? c.district.nameSi : lang === 'ta' ? c.district.nameTa : c.district.nameEn) || c.district.nameEn;

  return (
    <Shell activePath={activePath}>
      <div className="page-container">
        <div style={{ marginBottom: '1.25rem' }}>
          <h1 style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--slate-900)', margin: 0 }}>{title}</h1>
          {subtitle && (
            <p className="text-muted" style={{ margin: '4px 0 0', fontSize: '0.875rem' }}>
              {subtitle}
            </p>
          )}
        </div>

        {dsList.length > 0 && (
          <select
            aria-label="DS division"
            style={{ marginBottom: 12 }}
            value={window.sessionStorage.getItem('sdaDsId') ?? ''}
            onChange={(e) => {
              window.sessionStorage.setItem('sdaDsId', e.target.value);
              window.location.reload();
            }}
          >
            {dsList.map((d) => (<option key={d.id} value={d.id}>{d.nameEn}</option>))}
          </select>
        )}

        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              padding: '10px 14px',
              marginBottom: 16,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: 'var(--radius-sm)',
              color: '#b91c1c',
              fontSize: 13,
            }}
          >
            <AlertCircle size={16} /> {error}
          </div>
        )}

        {!data && !error && (
          <div className="text-muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Loader2 size={16} className="animate-spin" /> {t('sda.loading')}
          </div>
        )}

        {data && (
          <>
            <div
              className="panel"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '1.5rem',
                padding: '0.75rem 1rem',
                marginBottom: '1rem',
                fontSize: 13,
              }}
            >
              <HeaderField label={t('sda.officer')} value={data.context.officer?.fullName || user?.fullName || '—'} />
              <HeaderField label={t('sda.ds_division')} value={dsName(data.context)} />
              <HeaderField label={t('sda.district')} value={districtName(data.context)} />
            </div>
            {children({ ...data, reloadContext })}
          </>
        )}
      </div>
    </Shell>
  );
}

function HeaderField({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span className="text-muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
        {label}
      </span>
      <span style={{ fontWeight: 600, color: 'var(--slate-900)' }}>{value}</span>
    </div>
  );
}
