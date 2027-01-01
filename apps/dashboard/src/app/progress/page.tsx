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
import {
  RefreshCw, AlertTriangle, CheckCircle, BarChart3, Home, Users, Filter, Trophy, Lightbulb,
  ArrowRight, ArrowUp, ArrowDown, List, LayoutGrid,
} from 'lucide-react';
import PageHeader from '../../components/PageHeader';
import { provinceOf } from '../../lib/provinces';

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
  const [mapRefreshKey, setMapRefreshKey] = useState(0);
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
  const [layout, setLayout] = useState<'table' | 'grid'>('table');
  const [allRegions, setAllRegions] = useState(false);
  const [delta, setDelta] = useState<number | null>(null);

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
      // Compare with the figure this browser saw at the previous server update.
      try {
        const key = `grs:progress:${user.id}:${areaType ?? ''}:${areaId ?? ''}`;
        const seen = JSON.parse(localStorage.getItem(key) || 'null');
        const now = Number(res?.summary?.completionRate || 0);
        const previous: number | null = !seen ? null : seen.at === res?.refreshedAt ? seen.previous : seen.rate;
        localStorage.setItem(key, JSON.stringify({ at: res?.refreshedAt, rate: now, previous }));
        setDelta(previous === null ? null : now - previous);
      } catch {
        setDelta(null);
      }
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
    setMapRefreshKey((key) => key + 1);
    await fetchStats(true);
  };

  function clearFilters() {
    if (!areaLocks.isDistrictLocked) void handleDistrictChange('');
    else if (!areaLocks.isDsLocked) void handleDsChange('');
    else if (!areaLocks.isGnLocked) setSelectedGn('');
  }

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
  const share = (n: number) => (summary.housesAssigned ? (n / summary.housesAssigned) * 100 : 0);
  const rate = Number(summary.completionRate || 0);
  const tiles = [
    ['progress.epf_etf', `${count(summary.epfCount)} / ${count(summary.etfCount)}`],
    ['progress.aswesuma', summary.aswesumaCount],
    ['progress.samurdhi', summary.samurdhiCount],
    ['progress.special_needs', summary.specialNeedsCount],
  ] as const;
  const rates = new Map<string, number>(breakdown.map((r) => [r.id, Number(r.completionRate || 0)]));

  // Country view groups districts into provinces; narrower views rank the areas themselves.
  const groups = new Map<string, { name: string; assigned: number; done: number }>();
  for (const row of breakdown) {
    const province = selectedDistrict ? undefined : provinceOf(row.name || '');
    const name = province ? province[language as 'en' | 'si' | 'ta'] ?? province.en : areaName({ ...row, nameEn: row.name });
    const group = groups.get(name) ?? { name, assigned: 0, done: 0 };
    group.assigned += row.housesAssigned || 0;
    group.done += row.housesDone || 0;
    groups.set(name, group);
  }
  const ranked = [...groups.values()]
    .map((g) => ({ ...g, rate: g.assigned ? (g.done / g.assigned) * 100 : 0 }))
    .sort((a, b) => b.rate - a.rate || b.assigned - a.assigned);
  const best = ranked[0];

  /** Narrows the filters to a row's area, when the filters offer it. */
  const drill = (id: string) => {
    if (districts.some((d) => d.id === id)) return () => void handleDistrictChange(id);
    if (dsDivisions.some((d) => d.id === id)) return () => void handleDsChange(id);
    if (gnDivisions.some((g) => g.id === id)) return () => setSelectedGn(id);
    return null;
  };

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
    {
      key: 'action', label: t('progress.action'), value: () => '', render: (r) => {
        const open = drill(r.id);
        return open ? <button type="button" className="cp-view" onClick={open}>{t('progress.view')}<ArrowRight size={13} /></button> : '–';
      }
    },
  ];

  return (
    <Shell>
      <div className="dash">
        <PageHeader title={<span className="cp-heading"><BarChart3 size={34} />{t('progress.title')}</span>} description={<>{t('progress.refreshed_at')}: <strong>{formatDate(refreshedAt)}</strong></>}>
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
          <button type="button" className="cp-clear" onClick={clearFilters}>
            <Filter size={16} />{t('progress.clear_filters')}
          </button>
        </div>

        <div className={`cp-kpis${loading && !stats ? ' dash-skeleton' : ''}`}>
          <section className="dash-card cp-hero">
            <svg viewBox="0 0 36 36" className="cp-ring" aria-hidden="true">
              <circle cx="18" cy="18" r="15.9155" />
              <circle cx="18" cy="18" r="15.9155" strokeDasharray={`${Math.min(rate, 100)} 100`} />
            </svg>
            <div>
              <div className="cp-figure">{rate.toFixed(1)}%</div>
              <h2>{t('progress.completion_rate')}</h2>
              {delta !== null && (
                <p className="cp-delta">{delta < 0 ? <ArrowDown size={13} /> : <ArrowUp size={13} />}{Math.abs(delta).toFixed(1)}% {t('progress.vs_last')}</p>
              )}
            </div>
            <p className="cp-hero-foot"><Home size={15} />{count(summary.housesDone)} / {count(summary.housesAssigned)} {t('progress.houses_done')}</p>
          </section>
          {([
            [Home, 'blue', summary.housesAssigned, 'progress.houses_assigned', t('progress.total_target')],
            [CheckCircle, 'green', summary.housesDone, 'progress.houses_done', `${share(summary.housesDone || 0).toFixed(1)}% ${t('progress.of_target')}`],
            [Users, 'violet', summary.clientsCount, 'progress.clients_surveyed', `${((summary.clientsCount || 0) / (summary.housesDone || 1)).toFixed(1)} ${t('progress.per_done_house')}`],
          ] as const).map(([Icon, tone, value, label, foot]) => (
            <section key={label} className="dash-card cp-kpi">
              <span className={`cp-icon ${tone}`}><Icon size={24} /></span>
              <strong>{count(value)}</strong>
              <span>{t(label)}</span>
              <small>{foot}</small>
            </section>
          ))}
        </div>

        <div className={`cp-middle${user && user.role !== 'team_member' ? '' : ' single'}`}>
          {user && user.role !== 'team_member' && (
            <SriLankaExplorer districtId={selectedDistrict || undefined} dsId={selectedDs || undefined} rates={rates} refreshKey={mapRefreshKey} />
          )}
          <section className="dash-card cp-performance">
            <div className="dash-card-head">
              <h2 className="cp-title"><Trophy size={18} />{t('progress.performance')}</h2>
              {ranked.length > 5 && (
                <button type="button" className="cp-link" onClick={() => setAllRegions(!allRegions)}>
                  {t(allRegions ? 'progress.show_less' : 'progress.view_all')}<ArrowRight size={14} />
                </button>
              )}
            </div>
            {ranked.length === 0 && <p className="dash-empty">{loading ? t('dash.loading') : t('dash.empty')}</p>}
            <ul>
              {ranked.slice(0, allRegions ? undefined : 5).map((g) => (
                <li key={g.name}>
                  <span>{g.name}</span><strong>{g.rate.toFixed(1)}%</strong>
                  <i><b style={{ width: `${Math.min(g.rate, 100)}%` }} /></i>
                </li>
              ))}
            </ul>
            {best && (
              <div className="cp-insight">
                <h3><Lightbulb size={16} />{t('progress.insight')}</h3>
                <p>{best.rate > 0
                  ? t('progress.insight_lead').replace('{area}', best.name).replace('{rate}', best.rate.toFixed(1))
                  : t('progress.insight_none')}</p>
              </div>
            )}
          </section>
        </div>

        <DataTable
          title={t('progress.breakdown_title')}
          rows={breakdown}
          columns={columns}
          rowKey={(r) => String(r.areaId ?? r.id ?? r.name)}
          empty={loading ? t('dash.loading') : t('dash.empty')}
          initialSort={{ key: 'assigned', desc: true }}
          pageSize={5}
          layout={layout}
          searchLabel={t('progress.search_regions')}
        >
          <div className="cp-toggle" role="group">
            <button type="button" aria-label={t('progress.list_view')} aria-pressed={layout === 'table'} onClick={() => setLayout('table')}><List size={16} /></button>
            <button type="button" aria-label={t('progress.grid_view')} aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><LayoutGrid size={16} /></button>
          </div>
        </DataTable>

        <details className="dash-card">
          <summary>{t('progress.more')}</summary>
          <dl className="dash-tiles">
            {tiles.map(([key, value]) => (
              <div key={key}><dt>{t(key)}</dt><dd>{typeof value === 'string' ? value : count(value)}</dd></div>
            ))}
          </dl>
        </details>
      </div>
    </Shell>
  );
}
