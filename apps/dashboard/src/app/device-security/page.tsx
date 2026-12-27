'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bug, RefreshCw, Search, ShieldAlert, Smartphone } from 'lucide-react';
import Shell from '../../components/Shell';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import {
  canSubmitCommand,
  eventDetail,
  eventTitleKey,
  shortId,
  targetDeviceId,
  type AccountDevice,
} from '../../lib/device-security';
import { T } from '../../components/T';

type CommandRow = Awaited<ReturnType<typeof api.listDeviceCommands>>['commands'][number];
type EventRow = Awaited<ReturnType<typeof api.listDeviceEvents>>['events'][number];
type DiagRow = Awaited<ReturnType<typeof api.listDiagnostics>>['diagnostics'][number];

interface AccountHit {
  id: string;
  userCode: string;
  fullName: string;
  role: string;
}

const when = (iso: string) => new Date(iso).toLocaleString();

/** Administrator tools for lost or compromised phones, plus root/tamper signals and app crash reports. */
export default function DeviceSecurityPage() {
  const { t } = useLanguage();
  const [error, setError] = useState<string | null>(null);

  const fail = useCallback(
    (err: any) => setError(err?.messageKey ? t(err.messageKey) : err?.message || String(err)),
    [t],
  );

  // ---- account lookup -------------------------------------------------------------------------------------
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<AccountHit[] | null>(null);
  const [account, setAccount] = useState<AccountHit | null>(null);

  const search = async () => {
    setError(null);
    try {
      const res = await api.getAccounts({ search: query.trim() || undefined, limit: 8 });
      setHits(
        (res.items || []).map((a: any) => ({
          id: a.id,
          userCode: a.userCode ?? a.user_code ?? '',
          fullName: a.fullName ?? a.full_name ?? '',
          role: a.role ?? '',
        })),
      );
    } catch (err) {
      fail(err);
    }
  };

  // ---- selected account -----------------------------------------------------------------------------------
  const [devices, setDevices] = useState<AccountDevice[]>([]);
  const [history, setHistory] = useState<CommandRow[]>([]);
  const [target, setTarget] = useState<string>('all');
  const [command, setCommand] = useState<'lock' | 'wipe'>('lock');
  const [reason, setReason] = useState('');
  const [revoke, setRevoke] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAccount = useCallback(
    async (a: AccountHit) => {
      try {
        const [d, h] = await Promise.all([api.listAccountDevices(a.id), api.listDeviceCommands(a.id)]);
        setDevices(d.devices);
        setHistory(h.commands);
      } catch (err) {
        fail(err);
      }
    },
    [fail],
  );

  const choose = (a: AccountHit) => {
    setAccount(a);
    setTarget('all');
    setCommand('lock');
    setReason('');
    setRevoke(false);
    setTyped('');
    setNotice(null);
    void loadAccount(a);
  };

  const submit = async () => {
    if (!account) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.issueDeviceCommand(account.id, {
        command,
        device_id: targetDeviceId(devices, target),
        reason: reason.trim() || undefined,
        revoke_sessions: revoke || undefined,
      });
      setNotice(t('devsec.issued'));
      setTyped('');
      await Promise.all([loadAccount(account), loadFeeds()]);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  // ---- feeds ----------------------------------------------------------------------------------------------
  const [events, setEvents] = useState<EventRow[]>([]);
  const [diags, setDiags] = useState<DiagRow[]>([]);

  const loadFeeds = useCallback(async () => {
    try {
      const [e, d] = await Promise.all([api.listDeviceEvents(50), api.listDiagnostics(50)]);
      setEvents(e.events);
      setDiags(d.diagnostics);
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  useEffect(() => {
    void loadFeeds();
  }, [loadFeeds]);

  const statusLabel = (s: CommandRow['status']) => t(`devsec.status_${s}`);

  return (
    <Shell>
      <div className="page page-narrow">
        <header>
          <h1 className="page-title">
            <ShieldAlert size={22} /> {<T k="devsec.title" />}
          </h1>
          <p className="page-intro">{t('devsec.intro')}</p>
        </header>

        {error && (
          <div role="alert" className="notice notice-error">
            {error}
          </div>
        )}

        {/* 1. Find an account ------------------------------------------------------------------------------ */}
        <section className="section-card" aria-labelledby="devsec-find">
          <h2 id="devsec-find" className="section-title">
            {<T k="devsec.find_account" />}
          </h2>
          <div className="row">
            <input
              className="input-field grow"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void search()}
              placeholder={t('devsec.search_placeholder')}
              aria-label={t('devsec.search_placeholder')}
            />
            <button className="btn-secondary" onClick={() => void search()}>
              <Search size={14} /> {<T k="devsec.search" />}
            </button>
          </div>
          {hits && hits.length === 0 && <p style={{ fontSize: 13 }}>{t('devsec.no_results')}</p>}
          {hits && hits.length > 0 && (
            <ul className="item-list">
              {hits.map((a) => (
                <li key={a.id} className="row row-between">
                  <span style={{ flex: 1 }}>
                    <strong>{a.userCode}</strong> · {a.fullName} · {a.role}
                  </span>
                  <button className="btn-secondary" onClick={() => choose(a)}>
                    {<T k="devsec.select" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 2. Selected account: devices + command ------------------------------------------------------- */}
        {account && (
          <section className="section-card" aria-labelledby="devsec-account">
            <h2 id="devsec-account" className="section-title">
              {account.userCode} · {account.fullName}
            </h2>

            <h3 className="section-sub">{<T k="devsec.devices" />}</h3>
            <div role="radiogroup" aria-label={t('devsec.devices')} style={{ display: 'grid', gap: 6 }}>
              <label className="check">
                <input type="radio" name="target" checked={target === 'all'} onChange={() => setTarget('all')} />
                {<T k="devsec.all_devices" />}
              </label>
              {devices.map((d) => (
                <label key={d.session_device_id} className="check">
                  <input
                    type="radio"
                    name="target"
                    checked={target === d.session_device_id}
                    disabled={!d.install_id}
                    onChange={() => setTarget(d.session_device_id)}
                  />
                  <Smartphone size={16} />
                  <span>
                    {d.install_id ? `#${shortId(d.install_id)}` : <T k="devsec.legacy_device" />} ·{' '}
                    {<T k="devsec.last_active" />}: {when(d.last_active_at)}
                    {d.active && <strong style={{ marginLeft: 6, color: '#047857' }}>{<T k="devsec.active_now" />}</strong>}
                  </span>
                </label>
              ))}
            </div>

            <h3 className="section-sub">{<T k="devsec.command" />}</h3>
            <div role="radiogroup" aria-label={t('devsec.command')} style={{ display: 'grid', gap: 6 }}>
              <label className="check">
                <input type="radio" name="cmd" checked={command === 'lock'} onChange={() => setCommand('lock')} />
                {<T k="devsec.cmd_lock" />}
              </label>
              <label className="check">
                <input type="radio" name="cmd" checked={command === 'wipe'} onChange={() => setCommand('wipe')} />
                {<T k="devsec.cmd_wipe" />}
              </label>
            </div>

            <label className="field">
              {<T k="devsec.reason" />}
              <input className="input-field" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            </label>

            <label className="check">
              <input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} />
              {<T k="devsec.revoke_sessions" />}
            </label>

            {command === 'wipe' && (
              <div role="alert" className="notice notice-error" style={{ display: 'block' }}>
                {t('devsec.wipe_warning')}
                <label className="field" style={{ marginTop: 8 }}>
                  {<T k="devsec.confirm_wipe" />} (<strong>{account.userCode}</strong>)
                  <input className="input-field" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
                </label>
              </div>
            )}

            <div className="row">
              <button
                className={command === 'wipe' ? 'btn-danger' : 'btn-primary'}
                disabled={!canSubmitCommand({ command, typedConfirmation: typed, userCode: account.userCode, busy })}
                onClick={() => void submit()}
              >
                {<T k="devsec.issue" />}
              </button>
              {notice && <span role="status" style={{ fontSize: 13, color: '#047857' }}>{notice}</span>}
            </div>

            <h3 className="section-sub">{<T k="devsec.history" />}</h3>
            {history.length === 0 ? (
              <p style={{ fontSize: 13 }}>{t('devsec.empty')}</p>
            ) : (
              <ul className="item-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <strong>{h.command}</strong> · {h.device_id ? `#${shortId(h.device_id)}` : t('devsec.all_devices')} ·{' '}
                    {statusLabel(h.status)} · {when(h.issued_at)}
                    {h.reason ? ` · ${h.reason}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* 3. Recent device events --------------------------------------------------------------------------- */}
        <section className="section-card" aria-labelledby="devsec-events">
          <div className="row row-between">
            <h2 id="devsec-events" className="section-title">
              {<T k="devsec.events" />}
            </h2>
            <button className="btn-secondary" onClick={() => void loadFeeds()}>
              <RefreshCw size={14} /> {<T k="devsec.refresh" />}
            </button>
          </div>
          {events.length === 0 ? (
            <p style={{ fontSize: 13 }}>{t('devsec.empty')}</p>
          ) : (
            <ul className="item-list">
              {events.map((e) => (
                <li key={e.id}>
                  <strong>{t(eventTitleKey(e.type))}</strong> · {e.user_code ?? '—'} · {when(e.at)}
                  {eventDetail(e) ? ` · ${eventDetail(e)}` : ''}
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 4. App crash reports -------------------------------------------------------------------------------- */}
        <section className="section-card" aria-labelledby="devsec-diag">
          <h2 id="devsec-diag" className="section-title">
            <Bug size={16} /> {<T k="devsec.diagnostics" />}
          </h2>
          <p style={{ color: 'var(--slate-500)', fontSize: 13 }}>{t('devsec.diag_intro')}</p>
          {diags.length === 0 ? (
            <p style={{ fontSize: 13 }}>{t('devsec.empty')}</p>
          ) : (
            <ul className="item-list">
              {diags.map((d) => (
                <li key={d.id}>
                  <div>
                    <strong>{d.category}</strong> · {d.user_code ?? '—'} · #{shortId(d.install_id)}
                    {d.app_version ? ` · v${d.app_version}` : ''} · {when(d.received_at)}
                  </div>
                  <pre className="code-block">
                    {d.message}
                  </pre>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Shell>
  );
}
