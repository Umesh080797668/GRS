'use client';

import { useDialogs } from '../../components/Dialogs';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import PageHeader from '../../components/PageHeader';

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { confirm } = useDialogs();
  const sender = user?.role === 'sda' || user?.role === 'super_admin';
  const [list, setList] = useState<Awaited<ReturnType<typeof api.getAnnouncements>>>([]);
  const [hints, setHints] = useState<Awaited<ReturnType<typeof api.getAnnouncementSuggestions>> | null>(null);
  const [gnId, setGnId] = useState('');
  const [areaSearch, setAreaSearch] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    api.getAnnouncements().then(setList).catch(() => setFailed(true));
    if (sender) api.getAnnouncementSuggestions().then(setHints).catch(() => setFailed(true));
  }, [sender]);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
      load();
      window.dispatchEvent(new Event('grs:announcements-updated'));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const send = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await api.sendAnnouncement({ gnId: gnId || undefined, title, body });
      setTitle('');
      setBody('');
    });
  };

  const reasonText = (reason: string) => {
    const text = t(`back_checks.${reason}`);
    return text === `back_checks.${reason}` ? reason.replace(/_/g, ' ') : text;
  };

  const areaName = (id: string) => {
    const a = hints?.areas.find((x) => x.id === id);
    return a ? `${a.gnNumber} ${a.gnName}` : id;
  };

  // The national list is long: filter it, and render at most 200 matches.
  const query = areaSearch.trim().toLowerCase();
  const matches = (hints?.areas ?? []).filter((a) => `${a.gnNumber} ${a.gnName}`.toLowerCase().includes(query));
  const shown = matches.slice(0, 200);
  const selected = hints?.areas.find((a) => a.id === gnId);
  if (selected && !shown.includes(selected)) shown.unshift(selected);

  return (
    <Shell activePath="/announcements">
      <div className="page dash">
        <PageHeader title={t('ann.title')} />
        {failed && <p role="alert" className="dash-alert bad">{t('ann.error')}</p>}
        {sender && !hints && !failed && <div className="dash-card dash-skeleton" style={{ height: 220 }} aria-label={t('dash.loading')} />}
        {sender && hints && (
          <div className="dash-duo">
            <form className="dash-card dash-stack" onSubmit={send}>
              <h2>{t('ann.send')}</h2>
              <label className="dash-field">
                {t('ann.search_area')}
                <input type="search" className="input-field" value={areaSearch} onChange={(e) => setAreaSearch(e.target.value)} />
              </label>
              <label className="dash-field">
                {t('ann.area')}
                <select value={gnId} required={user?.role !== 'sda'} onChange={(e) => setGnId(e.target.value)}>
                  <option value="">{user?.role === 'sda' ? t('ann.whole') : t('ann.area')}</option>
                  {shown.map((a) => <option key={a.id} value={a.id}>{a.gnNumber} {a.gnName}</option>)}
                </select>
              </label>
              <label className="dash-field">
                {t('ann.subject')}
                <input className="input-field" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label className="dash-field">
                {t('ann.message')}
                <textarea className="input-field" required maxLength={1000} rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
              </label>
              <button type="submit" className="btn-primary" disabled={busy}>{t('ann.send')}</button>
            </form>
            <section className="dash-card">
              <h2>{t('ann.repeated')} <span className="dash-count">{hints.repeated.length}</span></h2>
              {hints.repeated.length === 0 && <p className="dash-empty">{t('ann.none')}</p>}
              <ul className="dash-list">
                {hints.repeated.map((r) => (
                  <li key={`${r.gnId}|${r.reason}`}>
                    <span className="dash-main">{areaName(r.gnId)}<span className="dash-sub">{reasonText(r.reason)}</span></span>
                    <button type="button" className="btn-secondary" onClick={() => { setGnId(r.gnId); setTitle(reasonText(r.reason)); }}>
                      {r.count} {t('ann.times')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
        {list.length === 0 && !failed && <p className="dash-card dash-empty">{t('dash.empty')}</p>}
        {list.map((a) => (
          <article key={a.id} className="dash-card dash-stack">
            <div className="dash-toolbar">
              <h2>{a.title}</h2>
              <span className="dash-note">{new Date(a.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}</span>
            </div>
            <p style={{ whiteSpace: 'pre-wrap' }}>{a.body}</p>
            <div className="dash-toolbar">
              {sender ? <span className="dash-pill">{t('ann.readBy')}: {a.readCount ?? 0}</span> : <span />}
              {!sender && !a.read && (
                <button type="button" className="btn-secondary" disabled={busy}
                  onClick={() => void run(() => api.markAnnouncementRead(a.id))}>{t('ann.markRead')}</button>
              )}
              {sender && (
                <button type="button" className="btn-secondary" disabled={busy}
                  onClick={async () => {
                    if (await confirm({ message: `${t('ann.remove')}: ${a.title}?`, danger: true })) void run(() => api.removeAnnouncement(a.id));
                  }}>{t('ann.remove')}</button>
              )}
            </div>
          </article>
        ))}
      </div>
    </Shell>
  );
}
