'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp, BarChart3, CheckCircle, CheckCircle2, ChevronsLeft, ChevronRight, Home, Lightbulb, Minus, Plus, Users, UsersRound } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { api } from '../lib/api';
import { provinceOf } from '../lib/provinces';

const PAGE_SIZE = 5;
type Row = Record<string, any>;

const share = (part: number, whole: number) => (whole ? (part / whole) * 100 : 0).toFixed(1);

/** The four headline figures above the preview. */
export function ReportKpis({ summary, delta }: { summary: Row; delta: number | null }) {
  const { t } = useLanguage();
  const rate = Number(summary.completionRate) || 0;
  const assigned = Number(summary.housesAssigned) || 0;
  const cards = [
    ['blue', Home, assigned, t('reports.summary_houses_assigned'), UsersRound, t('progress.total_target')],
    ['green', CheckCircle, summary.housesDone ?? 0, t('reports.summary_houses_done'), BarChart3, `≈ ${share(summary.housesDone, assigned)}% ${t('progress.of_target')}`],
    ['violet', UsersRound, summary.clientsCount ?? 0, t('progress.clients_surveyed'), Users, `≈ ${(Number(summary.clientsCount || 0) / (Number(summary.housesDone) || 1)).toFixed(1)} ${t('progress.per_done_house')}`],
  ] as const;
  return (
    <div className="rp-top no-print">
      <section className="rp-tile mint rp-rate">
        <svg viewBox="0 0 36 36" className="cp-ring" aria-hidden="true">
          <circle cx="18" cy="18" r="15.9155" />
          <circle cx="18" cy="18" r="15.9155" strokeDasharray={`${Math.min(rate, 100)} 100`} />
        </svg>
        <div>
          <strong>{rate.toFixed(1)}%</strong>
          <span>{t('reports.summary_completion')}</span>
          {delta !== null && (
            <small>{delta < 0 ? <ArrowDown size={13} /> : <ArrowUp size={13} />}{Math.abs(delta).toFixed(1)}% {t('progress.vs_last')}</small>
          )}
        </div>
        <BarChart3 size={20} className="rp-corner" />
      </section>
      {cards.map(([tone, Icon, value, label, FootIcon, foot]) => (
        <section key={tone} className={`rp-tile ${tone}`}>
          <span className={`cp-icon ${tone}`}><Icon size={24} /></span>
          <strong>{value}</strong>
          <span>{label}</span>
          <small><FootIcon size={14} />{foot}</small>
        </section>
      ))}
    </div>
  );
}

interface TableProps {
  kind: 'progress' | 'beneficiaries';
  lang: 'en' | 'si' | 'ta';
  summary: Row;
  rows: Row[];
  /** What the rows are, so that they can be opened one level down. */
  level: 'district' | 'ds' | 'other';
  districtId?: string;
}

/** Printable strip and breakdown table. Paging and opened rows affect the screen only. */
export function ProgressReport({ kind, lang, summary, rows, level, districtId }: TableProps) {
  const { t } = useLanguage();
  const [page, setPage] = useState(0);
  const [showRows, setShowRows] = useState(true);
  const [open, setOpen] = useState<Record<string, Row[] | 'loading' | 'error'>>({});

  // The latest request per row; closing a row or changing the report drops it.
  const requests = useRef(new Map<string, symbol>());

  useEffect(() => {
    requests.current.clear();
    setPage(0);
    setShowRows(true);
    setOpen({});
  }, [rows]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const start = current * PAGE_SIZE;
  const numbers = [...new Set([0, current - 1, current, current + 1, pages - 1])].filter((n) => n >= 0 && n < pages);

  const toggle = async (id: string) => {
    if (open[id] && open[id] !== 'error') {
      const next = { ...open };
      delete next[id];
      requests.current.delete(id);
      setOpen(next);
      return;
    }
    const request = Symbol();
    requests.current.set(id, request);
    setOpen((o) => ({ ...o, [id]: 'loading' }));
    try {
      const data = await api.getReportPreview({
        kind,
        lang,
        ...(level === 'district' ? { districtId: id } : { districtId, dsId: id }),
      });
      if (requests.current.get(id) !== request) return;
      setOpen((o) => ({ ...o, [id]: (data as any).rows || [] }));
    } catch {
      if (requests.current.get(id) !== request) return;
      setOpen((o) => ({ ...o, [id]: 'error' }));
    }
  };

  const cells = (row: Row) => (
    <>
      <td>{row.areaName}</td>
      <td className="numeric">{row.housesAssigned}</td>
      <td className="numeric">{row.housesDone}</td>
      <td className="numeric">{row.completionRate}%</td>
      <td className="numeric">{row.clientsCount}</td>
      <td className="numeric">{row.epfCount}</td>
      <td className="numeric">{row.etfCount}</td>
      <td className="numeric">{row.aswesumaCount}</td>
      <td className="numeric">{row.samurdhiCount}</td>
      <td className="numeric">{row.specialNeedsCount}</td>
    </>
  );

  const toggleButton = (isOpen: boolean, onClick: () => void, name: string) => (
    <button type="button" className="rp-toggle no-print" onClick={onClick} aria-expanded={isOpen} aria-label={`${t(isOpen ? 'reports.collapse' : 'reports.expand')}: ${name}`}>
      {isOpen ? <Minus size={13} /> : <Plus size={13} />}
    </button>
  );

  const strip = [
    [Home, t('reports.summary_houses_assigned'), summary.housesAssigned ?? 0],
    [CheckCircle, t('reports.summary_houses_done'), `${summary.housesDone ?? 0} (${summary.completionRate ?? 0}%)`],
    [Users, t('reports.summary_clients'), summary.clientsCount ?? 0],
    [UsersRound, `${t('reports.summary_samurdhi')} / ${t('reports.summary_aswesuma')}`, `${summary.samurdhiCount ?? 0} / ${summary.aswesumaCount ?? 0}`],
  ] as const;

  return (
    <>
      <div className="report-print-kpi-grid rp-strip">
        {strip.map(([Icon, label, value]) => (
          <div key={label} className="report-print-kpi-card">
            <Icon size={26} className="no-print" />
            <span>{label}<strong className="tabular-nums">{value}</strong></span>
          </div>
        ))}
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table className="data-table report-print-table rp-table">
          <thead>
            <tr>
              {['tbl_level', 'tbl_area', 'tbl_houses', 'tbl_done', 'tbl_rate', 'tbl_clients', 'summary_epf', 'summary_etf', 'summary_aswesuma', 'summary_samurdhi', 'summary_special_needs'].map((key, i) => (
                <th key={key} className={i > 1 ? 'numeric' : undefined}>{t(`reports.${key}`)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="rp-total">
              <td>{toggleButton(showRows, () => setShowRows(!showRows), summary.areaName)}{summary.scopeLevel}</td>
              {cells(summary)}
            </tr>
            {rows.map((row, i) => {
              const id = String(row.areaId);
              const children = open[id];
              const onPage = showRows && i >= start && i < start + PAGE_SIZE;
              return (
                <React.Fragment key={`${id}-${i}`}>
                  <tr className={onPage ? undefined : 'rp-hidden'}>
                    <td>{level !== 'other' && toggleButton(Array.isArray(children), () => void toggle(id), row.areaName)}{row.scopeLevel}</td>
                    {cells(row)}
                  </tr>
                  {onPage && (children === 'loading' || children === 'error') && (
                    <tr className="rp-child no-print">
                      <td colSpan={11}>{t(children === 'loading' ? 'dash.loading' : 'reports.load_failed')}</td>
                    </tr>
                  )}
                  {onPage && Array.isArray(children) && children.map((child) => (
                    <tr key={child.areaId} className="rp-child no-print">
                      <td>{child.scopeLevel}</td>
                      {cells(child)}
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {rows.length > 0 && showRows && (
        <div className="rp-pager no-print">
          <span>
            {t('reports.showing').replace('{from}', String(start + 1)).replace('{to}', String(Math.min(start + PAGE_SIZE, rows.length))).replace('{total}', String(rows.length))}
          </span>
          {pages > 1 && (
            <nav>
              <button type="button" onClick={() => setPage(0)} disabled={current === 0} aria-label={t('reports.first_page')}><ChevronsLeft size={14} /></button>
              {numbers.map((n, i) => (
                <React.Fragment key={n}>
                  {i > 0 && n - numbers[i - 1] > 1 && <span>…</span>}
                  <button type="button" aria-current={n === current ? 'page' : undefined} onClick={() => setPage(n)}>{n + 1}</button>
                </React.Fragment>
              ))}
              <button type="button" onClick={() => setPage(current + 1)} disabled={current === pages - 1} aria-label={t('reports.next_page')}><ChevronRight size={14} /></button>
            </nav>
          )}
        </div>
      )}
    </>
  );
}

/** Export shortcut and plain statements worked out from the figures on screen. */
export function ReportHighlights({ formId, summary, rows, level, lang }: { formId: string; summary: Row | null; rows: Row[]; level: TableProps['level']; lang: 'en' | 'si' | 'ta' }) {
  const { t } = useLanguage();

  const groups = new Map<string, { assigned: number; done: number }>();
  for (const row of rows) {
    const province = level === 'district' ? provinceOf(row.areaName || '') : null;
    const name = province ? province[lang] ?? province.en : row.areaName;
    const group = groups.get(name) ?? { assigned: 0, done: 0 };
    group.assigned += Number(row.housesAssigned) || 0;
    group.done += Number(row.housesDone) || 0;
    groups.set(name, group);
  }
  const best = [...groups].map(([name, g]) => ({ name, rate: g.assigned ? (g.done / g.assigned) * 100 : 0 })).sort((a, b) => b.rate - a.rate)[0];

  const insights = summary
    ? [
      best && (best.rate > 0 ? t('progress.insight_lead').replace('{area}', best.name).replace('{rate}', best.rate.toFixed(1)) : t('progress.insight_none')),
      t('reports.insight_overall').replace('{rate}', String(summary.completionRate ?? 0)).replace('{done}', String(summary.housesDone ?? 0)).replace('{total}', String(summary.housesAssigned ?? 0)),
      t(level === 'district' ? 'reports.insight_districts' : 'reports.insight_areas').replace('{count}', String(rows.length)),
    ].filter(Boolean)
    : [];

  return (
    <section className="rp-highlights no-print">
      <span className="rp-highlights-icon"><BarChart3 size={30} /></span>
      <div>
        <h2>{t('reports.export_options')}</h2>
        <p>{t('reports.export_options_text')}</p>
        <button type="submit" form={formId} className="rp-btn primary">{t('reports.export_reports')}<ArrowRight size={14} /></button>
      </div>
      {insights.length > 0 && (
        <div className="rp-insights">
          <h2><Lightbulb size={18} />{t('reports.key_insights')}</h2>
          <ul>
            {insights.map((text) => <li key={String(text)}><CheckCircle2 size={15} />{text}</li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
