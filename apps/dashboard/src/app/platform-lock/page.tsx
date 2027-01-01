'use client';

import React, { useEffect, useState } from 'react';
import Shell from '../../components/Shell';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { Lock, Unlock, AlertCircle, CheckCircle, Trash2, Plus, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import FeatureFlagsCard from '../../components/FeatureFlagsCard';
import PageHeader from '../../components/PageHeader';
import DataTable, { type Column } from '../../components/DataTable';

interface AreaLock {
  key: string;
  locked: boolean;
}

export default function PlatformLockPage() {
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();
  const { t } = useLanguage();

  const [platformLocked, setPlatformLocked] = useState(false);
  const [areaLocks, setAreaLocks] = useState<AreaLock[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // New area lock form
  const [newLockType, setNewLockType] = useState<'gn' | 'ds' | 'district'>('gn');
  const [newLockId, setNewLockId] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== 'super_admin') {
      router.replace('/progress');
      return;
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfg, locks] = await Promise.all([
        api.getConfig(),
        api.getAreaLocks().catch(() => [] as AreaLock[]),
      ]);
      setPlatformLocked(cfg?.platformLocked ?? false);
      // A removed lock is still stored as unlocked, so list only the active ones.
      setAreaLocks(Array.isArray(locks) ? locks.filter((l) => l.locked) : []);
    } catch (err: any) {
      setError(err.message || t('lock.load_failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleSystemLockToggle = async () => {
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.updatePlatformLock(!platformLocked);
      setPlatformLocked((prev) => !prev);
      setSuccess(
        !platformLocked
          ? t('lock.done_locked')
          : t('lock.done_unlocked'),
      );
    } catch (err: any) {
      setError(err.message || t('lock.toggle_failed'));
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddAreaLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLockId.trim()) {
      setError(t('lock.id_required'));
      return;
    }
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.setAreaLock(newLockType, newLockId.trim(), true);
      setSuccess(t('lock.set_done').replace('{type}', newLockType.toUpperCase()).replace('{id}', newLockId.trim()));
      setNewLockId('');
      await loadData();
    } catch (err: any) {
      setError(err.message || t('lock.set_failed'));
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveAreaLock = async (lock: AreaLock) => {
    // key format: gn_lock:ID, ds_lock:ID, district_lock:ID
    const parts = lock.key.split(':');
    if (parts.length < 2) return;
    const prefix = parts[0]; // e.g. gn_lock
    const id = parts.slice(1).join(':');
    const type = prefix === 'gn_lock' ? 'gn' : prefix === 'ds_lock' ? 'ds' : 'district';

    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.setAreaLock(type, id, false);
      setSuccess(t('lock.removed_done').replace('{type}', type.toUpperCase()).replace('{id}', id));
      await loadData();
    } catch (err: any) {
      setError(err.message || t('lock.remove_failed'));
    } finally {
      setActionLoading(false);
    }
  };

  const getLockTypeLabel = (key: string) => {
    if (key.startsWith('gn_lock:')) return t('lock.gn');
    if (key.startsWith('ds_lock:')) return t('pilot.ds');
    if (key.startsWith('district_lock:')) return t('lock.district');
    return key;
  };

  const getLockId = (key: string) => {
    const idx = key.indexOf(':');
    return idx >= 0 ? key.slice(idx + 1) : key;
  };

  if (authLoading || (!user && !authLoading)) {
    return null;
  }

  const columns: Column<AreaLock>[] = [
    { key: 'type', label: t('pilot.type'), value: (l) => getLockTypeLabel(l.key), render: (l) => <span className="dash-pill">{getLockTypeLabel(l.key)}</span> },
    { key: 'id', label: t('lock.area_id'), value: (l) => getLockId(l.key), render: (l) => <code>{getLockId(l.key)}</code> },
    { key: 'status', label: t('pilot.status'), value: (l) => (l.locked ? t('lock.locked') : t('lock.unlocked')), render: (l) => <span className={`dash-pill ${l.locked ? 'bad' : 'ok'}`}>{l.locked ? t('lock.locked') : t('lock.unlocked')}</span> },
    {
      key: 'actions', label: t('pilot.actions'), value: () => '', render: (l) => (
        <button type="button" onClick={() => handleRemoveAreaLock(l)} className="btn-secondary" title={t('lock.remove')} aria-label={t('lock.remove')} disabled={actionLoading}>
          <Trash2 size={13} />
        </button>
      ),
    },
  ];

  return (
    <Shell>
      <div className="page dash">
        <PageHeader title={t('lock.title')} description={t('lock.intro')}>
          <button type="button" onClick={loadData} className="btn-secondary" title={t('lock.refresh')} aria-label={t('lock.refresh')} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </PageHeader>

        {error && <div role="alert" className="dash-alert bad"><AlertCircle size={16} /> {error}</div>}
        {success && <div role="status" className="dash-pill ok"><CheckCircle size={16} /> {success}</div>}

        <div className="dash-card dash-toolbar">
          <div className="dash-main">
            <h2>
              {t('lock.system')} <span className={`dash-pill ${platformLocked ? 'bad' : 'ok'}`}>{platformLocked ? t('lock.locked') : t('lock.open')}</span>
            </h2>
            <p className="dash-note">
              {platformLocked ? t('lock.all_blocked') : t('lock.all_normal')}
            </p>
          </div>
          <button type="button" onClick={handleSystemLockToggle} className={platformLocked ? 'btn-secondary' : 'btn-danger'} disabled={actionLoading || loading}>
            {platformLocked ? <><Unlock size={15} /> {t('lock.unlock_platform')}</> : <><Lock size={15} /> {t('lock.lock_platform')}</>}
          </button>
        </div>

        <FeatureFlagsCard />

        <form onSubmit={handleAddAreaLock} className="dash-card dash-stack">
          <h2>{t('lock.add')}</h2>
          <div className="dash-form">
            <label className="dash-field">{t('lock.lock_type')}
              <select value={newLockType} onChange={(e) => setNewLockType(e.target.value as 'gn' | 'ds' | 'district')}>
                <option value="gn">{t('lock.gn')}</option>
                <option value="ds">{t('pilot.ds')}</option>
                <option value="district">{t('lock.district')}</option>
              </select>
            </label>
            <label className="dash-field">{t('lock.area_id')}
              <input type="text" className="input-field" placeholder={t('lock.area_id_hint')} value={newLockId} onChange={(e) => setNewLockId(e.target.value)} />
            </label>
          </div>
          <button type="submit" className="btn-danger" disabled={actionLoading || !newLockId.trim()}>
            <Lock size={14} /> {t('lock.apply')}
          </button>
        </form>

        {loading ? (
          <div className="dash-card dash-skeleton" style={{ height: 200 }} aria-label={t('lock.loading')} />
        ) : (
          <DataTable title={t('lock.areas')} rows={areaLocks} columns={columns} rowKey={(l) => l.key} empty={t('lock.none')} />
        )}

        <p className="dash-card dash-note">
          <strong>{t('lock.how')}</strong> {t('lock.how_text')}
        </p>
      </div>
    </Shell>
  );
}
