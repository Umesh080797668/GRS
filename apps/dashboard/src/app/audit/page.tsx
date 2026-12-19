'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Download, RefreshCw, ScrollText, Search, X } from 'lucide-react';
import Shell from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  api,
  ApiError,
  AuditActor,
  AuditActorSummary,
  AuditFeedItem,
  AuditSource,
} from '../../lib/api';

const ALL_SOURCES: AuditSource[] = ['action', 'read', 'account', 'client', 'security', 'session'];
const PAGE_SIZE = 50;

/** `datetime-local` value for a Date, in the browser's time zone. */
function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Spreadsheet-safe CSV cell: quotes, and defuses leading =,+,-,@ formula characters. */
function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function sourceColor(source: AuditSource): string {
  switch (source) {
    case 'action':
      return '#1d4ed8';
    case 'read':
      return '#0f766e';
    case 'account':
      return '#7c3aed';
    case 'client':
      return '#b45309';
    case 'security':
      return '#b91c1c';
    default:
      return '#475569';
  }
}

export default function AuditPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const { t } = useLanguage();
  const isSuperAdmin = user?.role === 'super_admin';

  const [from, setFrom] = useState(() => toLocalInput(new Date(Date.now() - 24 * 3600_000)));
  const [to, setTo] = useState('');
  const [sources, setSources] = useState<AuditSource[]>(ALL_SOURCES);
  const [outcome, setOutcome] = useState<'' | 'success' | 'failure'>('');
  const [searchInput, setSearchInput] = useState('');
  const [q, setQ] = useState('');
  const [actor, setActor] = useState<AuditActor | null>(null);

  const [actorInput, setActorInput] = useState('');
  const [actorOptions, setActorOptions] = useState<AuditActor[]>([]);
  const [summary, setSummary] = useState<AuditActorSummary | null>(null);

  const [items, setItems] = useState<AuditFeedItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    if (!authLoading && user && !isSuperAdmin) router.replace('/progress');
  }, [authLoading, user, isSuperAdmin, router]);

  useEffect(() => {
    const id = window.setTimeout(() => setQ(searchInput.trim()), 300);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  useEffect(() => {
    if (!isSuperAdmin || actor || actorInput.trim().length < 2) return;
    const id = window.setTimeout(() => {
      api
        .searchAuditActors(actorInput.trim())
        .then(setActorOptions)
        .catch(() => setActorOptions([]));
    }, 250);
    return () => window.clearTimeout(id);
  }, [isSuperAdmin, actor, actorInput]);

  useEffect(() => {
    if (!isSuperAdmin || !actor) return;
    let cancelled = false;
    api
      .getAuditActorSummary(actor.id, 30)
      .then((s) => {
        if (!cancelled) setSummary(s);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isSuperAdmin, actor]);

  // Options and summary are only shown for the current input / user; stale ones are simply not rendered.
  const visibleOptions = !actor && actorInput.trim().length >= 2 ? actorOptions : [];
  const visibleSummary = actor && summary?.profile.id === actor.id ? summary : null;

  const baseParams = useMemo(
    () => ({
      actorId: actor?.id,
      sources: sources.length === ALL_SOURCES.length ? undefined : sources,
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
      q: q || undefined,
      outcome: outcome || undefined,
      limit: PAGE_SIZE,
    }),
    [actor, sources, from, to, q, outcome],
  );

  const load = useCallback(async () => {
    if (!isSuperAdmin) return;
    const seq = ++requestSeq.current;
    setError(null);
    setExpanded(null);
    // No source ticked means "show nothing". The API treats a missing `sources` parameter as ALL
    // sources, so asking it here would show everything while every box is unchecked.
    if (sources.length === 0) {
      setItems([]);
      setCursor(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const page = await api.getAuditActions(baseParams);
      if (seq !== requestSeq.current) return; // a newer filter change superseded this request
      setItems(page.items);
      setCursor(page.nextCursor);
    } catch (err: unknown) {
      if (seq !== requestSeq.current) return;
      setItems([]);
      setCursor(null);
      setError(err instanceof ApiError ? err.message : t('audit.error'));
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [isSuperAdmin, baseParams, sources, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async () => {
    if (!cursor) return;
    // Remember which filter set this page belongs to: if a filter changes (or the list is
    // reloaded) while the request is in flight, its rows must not be appended to the new list.
    const seq = requestSeq.current;
    setLoadingMore(true);
    try {
      const page = await api.getAuditActions({ ...baseParams, cursor });
      if (seq !== requestSeq.current) return;
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.nextCursor);
    } catch (err: unknown) {
      if (seq !== requestSeq.current) return;
      setError(err instanceof ApiError ? err.message : t('audit.error'));
    } finally {
      setLoadingMore(false);
    }
  };

  const toggleSource = (s: AuditSource) =>
    setSources((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const clearFilters = () => {
    setSources(ALL_SOURCES);
    setOutcome('');
    setSearchInput('');
    setActor(null);
    setActorInput('');
    setTo('');
    setFrom(toLocalInput(new Date(Date.now() - 24 * 3600_000)));
  };

  const exportCsv = () => {
    const head = ['time', 'user_code', 'user_name', 'role', 'type', 'action', 'record_type', 'record_id', 'outcome', 'ip'];
    const rows = items.map((i) => [
      i.at,
      i.actor?.userCode,
      i.actor?.fullName,
      i.actor?.role,
      i.source,
      i.action,
      i.entity,
      i.entityId,
      i.outcome,
      i.ip,
    ]);
    const csv = [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-trail-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isSuperAdmin) {
    return <Shell>{null}</Shell>;
  }

  return (
    <Shell>
      <div style={{ maxWidth: 1280 }}>
        <h1 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 22 }}>
          <ScrollText size={22} /> {t('audit.title')}
        </h1>
        <p style={{ color: 'var(--slate-500)', fontSize: 14, maxWidth: 820 }}>{t('audit.intro')}</p>

        <div className="card" style={{ padding: 16, display: 'grid', gap: 12, margin: '16px 0' }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ display: 'grid', gap: 4, minWidth: 260, position: 'relative' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{t('audit.user')}</span>
              {actor ? (
                <div className="input-field" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>
                    {actor.userCode} · {actor.fullName}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={t('audit.clear_user')}
                    onClick={() => {
                      setActor(null);
                      setActorInput('');
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <input
                  className="input-field"
                  value={actorInput}
                  placeholder={`${t('audit.all_users')} · ${t('audit.search_user')}`}
                  onChange={(e) => setActorInput(e.target.value)}
                />
              )}
              {visibleOptions.length > 0 && (
                <div
                  className="card"
                  style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, maxHeight: 260, overflow: 'auto', padding: 4 }}
                >
                  {visibleOptions.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className="btn-ghost"
                      style={{ display: 'block', width: '100%', textAlign: 'left' }}
                      onClick={() => {
                        setActor(o);
                        setActorOptions([]);
                      }}
                    >
                      <strong>{o.userCode}</strong> · {o.fullName} <span style={{ color: 'var(--slate-500)' }}>({o.role})</span>
                    </button>
                  ))}
                </div>
              )}
            </label>

            <label style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{t('audit.from')}</span>
              <input className="input-field" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{t('audit.to')}</span>
              <input className="input-field" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{t('audit.outcome')}</span>
              <select className="select-field" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>
                <option value="">{t('audit.outcome_all')}</option>
                <option value="success">{t('audit.outcome_success')}</option>
                <option value="failure">{t('audit.outcome_failure')}</option>
              </select>
            </label>
            <label style={{ display: 'grid', gap: 4, flex: '1 1 200px' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                <Search size={12} /> {t('audit.search')}
              </span>
              <input className="input-field" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} maxLength={80} />
            </label>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>{t('audit.sources')}:</span>
            {ALL_SOURCES.map((s) => (
              <label key={s} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={sources.includes(s)} onChange={() => toggleSource(s)} />
                {t(`audit.src.${s}`)}
              </label>
            ))}
            <span style={{ flex: 1 }} />
            <button className="btn-ghost" type="button" onClick={clearFilters}>
              {t('audit.clear')}
            </button>
            <button className="btn-secondary" type="button" onClick={() => void load()} disabled={loading}>
              <RefreshCw size={14} /> {t('audit.refresh')}
            </button>
            <button className="btn-secondary" type="button" onClick={exportCsv} disabled={items.length === 0}>
              <Download size={14} /> {t('audit.export')}
            </button>
          </div>
        </div>

        {visibleSummary && (
          <div className="card" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'baseline' }}>
              <strong>
                {visibleSummary.profile.userCode} · {visibleSummary.profile.fullName}
              </strong>
              <span style={{ color: 'var(--slate-500)', fontSize: 13 }}>
                {visibleSummary.profile.role} · {t('audit.summary')}
              </span>
              {visibleSummary.lastActionAt && (
                <span style={{ fontSize: 13 }}>
                  {t('audit.last_action')}: {new Date(visibleSummary.lastActionAt).toLocaleString()}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', margin: '10px 0' }}>
              {ALL_SOURCES.map((s) => (
                <div key={s}>
                  <div style={{ fontSize: 22, fontWeight: 700, color: sourceColor(s) }}>{visibleSummary.counts[s]}</div>
                  <div style={{ fontSize: 12, color: 'var(--slate-500)' }}>{t(`audit.src.${s}`)}</div>
                </div>
              ))}
            </div>
            {visibleSummary.topRoutes.length > 0 && (
              <details>
                <summary style={{ cursor: 'pointer', fontSize: 13 }}>{t('audit.top_routes')}</summary>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 13 }}>
                  {visibleSummary.topRoutes.map((r) => (
                    <li key={`${r.method} ${r.route}`}>
                      <code>
                        {r.method} {r.route}
                      </code>{' '}
                      × {r.count}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="card" style={{ padding: 12, display: 'flex', gap: 8, alignItems: 'center', color: '#b91c1c', marginBottom: 12 }}>
            <AlertCircle size={16} /> {error}
          </div>
        )}

        <div className="table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>{t('audit.col.time')}</th>
                <th>{t('audit.col.user')}</th>
                <th>{t('audit.col.type')}</th>
                <th>{t('audit.col.action')}</th>
                <th>{t('audit.col.record')}</th>
                <th>{t('audit.col.outcome')}</th>
                <th>{t('audit.col.ip')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7}>{t('audit.loading')}</td>
                </tr>
              )}
              {!loading && items.length === 0 && !error && (
                <tr>
                  <td colSpan={7}>{t('audit.empty')}</td>
                </tr>
              )}
              {!loading &&
                items.map((i) => (
                  <FeedRow
                    key={`${i.source}:${i.id}`}
                    item={i}
                    open={expanded === `${i.source}:${i.id}`}
                    onToggle={() => setExpanded(expanded === `${i.source}:${i.id}` ? null : `${i.source}:${i.id}`)}
                    systemLabel={t('audit.system')}
                    sourceLabel={t(`audit.src.${i.source}`)}
                    detailsLabel={t('audit.details')}
                  />
                ))}
            </tbody>
          </table>
        </div>

        {cursor && !loading && (
          <div style={{ textAlign: 'center', margin: '16px 0' }}>
            <button className="btn-secondary" type="button" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? t('audit.loading') : t('audit.load_more')}
            </button>
          </div>
        )}
      </div>
    </Shell>
  );
}

function FeedRow(props: {
  item: AuditFeedItem;
  open: boolean;
  onToggle: () => void;
  systemLabel: string;
  sourceLabel: string;
  detailsLabel: string;
}) {
  const { item: i, open, onToggle } = props;
  return (
    <>
      <tr onClick={onToggle} style={{ cursor: 'pointer' }} aria-expanded={open}>
        <td style={{ whiteSpace: 'nowrap' }}>{new Date(i.at).toLocaleString()}</td>
        <td>
          {i.actor ? (
            <>
              <strong>{i.actor.userCode ?? i.actor.id.slice(0, 8)}</strong>
              <div style={{ fontSize: 12, color: 'var(--slate-500)' }}>
                {i.actor.fullName} {i.actor.role ? `· ${i.actor.role}` : ''}
              </div>
            </>
          ) : (
            <span style={{ color: 'var(--slate-500)' }}>{props.systemLabel}</span>
          )}
        </td>
        <td>
          <span style={{ color: sourceColor(i.source), fontWeight: 600, fontSize: 12 }}>{props.sourceLabel}</span>
        </td>
        <td>
          <code style={{ fontSize: 12 }}>{i.action}</code>
        </td>
        <td style={{ fontSize: 12 }}>
          {i.entity ?? ''}
          {i.entityId ? <div style={{ color: 'var(--slate-500)' }}>{i.entityId.slice(0, 8)}…</div> : null}
        </td>
        <td style={{ color: i.outcome === 'failure' ? '#b91c1c' : '#15803d', fontWeight: 600, fontSize: 12 }}>{i.outcome}</td>
        <td style={{ fontSize: 12 }}>{i.ip ?? ''}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} style={{ background: 'var(--slate-50, #f8fafc)' }}>
            <strong style={{ fontSize: 12 }}>{props.detailsLabel}</strong>
            <pre style={{ margin: '6px 0 0', fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {JSON.stringify({ id: i.id, entityId: i.entityId, ...(i.detail ?? {}) }, null, 2)}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}
