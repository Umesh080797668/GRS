'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFeatures } from '../../lib/features';
import {
  AlertCircle,
  BarChart3,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  CopyCheck,
  Download,
  FileSpreadsheet,
  Globe,
  KeyRound,
  MapPin,
  HandHeart,
  Info,
  Loader2,
  PieChart,
  Printer,
  RefreshCw,
  TrendingUp,
  Users,
} from 'lucide-react';
import { FormResults } from '../../components/FormResults';
import { ExportApprovals, ExportTextPanel } from '../../components/ExportApproval';
import { useDialogs } from '../../components/Dialogs';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import SdaReportView from '../../components/sda/SdaReportView';
import PageHero from '../../components/PageHero';
import { ProgressReport, ReportHighlights, ReportKpis } from '../../components/ReportWidgets';

type ExportKind =
  | 'progress'
  | 'clients'
  | 'beneficiaries'
  | 'interests'
  | 'duplicates'
  | 'form_answers'
  | 'sda';
type ReportLang = 'en' | 'si' | 'ta';
type ExportFormat = 'xlsx' | 'csv';

interface AreaOption {
  id: string;
  name: string;
}

const KIND_STYLE = {
  progress: [TrendingUp, 'green'],
  clients: [Users, 'blue'],
  beneficiaries: [HandHeart, 'violet'],
  interests: [Compass, 'amber'],
  sda: [PieChart, 'blue'],
  duplicates: [CopyCheck, 'violet'],
  form_answers: [FileSpreadsheet, 'green'],
} as const;

const NO_ROWS: never[] = [];

const PRINTABLE_KINDS: Array<
  'progress' | 'beneficiaries' | 'interests' | 'duplicates'
> = ['progress', 'beneficiaries', 'interests', 'duplicates'];

export default function ReportsPage() {
  const { user, isLoading: authLoading } = useAuth();
  const features = useFeatures();
  const { lang: uiLang, t } = useLanguage();
  const { confirm } = useDialogs();

  const [kind, setKind] = useState<ExportKind>('progress');
  const [reportLang, setReportLang] = useState<ReportLang>('en');
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [includeDuplicates, setIncludeDuplicates] = useState(false);

  const [districts, setDistricts] = useState<AreaOption[]>([]);
  const [dsDivisions, setDsDivisions] = useState<AreaOption[]>([]);
  const [gnDivisions, setGnDivisions] = useState<AreaOption[]>([]);

  const [selectedDistrictId, setSelectedDistrictId] = useState('');
  const [selectedDsId, setSelectedDsId] = useState('');
  const [selectedGnId, setSelectedGnId] = useState('');

  const [preview, setPreview] = useState<any>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [jobs, setJobs] = useState<any[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [tab, setTab] = useState<'preview' | 'history' | 'approvals' | 'answers'>('preview');
  const [requesting, setRequesting] = useState(false);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [rejecting, setRejecting] = useState<any>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [delta, setDelta] = useState<number | null>(null);
  const previewSeq = useRef(0);

  // Sync default report language to UI language when loaded
  useEffect(() => {
    if (uiLang === 'en' || uiLang === 'si' || uiLang === 'ta') {
      setReportLang(uiLang);
    }
  }, [uiLang]);

  const role = user?.role || '';
  const canViewDuplicates = role === 'cdc_secretary' || role === 'super_admin';
  const canSelectDistrict =
    role === 'super_admin' || role === 'admin' || role === 'cg';
  const canSelectDs = canSelectDistrict || role === 'dc';
  const canSelectGn = canSelectDs || role === 'sda';
  const canApprove = canSelectGn;
  // Extra answers always cover the caller's whole area.
  const wholeArea = kind === 'form_answers';

  // Initialize fixed caller scope defaults
  useEffect(() => {
    if (!user) return;
    if (user.districtId && !canSelectDistrict) {
      setSelectedDistrictId(user.districtId);
    }
    if (user.dsId && !canSelectDs) {
      setSelectedDsId(user.dsId);
    }
    if (user.gnId && !canSelectGn) {
      setSelectedGnId(user.gnId);
    }
  }, [user, canSelectDistrict, canSelectDs, canSelectGn]);

  // Load district options if national scope
  useEffect(() => {
    if (!user || !canSelectDistrict) return;
    let active = true;
    api
      .getDistricts()
      .then((rows) => {
        if (!active) return;
        setDistricts(
          rows.map((r: any) => ({
            id: r.id,
            name:
              reportLang === 'si'
                ? r.nameSi || r.nameEn
                : reportLang === 'ta'
                  ? r.nameTa || r.nameEn
                  : r.nameEn,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user, canSelectDistrict, reportLang]);

  // Load DS divisions when district is chosen or DC scope active
  useEffect(() => {
    const effectiveDistrict = selectedDistrictId || user?.districtId || '';
    if (!user || !canSelectDs || !effectiveDistrict) {
      setDsDivisions([]);
      return;
    }
    let active = true;
    api
      .getDsDivisions(effectiveDistrict)
      .then((rows) => {
        if (!active) return;
        setDsDivisions(
          rows.map((r: any) => ({
            id: r.id,
            name:
              reportLang === 'si'
                ? r.nameSi || r.nameEn
                : reportLang === 'ta'
                  ? r.nameTa || r.nameEn
                  : r.nameEn,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user, canSelectDs, selectedDistrictId, reportLang]);

  // Load GN divisions when DS is chosen or SDA scope active
  useEffect(() => {
    const effectiveDs = selectedDsId || user?.dsId || '';
    if (!user || !canSelectGn || !effectiveDs) {
      setGnDivisions([]);
      return;
    }
    let active = true;
    api
      .getGnDivisions(effectiveDs)
      .then((rows) => {
        if (!active) return;
        setGnDivisions(
          rows.map((r: any) => ({
            id: r.id,
            name: `${r.gnNumber} - ${r.gnName}`,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user, canSelectGn, selectedDsId]);

  const activeFilters = useMemo(() => {
    const filters: Record<string, any> = {};
    if (kind === 'form_answers') return filters;
    if (canSelectDistrict && selectedDistrictId) {
      filters.districtId = selectedDistrictId;
    }
    if (canSelectDs && selectedDsId) {
      filters.dsId = selectedDsId;
    }
    if (canSelectGn && selectedGnId) {
      filters.gnId = selectedGnId;
    }
    if (kind === 'clients' && includeDuplicates) {
      filters.includeDuplicates = true;
    }
    return filters;
  }, [
    canSelectDistrict,
    canSelectDs,
    canSelectGn,
    selectedDistrictId,
    selectedDsId,
    selectedGnId,
    kind,
    includeDuplicates,
  ]);

  const loadJobs = useCallback(async () => {
    if (!user) return;
    setJobsLoading(true);
    try {
      const res = await api.listExports({ limit: 15 });
      setJobs(res.items || []);
    } catch (err: any) {
      setActionMessage({
        type: 'error',
        text: err?.message || 'Failed to load export jobs',
      });
    } finally {
      setJobsLoading(false);
    }
  }, [user]);

  const loadPreview = useCallback(async () => {
    if (!user) return;
    const seq = ++previewSeq.current;
    if (kind === 'clients' || kind === 'sda' || kind === 'form_answers') {
      // R2 has no preview; the SDA report renders its own live view
      setPreview(null);
      setPreviewError(null);
      return;
    }
    if (!PRINTABLE_KINDS.includes(kind)) return;

    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const data = await api.getReportPreview({
        kind,
        lang: reportLang,
        ...(canSelectDistrict && selectedDistrictId
          ? { districtId: selectedDistrictId }
          : {}),
        ...(canSelectDs && selectedDsId ? { dsId: selectedDsId } : {}),
        ...(canSelectGn && selectedGnId ? { gnId: selectedGnId } : {}),
      });
      if (seq === previewSeq.current) setPreview(data);
    } catch (err: any) {
      if (seq !== previewSeq.current) return;
      setPreview(null);
      setPreviewError(err?.message || 'Failed to load report preview');
    } finally {
      if (seq === previewSeq.current) setPreviewLoading(false);
    }
  }, [
    user,
    kind,
    reportLang,
    canSelectDistrict,
    canSelectDs,
    canSelectGn,
    selectedDistrictId,
    selectedDsId,
    selectedGnId,
  ]);

  useEffect(() => {
    if (!authLoading && user) {
      void loadJobs();
    }
  }, [authLoading, user, loadJobs]);

  useEffect(() => {
    if (!authLoading && user) {
      void loadPreview();
    }
  }, [authLoading, user, loadPreview]);

  const loadApprovals = useCallback(async () => {
    if (!user || !canApprove) return;
    try {
      const res = await api.listExportApprovals();
      setApprovals(res.items || []);
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Failed to load approval requests' });
    }
  }, [user, canApprove]);

  useEffect(() => {
    if (!authLoading && user) void loadApprovals();
  }, [authLoading, user, loadApprovals]);

  // Poll quickly while a job runs, slowly while somebody else has to act.
  const hasPendingJob = jobs.some(
    (j) => j.status === 'queued' || j.status === 'running',
  );
  const hasWaitingJob = jobs.some((j) => j.status === 'pending_approval');
  useEffect(() => {
    if (!hasPendingJob && !hasWaitingJob && !canApprove) return;
    const timer = setInterval(() => {
      // No polling while the browser tab is in the background.
      if (document.hidden) return;
      if (hasPendingJob || hasWaitingJob) void loadJobs();
      if (!hasPendingJob) void loadApprovals();
    }, hasPendingJob ? 4000 : 30000);
    return () => clearInterval(timer);
  }, [hasPendingJob, hasWaitingJob, canApprove, loadJobs, loadApprovals]);

  const handleGenerateExport = (e: React.FormEvent) => {
    e.preventDefault();
    if (kind === 'sda') return; // the SDA report is live + client-side Excel, not an export job
    setActionMessage(null);
    setRequesting(true);
  };

  const closeRequest = useCallback(() => setRequesting(false), []);
  const closeReject = useCallback(() => setRejecting(null), []);

  const sendRequest = async (reason: string) => {
    if (kind === 'sda') return;
    setSubmitting(true);
    try {
      await api.createExport({
        kind,
        reason,
        format,
        lang: reportLang,
        filters: activeFilters,
      });
      await loadJobs();
      setTab('history');
      setActionMessage({ type: 'info', text: t(role === 'super_admin' ? 'reports.export_started' : 'reports.request_sent') });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Export request failed' });
    } finally {
      setSubmitting(false);
      setRequesting(false);
    }
  };

  const decide = async (id: string, action: () => Promise<any>, doneKey: string) => {
    setDecidingId(id);
    try {
      await action();
      setActionMessage({ type: 'success', text: t(doneKey) });
    } catch (err: any) {
      setActionMessage({ type: 'error', text: err?.message || 'Request failed' });
    } finally {
      setDecidingId(null);
      setRejecting(null);
      void loadApprovals();
      void loadJobs();
    }
  };

  const handleApprove = async (item: any) => {
    const ok = await confirm({
      message: t('reports.approve_confirm').replace('{name}', item.requesterName || item.requesterCode),
      confirmLabel: t('reports.approve'),
    });
    if (ok) await decide(item.id, () => api.approveExport(item.id), 'reports.approved_notice');
  };

  // Each click is logged by the server, which returns a link that lasts two minutes.
  const handleDownload = async (jobId: string) => {
    // Opened before the await so that popup blockers allow it.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const { url } = await api.downloadExport(jobId);
      if (tab) tab.location.href = url;
      else window.location.assign(url);
    } catch (err: any) {
      tab?.close();
      setActionMessage({ type: 'error', text: err?.message || 'Download failed' });
      void loadJobs();
    }
  };

  const handlePrintPdf = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const formatTimestamp = (iso?: string | null) => {
    if (!iso) return '—';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString(
      reportLang === 'si' ? 'si-LK' : reportLang === 'ta' ? 'ta-LK' : 'en-GB',
      { timeZone: 'Asia/Colombo' },
    );
  };

  const summary = (kind === 'progress' || kind === 'beneficiaries') && !previewLoading ? preview?.summary ?? null : null;
  const rowLevel = selectedGnId || (selectedDsId || user?.dsId) ? 'other' : (selectedDistrictId || user?.districtId) ? 'ds' : 'district';

  // Change against the completion rate this browser saw last for the same area.
  useEffect(() => {
    if (!summary || !user) return;
    try {
      const key = `grs:report:${user.id}:${summary.areaId ?? ''}`;
      const seen = JSON.parse(localStorage.getItem(key) || 'null');
      const rate = Number(summary.completionRate) || 0;
      const previous: number | null = !seen ? null : seen.at === summary.refreshedAt ? seen.previous : seen.rate;
      localStorage.setItem(key, JSON.stringify({ at: summary.refreshedAt, rate, previous }));
      setDelta(previous === null ? null : rate - previous);
    } catch {
      setDelta(null);
    }
  }, [summary, user]);

  const statusBadgeStyle = (status: string) => {
    if (status === 'done') {
      return {
        bg: 'var(--success-bg)',
        color: 'var(--success-text)',
        border: 'var(--success-border)',
      };
    }
    if (status === 'failed' || status === 'rejected') {
      return {
        bg: 'var(--danger-bg)',
        color: 'var(--danger-text)',
        border: 'var(--danger-border)',
      };
    }
    if (status === 'expired') {
      return {
        bg: 'var(--bg-subtle)',
        color: 'var(--text-muted)',
        border: 'var(--border-default)',
      };
    }
    return {
      bg: 'var(--warning-bg)',
      color: 'var(--warning-text)',
      border: 'var(--warning-border)',
    };
  };

  return (
    <Shell activePath="/reports">
      <div className="page-container dash">
        <PageHero icon={<BarChart3 size={40} strokeWidth={3} />} current={t('nav.reports')} title={t('reports.title')} description={t('reports.subtitle')}>
          {tab === 'preview' && PRINTABLE_KINDS.includes(kind as any) && kind !== 'duplicates' && (
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={previewLoading || !preview}
              className="rp-btn page-hero-btn"
            >
              <Printer size={18} />
              {t('reports.btn_print_pdf')}
            </button>
          )}
        </PageHero>

        {/* Report Configuration Form */}
        <form
          id="report-form"
          onSubmit={handleGenerateExport}
          className="dash-card rp-form no-print"
        >
          <fieldset className="rp-kinds">
            <legend>{t('reports.kind_label')}</legend>
            {([
              'progress',
              'clients',
              'beneficiaries',
              'interests',
              ...(role === 'sda' || role === 'super_admin' ? ['sda'] : []),
              ...(canViewDuplicates ? ['duplicates'] : []),
              'form_answers',
            ] as ExportKind[]).map((k) => {
              const [Icon, tone] = KIND_STYLE[k];
              return (
                <label key={k} className={kind === k ? 'on' : undefined}>
                  <input type="radio" name="report-kind" value={k} checked={kind === k} onChange={() => { setKind(k); setTab('preview'); }} />
                  <span className="rp-kind-text">
                    <Icon size={18} className={`rp-tone-${tone}`} />
                    {t(`reports.kind_${k}`)}
                  </span>
                </label>
              );
            })}
          </fieldset>
          <div className="rp-filters">
            <div className="dash-field">
              <label
                htmlFor="report-lang-select">
                {t('reports.lang_label')}
              </label>
              <span className="rp-select"><Globe size={17} />
                <select
                  id="report-lang-select"
                  value={reportLang}
                  onChange={(e) => setReportLang(e.target.value as ReportLang)}
                >
                  <option value="en">{t('reports.lang_en')}</option>
                  <option value="si">{t('reports.lang_si')}</option>
                  <option value="ta">{t('reports.lang_ta')}</option>
                </select>
              </span>
            </div>

            {kind !== 'sda' && (
              <div className="dash-field">
                <label
                  htmlFor="report-format-select">
                  {t('reports.format_label')}
                </label>
                <span className="rp-select"><FileSpreadsheet size={17} />
                  <select
                    id="report-format-select"
                    value={format}
                    onChange={(e) => setFormat(e.target.value as ExportFormat)}
                  >
                    <option value="xlsx">{t('reports.format_xlsx')}</option>
                    <option value="csv">{t('reports.format_csv')}</option>
                  </select>
                </span>
              </div>
            )}

            {canSelectDistrict && !wholeArea && (
              <div className="dash-field">
                <label
                  htmlFor="report-district-select">
                  {t('reports.filter_district')}
                </label>
                <span className="rp-select"><KeyRound size={17} />
                  <select
                    id="report-district-select"
                    value={selectedDistrictId}
                    onChange={(e) => {
                      setSelectedDistrictId(e.target.value);
                      setSelectedDsId('');
                      setSelectedGnId('');
                    }}
                  >
                    <option value="">{t('reports.filter_all')}</option>
                    {districts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </span>
              </div>
            )}

            {canSelectDs && !wholeArea && (
              <div className="dash-field">
                <label
                  htmlFor="report-ds-select">
                  {t('reports.filter_ds')}
                </label>
                <span className="rp-select"><Building2 size={17} />
                  <select
                    id="report-ds-select"
                    value={selectedDsId}
                    onChange={(e) => {
                      setSelectedDsId(e.target.value);
                      setSelectedGnId('');
                    }}
                  >
                    <option value="">{t('reports.filter_all')}</option>
                    {dsDivisions.map((ds) => (
                      <option key={ds.id} value={ds.id}>
                        {ds.name}
                      </option>
                    ))}
                  </select>
                </span>
              </div>
            )}

            {canSelectGn && !wholeArea && kind !== 'sda' && (
              <div className="dash-field">
                <label
                  htmlFor="report-gn-select">
                  {t('reports.filter_gn')}
                </label>
                <span className="rp-select"><Users size={17} />
                  <select
                    id="report-gn-select"
                    value={selectedGnId}
                    onChange={(e) => setSelectedGnId(e.target.value)}
                  >
                    <option value="">{t('reports.filter_all')}</option>
                    {gnDivisions.map((gn) => (
                      <option key={gn.id} value={gn.id}>
                        {gn.name}
                      </option>
                    ))}
                  </select>
                </span>
              </div>
            )}
          </div>

          <div className="rp-actions">
            {kind === 'clients' && (
              <label>
                <input
                  type="checkbox"
                  checked={includeDuplicates}
                  onChange={(e) => setIncludeDuplicates(e.target.checked)}
                />
                {t('reports.include_duplicates')}
              </label>
            )}
            <span className="rp-note"><Info size={14} />{t('reports.b6_notice')}</span>
            {kind !== 'sda' && features.export && (
              <button type="submit" disabled={submitting} className="rp-btn primary">
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                {submitting ? t('reports.btn_exporting') : t('reports.btn_export')}
              </button>
            )}
          </div>
        </form>

        {actionMessage && (
          <div
            className="panel no-print"
            style={{
              padding: '12px 16px',
              marginBottom: '18px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '13px',
              borderColor:
                actionMessage.type === 'error'
                  ? 'var(--danger-border)'
                  : actionMessage.type === 'success'
                    ? 'var(--success-border)'
                    : 'var(--info-border)',
              background:
                actionMessage.type === 'error'
                  ? 'var(--danger-bg)'
                  : actionMessage.type === 'success'
                    ? 'var(--success-bg)'
                    : 'var(--info-bg)',
            }}
          >
            {actionMessage.type === 'error' ? (
              <AlertCircle size={16} />
            ) : actionMessage.type === 'success' ? (
              <CheckCircle2 size={16} />
            ) : (
              <Clock size={16} />
            )}
            <span>{actionMessage.text}</span>
          </div>
        )}

        {summary && <ReportKpis summary={summary} delta={delta} />}

        <div className="rp-tabs no-print" role="tablist">
          {(['preview', 'history', ...(canApprove ? ['approvals' as const] : []), 'answers'] as const).map((key) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
              {t(key === 'preview' ? 'reports.preview_section' : key === 'history' ? 'reports.jobs_section' : key === 'approvals' ? 'reports.approvals_section' : 'dash.answers')}
              {key === 'approvals' && approvals.length > 0 && <strong> ({approvals.length})</strong>}
              {key === 'history' && hasPendingJob && <Loader2 size={13} className="animate-spin" />}
            </button>
          ))}
        </div>

        <div role="tabpanel" className={tab === 'preview' ? undefined : 'dash-off'}>
          {/* M7.2 Print-Ready Report Sheet (PDF output via Browser Print / @media print) */}
          {kind === 'sda' ? (
            <section
              lang={reportLang}
              className={`panel printable-report-sheet lang-${reportLang}`}
              style={{ padding: '20px 22px', marginBottom: '22px' }}
            >
              <SdaReportView
                lang={reportLang}
                districtId={canSelectDistrict ? selectedDistrictId || undefined : undefined}
                dsId={canSelectDs ? selectedDsId || undefined : undefined}
              />
            </section>
          ) : (
            <section
              lang={reportLang}
              className={`panel printable-report-sheet lang-${reportLang}`}
              style={{ padding: '20px 22px' }}
            >
              <div className="rp-head no-print">
                <h2 className="cp-title">
                  <MapPin size={20} />
                  {t('reports.preview_section')}
                </h2>
                {kind !== 'clients' && kind !== 'form_answers' && (
                  <button type="button" onClick={loadPreview} disabled={previewLoading} className="rp-btn small">
                    <RefreshCw size={13} />
                    {t('reports.btn_refresh_preview')}
                  </button>
                )}
              </div>

              {kind === 'clients' || kind === 'form_answers' ? (
                <div
                  className="no-print"
                  style={{
                    padding: '18px',
                    borderRadius: '8px',
                    background: 'var(--bg-subtle)',
                    fontSize: '13px',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {t(kind === 'clients' ? 'reports.r2_no_preview' : 'reports.form_answers_notice')}
                </div>
              ) : previewLoading ? (
                <div style={{ padding: '24px', textAlign: 'center' }}>
                  <Loader2 size={22} className="spin" />
                </div>
              ) : previewError ? (
                <div
                  style={{
                    padding: '14px',
                    color: 'var(--danger-text)',
                    background: 'var(--danger-bg)',
                    borderRadius: '6px',
                    fontSize: '13px',
                  }}
                >
                  {previewError}
                </div>
              ) : preview ? (
                <div>
                  {/* Official Print Header */}
                  <div
                    style={{
                      borderBottom: '2px solid #004d40',
                      paddingBottom: '12px',
                      marginBottom: '16px',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-end',
                      gap: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontSize: '11px',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                          color: '#475569',
                          fontWeight: 600,
                        }}
                      >
                        {t('reports.print_gov_header')}
                      </div>
                      <div
                        style={{
                          fontSize: '17px',
                          fontWeight: 700,
                          color: '#0f172a',
                          marginTop: '2px',
                        }}
                      >
                        {preview.title}
                      </div>
                      <div style={{ fontSize: '12px', color: '#475569' }}>
                        {t('reports.print_campaign_title')}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: '12px', color: '#475569' }}>
                      <div>
                        <strong>{t('reports.print_generated_at')}:</strong>{' '}
                        {preview.generatedAt}
                      </div>
                      <div>
                        <strong>{t('reports.print_language')}:</strong>{' '}
                        {reportLang.toUpperCase()}
                      </div>
                    </div>
                  </div>

                  {(kind === 'progress' || kind === 'beneficiaries') &&
                    preview.summary && (
                      <ProgressReport
                        kind={kind}
                        lang={reportLang}
                        summary={preview.summary}
                        rows={preview.rows || NO_ROWS}
                        level={rowLevel}
                        districtId={selectedDistrictId || user?.districtId}
                      />
                    )}

                  {/* R4 Interests Table */}
                  {kind === 'interests' && (
                    <div style={{ overflowX: 'auto' }}>
                      <p
                        className="text-muted"
                        style={{ fontSize: '12px', marginBottom: '10px' }}
                      >
                        {t('reports.summary_clients')}:{' '}
                        <strong className="tabular-nums">
                          {preview.totalClients ?? 0}
                        </strong>
                      </p>
                      <table
                        className="data-table report-print-table"
                        style={{ width: '100%', borderCollapse: 'collapse' }}
                      >
                        <thead>
                          <tr>
                            <th align="left">{t('reports.tbl_category')}</th>
                            <th align="left">{t('reports.tbl_code')}</th>
                            <th align="left">{t('reports.tbl_label')}</th>
                            <th align="right">{t('reports.tbl_clients')}</th>
                            <th align="right">{t('reports.tbl_share')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(preview.rows || []).map((r: any, i: number) => (
                            <tr key={`${r.category}-${r.code}-${i}`}>
                              <td>{r.categoryLabel}</td>
                              <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>
                                {r.code}
                              </td>
                              <td>{r.label}</td>
                              <td className="numeric" align="right">
                                {r.clientsCount}
                              </td>
                              <td className="numeric" align="right">
                                {r.sharePercent}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* R5 Duplicates Table */}
                  {kind === 'duplicates' && (
                    <div style={{ overflowX: 'auto' }}>
                      <table
                        className="data-table report-print-table"
                        style={{ width: '100%', borderCollapse: 'collapse' }}
                      >
                        <thead>
                          <tr>
                            <th align="right">{t('reports.tbl_score')}</th>
                            <th align="left">{t('reports.tbl_tier')}</th>
                            <th align="left">{t('reports.col_status')}</th>
                            <th align="left">{t('reports.tbl_client_a')}</th>
                            <th align="left">{t('reports.tbl_client_b')}</th>
                            <th align="left">{t('reports.tbl_signals')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(preview.rows || []).map((r: any) => (
                            <tr key={r.candidate_id}>
                              <td className="numeric" align="right">
                                {r.score}
                              </td>
                              <td>{r.classification}</td>
                              <td>{r.status}</td>
                              <td>
                                {r.client_a_name} ({r.client_a_house_no})
                              </td>
                              <td>
                                {r.client_b_name} ({r.client_b_house_no})
                              </td>
                              <td>{r.reasons}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Print-only B6 template footer */}
                  <div
                    className="print-only-footer"
                    style={{
                      display: 'none',
                      marginTop: '18px',
                      paddingTop: '8px',
                      borderTop: '1px solid #cbd5e1',
                      fontSize: '10px',
                      color: '#64748b',
                    }}
                  >
                    {t('reports.b6_notice')} · {preview.generatedAt} · {user?.fullName} ({user?.userCode})
                  </div>
                </div>
              ) : null}
            </section>
          )}

        </div>

        {/* Export Jobs History & Private 24h Signed URLs */}
        <section role="tabpanel" className={`dash-card no-print${tab === 'history' ? '' : ' dash-off'}`}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '12px',
            }}
          >
            <h2 style={{ fontSize: '15px', fontWeight: 700 }}>
              {t('reports.jobs_section')}
            </h2>
            <button
              type="button"
              onClick={loadJobs}
              disabled={jobsLoading}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-subtle)',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              <RefreshCw size={13} />
              {t('reports.btn_refresh_preview')}
            </button>
          </div>

          {jobs.length === 0 ? (
            <p className="text-muted" style={{ fontSize: '13px' }}>
              {t('reports.jobs_empty')}
            </p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table
                className="data-table"
                style={{ width: '100%', borderCollapse: 'collapse' }}
              >
                <thead>
                  <tr>
                    <th align="left">{t('reports.col_kind')}</th>
                    <th align="left">{t('reports.col_format')}</th>
                    <th align="left">{t('reports.col_lang')}</th>
                    <th align="left">{t('reports.col_status')}</th>
                    <th align="left">{t('reports.col_reason')}</th>
                    <th align="left">{t('reports.col_decision')}</th>
                    <th align="left">{t('reports.col_created')}</th>
                    <th align="left">{t('reports.col_expires')}</th>
                    <th align="right">{t('reports.col_action')}</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job) => {
                    const badge = statusBadgeStyle(job.status);
                    return (
                      <tr key={job.id}>
                        <td style={{ fontWeight: 600 }}>{job.kind}</td>
                        <td style={{ textTransform: 'uppercase' }}>
                          {job.format}
                        </td>
                        <td style={{ textTransform: 'uppercase' }}>
                          {job.lang}
                        </td>
                        <td>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '2px 8px',
                              borderRadius: '9999px',
                              fontSize: '11px',
                              fontWeight: 600,
                              background: badge.bg,
                              color: badge.color,
                              border: `1px solid ${badge.border}`,
                            }}
                          >
                            {t(`reports.status_${job.status}`)}
                          </span>
                        </td>
                        <td style={{ fontSize: '12px', maxWidth: '220px', whiteSpace: 'pre-wrap' }}>
                          {job.reason || '—'}
                          {user?.role === 'super_admin' && job.requestedBy !== user.id && (
                            <div className="text-muted">{job.requesterName}</div>
                          )}
                        </td>
                        <td style={{ fontSize: '12px', maxWidth: '220px' }}>
                          {job.approvalExempt ? t('reports.approval_not_required') : job.approverName || '—'}
                          {job.rejectionNote && <div>{job.rejectionNote}</div>}
                          {job.fileSha256 && (
                            <div className="text-muted" title={job.fileSha256}>SHA-256 {job.fileSha256.slice(0, 12)}…</div>
                          )}
                        </td>
                        <td style={{ fontSize: '12px' }}>
                          {formatTimestamp(job.createdAt)}
                        </td>
                        <td style={{ fontSize: '12px' }}>
                          {formatTimestamp(job.expiresAt)}
                        </td>
                        <td align="right">
                          {features.export && job.status === 'done' && (job.requestedBy === user?.id || role === 'super_admin') ? (
                            <button
                              type="button"
                              onClick={() => void handleDownload(job.id)}
                              style={{
                                border: 'none',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '5px 10px',
                                borderRadius: '6px',
                                background: 'var(--primary)',
                                color: '#ffffff',
                                fontSize: '12px',
                                fontWeight: 600,
                                textDecoration: 'none',
                              }}
                            >
                              <Download size={13} />
                              {t('reports.download')}
                            </button>
                          ) : (
                            <span className="text-muted" style={{ fontSize: '12px' }}>
                              {job.error ? job.error : '—'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        {tab === 'approvals' && canApprove && (
          <section role="tabpanel" className="dash-card no-print">
            <ExportApprovals
              items={approvals}
              busyId={decidingId}
              formatTime={formatTimestamp}
              onApprove={(item) => void handleApprove(item)}
              onReject={setRejecting}
            />
          </section>
        )}
        {tab === 'answers' && <FormResults />}
        {requesting && (
          <ExportTextPanel
            title={t('reports.request_title')}
            label={t('reports.reason_label')}
            hint={t(role === 'super_admin' ? 'reports.reason_hint_exempt' : 'reports.reason_hint')}
            submitLabel={t('reports.send_request')}
            minLength={10}
            busy={submitting}
            onSubmit={(reason) => void sendRequest(reason)}
            onClose={closeRequest}
          />
        )}
        {rejecting && (
          <ExportTextPanel
            title={t('reports.reject_title')}
            label={t('reports.reject_label')}
            hint={t('reports.reject_hint')}
            submitLabel={t('reports.reject')}
            minLength={3}
            busy={decidingId !== null}
            danger
            onSubmit={(note) => void decide(rejecting.id, () => api.rejectExport(rejecting.id, note), 'reports.rejected_notice')}
            onClose={closeReject}
          />
        )}

        {kind !== 'sda' && (
          <ReportHighlights formId="report-form" summary={summary} rows={preview?.rows || NO_ROWS} level={rowLevel} lang={reportLang} />
        )}
      </div>
    </Shell>
  );
}
