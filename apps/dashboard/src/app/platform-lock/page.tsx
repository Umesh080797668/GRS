'use client';

import React, { useEffect, useState } from 'react';
import Shell from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { Lock, Unlock, AlertCircle, CheckCircle, Trash2, Plus, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import PageHeader from '../../components/PageHeader';
import DataTable, { type Column } from '../../components/DataTable';

interface AreaLock {
  key: string;
  locked: boolean;
}

export default function PlatformLockPage() {
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();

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
      setAreaLocks(Array.isArray(locks) ? locks : []);
    } catch (err: any) {
      setError(err.message || 'Failed to load platform lock status.');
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
          ? 'Platform locked. All non-super_admin users are now blocked.'
          : 'Platform unlocked. Normal access restored.',
      );
    } catch (err: any) {
      setError(err.message || 'Failed to toggle system lock.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddAreaLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLockId.trim()) {
      setError('Area ID is required.');
      return;
    }
    setActionLoading(true);
    setError(null);
    setSuccess(null);
    try {
      await api.setAreaLock(newLockType, newLockId.trim(), true);
      setSuccess(`${newLockType.toUpperCase()} lock set for ID: ${newLockId.trim()}`);
      setNewLockId('');
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to set area lock.');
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
      setSuccess(`Area lock removed for ${type.toUpperCase()}: ${id}`);
      await loadData();
    } catch (err: any) {
      setError(err.message || 'Failed to remove area lock.');
    } finally {
      setActionLoading(false);
    }
  };

  const getLockTypeLabel = (key: string) => {
    if (key.startsWith('gn_lock:')) return 'GN Division';
    if (key.startsWith('ds_lock:')) return 'DS Division';
    if (key.startsWith('district_lock:')) return 'District';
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
    { key: 'type', label: 'Type', value: (l) => getLockTypeLabel(l.key), render: (l) => <span className="dash-pill">{getLockTypeLabel(l.key)}</span> },
    { key: 'id', label: 'Area ID', value: (l) => getLockId(l.key), render: (l) => <code>{getLockId(l.key)}</code> },
    { key: 'status', label: 'Status', value: (l) => (l.locked ? 'Locked' : 'Unlocked'), render: (l) => <span className={`dash-pill ${l.locked ? 'bad' : 'ok'}`}>{l.locked ? 'Locked' : 'Unlocked'}</span> },
    {
      key: 'actions', label: 'Actions', value: () => '', render: (l) => (
        <button type="button" onClick={() => handleRemoveAreaLock(l)} className="btn-secondary" title="Remove lock" aria-label="Remove lock" disabled={actionLoading}>
          <Trash2 size={13} />
        </button>
      ),
    },
  ];

  return (
    <Shell>
      <div className="page dash">
        <PageHeader title="Platform Lock" description="Control system-wide and area-level access restrictions. Super Admin only.">
          <button type="button" onClick={loadData} className="btn-secondary" title="Refresh" aria-label="Refresh" disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </PageHeader>

        {error && <div role="alert" className="dash-alert bad"><AlertCircle size={16} /> {error}</div>}
        {success && <div role="status" className="dash-pill ok"><CheckCircle size={16} /> {success}</div>}

        <div className="dash-card dash-toolbar">
          <div className="dash-main">
            <h2>
              System Lock <span className={`dash-pill ${platformLocked ? 'bad' : 'ok'}`}>{platformLocked ? 'Locked' : 'Open'}</span>
            </h2>
            <p className="dash-note">
              {platformLocked ? 'All users except super_admin are blocked.' : 'All users have normal access.'}
            </p>
          </div>
          <button type="button" onClick={handleSystemLockToggle} className={platformLocked ? 'btn-secondary' : 'btn-danger'} disabled={actionLoading || loading}>
            {platformLocked ? <><Unlock size={15} /> Unlock Platform</> : <><Lock size={15} /> Lock Platform</>}
          </button>
        </div>

        <form onSubmit={handleAddAreaLock} className="dash-card dash-stack">
          <h2>Add area lock</h2>
          <div className="dash-form">
            <label className="dash-field">Lock Type
              <select value={newLockType} onChange={(e) => setNewLockType(e.target.value as 'gn' | 'ds' | 'district')}>
                <option value="gn">GN Division</option>
                <option value="ds">DS Division</option>
                <option value="district">District</option>
              </select>
            </label>
            <label className="dash-field">Area ID
              <input type="text" className="input-field" placeholder="e.g. area-uuid or code" value={newLockId} onChange={(e) => setNewLockId(e.target.value)} />
            </label>
          </div>
          <button type="submit" className="btn-danger" disabled={actionLoading || !newLockId.trim()}>
            <Lock size={14} /> Apply Lock
          </button>
        </form>

        {loading ? (
          <div className="dash-card dash-skeleton" style={{ height: 200 }} aria-label="Loading area locks" />
        ) : (
          <DataTable title="Area Locks" rows={areaLocks} columns={columns} rowKey={(l) => l.key} empty="No area locks currently active." />
        )}

        <p className="dash-card dash-note">
          <strong>How it works:</strong> The System Lock blocks all users except Super Admin. Area locks target users
          belonging to a specific GN, DS, or District. Locked users see a full-screen access suspended message and
          cannot navigate the dashboard.
        </p>
      </div>
    </Shell>
  );
}
