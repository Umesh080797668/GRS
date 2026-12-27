'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api } from '../../lib/api';
import { T } from '../../components/T';

export default function AnnouncementsPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const sender = user?.role === 'sda' || user?.role === 'super_admin';
  const [list, setList] = useState<Awaited<ReturnType<typeof api.getAnnouncements>>>([]);
  const [hints, setHints] = useState<Awaited<ReturnType<typeof api.getAnnouncementSuggestions>> | null>(null);
  const [gnId, setGnId] = useState('');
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

  const areaName = (id: string) => {
    const a = hints?.areas.find((x) => x.id === id);
    return a ? `${a.gnNumber} ${a.gnName}` : id;
  };

  return (
    <Shell activePath="/announcements">
      <div className="page page-narrow">
        <h1 className="page-title">{<T k="ann.title" />}</h1>
        {failed && <p role="alert" className="notice notice-error">{t('ann.error')}</p>}
        {sender && hints && (
          <>
            <section>
              <h2>{<T k="ann.repeated" />}</h2>
              {hints.repeated.length === 0 && <p>{t('ann.none')}</p>}
              {hints.repeated.map((r) => (
                <button key={`${r.gnId}|${r.reason}`} type="button" className="btn-secondary"
                  onClick={() => { setGnId(r.gnId); setTitle(r.reason.replace(/_/g, ' ')); }}>
                  {areaName(r.gnId)}: {r.reason.replace(/_/g, ' ')} ({r.count} {<T k="ann.times" />})
                </button>
              ))}
            </section>
            <form onSubmit={send} style={{ display: 'grid', gap: 8 }}>
              <select className="select-field" aria-label={t('ann.area')} value={gnId}
                required={user?.role !== 'sda'} onChange={(e) => setGnId(e.target.value)}>
                <option value="">{user?.role === 'sda' ? t('ann.whole') : t('ann.area')}</option>
                {hints.areas.map((a) => <option key={a.id} value={a.id}>{a.gnNumber} {a.gnName}</option>)}
              </select>
              <input className="input-field" required maxLength={120} placeholder={t('ann.subject')}
                aria-label={t('ann.subject')} value={title} onChange={(e) => setTitle(e.target.value)} />
              <textarea className="input-field" required maxLength={1000} rows={4} placeholder={t('ann.message')}
                aria-label={t('ann.message')} value={body} onChange={(e) => setBody(e.target.value)} />
              <button type="submit" className="btn-primary" disabled={busy}>{<T k="ann.send" />}</button>
            </form>
          </>
        )}
        {list.map((a) => (
          <article key={a.id}>
            <h3>{a.title}</h3>
            <p style={{ whiteSpace: 'pre-wrap' }}>{a.body}</p>
            <small>{new Date(a.createdAt).toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}</small>
            {sender && <small> · {t('ann.readBy')}: {a.readCount ?? 0}</small>}
            {!sender && !a.read && (
              <button type="button" className="btn-secondary" disabled={busy}
                onClick={() => void run(() => api.markAnnouncementRead(a.id))}>{<T k="ann.markRead" />}</button>
            )}
            {sender && (
              <button type="button" className="btn-secondary" disabled={busy}
                onClick={() => void run(() => api.removeAnnouncement(a.id))}>{<T k="ann.remove" />}</button>
            )}
          </article>
        ))}
      </div>
    </Shell>
  );
}
