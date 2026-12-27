'use client';

import { useEffect, useRef, useState } from 'react';
import Shell from '../../components/Shell';
import dynamic from 'next/dynamic';
import DataTable, { type Column } from '../../components/DataTable';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import {
  getAreaScopeLocks,
  loadScopedAreaLists,
  resolveProgressAreaQuery,
} from '../../lib/area-scope';
import { formatDate } from '../../lib/utils';
import { RefreshCw, AlertTriangle, CheckCircle } from 'lucide-react';
import PageHeader from '../../components/PageHeader';

// The map and its boundary code load after the figures are on screen.
const SriLankaExplorer = dynamic(() => import('../../components/SriLankaExplorer'), {
  ssr: false,
  loading: () => <div className="dash-card dash-skeleton" style={{ height: 420 }} />,
});

export default function ProgressPage() {
  const { t, language } = useLanguage();
  const { user, isLoading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [stats, setStats] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [scopeReady, setScopeReady] = useState(false);

  // Area filtering
  const [districts, setDistricts] = useState<any[]>([]);
  const [dsDivisions, setDsDivisions] = useState<any[]>([]);
  const [gnDivisions, setGnDivisions] = useState<any[]>([]);
  const [selectedDistrict, setSelectedDistrict] = useState<string>('');
  const [selectedDs, setSelectedDs] = useState<string>('');
  const [selectedGn, setSelectedGn] = useState<string>('');
  const fetchSeqRef = useRef(0);

  const areaLocks = getAreaScopeLocks(user?.role);

  // District / DS names follow the dashboard language; GN names are single-language, so show "code — name".
  const areaName = (item: any) => {
    if (!item) return '';
    if (language === 'si' && item.nameSi) return item.nameSi;
    if (language === 'ta' && item.nameTa) return item.nameTa;
    return item.nameEn || item.name || '';
  };
  const gnLabel = (gn: any) => {
    const code = gn.gnNumber || gn.gnCode || '';
    const name = gn.gnName || gn.nameEn || gn.name || '';
    return code && name ? `${code} — ${name}` : name || code;
  };

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    setScopeReady(false);

    (async () => {
      try {
        const res = await loadScopedAreaLists(api, user);
        if (cancelled) return;
        setDistricts(res.districts);
        setDsDivisions(res.dsDivisions);
        setGnDivisions(res.gnDivisions);
        setSelectedDistrict(res.selectedDistrict);
        setSelectedDs(res.selectedDs);
        setSelectedGn(res.selectedGn);
      } catch (err) {
        console.error(err);
      } finally {
        if (!cancelled) {
          setScopeReady(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, user?.id, user?.role, user?.districtId, user?.dsId, user?.gnId]);

  async function handleDistrictChange(distId: string) {
    if (areaLocks.isDistrictLocked) return;
    setSelectedDistrict(distId);
    setSelectedDs('');
    setSelectedGn('');
    setDsDivisions([]);
    setGnDivisions([]);
    if (distId) {
      try {
        const dsList = await api.getDsDivisions(distId);
        setDsDivisions(dsList);
      } catch (err) {
        console.error(err);
      }
    }
  }

  async function handleDsChange(dsId: string) {
    if (areaLocks.isDsLocked) return;
    setSelectedDs(dsId);
    setSelectedGn('');
    setGnDivisions([]);
    if (dsId) {
      try {
        const gnList = await api.getGnDivisions(dsId);
        setGnDivisions(gnList);
      } catch (err) {
        console.error(err);
      }
    }
  }

  const fetchStats = async (forceRefresh = false) => {
    if (authLoading || !user || !scopeReady) return;
    const seq = ++fetchSeqRef.current;
    try {
      const { areaType, areaId } = resolveProgressAreaQuery(
        user.role,
        selectedDistrict,
        selectedDs,
        selectedGn,
      );

      const res = await api.getProgressStats(areaType, areaId, forceRefresh);
      if (seq !== fetchSeqRef.current) return;
      setStats(res);
      setError(null);
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      setError(err.message || 'Failed to load progress metrics.');
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  };

  useEffect(() => {
    if (!authLoading && user && scopeReady) {
      fetchStats();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id, user?.role, scopeReady, selectedDistrict, selectedDs, selectedGn]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    await fetchStats(true);
  };

  const summary = stats?.summary || {
    housesAssigned: 0,
    housesStarted: 0,
    housesDone: 0,
    completionRate: 0,
    clientsCount: 0,
    epfCount: 0,
    etfCount: 0,
    aswesumaCount: 0,
    samurdhiCount: 0,
    specialNeedsCount: 0,
  };

  const breakdown: any[] = stats?.breakdown || [];
  const dirtyTeamsCount: number = stats?.dirtyTeamsCount ?? 0;
  const refreshedAt: string = stats?.refreshedAt || '';

  const count = (n?: number) => (n || 0).toLocaleString();
  const share = (n: number) => (summary.housesAssigned ? Math.min((n / summary.housesAssigned) * 100, 100) : 0);
  const rate = Number(summary.completionRate || 0);
  const funnel = [
    ['progress.houses_assigned', summary.housesAssigned],
    ['progress.houses_started', summary.housesStarted],
    ['progress.houses_done', summary.housesDone],
  ] as const;
  const tiles = [
    ['progress.clients_surveyed', summary.clientsCount],
    ['progress.epf_etf', (summary.epfCount || 0) + (summary.etfCount || 0)],
    ['progress.aswesuma', summary.aswesumaCount],
    ['progress.samurdhi', summary.samurdhiCount],
    ['progress.special_needs', summary.specialNeedsCount],
  ] as const;

  const columns: Column<any>[] = [
    { key: 'name', label: t('dash.area'), value: (r) => [r.name, r.nameSi].filter(Boolean).join(' '), render: (r) => <strong>{r.name}{r.nameSi ? <small> ({r.nameSi})</small> : null}</strong> },
    { key: 'assigned', label: t('progress.houses_assigned'), numeric: true, value: (r) => r.housesAssigned || 0, render: (r) => count(r.housesAssigned) },
    { key: 'started', label: t('progress.houses_started'), numeric: true, value: (r) => r.housesStarted || 0, render: (r) => count(r.housesStarted) },
    { key: 'done', label: t('progress.houses_done'), numeric: true, value: (r) => r.housesDone || 0, render: (r) => count(r.housesDone) },
    {
      key: 'rate', label: t('progress.completion_rate'), numeric: true, value: (r) => Number(r.completionRate || 0), render: (r) => (
        <span className="dash-meter"><i><b style={{ width: `${Math.min(Number(r.completionRate || 0), 100)}%` }} /></i>{Number(r.completionRate || 0).toFixed(1)}%</span>
      )
    },
    { key: 'clients', label: t('progress.clients_surveyed'), numeric: true, value: (r) => r.clientsCount || 0, render: (r) => count(r.clientsCount) },
  ];

  return (
    <Shell>
      <div className="dash">
        <PageHeader title={t('progress.title')} description={<>{t('progress.refreshed_at')}: <strong>{formatDate(refreshedAt)}</strong></>}>
          {stats && dirtyTeamsCount === 0 && (
            <span id="sync-health" className="dash-pill ok"><CheckCircle size={14} />{t('sync_health.all_clean')}</span>
          )}
          <button onClick={handleManualRefresh} disabled={refreshing} className="btn-secondary">
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            <span>{t('progress.refresh_btn')}</span>
          </button>
        </PageHeader>

        {error && <p role="alert" className="dash-alert bad"><AlertTriangle size={16} />{error}</p>}
        {dirtyTeamsCount > 0 && (
          <p id="sync-health" className="dash-alert warn"><AlertTriangle size={16} />{t('sync_health.dirty_teams')}: {dirtyTeamsCount}</p>
        )}

        <div className="dash-bar" role="group" aria-label={t('progress.scope.title')}>
          <label className="dash-field">
            <span>{t('progress.scope.district')}</span>
            <select
              id="progress-scope-district"


              value={selectedDistrict}
              onChange={(e) => handleDistrictChange(e.target.value)}
              disabled={areaLocks.isDistrictLocked}
            >
              <option value="">
                {areaLocks.isDistrictLocked
                  ? t('progress.scope.assigned_district')
                  : `${t('progress.scope.all_districts')}${districts.length > 0 ? ` (${districts.length})` : ''}`}
              </option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>
                  {areaName(d)}
                </option>
              ))}
            </select>
          </label>
          <label className="dash-field">
            <span>{t('progress.scope.ds_division')}</span>
            <select
              id="progress-scope-ds"


              value={selectedDs}
              onChange={(e) => handleDsChange(e.target.value)}
              disabled={!selectedDistrict || dsDivisions.length === 0 || areaLocks.isDsLocked}
            >
              <option value="">
                {areaLocks.isDsLocked
                  ? t('progress.scope.assigned_ds')
                  : `${t('progress.scope.all_ds')}${dsDivisions.length > 0 ? ` (${dsDivisions.length})` : ''}`}
              </option>
              {dsDivisions.map((ds) => (
                <option key={ds.id} value={ds.id}>
                  {areaName(ds)}
                </option>
              ))}
            </select>
          </label>
          <label className="dash-field">
            <span>{t('progress.scope.gn_division')}</span>
            <select
              id="progress-scope-gn"


              value={selectedGn}
              onChange={(e) => setSelectedGn(e.target.value)}
              disabled={!selectedDs || gnDivisions.length === 0 || (areaLocks.isGnLocked && gnDivisions.length <= 1)}
            >
              <option value="">
                {areaLocks.isGnLocked
                  ? t('progress.scope.assigned_gn')
                  : `${t('progress.scope.all_gn')}${gnDivisions.length > 0 ? ` (${gnDivisions.length})` : ''}`}
              </option>
              {gnDivisions.map((gn) => (
                <option key={gn.id} value={gn.id}>
                  {gnLabel(gn)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className={`dash-summary${loading && !stats ? ' dash-skeleton' : ''}`}>
          <section className="dash-card dash-hero">
            <h2>{t('progress.completion_rate')}</h2>
            <div className="dash-figure">{rate.toFixed(1)}%</div>
            {funnel.map(([key, value]) => (
              <div key={key} className="dash-funnel">
                <span>{t(key)}</span><strong>{count(value)}</strong>
                <i><b style={{ width: `${share(value)}%` }} /></i>
              </div>
            ))}
          </section>
          <dl className="dash-tiles">
            {tiles.map(([key, value]) => (
              <div key={key}><dt>{t(key)}</dt><dd>{count(value)}</dd></div>
            ))}
          </dl>
        </div>

        {user && user.role !== 'team_member' && <SriLankaExplorer />}

        <DataTable
          title={t('progress.breakdown_title')}
          rows={breakdown}
          columns={columns}
          rowKey={(r) => String(r.areaId ?? r.id ?? r.name)}
          empty={loading ? t('dash.loading') : t('dash.empty')}
          initialSort={{ key: 'assigned', desc: true }}
        />
      </div>
    </Shell>
  );
}
