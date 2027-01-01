'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Globe,
  History,
  RefreshCw,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import Shell from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  AccountActivityDetailResponse,
  AccountActivityItem,
  AccountActivityListResponse,
  ActivityClientType,
  ActivityStatus,
  api,
  ApiError,
} from '../../lib/api';
import {
  formatActiveDuration,
  formatDate,
  formatRelativeTime,
} from '../../lib/utils';
import PageHeader from '../../components/PageHeader';

const ROLE_OPTIONS = [
  'super_admin',
  'admin',
  'cg',
  'dc',
  'sda',
  'cdc_secretary',
  'team_member',
];

function ClientBadge({ clientType }: { clientType: ActivityClientType | string }) {
  const { t } = useLanguage();
  if (clientType === 'web') {
    return (
      <span className="dash-pill warn" style={{ gap: '4px' }}>
        <Globe size={11} />
        {t('act.web')}
      </span>
    );
  }
  if (clientType === 'mobile') {
    return (
      <span className="dash-pill ok" style={{ gap: '4px' }}>
        <Smartphone size={11} />
        {t('act.mobile')}
      </span>
    );
  }
  return <span className="dash-pill">API</span>;
}

export default function UserActivityPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { t } = useLanguage();
  const router = useRouter();

  const [statusFilter, setStatusFilter] = useState<'all' | ActivityStatus>('all');
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [clientFilter, setClientFilter] = useState<'all' | 'web' | 'mobile'>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const limit = 50;

  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [data, setData] = useState<AccountActivityListResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const [selectedUser, setSelectedUser] = useState<AccountActivityItem | null>(null);
  const [detail, setDetail] = useState<AccountActivityDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState<boolean>(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const isSuperAdmin = user?.role === 'super_admin';

  useEffect(() => {
    if (!authLoading && user && !isSuperAdmin) {
      router.replace('/progress');
    }
  }, [authLoading, user, isSuperAdmin, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const listSeq = useRef(0);
  const historySeq = useRef(0);

  const fetchActivity = useCallback(
    async (isBackground = false) => {
      if (!isSuperAdmin) return;
      const seq = ++listSeq.current;
      if (isBackground) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await api.getAccountActivity({
          status: statusFilter,
          role: roleFilter || undefined,
          clientType: clientFilter,
          search: debouncedSearch || undefined,
          page,
          limit,
        });
        if (seq !== listSeq.current) return;
        setData(res);
        setNowMs(Date.now());
      } catch (err: unknown) {
        if (seq !== listSeq.current) return;
        const msg =
          err instanceof ApiError
            ? err.message
            : t('act.load_failed');
        setError(msg);
      } finally {
        if (seq === listSeq.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [isSuperAdmin, statusFilter, roleFilter, clientFilter, debouncedSearch, page],
  );

  useEffect(() => {
    if (!isSuperAdmin) return;
    const timer = window.setTimeout(() => {
      void fetchActivity(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isSuperAdmin, fetchActivity]);

  useEffect(() => {
    if (!isSuperAdmin || !autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchActivity(true);
      }
    }, 30_000);
    return () => window.clearInterval(id);
  }, [isSuperAdmin, autoRefresh, fetchActivity]);

  const handleOpenHistory = async (item: AccountActivityItem) => {
    const seq = ++historySeq.current;
    setSelectedUser(item);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const res = await api.getAccountActivityDetail(item.id);
      if (seq === historySeq.current) setDetail(res);
    } catch (err: unknown) {
      if (seq !== historySeq.current) return;
      setDetailError(
        err instanceof ApiError
          ? err.message
          : t('act.history_failed'),
      );
    } finally {
      if (seq === historySeq.current) setDetailLoading(false);
    }
  };

  const durationLabels = useMemo(
    () => ({
      ltMin: t('activity.dur_lt_min'),
      min: t('activity.dur_min'),
      mins: t('activity.dur_mins'),
      hr: t('activity.dur_hr'),
      hrs: t('activity.dur_hrs'),
    }),
    [t],
  );

  const relativeLabels = useMemo(
    () => ({
      justNow: t('activity.rel_just_now'),
      minAgo: t('activity.rel_min_ago'),
      minsAgo: t('activity.rel_mins_ago'),
      hrAgo: t('activity.rel_hr_ago'),
      hrsAgo: t('activity.rel_hrs_ago'),
      dayAgo: t('activity.rel_day_ago'),
      daysAgo: t('activity.rel_days_ago'),
    }),
    [t],
  );

  const formatEndReason = (reason: string | null): string => {
    switch (reason) {
      case 'logout':
        return t('activity.reason_logout');
      case 'idle_timeout':
        return t('activity.reason_idle_timeout');
      case 'password_reset':
        return t('activity.reason_password_reset');
      case 'deactivated':
        return t('activity.reason_deactivated');
      case 'superseded':
        return t('activity.reason_superseded');
      default:
        return reason || '-';
    }
  };

  if (authLoading || !user) {
    return (
      <Shell activePath="/activity">
        <div
          style={{
            padding: '3rem 1rem',
            textAlign: 'center',
            color: 'var(--slate-500)',
            fontSize: '14px',
          }}
        >
          {t('act.loading')}
        </div>
      </Shell>
    );
  }

  if (!isSuperAdmin) {
    return (
      <Shell activePath="/activity">
        <div
          style={{
            padding: '2.5rem 1rem',
            textAlign: 'center',
            color: 'var(--slate-500)',
            fontSize: '14px',
          }}
        >
          <AlertCircle
            size={32}
            style={{ marginBottom: '0.75rem', color: 'var(--danger)' }}
          />
          <p>{t('act.super_only')}</p>
        </div>
      </Shell>
    );
  }

  const summary = data?.summary;
  const generatedMs = data?.generatedAt
    ? new Date(data.generatedAt).getTime()
    : nowMs;
  const liveDeltaSeconds = Math.max(0, Math.floor((nowMs - generatedMs) / 1000));
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / limit));

  return (
    <Shell activePath="/activity">
      <div className="page dash">
        {/* Page Header */}
        <PageHeader title={t('activity.title')} description={t('activity.subtitle')}>
          {data?.generatedAt && (
            <span className="dash-note tabular-nums">
              {t('activity.last_updated')}: <strong>{formatDate(data.generatedAt)}</strong>
            </span>
          )}
          <label className="check">
            <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
            {t('activity.auto_refresh')}
          </label>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => void fetchActivity(true)}
            disabled={loading || refreshing}
          >
            <RefreshCw
              size={14}
              className={refreshing ? 'animate-spin' : undefined}
            />
            <span>{t('activity.refresh_now')}</span>
          </button>
        </PageHeader>

        {error && <div role="alert" className="dash-alert bad"><AlertCircle size={16} /> {error}</div>}

        <dl className="dash-tiles">
          <div>
            <dt>{t('activity.logged_in_now')}</dt>
            <dd>{summary?.onlineNow ?? '-'}</dd>
            {summary && <span>{t('activity.web_mobile_split').replace('{web}', String(summary.onlineWeb)).replace('{mobile}', String(summary.onlineMobile))}</span>}
          </div>
          <div>
            <dt>{t('activity.offline_active')}</dt>
            <dd>{summary?.offlinePreviouslyActive ?? '-'}</dd>
            {summary && <span>{t('activity.never_signed_in')}: {summary.neverSignedIn}</span>}
          </div>
          <div>
            <dt>{t('activity.active_today')}</dt>
            <dd>{summary?.activeToday ?? '-'}</dd>
            {summary && summary.totalAccounts > 0 && <span>{Math.round((summary.activeToday / summary.totalAccounts) * 100)}%</span>}
          </div>
          <div>
            <dt>{t('activity.total_accounts')}</dt>
            <dd>{summary?.totalAccounts ?? '-'}</dd>
            <span>{t('activity.idle_rule_note')}</span>
          </div>
        </dl>

        <div className="dash-tabs" role="group">
          {([
            { key: 'all' as const, label: t('activity.filter_all'), count: summary?.totalAccounts },
            { key: 'online' as const, label: t('activity.filter_online'), count: summary?.onlineNow },
            { key: 'offline' as const, label: t('activity.filter_offline'), count: summary?.offlinePreviouslyActive },
            { key: 'never' as const, label: t('activity.filter_never'), count: summary?.neverSignedIn },
          ]).map((tab) => (
            <button key={tab.key} type="button" aria-pressed={statusFilter === tab.key} onClick={() => { setStatusFilter(tab.key); setPage(1); }}>
              {tab.label}
              {tab.count !== undefined && <span className="dash-count">{tab.count}</span>}
            </button>
          ))}
        </div>

        <div className="dash-bar">
          <label className="dash-field">
            {t('dash.search')}
            <input type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder={t('activity.search_placeholder')} />
          </label>
          <label className="dash-field">
            {t('users.role')}
            <select value={roleFilter} onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}>
              <option value="">{t('activity.role_all')}</option>
              {ROLE_OPTIONS.map((roleKey) => (
                <option key={roleKey} value={roleKey}>{t(`role.${roleKey}`)}</option>
              ))}
            </select>
          </label>
          <label className="dash-field">
            {t('act.platform')}
            <select value={clientFilter} onChange={(e) => { setClientFilter(e.target.value as 'all' | 'web' | 'mobile'); setPage(1); }}>
              <option value="all">{t('activity.platform_all')}</option>
              <option value="web">{t('activity.platform_web')}</option>
              <option value="mobile">{t('activity.platform_mobile')}</option>
            </select>
          </label>
        </div>

        {/* Activity Table */}
        <div className="dash-card dash-scroll">
          <table className="dash-table">
            <thead>
              <tr>
                <th>{t('activity.col_user')}</th>
                <th>{t('activity.col_role_area')}</th>
                <th>{t('activity.col_status')}</th>
                <th>{t('activity.col_last_active')}</th>
                <th>{t('activity.col_active_duration')}</th>
                <th>{t('activity.col_today_total')}</th>
                <th style={{ textAlign: 'right' }}>{t('activity.col_actions')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && !data ? (
                <tr>
                  <td
                    colSpan={7}
                    style={{
                      textAlign: 'center',
                      padding: '2.5rem 1rem',
                      color: 'var(--slate-400)',
                    }}
                  >
                    {t('act.loading_users')}
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    style={{
                      textAlign: 'center',
                      padding: '2.5rem 1rem',
                      color: 'var(--slate-400)',
                    }}
                  >
                    {t('activity.empty')}
                  </td>
                </tr>
              ) : (
                data.items.map((item) => {
                  const areaParts = [
                    item.districtName,
                    item.dsName,
                    item.gnName,
                    item.teamName,
                  ].filter(Boolean);

                  const isOnline = item.status === 'online';
                  const liveSessionSecs =
                    isOnline && item.currentSessionDurationSeconds !== null
                      ? item.currentSessionDurationSeconds + liveDeltaSeconds
                      : null;
                  const liveTodaySecs =
                    isOnline && item.todayActiveSeconds > 0
                      ? item.todayActiveSeconds + liveDeltaSeconds
                      : item.todayActiveSeconds;

                  return (
                    <tr key={item.id}>
                      {/* User */}
                      <td>
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '3px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <span
                              style={{
                                fontWeight: 600,
                                color: 'var(--slate-900)',
                              }}
                            >
                              {item.fullName}
                            </span>
                            {!item.isActive && (
                              <span className="dash-pill bad">
                                {t('activity.deactivated_badge')}
                              </span>
                            )}
                          </div>
                          <span
                            style={{
                              fontSize: '12px',
                              color: 'var(--slate-500)',
                              fontFamily: 'monospace',
                            }}
                          >
                            {item.userCode}
                            {item.email ? ` · ${item.email}` : ''}
                          </span>
                        </div>
                      </td>

                      {/* Role & Area */}
                      <td>
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '4px',
                          }}
                        >
                          <span
                            className="dash-pill"
                            style={{ alignSelf: 'flex-start' }}
                          >
                            {t(`role.${item.role}`)}
                          </span>
                          <span
                            style={{ fontSize: '12px', color: 'var(--slate-500)' }}
                          >
                            {areaParts.length > 0
                              ? areaParts.join(' › ')
                              : t('act.national')}
                          </span>
                        </div>
                      </td>

                      {/* Status */}
                      <td>
                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px',
                          }}
                        >
                          {item.status === 'online' ? (
                            <span
                              className="dash-pill ok"
                              style={{ alignSelf: 'flex-start', gap: '6px' }}
                            >
                              <span
                                style={{
                                  width: '7px',
                                  height: '7px',
                                  borderRadius: '9999px',
                                  background: '#16a34a',
                                  display: 'inline-block',
                                }}
                              />
                              {t('activity.status_online')}
                            </span>
                          ) : item.status === 'offline' ? (
                            <span
                              className="dash-pill"
                              style={{ alignSelf: 'flex-start' }}
                            >
                              {t('activity.status_offline')}
                            </span>
                          ) : (
                            <span
                              className="dash-pill"
                              style={{
                                alignSelf: 'flex-start',
                                opacity: 0.72,
                              }}
                            >
                              {t('activity.status_never')}
                            </span>
                          )}

                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                              flexWrap: 'wrap',
                            }}
                          >
                            {item.status === 'online'
                              ? item.activeClients.map((c) => (
                                <ClientBadge key={c} clientType={c} />
                              ))
                              : item.lastClientType && (
                                <ClientBadge clientType={item.lastClientType} />
                              )}
                          </div>
                        </div>
                      </td>

                      {/* Last Active */}
                      <td>
                        {item.status === 'online' ? (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '13px',
                                fontWeight: 600,
                                color: 'var(--success-text)',
                              }}
                            >
                              {t('activity.rel_just_now')}
                            </span>
                            <span
                              className="tabular-nums"
                              style={{ fontSize: '12px', color: 'var(--slate-500)' }}
                            >
                              {formatDate(item.lastActiveAt ?? undefined)}
                            </span>
                          </div>
                        ) : item.lastActiveAt ? (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px',
                            }}
                          >
                            <span
                              style={{
                                fontSize: '13px',
                                fontWeight: 600,
                                color: 'var(--slate-900)',
                              }}
                            >
                              {formatRelativeTime(
                                item.lastActiveAt,
                                nowMs,
                                relativeLabels,
                              )}
                            </span>
                            <span
                              className="tabular-nums"
                              style={{ fontSize: '12px', color: 'var(--slate-500)' }}
                            >
                              {formatDate(item.lastActiveAt)}
                            </span>
                          </div>
                        ) : (
                          <span
                            style={{ fontSize: '12px', color: 'var(--slate-400)' }}
                          >
                            -
                          </span>
                        )}
                      </td>

                      {/* Active Duration */}
                      <td>
                        {isOnline && liveSessionSecs !== null ? (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px',
                            }}
                          >
                            <span
                              className="tabular-nums"
                              style={{
                                fontSize: '13px',
                                fontWeight: 600,
                                color: 'var(--success-text)',
                              }}
                            >
                              {t('activity.current_session_prefix')}{' '}
                              {formatActiveDuration(liveSessionSecs, durationLabels)}
                            </span>
                            {item.currentSessionStartedAt && (
                              <span
                                className="tabular-nums"
                                style={{
                                  fontSize: '12px',
                                  color: 'var(--slate-500)',
                                }}
                              >
                                {t('activity.started_at')}:{' '}
                                {formatDate(item.currentSessionStartedAt)}
                              </span>
                            )}
                          </div>
                        ) : item.lastSessionDurationSeconds !== null ? (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '2px',
                            }}
                          >
                            <span
                              className="tabular-nums"
                              style={{
                                fontSize: '13px',
                                fontWeight: 600,
                                color: 'var(--slate-800)',
                              }}
                            >
                              {t('activity.last_session_prefix')}{' '}
                              {formatActiveDuration(
                                item.lastSessionDurationSeconds,
                                durationLabels,
                              )}
                            </span>
                            {item.lastSessionEndedAt && (
                              <span
                                className="tabular-nums"
                                style={{
                                  fontSize: '12px',
                                  color: 'var(--slate-500)',
                                }}
                              >
                                {t('activity.ended_at')}:{' '}
                                {formatDate(item.lastSessionEndedAt)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span
                            style={{ fontSize: '12px', color: 'var(--slate-400)' }}
                          >
                            {t('activity.no_sessions_yet')}
                          </span>
                        )}
                      </td>

                      {/* Active Today Total */}
                      <td>
                        <span
                          className="tabular-nums"
                          style={{
                            fontSize: '13px',
                            fontWeight: 600,
                            color:
                              liveTodaySecs > 0
                                ? 'var(--primary)'
                                : 'var(--slate-400)',
                          }}
                        >
                          {liveTodaySecs > 0
                            ? formatActiveDuration(liveTodaySecs, durationLabels)
                            : '-'}
                        </span>
                      </td>

                      {/* Session History Action */}
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => void handleOpenHistory(item)}
                          style={{ padding: '5px 10px', fontSize: '12px' }}
                        >
                          <History size={13} />
                          <span>{t('activity.view_history')}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>

          {/* Pagination Footer */}
          {data && data.total > 0 && (
            <div className="dash-pager">
              <span className="tabular-nums">
                {(data.page - 1) * data.limit + 1}–{Math.min(data.page * data.limit, data.total)} / {data.total}
              </span>
              <button type="button" className="btn-secondary" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>{t('dash.prev')}</button>
              <span className="tabular-nums">{page} / {totalPages}</span>
              <button type="button" className="btn-secondary" disabled={page >= totalPages || loading} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>{t('dash.next')}</button>
            </div>
          )}
        </div>

        {/* Session History Modal */}
        {selectedUser && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            onClick={() => setSelectedUser(null)}
          >
            <div
              className="modal-content"
              style={{ maxWidth: '46rem' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div>
                  <h2
                    style={{
                      fontSize: '17px',
                      fontWeight: 700,
                      color: 'var(--slate-900)',
                      margin: 0,
                    }}
                  >
                    {t('activity.history_title')} — {selectedUser.fullName}
                  </h2>
                  <p
                    style={{
                      fontSize: '12px',
                      color: 'var(--slate-500)',
                      marginTop: '2px',
                    }}
                  >
                    {selectedUser.userCode} ·{' '}
                    {t(`role.${selectedUser.role}`)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setSelectedUser(null)}
                  aria-label={t('activity.close')}
                >
                  <X size={18} />
                </button>
              </div>

              <div
                className="modal-body"
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                {detailLoading ? (
                  <div
                    style={{
                      padding: '2rem',
                      textAlign: 'center',
                      color: 'var(--slate-500)',
                      fontSize: '14px',
                    }}
                  >
                    {t('act.loading_history')}
                  </div>
                ) : detailError ? (
                  <div
                    style={{
                      padding: '12px 14px',
                      borderRadius: 'var(--radius-sm)',
                      background: 'var(--danger-bg)',
                      border: '1px solid var(--danger-border)',
                      color: 'var(--danger-text)',
                      fontSize: '13.5px',
                    }}
                  >
                    {detailError}
                  </div>
                ) : detail ? (
                  <>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                        gap: '12px',
                        padding: '12px',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--slate-50)',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '12px', color: 'var(--slate-500)' }}>
                          {t('activity.col_status')}
                        </div>
                        <div
                          style={{
                            fontSize: '13.5px',
                            fontWeight: 600,
                            color: 'var(--slate-900)',
                          }}
                        >
                          {detail.account.status === 'online'
                            ? t('activity.status_online')
                            : detail.account.status === 'offline'
                              ? t('activity.status_offline')
                              : t('activity.status_never')}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', color: 'var(--slate-500)' }}>
                          {t('activity.col_last_active')}
                        </div>
                        <div
                          className="tabular-nums"
                          style={{
                            fontSize: '13.5px',
                            fontWeight: 600,
                            color: 'var(--slate-900)',
                          }}
                        >
                          {detail.account.lastActiveAt
                            ? formatDate(detail.account.lastActiveAt)
                            : '-'}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: '12px', color: 'var(--slate-500)' }}>
                          {t('activity.col_today_total')}
                        </div>
                        <div
                          className="tabular-nums"
                          style={{
                            fontSize: '13.5px',
                            fontWeight: 600,
                            color: 'var(--primary)',
                          }}
                        >
                          {detail.account.todayActiveSeconds > 0
                            ? formatActiveDuration(
                              detail.account.todayActiveSeconds,
                              durationLabels,
                            )
                            : `0 ${t('activity.dur_mins')}`}
                        </div>
                      </div>
                    </div>

                    {detail.sessions.length === 0 ? (
                      <div
                        style={{
                          textAlign: 'center',
                          padding: '1.5rem 0',
                          fontSize: '13.5px',
                          color: 'var(--slate-500)',
                        }}
                      >
                        {t('activity.no_sessions_yet')}
                      </div>
                    ) : (
                      <div className="dash-scroll">
                        <table className="dash-table">
                          <thead>
                            <tr>
                              <th>{t('act.platform')}</th>
                              <th>{t('activity.started_at')}</th>
                              <th>{t('activity.ended_at')}</th>
                              <th>{t('activity.col_active_duration')}</th>
                              <th>{t('activity.col_status')}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.sessions.map((sess) => (
                              <tr key={sess.id}>
                                <td>
                                  <ClientBadge clientType={sess.clientType} />
                                </td>
                                <td
                                  className="tabular-nums"
                                  style={{ fontSize: '12px' }}
                                >
                                  {formatDate(sess.startedAt)}
                                </td>
                                <td
                                  className="tabular-nums"
                                  style={{ fontSize: '12px' }}
                                >
                                  {sess.isOnline ? (
                                    <span
                                      style={{
                                        fontWeight: 600,
                                        color: 'var(--success-text)',
                                      }}
                                    >
                                      {t('activity.status_online')}
                                    </span>
                                  ) : (
                                    formatDate(
                                      sess.effectiveEndedAt ?? sess.lastActiveAt,
                                    )
                                  )}
                                </td>
                                <td
                                  className="tabular-nums"
                                  style={{ fontSize: '13px', fontWeight: 600 }}
                                >
                                  {formatActiveDuration(
                                    sess.durationSeconds,
                                    durationLabels,
                                  )}
                                </td>
                                <td>
                                  {sess.isOnline ? (
                                    <span className="dash-pill ok">
                                      <UserCheck size={11} /> {t('act.active')}
                                    </span>
                                  ) : (
                                    <span className="dash-pill">
                                      {formatEndReason(sess.endReason)}
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                ) : null}
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setSelectedUser(null)}
                >
                  {t('activity.close')}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
