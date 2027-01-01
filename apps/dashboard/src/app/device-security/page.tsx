'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bug, RefreshCw, Search, Smartphone } from 'lucide-react';
import Shell from '../../components/Shell';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import PageHeader from '../../components/PageHeader';
import {
  canSubmitCommand,
  eventDetail,
  eventTitleKey,
  shortId,
  targetDeviceId,
  type AccountDevice,
} from '../../lib/device-security';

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

  // The account the page is showing now; replies for any other are ignored.
  const shownId = useRef<string | null>(null);

  const loadAccount = useCallback(
    async (a: AccountHit) => {
      try {
        const [d, h] = await Promise.all([api.listAccountDevices(a.id), api.listDeviceCommands(a.id)]);
        if (shownId.current !== a.id) return;
        setDevices(d.devices);
        setHistory(h.commands);
      } catch (err) {
        if (shownId.current === a.id) fail(err);
      }
    },
    [fail],
  );

  const choose = (a: AccountHit) => {
    shownId.current = a.id;
    setAccount(a);
    setDevices([]);
    setHistory([]);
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
      <div className="page dash">
        <PageHeader title={t('devsec.title')} description={t('devsec.intro')} />

        {error && (
          <div role="alert" className="dash-alert bad">
            {error}
          </div>
        )}

        {/* 1. Find an account ------------------------------------------------------------------------------ */}
        <section className="dash-card dash-stack" aria-labelledby="devsec-find">
          <h2 id="devsec-find">
            {t('devsec.find_account')}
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
              <Search size={14} /> {t('devsec.search')}
            </button>
          </div>
          {hits && hits.length === 0 && <p className="dash-note">{t('devsec.no_results')}</p>}
          {hits && hits.length > 0 && (
            <ul className="dash-list">
              {hits.map((a) => (
                <li key={a.id}>
                  <span className="dash-main">
                    <strong>{a.userCode}</strong> · {a.fullName} · {t(`role.${a.role}`)}
                  </span>
                  <button className="btn-secondary" onClick={() => choose(a)}>
                    {t('devsec.select')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 2. Selected account: devices + command ------------------------------------------------------- */}
        {account && (
          <section className="dash-card dash-stack" aria-labelledby="devsec-account">
            <h2 id="devsec-account">
              {account.userCode} · {account.fullName}
            </h2>

            <h3 className="dash-note">{t('devsec.devices')}</h3>
            <div role="radiogroup" aria-label={t('devsec.devices')} style={{ display: 'grid', gap: 6 }}>
              <label className="check">
                <input type="radio" name="target" checked={target === 'all'} onChange={() => setTarget('all')} />
                {t('devsec.all_devices')}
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
                    {d.install_id ? `#${shortId(d.install_id)}` : t('devsec.legacy_device')} ·{' '}
                    {t('devsec.last_active')}: {when(d.last_active_at)}
                    {d.active && <span className="dash-pill ok">{t('devsec.active_now')}</span>}
                  </span>
                </label>
              ))}
            </div>

            <h3 className="dash-note">{t('devsec.command')}</h3>
            <div role="radiogroup" aria-label={t('devsec.command')} style={{ display: 'grid', gap: 6 }}>
              <label className="check">
                <input type="radio" name="cmd" checked={command === 'lock'} onChange={() => setCommand('lock')} />
                {t('devsec.cmd_lock')}
              </label>
              <label className="check">
                <input type="radio" name="cmd" checked={command === 'wipe'} onChange={() => setCommand('wipe')} />
                {t('devsec.cmd_wipe')}
              </label>
            </div>

            <label className="field">
              {t('devsec.reason')}
              <input className="input-field" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
            </label>

            <label className="check">
              <input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} />
              {t('devsec.revoke_sessions')}
            </label>

            {command === 'wipe' && (
              <div role="alert" className="notice notice-error" style={{ display: 'block' }}>
                {t('devsec.wipe_warning')}
                <label className="field" style={{ marginTop: 8 }}>
                  {t('devsec.confirm_wipe')} (<strong>{account.userCode}</strong>)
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
                {t('devsec.issue')}
              </button>
              {notice && <span role="status" className="dash-pill ok">{notice}</span>}
            </div>

            <h3 className="dash-note">{t('devsec.history')}</h3>
            {history.length === 0 ? (
              <p className="dash-note">{t('devsec.empty')}</p>
            ) : (
              <ul className="dash-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <strong>{t(`devsec.${h.command}_short`)}</strong> · {h.device_id ? `#${shortId(h.device_id)}` : t('devsec.all_devices')} ·{' '}
                    {statusLabel(h.status)} · {when(h.issued_at)}
                    {h.reason ? ` · ${h.reason}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {/* 3. Recent device events --------------------------------------------------------------------------- */}
        <section className="dash-card dash-stack" aria-labelledby="devsec-events">
          <div className="dash-toolbar">
            <h2 id="devsec-events">
              {t('devsec.events')}
            </h2>
            <button className="btn-secondary" onClick={() => void loadFeeds()}>
              <RefreshCw size={14} /> {t('devsec.refresh')}
            </button>
          </div>
          {events.length === 0 ? (
            <p className="dash-note">{t('devsec.empty')}</p>
          ) : (
            <ul className="dash-list">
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
        <section className="dash-card dash-stack" aria-labelledby="devsec-diag">
          <h2 id="devsec-diag">
            <Bug size={16} /> {t('devsec.diagnostics')}
          </h2>
          <p className="dash-note">{t('devsec.diag_intro')}</p>
          {diags.length === 0 ? (
            <p className="dash-note">{t('devsec.empty')}</p>
          ) : (
            <ul className="dash-list">
              {diags.map((d) => (
                <li key={d.id}>
                  <div className="dash-main">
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
