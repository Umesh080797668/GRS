'use client';

import { useDialogs } from '../../../components/Dialogs';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Save } from 'lucide-react';
import SdaPage from '../../../components/sda/SdaPage';
import { useLanguage } from '../../../context/LanguageContext';
import { api, extraBody, type FormAnswers, type SavedExtra } from '../../../lib/api';
import { ExtraQuestions } from '../../../components/ExtraQuestions';
import { formText } from '../../../lib/formText';
import { SdaPlanCell, SdaProgramme, SdaProgrammeGroup, programmeLabel } from '../../../lib/sda';

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** key: `${code}:${month}` -> raw input strings so empty cells stay empty */
type Grid = Record<string, { count: string; target: string }>;

const toGrid = (cells: SdaPlanCell[]): Grid => {
  const g: Grid = {};
  for (const c of cells) {
    g[`${c.programmeCode}:${c.month}`] = {
      count: c.programmesCount ? String(c.programmesCount) : '',
      target: c.beneficiaries ? String(c.beneficiaries) : '',
    };
  }
  return g;
};

function PlanEditor({ allProgrammes, allGroups }: { allProgrammes: SdaProgramme[]; allGroups: SdaProgrammeGroup[] }) {
  const { t, lang } = useLanguage();
  const { confirm: askConfirm } = useDialogs();
  // Only programmes 1-6 are planned monthly; 7-14 are recorded as activities / upcoming programmes
  const programmes = useMemo(() => allProgrammes.filter((p) => p.inPlan), [allProgrammes]);
  const groups = useMemo(() => allGroups.filter((g) => programmes.some((p) => p.group === g.group)), [allGroups, programmes]);
  const L = lang === 'ta' ? 'en' : lang;
  const [year, setYear] = useState(new Date().getFullYear());
  const [grid, setGrid] = useState<Grid>({});
  // The figures as last read from the server, to send only what this editor changed.
  const [baseline, setBaseline] = useState<Grid>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [extraSaved, setExtraSaved] = useState<SavedExtra>();
  const [extra, setExtra] = useState<FormAnswers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // What is typed in the year box; `year` only changes once it is a complete, valid year.
  const [yearText, setYearText] = useState(String(year));

  const loadIdRef = React.useRef(0);

  const load = useCallback(async () => {
    const reqId = ++loadIdRef.current;
    setLoading(true);
    setError(null);
    setLoadFailed(false);
    setSaved(false);
    setGrid({});
    setBaseline({});
    setExtra(null);
    setExtraSaved(undefined);
    setDirty(false);
    try {
      const res = await api.getSdaPlan(year);
      if (reqId !== loadIdRef.current) return;
      setGrid(toGrid(res.cells));
      setBaseline(toGrid(res.cells));
      setExtra(null);
      setExtraSaved(res.extra);
      setDirty(false);
    } catch (err: any) {
      if (reqId !== loadIdRef.current) return;
      setGrid({});
      setLoadFailed(true);
      setError(err?.message || 'Failed to load');
    } finally {
      if (reqId === loadIdRef.current) {
        setLoading(false);
      }
    }
  }, [year]);

  useEffect(() => {
    load();
  }, [load]);

  const setCell = (code: string, month: number, field: 'count' | 'target', value: string) => {
    if (value !== '' && !/^\d{1,7}$/.test(value)) return;
    setGrid((g) => {
      const key = `${code}:${month}`;
      return { ...g, [key]: { count: g[key]?.count ?? '', target: g[key]?.target ?? '', [field]: value } };
    });
    setDirty(true);
    setSaved(false);
  };

  const totals = useMemo(() => {
    const out: Record<string, { count: number; target: number }> = {};
    for (const p of programmes) {
      let count = 0;
      let target = 0;
      for (const m of MONTHS) {
        const c = grid[`${p.code}:${m}`];
        count += Number(c?.count || 0);
        target += Number(c?.target || 0);
      }
      out[p.code] = { count, target };
    }
    return out;
  }, [grid, programmes]);

  const save = async () => {
    if (extra?.missing.length) {
      setError(`${formText('pleaseAnswer', lang)}: ${extra.missing.join(', ')}`);
      return;
    }
    setSaving(true);
    setError(null);
    const loadId = loadIdRef.current;
    try {
      const cells: SdaPlanCell[] = [];
      for (const p of programmes) {
        for (const m of MONTHS) {
          const c = grid[`${p.code}:${m}`];
          const count = Number(c?.count || 0);
          const target = Number(c?.target || 0);
          const previousCount = Number(baseline[`${p.code}:${m}`]?.count || 0);
          const previousTarget = Number(baseline[`${p.code}:${m}`]?.target || 0);
          // Only changed cells are sent, so other people's edits are left alone.
          if (count === previousCount && target === previousTarget) continue;
          cells.push({
            programmeCode: p.code,
            month: m,
            programmesCount: count,
            ...(p.hasTarget ? { beneficiaries: target || null } : {}),
            previousCount,
            previousBeneficiaries: previousTarget || null,
          });
        }
      }
      const res = await api.saveSdaPlan(year, cells, extraBody(extra));
      if (loadId !== loadIdRef.current) return; // another year was opened meanwhile
      setGrid(toGrid(res.cells));
      setBaseline(toGrid(res.cells));
      setDirty(false);
      setSaved(true);
    } catch (err: any) {
      if (loadId !== loadIdRef.current) return;
      setError(err?.message || 'Failed to save');
      if (err?.code === 'PLAN_CONFLICT') {
        // Show the latest figures but keep this editor's own changes; saving again applies them.
        try {
          const latest = toGrid((await api.getSdaPlan(year)).cells);
          if (loadId !== loadIdRef.current) return;
          setGrid((current) => {
            const merged: Grid = { ...latest };
            for (const key of Object.keys(current)) {
              const mine = current[key];
              const before = baseline[key];
              if (
                Number(mine.count || 0) !== Number(before?.count || 0) ||
                Number(mine.target || 0) !== Number(before?.target || 0)
              ) {
                merged[key] = mine;
              }
            }
            return merged;
          });
          setBaseline(latest);
        } catch {
          // Keep the message above; the editor can reload the page.
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const cellInput: React.CSSProperties = { width: 56, padding: '4px 6px', textAlign: 'right' };

  return (
    <>
      <div className="panel" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12, padding: '0.75rem 1rem' }}>
        <div>
          <label className="form-label" htmlFor="sda-plan-year">{t('sda.year')}</label>
          <input
            id="sda-plan-year"
            type="number"
            min={2020}
            max={2100}
            className="input-field"
            value={yearText}
            disabled={saving}
            onChange={(e) => {
              const text = e.target.value;
              setYearText(text);
              const y = Number(text);
              if (text.length !== 4 || y < 2020 || y > 2100 || y === year) return;
              if (!dirty) {
                setYear(y);
                return;
              }
              void askConfirm({ message: t('sda.plan.unsaved') }).then((ok) => {
                if (ok) setYear(y);
                setYearText(String(ok ? y : year));
              });
            }}
            onBlur={() => setYearText(String(year))}
            style={{ width: 110 }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {dirty && <span className="text-muted" style={{ fontSize: 12 }}>{t('sda.plan.unsaved')}</span>}
          {saved && !dirty && (
            <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: '#047857', fontSize: 13 }}>
              <CheckCircle2 size={14} /> {t('sda.saved')}
            </span>
          )}
          <button type="button" className="btn-primary" onClick={save} disabled={saving || loading || loadFailed || !dirty}>
            <Save size={16} /> {saving ? t('sda.saving') : t('sda.plan.save')}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#b91c1c', marginBottom: 12, fontSize: 13 }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      <div className="table-container" style={{ overflowX: 'auto' }}>
        <table className="data-table" style={{ minWidth: 1500 }}>
          <thead>
            <tr>
              <th rowSpan={2} style={{ minWidth: 320, position: 'sticky', left: 0, background: 'var(--slate-50)', zIndex: 1 }}>
                {t('sda.plan.programme')}
              </th>
              {MONTHS.map((m) => (
                <th key={m} colSpan={2} style={{ textAlign: 'center' }}>{t(`sda.m.${m}`)}</th>
              ))}
              <th colSpan={2} style={{ textAlign: 'center' }}>{t('sda.total')}</th>
            </tr>
            <tr>
              {[...MONTHS, 13].map((m) => (
                <React.Fragment key={m}>
                  <th style={{ fontSize: 11, textAlign: 'center' }}>{t('sda.plan.programmes')}</th>
                  <th style={{ fontSize: 11, textAlign: 'center' }}>{t('sda.plan.beneficiaries')}</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const rows = programmes.filter((p) => p.group === g.group);
              return (
                <React.Fragment key={g.group}>
                  <tr>
                    <td colSpan={2 + MONTHS.length * 2} style={{ background: 'var(--slate-50)', fontWeight: 700 }}>
                      {g.group}. {L === 'si' ? g.nameSi : g.nameEn}
                    </td>
                  </tr>
                  {rows.map((p) => (
                    <tr key={p.code}>
                      <td style={{ position: 'sticky', left: 0, background: '#fff', zIndex: 1 }}>{programmeLabel(p, lang)}</td>
                      {MONTHS.map((m) => {
                        const c = grid[`${p.code}:${m}`];
                        return (
                          <React.Fragment key={m}>
                            <td>
                              <input
                                className="input-field numeric"
                                style={cellInput}
                                disabled={loading || loadFailed}
                                inputMode="numeric"
                                aria-label={`${p.code} ${t(`sda.m.${m}`)} ${t('sda.plan.programmes')}`}
                                value={c?.count ?? ''}
                                onChange={(e) => setCell(p.code, m, 'count', e.target.value)}
                              />
                            </td>
                            <td>
                              {p.hasTarget ? (
                                <input
                                  className="input-field numeric"
                                  style={cellInput}
                                  disabled={loading || loadFailed}
                                  inputMode="numeric"
                                  aria-label={`${p.code} ${t(`sda.m.${m}`)} ${t('sda.plan.beneficiaries')}`}
                                  value={c?.target ?? ''}
                                  onChange={(e) => setCell(p.code, m, 'target', e.target.value)}
                                />
                              ) : (
                                <span className="text-muted">—</span>
                              )}
                            </td>
                          </React.Fragment>
                        );
                      })}
                      <td className="numeric" style={{ fontWeight: 700 }}>{totals[p.code]?.count ?? 0}</td>
                      <td className="numeric" style={{ fontWeight: 700 }}>{p.hasTarget ? totals[p.code]?.target ?? 0 : '—'}</td>
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Remounted per year so one year's answers never carry into another. */}
      {!loading && !loadFailed && (
        <ExtraQuestions key={year} target="sda_plan" saved={extraSaved} value={extra} onChange={setExtra}
          onEdit={() => { setDirty(true); setSaved(false); }} />
      )}
    </>
  );
}

export default function SdaPlanPage() {
  const { t } = useLanguage();
  return (
    <SdaPage activePath="/sda/plan" title={t('sda.plan.title')} subtitle={t('sda.plan.subtitle')}>
      {({ programmes, groups }) => <PlanEditor allProgrammes={programmes} allGroups={groups} />}
    </SdaPage>
  );
}
