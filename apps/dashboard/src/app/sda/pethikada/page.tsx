'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Pencil, Plus, Trash2, X } from 'lucide-react';
import SdaPage from '../../../components/sda/SdaPage';
import { useLanguage } from '../../../context/LanguageContext';
import { api, extraBody, type FormAnswers, type SavedExtra } from '../../../lib/api';
import { ExtraQuestions } from '../../../components/ExtraQuestions';
import { formText } from '../../../lib/formText';
import {
  SDA_AL_STREAMS,
  SDA_GRADES,
  SDA_INSTITUTE_TYPES,
  SDA_MEDIUMS,
  SDA_SCHOOL_TYPES,
  todayValue,
} from '../../../lib/sda';

type Num = string; // raw input

interface ProfileForm {
  dataUpdatedOn: string;
  noVocationalInstitute: boolean;
  industriesLt50: Num;
  industries50100: Num;
  industries100500: Num;
  industriesGt500: Num;
  noIndustries: boolean;
  selfEmploymentOpportunities: string;
  totalPopulation: Num;
  gnDivisionCount: Num;
}

interface SchoolForm {
  schoolType: string;
  name: string;
  medium: string;
  upToOl: boolean;
  upToAl: boolean;
  alStreams: string[];
  alArtSubjects: string;
  alVocationalSubjects: string;
  grades: Record<number, Num>;
}

interface CourseForm {
  vocationalStream: string;
  name: string;
  qualification: string;
  language: string;
  duration: string;
  startDate: string;
  endDate: string;
}

interface InstituteForm {
  instituteType: string;
  name: string;
  tvecRegNo: string;
  medium: string;
  dropoutsLastYear: Num;
  courses: CourseForm[];
}

const numOrNull = (v: Num) => (v === '' ? null : Number(v));
const str = (v: number | null | undefined): Num => (v == null ? '' : String(v));
const digits = (v: string) => v === '' || /^\d{1,9}$/.test(v);

const emptySchool = (): SchoolForm => ({
  schoolType: 'government',
  name: '',
  medium: 'sinhala',
  upToOl: true,
  upToAl: false,
  alStreams: [],
  alArtSubjects: '',
  alVocationalSubjects: '',
  grades: { 9: '', 10: '', 11: '', 12: '', 13: '' },
});
const emptyCourse = (): CourseForm => ({ vocationalStream: '', name: '', qualification: 'nvq', language: 'sinhala', duration: '', startDate: '', endDate: '' });
const emptyInstitute = (): InstituteForm => ({ instituteType: 'government', name: '', tvecRegNo: '', medium: 'sinhala', dropoutsLastYear: '', courses: [] });

function Pethikada({ reloadContext }: { reloadContext: () => Promise<void> }) {
  const { t, lang } = useLanguage();
  const [profileSaved, setProfileSaved] = useState<SavedExtra>();
  const [profileExtra, setProfileExtra] = useState<FormAnswers | null>(null);
  const [modalExtra, setModalExtra] = useState<FormAnswers | null>(null);
  const [modalSaved, setModalSaved] = useState<SavedExtra>();
  const unanswered = (x: FormAnswers | null) => (x?.missing.length ? `${formText('pleaseAnswer', lang)}: ${x.missing.join(', ')}` : null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [schools, setSchools] = useState<any[]>([]);
  const [institutes, setInstitutes] = useState<any[]>([]);
  const [suggestedGn, setSuggestedGn] = useState(0);
  const [profile, setProfile] = useState<ProfileForm>({
    dataUpdatedOn: todayValue(),
    noVocationalInstitute: false,
    industriesLt50: '',
    industries50100: '',
    industries100500: '',
    industriesGt500: '',
    noIndustries: false,
    selfEmploymentOpportunities: '',
    totalPopulation: '',
    gnDivisionCount: '',
  });
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [schoolModal, setSchoolModal] = useState<{ id: string | null; form: SchoolForm } | null>(null);
  const [instModal, setInstModal] = useState<{ id: string | null; form: InstituteForm } | null>(null);
  const [streams, setStreams] = useState<any[]>([]);
  useEffect(() => {
    api.getLookups('vocational_stream').then((r) => setStreams(r.categories.vocational_stream ?? [])).catch(console.error);
  }, []);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSaving, setModalSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.getSdaPethikada();
      setSchools(res.schools);
      setInstitutes(res.institutes);
      setSuggestedGn(res.suggestedGnDivisionCount);
      const p = res.profile;
      setProfileSaved(p?.extra);
      setProfile({
        dataUpdatedOn: p?.dataUpdatedOn || todayValue(),
        noVocationalInstitute: !!p?.noVocationalInstitute,
        industriesLt50: str(p?.industriesLt50),
        industries50100: str(p?.industries50100),
        industries100500: str(p?.industries100500),
        industriesGt500: str(p?.industriesGt500),
        noIndustries: !!p?.noIndustries,
        selfEmploymentOpportunities: p?.selfEmploymentOpportunities || '',
        totalPopulation: str(p?.totalPopulation),
        gnDivisionCount: str(p?.gnDivisionCount ?? (p ? null : res.suggestedGnDivisionCount)),
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setP = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => {
    setProfile((p) => ({ ...p, [k]: v }));
    setProfileMsg(null);
  };

  const saveProfile = async (override?: Partial<ProfileForm>) => {
    const f = { ...profile, ...override };
    // Ticking "no institute" saves at once; it must not wait for unanswered extra questions.
    if (!override && unanswered(profileExtra)) {
      setError(unanswered(profileExtra));
      return false;
    }
    setProfileSaving(true);
    setError(null);
    try {
      await api.saveSdaProfile({
        dataUpdatedOn: f.dataUpdatedOn || undefined,
        noVocationalInstitute: f.noVocationalInstitute,
        noIndustries: f.noIndustries,
        industriesLt50: f.noIndustries ? null : numOrNull(f.industriesLt50),
        industries50100: f.noIndustries ? null : numOrNull(f.industries50100),
        industries100500: f.noIndustries ? null : numOrNull(f.industries100500),
        industriesGt500: f.noIndustries ? null : numOrNull(f.industriesGt500),
        selfEmploymentOpportunities: f.selfEmploymentOpportunities.trim() || null,
        totalPopulation: numOrNull(f.totalPopulation),
        gnDivisionCount: numOrNull(f.gnDivisionCount),
        extra: override ? undefined : extraBody(profileExtra),
      });
      setProfileMsg(t('sda.saved'));
      return true;
    } catch (err: any) {
      setError(err?.message || 'Failed to save');
      return false;
    } finally {
      setProfileSaving(false);
    }
  };

  const toggleNoInstitute = async (checked: boolean) => {
    if (checked && institutes.length > 0) {
      setError(t('sda.pk.no_institute_blocked'));
      return;
    }
    setP('noVocationalInstitute', checked);
    await saveProfile({ noVocationalInstitute: checked });
  };

  // ---- Schools --------------------------------------------------------------
  const openSchool = (s?: any) => {
    setModalError(null);
    setModalExtra(null);
    setModalSaved(s?.extra);
    if (!s) return setSchoolModal({ id: null, form: emptySchool() });
    setSchoolModal({
      id: s.id,
      form: {
        schoolType: s.schoolType,
        name: s.name,
        medium: s.medium,
        upToOl: s.upToOl,
        upToAl: s.upToAl,
        alStreams: s.alStreams || [],
        alArtSubjects: s.alArtSubjects || '',
        alVocationalSubjects: s.alVocationalSubjects || '',
        grades: { 9: str(s.studentsGrade9), 10: str(s.studentsGrade10), 11: str(s.studentsGrade11), 12: str(s.studentsGrade12), 13: str(s.studentsGrade13) },
      },
    });
  };

  const saveSchool = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!schoolModal) return;
    const f = schoolModal.form;
    if (!f.name.trim()) return setModalError(t('sda.entry.required'));
    const body = {
      schoolType: f.schoolType,
      name: f.name.trim(),
      medium: f.medium,
      upToOl: f.upToOl,
      upToAl: f.upToAl,
      alStreams: f.upToAl ? f.alStreams : [],
      alArtSubjects: f.upToAl && f.alStreams.includes('art') ? f.alArtSubjects.trim() || null : null,
      alVocationalSubjects: f.upToAl && f.alStreams.includes('vocational') ? f.alVocationalSubjects.trim() || null : null,
      studentsGrade9: numOrNull(f.grades[9]),
      studentsGrade10: numOrNull(f.grades[10]),
      studentsGrade11: numOrNull(f.grades[11]),
      studentsGrade12: f.upToAl ? numOrNull(f.grades[12]) : null,
      studentsGrade13: f.upToAl ? numOrNull(f.grades[13]) : null,
      extra: extraBody(modalExtra),
    };
    if (unanswered(modalExtra)) return setModalError(unanswered(modalExtra));
    setModalSaving(true);
    try {
      if (schoolModal.id) await api.updateSdaSchool(schoolModal.id, body);
      else await api.createSdaSchool(body);
      setSchoolModal(null);
      await load();
      await reloadContext();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to save');
    } finally {
      setModalSaving(false);
    }
  };

  const deleteSchool = async (id: string) => {
    if (!window.confirm(t('sda.confirm_delete'))) return;
    try {
      await api.deleteSdaSchool(id);
      await load();
      await reloadContext();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete');
    }
  };

  // ---- Institutes -------------------------------------------------------------
  const openInstitute = (i?: any) => {
    setModalError(null);
    setModalExtra(null);
    setModalSaved(i?.extra);
    if (!i) return setInstModal({ id: null, form: emptyInstitute() });
    setInstModal({
      id: i.id,
      form: {
        instituteType: i.instituteType,
        name: i.name,
        tvecRegNo: i.tvecRegNo || '',
        medium: i.medium,
        dropoutsLastYear: str(i.dropoutsLastYear),
        courses: (i.courses || []).map((c: any) => ({
          vocationalStream: c.vocationalStream || '',
          name: c.name,
          qualification: c.qualification,
          language: c.language,
          duration: c.duration || '',
          startDate: c.startDate || '',
          endDate: c.endDate || '',
        })),
      },
    });
  };

  const saveInstitute = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!instModal) return;
    const f = instModal.form;
    if (!f.name.trim() || f.courses.some((c) => !c.name.trim())) return setModalError(t('sda.entry.required'));
    const body = {
      instituteType: f.instituteType,
      name: f.name.trim(),
      tvecRegNo: f.tvecRegNo.trim() || null,
      medium: f.medium,
      dropoutsLastYear: numOrNull(f.dropoutsLastYear),
      courses: f.courses.map((c) => ({
        vocationalStream: c.vocationalStream || null,
        name: c.name.trim(),
        qualification: c.qualification,
        language: c.language,
        duration: c.duration.trim() || null,
        startDate: c.startDate || null,
        endDate: c.endDate || null,
      })),
      extra: extraBody(modalExtra),
    };
    if (unanswered(modalExtra)) return setModalError(unanswered(modalExtra));
    setModalSaving(true);
    try {
      if (instModal.id) await api.updateSdaInstitute(instModal.id, body);
      else await api.createSdaInstitute(body);
      setInstModal(null);
      await load();
    } catch (err: any) {
      setModalError(err?.message || 'Failed to save');
    } finally {
      setModalSaving(false);
    }
  };

  const deleteInstitute = async (id: string) => {
    if (!window.confirm(t('sda.confirm_delete'))) return;
    try {
      await api.deleteSdaInstitute(id);
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete');
    }
  };

  if (loading) return <div className="text-muted">{t('sda.loading')}</div>;

  const sectionTitle = (text: string) => <h2 style={{ fontSize: '1.0625rem', fontWeight: 700, margin: '0 0 10px' }}>{text}</h2>;
  const grid2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 };

  const industryRows: Array<{ key: keyof ProfileForm; label: string }> = [
    { key: 'industriesLt50', label: 'sda.pk.ind_lt50' },
    { key: 'industries50100', label: 'sda.pk.ind_50_100' },
    { key: 'industries100500', label: 'sda.pk.ind_100_500' },
    { key: 'industriesGt500', label: 'sda.pk.ind_gt500' },
  ];

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {error && (
        <div role="alert" style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#b91c1c', fontSize: 13 }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}

      <div className="lay lay-side">
        <div className="lay-rail">
          <div className="panel" style={{ padding: '0.75rem 1rem', maxWidth: 260 }}>
            <label className="form-label" htmlFor="pk-date">{t('sda.pk.date_of_update')}</label>
            <input id="pk-date" type="date" className="input-field" value={profile.dataUpdatedOn} max={todayValue()} onChange={(e) => setP('dataUpdatedOn', e.target.value)} />
          </div>

          <nav className="lay-jump">
            <a href="#schools">1. Schools</a>
            <a href="#institutes">2. Vocational institutes</a>
            <a href="#division">3–6. Division information</a>
          </nav>
        </div>
        <div className="lay-main">
          {/* 1. Schools */}
          <section id="schools" className="panel" style={{ padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              {sectionTitle(t('sda.pk.sec_schools'))}
              <button type="button" className="btn-primary" onClick={() => openSchool()}><Plus size={16} /> {t('sda.pk.add_school')}</button>
            </div>
            <div className="table-container">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('sda.pk.school_name')}</th><th>{t('sda.pk.school_type')}</th><th>{t('sda.pk.medium')}</th>
                    <th>{t('sda.pk.up_to_ol')}</th><th>{t('sda.pk.up_to_al')}</th><th>{t('sda.pk.al_streams')}</th>
                    {SDA_GRADES.map((g) => <th key={g}>{t('sda.pk.grade')} {g}</th>)}
                    <th>{t('sda.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {schools.length === 0 && (
                    <tr><td colSpan={12} className="text-muted" style={{ textAlign: 'center', padding: '1rem' }}>{t('sda.pk.empty_schools')}</td></tr>
                  )}
                  {schools.map((s) => (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>{t(`sda.type.${s.schoolType}`)}</td>
                      <td>{t(`sda.medium.${s.medium}`)}</td>
                      <td>{s.upToOl ? t('sda.yes') : t('sda.no')}</td>
                      <td>{s.upToAl ? t('sda.yes') : t('sda.no')}</td>
                      <td>{(s.alStreams || []).map((x: string) => t(`sda.stream.${x}`)).join(', ') || '—'}</td>
                      {[s.studentsGrade9, s.studentsGrade10, s.studentsGrade11, s.studentsGrade12, s.studentsGrade13].map((n, i) => (
                        <td key={i} className="numeric">{n ?? '—'}</td>
                      ))}
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="btn-secondary" aria-label={t('sda.edit')} onClick={() => openSchool(s)}><Pencil size={14} /></button>
                          <button type="button" className="btn-secondary" aria-label={t('sda.delete')} onClick={() => deleteSchool(s.id)}><Trash2 size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* 2. Vocational institutes */}
          <section id="institutes" className="panel" style={{ padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
              {sectionTitle(t('sda.pk.sec_institutes'))}
              <button type="button" className="btn-primary" onClick={() => openInstitute()} disabled={profile.noVocationalInstitute}>
                <Plus size={16} /> {t('sda.pk.add_institute')}
              </button>
            </div>
            <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', marginBottom: 10, fontSize: 14 }}>
              <input type="checkbox" checked={profile.noVocationalInstitute} onChange={(e) => toggleNoInstitute(e.target.checked)} />
              {t('sda.pk.no_institute')}
            </label>
            {!profile.noVocationalInstitute && (
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t('sda.pk.institute_name')}</th><th>{t('sda.pk.school_type')}</th><th>{t('sda.pk.tvec_reg_no')}</th>
                      <th>{t('sda.pk.medium')}</th><th>{t('sda.pk.courses')}</th><th>{t('sda.pk.dropouts')}</th><th>{t('sda.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {institutes.length === 0 && (
                      <tr><td colSpan={7} className="text-muted" style={{ textAlign: 'center', padding: '1rem' }}>{t('sda.pk.empty_institutes')}</td></tr>
                    )}
                    {institutes.map((i) => (
                      <tr key={i.id}>
                        <td>{i.name}</td>
                        <td>{t(`sda.type.${i.instituteType}`)}</td>
                        <td>{i.tvecRegNo || '—'}</td>
                        <td>{t(`sda.medium.${i.medium}`)}</td>
                        <td>
                          {(i.courses || []).length === 0 ? '—' : (i.courses as any[]).map((c, n) => (
                            <div key={n} style={{ fontSize: 12 }}>
                              {c.name} · {c.qualification === 'nvq' ? t('sda.pk.nvq') : t('sda.pk.non_nvq')} · {t(`sda.medium.${c.language}`)}
                              {c.duration ? ` · ${c.duration}` : ''}{c.startDate ? ` · ${c.startDate} → ${c.endDate || '…'}` : ''}
                            </div>
                          ))}
                        </td>
                        <td className="numeric">{i.dropoutsLastYear ?? '—'}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" className="btn-secondary" aria-label={t('sda.edit')} onClick={() => openInstitute(i)}><Pencil size={14} /></button>
                            <button type="button" className="btn-secondary" aria-label={t('sda.delete')} onClick={() => deleteInstitute(i.id)}><Trash2 size={14} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 3-6. Division information */}
          <section id="division" className="panel" style={{ padding: '1rem', display: 'grid', gap: 16 }}>
            <div>
              {sectionTitle(t('sda.pk.sec_industries'))}
              <div style={grid2}>
                {industryRows.map((r) => (
                  <div key={r.key}>
                    <label className="form-label">{t(r.label)}</label>
                    <input
                      className="input-field"
                      inputMode="numeric"
                      placeholder={t('sda.pk.ind_count_hint')}
                      disabled={profile.noIndustries}
                      value={profile.noIndustries ? '' : (profile[r.key] as string)}
                      onChange={(e) => digits(e.target.value) && setP(r.key, e.target.value as never)}
                    />
                  </div>
                ))}
              </div>
              <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 14 }}>
                <input
                  type="checkbox"
                  checked={profile.noIndustries}
                  onChange={(e) => {
                    setP('noIndustries', e.target.checked);
                    if (e.target.checked) setProfile((p) => ({ ...p, noIndustries: true, industriesLt50: '', industries50100: '', industries100500: '', industriesGt500: '' }));
                  }}
                />
                {t('sda.pk.ind_none')}
              </label>
            </div>

            <div>
              {sectionTitle(t('sda.pk.sec_self'))}
              <textarea className="input-field" rows={3} maxLength={4000} value={profile.selfEmploymentOpportunities} onChange={(e) => setP('selfEmploymentOpportunities', e.target.value)} />
            </div>

            <div style={grid2}>
              <div>
                {sectionTitle(t('sda.pk.sec_population'))}
                <input className="input-field" inputMode="numeric" value={profile.totalPopulation} onChange={(e) => digits(e.target.value) && setP('totalPopulation', e.target.value)} />
              </div>
              <div>
                {sectionTitle(t('sda.pk.sec_gn'))}
                <input className="input-field" inputMode="numeric" value={profile.gnDivisionCount} onChange={(e) => digits(e.target.value) && setP('gnDivisionCount', e.target.value)} />
                <div className="form-hint">{t('sda.pk.system_gn_count')}: {suggestedGn}</div>
              </div>
            </div>

            <ExtraQuestions target="sda_profile" saved={profileSaved} value={profileExtra} onChange={setProfileExtra} onEdit={() => setProfileMsg(null)} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button type="button" className="btn-primary" disabled={profileSaving} onClick={() => saveProfile()}>
                {profileSaving ? t('sda.saving') : t('sda.pk.save_profile')}
              </button>
              {profileMsg && (
                <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', color: '#047857', fontSize: 13 }}>
                  <CheckCircle2 size={14} /> {profileMsg}
                </span>
              )}
            </div>
          </section>

        </div>
      </div>

      {/* School modal */}
      {schoolModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-content" onSubmit={saveSchool} style={{ maxWidth: 680, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <strong>{schoolModal.id ? t('sda.pk.edit_school') : t('sda.pk.add_school')}</strong>
              <button type="button" className="btn-ghost" aria-label={t('sda.close')} onClick={() => setSchoolModal(null)}><X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
              {(() => {
                const f = schoolModal.form;
                const upd = (patch: Partial<SchoolForm>) => setSchoolModal({ ...schoolModal, form: { ...f, ...patch } });
                return (
                  <>
                    <div style={grid2}>
                      <div>
                        <label className="form-label">{t('sda.pk.school_type')} *</label>
                        <select className="select-field" value={f.schoolType} onChange={(e) => upd({ schoolType: e.target.value })}>
                          {SDA_SCHOOL_TYPES.map((x) => <option key={x} value={x}>{t(`sda.type.${x}`)}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="form-label">{t('sda.pk.medium')} *</label>
                        <select className="select-field" value={f.medium} onChange={(e) => upd({ medium: e.target.value })}>
                          {SDA_MEDIUMS.map((x) => <option key={x} value={x}>{t(`sda.medium.${x}`)}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="form-label">{t('sda.pk.school_name')} *</label>
                      <input className="input-field" maxLength={255} value={f.name} onChange={(e) => upd({ name: e.target.value })} required />
                    </div>
                    <div style={{ display: 'flex', gap: 20 }}>
                      <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                        <input type="checkbox" checked={f.upToOl} onChange={(e) => upd({ upToOl: e.target.checked })} /> {t('sda.pk.up_to_ol')}
                      </label>
                      <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                        <input type="checkbox" checked={f.upToAl} onChange={(e) => upd({ upToAl: e.target.checked })} /> {t('sda.pk.up_to_al')}
                      </label>
                    </div>
                    {f.upToAl && (
                      <div>
                        <div className="form-label">{t('sda.pk.al_streams')}</div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
                          {SDA_AL_STREAMS.map((s) => (
                            <label key={s} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 14 }}>
                              <input
                                type="checkbox"
                                checked={f.alStreams.includes(s)}
                                onChange={(e) => upd({ alStreams: e.target.checked ? [...f.alStreams, s] : f.alStreams.filter((x) => x !== s) })}
                              />
                              {t(`sda.stream.${s}`)}
                            </label>
                          ))}
                        </div>
                        {f.alStreams.includes('art') && (
                          <div style={{ marginTop: 8 }}>
                            <label className="form-label">{t('sda.pk.art_subjects')}</label>
                            <input className="input-field" maxLength={255} value={f.alArtSubjects} onChange={(e) => upd({ alArtSubjects: e.target.value })} />
                          </div>
                        )}
                        {f.alStreams.includes('vocational') && (
                          <div style={{ marginTop: 8 }}>
                            <label className="form-label">{t('sda.pk.vocational_subjects')}</label>
                            <input className="input-field" maxLength={255} value={f.alVocationalSubjects} onChange={(e) => upd({ alVocationalSubjects: e.target.value })} />
                          </div>
                        )}
                      </div>
                    )}
                    <div>
                      <div className="form-label">{t('sda.pk.students_by_grade')}</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 8 }}>
                        {SDA_GRADES.map((g) => (
                          <div key={g}>
                            <label className="form-hint">{t('sda.pk.grade')} {g}</label>
                            <input
                              className="input-field"
                              inputMode="numeric"
                              disabled={g >= 12 && !f.upToAl}
                              value={g >= 12 && !f.upToAl ? '' : f.grades[g]}
                              onChange={(e) => digits(e.target.value) && upd({ grades: { ...f.grades, [g]: e.target.value } })}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                );
              })()}
              <ExtraQuestions target="sda_school" recordId={schoolModal.id ?? undefined} saved={modalSaved} value={modalExtra} onChange={setModalExtra} />
              {modalError && <div role="alert" className="form-error">{modalError}</div>}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-secondary" onClick={() => setSchoolModal(null)}>{t('sda.cancel')}</button>
              <button type="submit" className="btn-primary" disabled={modalSaving}>{modalSaving ? t('sda.saving') : t('sda.save')}</button>
            </div>
          </form>
        </div>
      )}

      {/* Institute modal */}
      {instModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-content" onSubmit={saveInstitute} style={{ maxWidth: 760, width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <strong>{instModal.id ? t('sda.pk.edit_institute') : t('sda.pk.add_institute')}</strong>
              <button type="button" className="btn-ghost" aria-label={t('sda.close')} onClick={() => setInstModal(null)}><X size={16} /></button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 12 }}>
              {(() => {
                const f = instModal.form;
                const upd = (patch: Partial<InstituteForm>) => setInstModal({ ...instModal, form: { ...f, ...patch } });
                const updCourse = (idx: number, patch: Partial<CourseForm>) =>
                  upd({ courses: f.courses.map((c, i) => (i === idx ? { ...c, ...patch } : c)) });
                return (
                  <>
                    <div style={grid2}>
                      <div>
                        <label className="form-label">{t('sda.pk.school_type')} *</label>
                        <select className="select-field" value={f.instituteType} onChange={(e) => upd({ instituteType: e.target.value })}>
                          {SDA_INSTITUTE_TYPES.map((x) => <option key={x} value={x}>{t(`sda.type.${x}`)}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="form-label">{t('sda.pk.medium')} *</label>
                        <select className="select-field" value={f.medium} onChange={(e) => upd({ medium: e.target.value })}>
                          {SDA_MEDIUMS.map((x) => <option key={x} value={x}>{t(`sda.medium.${x}`)}</option>)}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="form-label">{t('sda.pk.institute_name')} *</label>
                      <input className="input-field" maxLength={255} value={f.name} onChange={(e) => upd({ name: e.target.value })} required />
                    </div>
                    <div style={grid2}>
                      <div>
                        <label className="form-label">{t('sda.pk.tvec_reg_no')}</label>
                        <input className="input-field" maxLength={100} value={f.tvecRegNo} onChange={(e) => upd({ tvecRegNo: e.target.value })} />
                      </div>
                      <div>
                        <label className="form-label">{t('sda.pk.dropouts')}</label>
                        <input className="input-field" inputMode="numeric" value={f.dropoutsLastYear} onChange={(e) => digits(e.target.value) && upd({ dropoutsLastYear: e.target.value })} />
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div className="form-label" style={{ margin: 0 }}>{t('sda.pk.courses')}</div>
                        <button type="button" className="btn-secondary" onClick={() => upd({ courses: [...f.courses, emptyCourse()] })}>
                          <Plus size={14} /> {t('sda.pk.add_course')}
                        </button>
                      </div>
                      {f.courses.map((c, idx) => (
                        <div key={idx} style={{ border: '1px solid var(--slate-200)', borderRadius: 'var(--radius-sm)', padding: 10, marginTop: 8, display: 'grid', gap: 8 }}>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <input className="input-field" style={{ flex: 1 }} placeholder={t('sda.pk.course_name')} aria-label={t('sda.pk.course_name')} maxLength={255} value={c.name} onChange={(e) => updCourse(idx, { name: e.target.value })} />
                            <button type="button" className="btn-secondary" aria-label={t('sda.delete')} onClick={() => upd({ courses: f.courses.filter((_, i) => i !== idx) })}><Trash2 size={14} /></button>
                          </div>
                          <select className="select-field" aria-label={t('sda.pk.stream')} value={c.vocationalStream} onChange={(e) => updCourse(idx, { vocationalStream: e.target.value })}>
                            <option value="">{t('sda.pk.stream')}</option>
                            {streams.map((x) => <option key={x.code} value={x.code}>{lang === 'si' ? x.labelSi : lang === 'ta' ? x.labelTa : x.labelEn}</option>)}
                          </select>
                          <div style={grid2}>
                            <select className="select-field" aria-label={t('sda.pk.qualification')} value={c.qualification} onChange={(e) => updCourse(idx, { qualification: e.target.value })}>
                              <option value="nvq">{t('sda.pk.nvq')}</option>
                              <option value="non_nvq">{t('sda.pk.non_nvq')}</option>
                            </select>
                            <select className="select-field" aria-label={t('sda.pk.language')} value={c.language} onChange={(e) => updCourse(idx, { language: e.target.value })}>
                              {(['sinhala', 'tamil', 'english'] as const).map((x) => <option key={x} value={x}>{t(`sda.medium.${x}`)}</option>)}
                            </select>
                            <input className="input-field" placeholder={t('sda.pk.duration')} aria-label={t('sda.pk.duration')} maxLength={100} value={c.duration} onChange={(e) => updCourse(idx, { duration: e.target.value })} />
                          </div>
                          <div style={grid2}>
                            <div>
                              <label className="form-hint">{t('sda.pk.start_date')}</label>
                              <input type="date" className="input-field" value={c.startDate} onChange={(e) => updCourse(idx, { startDate: e.target.value })} />
                            </div>
                            <div>
                              <label className="form-hint">{t('sda.pk.end_date')}</label>
                              <input type="date" className="input-field" min={c.startDate || undefined} value={c.endDate} onChange={(e) => updCourse(idx, { endDate: e.target.value })} />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
              <ExtraQuestions target="sda_institute" recordId={instModal.id ?? undefined} saved={modalSaved} value={modalExtra} onChange={setModalExtra} />
              {modalError && <div role="alert" className="form-error">{modalError}</div>}
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-secondary" onClick={() => setInstModal(null)}>{t('sda.cancel')}</button>
              <button type="submit" className="btn-primary" disabled={modalSaving}>{modalSaving ? t('sda.saving') : t('sda.save')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function SdaPethikadaPage() {
  const { t } = useLanguage();
  return (
    <SdaPage activePath="/sda/pethikada" title={t('sda.pk.title')} subtitle={t('sda.pk.subtitle')}>
      {({ reloadContext }) => <Pethikada reloadContext={reloadContext} />}
    </SdaPage>
  );
}
