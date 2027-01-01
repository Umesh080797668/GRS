'use client';

import { useDialogs } from '../Dialogs';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Ban, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { api, extraBody, type FormAnswers } from '../../lib/api';
import { ExtraQuestions } from '../ExtraQuestions';
import { formText } from '../../lib/formText';
import {
  SdaEntry,
  SdaProgramme,
  SdaProgrammeGroup,
  SdaContext,
  currentMonthValue,
  needsExactPlace,
  programmeLabel,
  todayValue,
  validatePlace,
} from '../../lib/sda';

type Mode = 'activities' | 'upcoming';

interface Props {
  mode: Mode;
  context: SdaContext;
  programmes: SdaProgramme[];
  groups: SdaProgrammeGroup[];
}

interface FormState {
  entryDate: string;
  programmeCode: string;
  beneficiariesCount: string;
  gnId: string;
  schoolId: string;
  placeText: string;
  activityText: string;
  remarks: string;
}

const EMPTY: FormState = {
  entryDate: '',
  programmeCode: '',
  beneficiariesCount: '',
  gnId: '',
  schoolId: '',
  placeText: '',
  activityText: '',
  remarks: '',
};

/**
 * Shared table + form for "Monthly Activities" and "Upcoming Programmes".
 * Both pull the activity from the programme catalogue and ask for the place
 * according to the chosen programme (GN division / school / both / DS office).
 * Upcoming programmes can additionally be cancelled — with a mandatory reason.
 */
export default function ProgrammeEntryManager({ mode, context, programmes, groups }: Props) {
  const { t, lang } = useLanguage();
  const { confirm: askConfirm } = useDialogs();
  const isUpcoming = mode === 'upcoming';
  const L = lang === 'ta' ? 'en' : lang;

  const [month, setMonth] = useState(currentMonthValue());
  const [items, setItems] = useState<SdaEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editing, setEditing] = useState<SdaEntry | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [extra, setExtra] = useState<FormAnswers | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [cancelTarget, setCancelTarget] = useState<SdaEntry | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);

  const byCode = useMemo(() => Object.fromEntries(programmes.map((p) => [p.code, p])), [programmes]);
  const programme = form.programmeCode ? byCode[form.programmeCode] : undefined;

  // Only the newest request may update the list, so a slow earlier month cannot replace it.
  const loadIdRef = useRef(0);

  const load = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.listSdaEntries(mode, month);
      if (loadId === loadIdRef.current) setItems(res.items);
    } catch (err: any) {
      if (loadId !== loadIdRef.current) return;
      setItems([]);
      setError(err?.message || 'Failed to load');
    } finally {
      if (loadId === loadIdRef.current) setLoading(false);
    }
  }, [mode, month]);

  useEffect(() => {
    // Another month or list: drop the old rows so they cannot be edited or deleted.
    setItems([]);
    load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setExtra(null);
    setForm({ ...EMPTY, entryDate: month === currentMonthValue() ? todayValue() : `${month}-01` });
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (e: SdaEntry) => {
    setEditing(e);
    setExtra(null);
    setForm({
      entryDate: e.entryDate,
      programmeCode: e.programmeCode,
      beneficiariesCount: e.beneficiariesCount == null ? '' : String(e.beneficiariesCount),
      gnId: e.gnId || '',
      schoolId: e.schoolId || '',
      placeText: e.placeText || '',
      activityText: e.activityText || '',
      remarks: e.remarks || '',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  // Changing the programme can change which place fields apply: clear the ones that no longer do.
  const onProgrammeChange = (code: string) => {
    const next = byCode[code];
    setForm((f) => ({
      ...f,
      programmeCode: code,
      gnId: next && (next.placeType === 'gn' || next.placeType === 'school_gn') ? f.gnId : '',
      schoolId: next && (next.placeType === 'school' || next.placeType === 'school_gn') ? f.schoolId : '',
      placeText:
        next && (needsExactPlace(next.placeType) || next.placeType === 'free_text') ? f.placeText : '',
      activityText: next?.requiresText ? f.activityText : '',
      beneficiariesCount: next && !next.hasBeneficiaries ? '' : f.beneficiariesCount,
    }));
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setFormError(null);
    if (!form.entryDate || !form.programmeCode) {
      setFormError(t('sda.entry.required'));
      return;
    }
    if (programme?.hasBeneficiaries !== false && form.beneficiariesCount === '') {
      setFormError(t('sda.entry.required'));
      return;
    }
    // A saved school programme with no school or GN had its school deleted; keep it editable.
    const schoolDeleted =
      !!editing && !editing.schoolId && !editing.gnId && editing.programmeCode === form.programmeCode;
    const placeErr = validatePlace(
      programme,
      schoolDeleted ? { ...form, schoolId: form.schoolId || 'deleted' } : form,
    );
    if (placeErr) {
      setFormError(t(placeErr));
      return;
    }
    if (extra?.missing.length) {
      setFormError(`${formText('pleaseAnswer', lang)}: ${extra.missing.join(', ')}`);
      return;
    }
    const payload = {
      extra: extraBody(extra),
      entryDate: form.entryDate,
      programmeCode: form.programmeCode,
      beneficiariesCount: programme?.hasBeneficiaries === false ? null : Number(form.beneficiariesCount),
      activityText: form.activityText.trim() || null,
      gnId: form.gnId || null,
      schoolId: form.schoolId || null,
      placeText: form.placeText.trim() || null,
      remarks: form.remarks.trim() || null,
    };
    setSaving(true);
    try {
      if (editing) await api.updateSdaEntry(mode, editing.id, payload);
      else await api.createSdaEntry(mode, payload);
      setFormOpen(false);
      await load();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (e: SdaEntry) => {
    if (!(await askConfirm({ message: t('sda.confirm_delete'), confirmLabel: t('common.delete'), danger: true }))) return;
    try {
      await api.deleteSdaEntry(mode, e.id);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete');
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      setCancelError(t('sda.up.cancel_reason_required'));
      return;
    }
    try {
      await api.updateSdaEntry('upcoming', cancelTarget.id, {
        status: 'cancelled',
        cancellationReason: cancelReason.trim(),
      });
      setCancelTarget(null);
      await load();
    } catch (err: any) {
      setCancelError(err?.message || 'Failed');
    }
  };

  const reinstate = async (e: SdaEntry) => {
    try {
      await api.updateSdaEntry('upcoming', e.id, { status: 'planned' });
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed');
    }
  };

  const placeCell = (e: SdaEntry) => {
    const p = byCode[e.programmeCode];
    if (p?.placeType === 'ds_office') return t('sda.entry.ds_office');
    if (p?.placeType === 'district_secretariat') return t('sda.entry.district_secretariat');
    if (p?.placeType === 'none') return '—';
    const parts: string[] = [];
    if (e.school) parts.push(e.school.name);
    if (e.gn) parts.push(`${e.gn.gnName} (${e.gn.gnNumber})`);
    const base = parts.join(' · ');
    return e.placeText ? (base ? `${base} — ${e.placeText}` : e.placeText) : base || '—';
  };

  const needsGn = programme && (programme.placeType === 'gn' || programme.placeType === 'school_gn');
  const needsSchool = programme && (programme.placeType === 'school' || programme.placeType === 'school_gn');

  const placeLabel = isUpcoming ? t('sda.up.where') : t('sda.act.where');
  const countLabel = isUpcoming ? t('sda.entry.target_beneficiaries') : t('sda.entry.beneficiaries');

  return (
    <>
      <div
        className="panel"
        style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12, padding: '0.75rem 1rem' }}
      >
        <div>
          <label className="form-label" htmlFor="sda-month">{t('sda.month')}</label>
          <input id="sda-month" type="month" className="input-field" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </div>
        <button type="button" className="btn-primary" onClick={openCreate}>
          <Plus size={16} /> {isUpcoming ? t('sda.up.add') : t('sda.act.add')}
        </button>
      </div>

      {error && (
        <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#b91c1c', marginBottom: 12, fontSize: 13 }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      <div className="table-container">
        <table className="data-table">
          <thead>
            <tr>
              <th>{t('sda.serial_no')}</th>
              <th>{t('sda.date')}</th>
              <th>{t('sda.entry.programme')}</th>
              {isUpcoming && <th>{t('sda.entry.plan_ref')}</th>}
              <th>{countLabel}</th>
              <th>{placeLabel}</th>
              {isUpcoming && <th>{t('sda.up.status')}</th>}
              <th>{t('sda.entry.remarks')}</th>
              <th>{t('sda.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {!loading && items.length === 0 && (
              <tr>
                <td colSpan={isUpcoming ? 9 : 7} className="text-muted" style={{ textAlign: 'center', padding: '1.5rem' }}>
                  {t('sda.entry.empty')}
                </td>
              </tr>
            )}
            {items.map((e, idx) => {
              const p = byCode[e.programmeCode];
              const cancelled = e.status === 'cancelled';
              return (
                <tr key={e.id} style={cancelled ? { opacity: 0.7 } : undefined}>
                  <td className="numeric">{idx + 1}</td>
                  <td>{e.entryDate}</td>
                  <td style={{ textDecoration: cancelled ? 'line-through' : undefined }}>{p ? programmeLabel(p, lang) : e.programmeCode}{e.activityText ? ` — ${e.activityText}` : ''}</td>
                  {isUpcoming && <td>{e.programmeCode}</td>}
                  <td className="numeric">{e.beneficiariesCount ?? '—'}</td>
                  <td>{placeCell(e)}</td>
                  {isUpcoming && (
                    <td>
                      {cancelled ? (
                        <>
                          <span className="badge badge-danger">{t('sda.up.cancelled')}</span>
                          <div className="text-muted" style={{ fontSize: 12, marginTop: 4 }}>{e.cancellationReason}</div>
                        </>
                      ) : (
                        <span className="badge badge-info">{t('sda.up.planned')}</span>
                      )}
                    </td>
                  )}
                  <td>{e.remarks || '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn-secondary" onClick={() => openEdit(e)} title={t('sda.edit')} aria-label={t('sda.edit')}>
                        <Pencil size={14} />
                      </button>
                      {isUpcoming &&
                        (cancelled ? (
                          <button type="button" className="btn-secondary" onClick={() => reinstate(e)} title={t('sda.up.reinstate')} aria-label={t('sda.up.reinstate')}>
                            <RotateCcw size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => {
                              setCancelTarget(e);
                              setCancelReason('');
                              setCancelError(null);
                            }}
                            title={t('sda.up.cancel_programme')}
                            aria-label={t('sda.up.cancel_programme')}
                          >
                            <Ban size={14} />
                          </button>
                        ))}
                      <button type="button" className="btn-secondary" onClick={() => remove(e)} title={t('sda.delete')} aria-label={t('sda.delete')}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Create / edit */}
      {formOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-content" onSubmit={submit} style={{ maxWidth: 640, width: '100%' }}>
            <div className="modal-header">
              <strong>{editing ? (isUpcoming ? t('sda.up.edit') : t('sda.act.edit')) : isUpcoming ? t('sda.up.add') : t('sda.act.add')}</strong>
              <button type="button" className="btn-ghost" onClick={() => setFormOpen(false)} aria-label={t('sda.close')}><X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
                <div>
                  <label className="form-label">{t('sda.date')} *</label>
                  <input type="date" className="input-field" value={form.entryDate} max={isUpcoming ? undefined : todayValue()} onChange={(e) => set('entryDate', e.target.value)} required />
                </div>
              </div>

              <div>
                <label className="form-label">{t('sda.entry.programme')} *</label>
                <select className="select-field" value={form.programmeCode} onChange={(e) => onProgrammeChange(e.target.value)} required>
                  <option value="">{t('sda.select')}</option>
                  {groups.map((g) => (
                    <optgroup key={g.group} label={`${g.group}. ${L === 'si' ? g.nameSi : g.nameEn}`}>
                      {programmes.filter((p) => p.group === g.group).map((p) => (
                        <option key={p.code} value={p.code}>{programmeLabel(p, lang)}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {isUpcoming && form.programmeCode && (
                  <div className="form-hint">{t('sda.entry.plan_ref')}: {form.programmeCode}</div>
                )}
              </div>

              {programme?.requiresText && (
                <div>
                  <label className="form-label">{t('sda.entry.activity_text')} *</label>
                  <input type="text" className="input-field" maxLength={255} value={form.activityText} onChange={(e) => set('activityText', e.target.value)} required />
                </div>
              )}

              {programme?.hasBeneficiaries !== false && (
                <div>
                  <label className="form-label">{countLabel} *</label>
                  <input type="number" min={0} className="input-field" value={form.beneficiariesCount} onChange={(e) => set('beneficiariesCount', e.target.value)} required />
                </div>
              )}

              {/* Place — depends on the chosen programme */}
              {programme?.placeType === 'ds_office' && (
                <div>
                  <label className="form-label">{placeLabel}</label>
                  <div className="input-field" style={{ background: 'var(--slate-50)' }}>
                    {t('sda.entry.ds_office')} — {L === 'si' ? context.ds.nameSi : context.ds.nameEn}
                  </div>
                </div>
              )}
              {programme?.placeType === 'district_secretariat' && (
                <div>
                  <label className="form-label">{placeLabel}</label>
                  <div className="input-field" style={{ background: 'var(--slate-50)' }}>{t('sda.entry.district_secretariat')}</div>
                </div>
              )}
              {programme?.placeType === 'free_text' && (
                <div>
                  <label className="form-label">{t('sda.entry.free_place')}</label>
                  <input type="text" className="input-field" maxLength={255} value={form.placeText} onChange={(e) => set('placeText', e.target.value)} />
                </div>
              )}
              {programme?.placeType === 'none' && <div className="form-hint">{t('sda.entry.no_place')}</div>}
              {needsGn && (
                <div>
                  <label className="form-label">{t('sda.entry.gn_division')} {programme?.placeType === 'gn' ? '*' : ''}</label>
                  <select className="select-field" value={form.gnId} onChange={(e) => set('gnId', e.target.value)}>
                    <option value="">{t('sda.select')}</option>
                    {context.gnDivisions.map((g) => (
                      <option key={g.id} value={g.id}>{g.gnName} ({g.gnNumber})</option>
                    ))}
                  </select>
                </div>
              )}
              {needsSchool && (
                <div>
                  <label className="form-label">{t('sda.entry.school')} {programme?.placeType === 'school' ? '*' : ''}</label>
                  <select className="select-field" value={form.schoolId} onChange={(e) => set('schoolId', e.target.value)}>
                    <option value="">{t('sda.select')}</option>
                    {context.schools.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  {context.schools.length === 0 && <div className="form-hint">{t('sda.entry.no_schools')}</div>}
                </div>
              )}
              {programme?.placeType === 'school_gn' && <div className="form-hint">{t('sda.entry.school_or_gn_hint')}</div>}
              {programme && needsExactPlace(programme.placeType) && (
                <div>
                  <label className="form-label">{t('sda.entry.exact_place')} *</label>
                  <input type="text" className="input-field" maxLength={255} value={form.placeText} onChange={(e) => set('placeText', e.target.value)} />
                </div>
              )}

              <div>
                <label className="form-label">{t('sda.entry.remarks')}</label>
                <textarea className="input-field" rows={2} maxLength={2000} value={form.remarks} onChange={(e) => set('remarks', e.target.value)} />
              </div>

              <ExtraQuestions target={isUpcoming ? 'sda_upcoming' : 'sda_activity'} recordId={editing?.id} saved={editing?.extra} value={extra} onChange={setExtra} />

              {formError && (
                <div role="alert" className="form-error">{formError}</div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-secondary" onClick={() => setFormOpen(false)}>{t('sda.cancel')}</button>
              <button type="submit" className="btn-primary" disabled={saving}>{saving ? t('sda.saving') : t('sda.save')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Cancellation reason (upcoming only) */}
      {cancelTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-content" style={{ maxWidth: 480, width: '100%' }}>
            <div className="modal-header">
              <strong>{t('sda.up.cancel_programme')}</strong>
              <button type="button" className="btn-ghost" onClick={() => setCancelTarget(null)} aria-label={t('sda.close')}><X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 8 }}>
              <div style={{ fontSize: 13 }}>
                {byCode[cancelTarget.programmeCode] ? programmeLabel(byCode[cancelTarget.programmeCode], lang) : cancelTarget.programmeCode} — {cancelTarget.entryDate}
              </div>
              <label className="form-label" htmlFor="sda-cancel-reason">{t('sda.up.cancel_reason')} *</label>
              <textarea id="sda-cancel-reason" className="input-field" rows={3} maxLength={2000} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} autoFocus />
              {cancelError && <div role="alert" className="form-error">{cancelError}</div>}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-secondary" onClick={() => setCancelTarget(null)}>{t('sda.close')}</button>
              <button type="button" className="btn-danger" onClick={confirmCancel}>{t('sda.up.cancel_programme')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
