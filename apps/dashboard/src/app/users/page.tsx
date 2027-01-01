'use client';

import { useDialogs } from '../../components/Dialogs';
import React, { useEffect, useRef, useState } from 'react';
import Shell from '../../components/Shell';
import PrintableSlipsModal, { CredentialSlipItem } from '../../components/PrintableSlipsModal';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { formatDate } from '../../lib/utils';
import {
  UserPlus,
  Layers,
  Search,
  RefreshCw,
  KeyRound,
  UserX,
  UserCheck,
  AlertCircle,
  CheckCircle,
  Loader2,
  X,
  Edit2,
  Trash2, ShieldOff
} from 'lucide-react';
import PageHeader from '../../components/PageHeader';

const ROLE_RANK: Record<string, number> = {
  super_admin: 100,
  admin: 90,
  cg: 80,
  dc: 70,
  sda: 60,
  cdc_secretary: 50,
  team_member: 40,
};

// Role creation hierarchy aligned strictly with backend CREATION_MATRIX (§6.1)
const CREATABLE_ROLES: Record<string, string[]> = {
  super_admin: [
    'admin',
    'cg',
    'dc',
    'sda',
    'cdc_secretary',
    'team_member',
  ],
  admin: [],
  cg: [
    'dc',
    'team_member',
  ],
  dc: [
    'sda',
    'team_member',
  ],
  sda: [
    'cdc_secretary',
    'team_member',
  ],
  cdc_secretary: [
    'team_member',
  ],
};

export default function UsersPage() {
  const { t } = useLanguage();
  const { confirm: askConfirm } = useDialogs();
  const { user, isLoading: authLoading } = useAuth();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Modals
  const [showSingleModal, setShowSingleModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showReissueModal, setShowReissueModal] = useState(false);
  const [reissueBatchId, setReissueBatchId] = useState('');
  const [latestCredentials, setLatestCredentials] = useState<CredentialSlipItem[] | null>(null);
  const [teams, setTeams] = useState<any[]>([]);
  const [dsDivisions, setDsDivisions] = useState<any[]>([]);
  const [gnDivisions, setGnDivisions] = useState<any[]>([]);

  // Form states
  const [formData, setFormData] = useState({
    fullName: '',
    role: 'team_member',
    phone: '',
    dsId: '',
    teamId: '',
  });

  const [bulkData, setBulkData] = useState({
    role: 'team_member',
    count: 10,
    teamId: '',
  });

  const [actionLoading, setActionLoading] = useState(false);
  const [editingAccount, setEditingAccount] = useState<any>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    phoneE164: '',
    preferredLanguage: 'en' as 'si' | 'ta' | 'en',
    teamId: '',
  });
  const [deletingAccount, setDeletingAccount] = useState<any>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const isSuperAdmin = user?.role === 'super_admin' || user?.role === 'admin';
  const canResetMfa = user?.role === 'super_admin';
  const [mfaTarget, setMfaTarget] = useState<{ id: string; userCode: string; fullName: string } | null>(null);
  const [resettingMfa, setResettingMfa] = useState(false);

  const handleResetMfa = async () => {
    if (!mfaTarget) return;
    setResettingMfa(true);
    setError(null);
    try {
      await api.resetMfa(mfaTarget.id);
      setSuccessMessage(`${t('users.reset_mfa_done')} (${mfaTarget.userCode})`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setResettingMfa(false);
      setMfaTarget(null);
    }
  };

  const allowedSingleRoles = (user?.role && CREATABLE_ROLES[user.role])
    ? CREATABLE_ROLES[user.role]
    : ['team_member'];

  const allowedBulkRoles = ((user?.role && CREATABLE_ROLES[user.role]) || [])
    .filter((r) => ['team_member', 'cdc_secretary'].includes(r));

  const handleOpenSingleModal = () => {
    setError(null);
    const initialRole = allowedSingleRoles[0] || 'team_member';
    setFormData({
      fullName: '',
      role: initialRole,
      phone: '',
      dsId: '',
      teamId: user?.role === 'cdc_secretary' ? (user.teamId || '') : '',
    });
    setShowSingleModal(true);
  };

  const handleOpenBulkModal = () => {
    setError(null);
    const initialRole = allowedBulkRoles[0] || 'team_member';
    setBulkData({
      role: initialRole,
      count: initialRole === 'cdc_secretary' ? 1 : 10,
      teamId: user?.role === 'cdc_secretary' ? (user.teamId || '') : '',
    });
    setShowBulkModal(true);
  };

  useEffect(() => {
    if (authLoading || !user) return;
    api.getTeams().then(setTeams).catch(() => { });
    if (user.role !== 'cdc_secretary' && user.role !== 'team_member') {
      api.getDsDivisions(user.districtId || undefined).then((rows) => {
        setDsDivisions(user.role === 'sda' && user.dsId ? rows.filter((d) => d.id === user.dsId) : rows);
      }).catch(() => { });
      api.getGnDivisions(user.role === 'sda' && user.dsId ? user.dsId : undefined).then(setGnDivisions).catch(() => { });
    }
  }, [authLoading, user?.id, user?.role, user?.districtId, user?.dsId, user?.gnId]);

  const formatTeamOption = (team: any, showLeaderFlag = true) => {
    const gn = gnDivisions.find((g) => g.id === (team.gnId || team.gn_id));
    const ds = gn ? dsDivisions.find((d) => d.id === (gn.dsId || gn.ds_id)) : null;
    const gnName = gn ? (gn.gnName || gn.gn_name || '') : '';
    const gnPart = gn ? ` — ${gn.gnNumber}${gnName ? ` ${gnName}` : ''}` : '';
    const dsPart = ds && user?.role !== 'sda' ? ` (${ds.nameEn || ds.name_en})` : '';
    const leaderPart = showLeaderFlag && (team.leaderId || team.leader_id) ? ` - ${t('acc.has_leader')}` : '';
    return `${t('acc.team_option').replace('{no}', String(team.teamNo))}${gnPart}${dsPart} (${t('acc.max').replace('{n}', String(team.maxMembers))})${leaderPart}`;
  };

  // Only the newest request may update the list, so a slow earlier search cannot replace it.
  const fetchIdRef = useRef(0);

  const fetchAccounts = async (cursor?: string, isReset = false) => {
    const fetchId = ++fetchIdRef.current;
    try {
      setLoading(true);
      const res = await api.getAccounts({
        cursor: isReset ? undefined : cursor,
        limit: 20,
        search: search.trim() || undefined,
        role: roleFilter || undefined,
      });

      if (fetchId !== fetchIdRef.current) return;
      const items = res.items || [];
      setAccounts(isReset ? items : [...accounts, ...items]);
      setNextCursor(res.nextCursor || res.next_cursor || null);
      setHasMore(!!(res.nextCursor || res.next_cursor));
      setError(null);
    } catch (err: any) {
      if (fetchId !== fetchIdRef.current) return;
      setError(err.message || t('acc.fetch_failed'));
    } finally {
      if (fetchId === fetchIdRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (authLoading || !user) return;
    fetchAccounts(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id, user?.role, search, roleFilter]);

  const handleCreateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    setSuccessMessage(null);
    try {
      if (formData.role === 'sda' && !formData.dsId && !isSuperAdmin) {
        setError(t('acc.ds_required'));
        setActionLoading(false);
        return;
      }
      if (['cdc_secretary', 'team_member'].includes(formData.role) && !formData.teamId && !isSuperAdmin) {
        setError(
          formData.role === 'cdc_secretary'
            ? t('acc.leader_team_required')
            : t('acc.member_team_required'),
        );
        setActionLoading(false);
        return;
      }
      const payload: any = {
        fullName: formData.fullName.trim(),
        role: formData.role,
        phoneE164: formData.phone.trim() || undefined,
        teamId: ['team_member', 'cdc_secretary'].includes(formData.role)
          ? (formData.teamId || undefined)
          : undefined,
        dsId: formData.role === 'sda' ? (formData.dsId || undefined) : undefined,
        districtId: user?.districtId || undefined,
      };
      const res = await api.createAccount(payload);
      setShowSingleModal(false);
      const userObj = res?.user || res?.account || res?.data?.user || res?.data || res;
      const userCode = userObj?.userCode || userObj?.user_code || '';
      const role = userObj?.role || formData.role;
      const fullName = userObj?.fullName || formData.fullName;
      const initialPassword = userObj?.initialPassword || userObj?.initial_password || '';

      setLatestCredentials([
        {
          userCode,
          role,
          fullName,
          initialPassword,
        },
      ]);
      setFormData({ fullName: '', role: 'team_member', phone: '', dsId: '', teamId: '' });
      fetchAccounts(undefined, true);
      api.getTeams().then(setTeams).catch(() => { });
      setSuccessMessage(t('acc.created').replace('{code}', userCode));
    } catch (err: any) {
      setError(`${t('acc.create_error')} ${err.message}`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleCreateBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionLoading(true);
    setError(null);
    setSuccessMessage(null);

    const targetTeamId = user?.role === 'cdc_secretary' ? user.teamId : (bulkData.teamId || undefined);
    if (!targetTeamId && !isSuperAdmin) {
      setError(t('acc.team_required'));
      setActionLoading(false);
      return;
    }

    if (bulkData.role === 'cdc_secretary' && targetTeamId && Number(bulkData.count) !== 1) {
      setError(t('acc.one_leader_count'));
      setActionLoading(false);
      return;
    }

    // Atomicity check across > 100: Enforce team member limit upfront before chunking
    if (bulkData.role === 'team_member' && targetTeamId) {
      const targetTeam = teams.find((t) => t.id === targetTeamId);
      if (targetTeam) {
        const activeInTeam = targetTeam.activeMembers ?? targetTeam.memberLimit ?? 0;
        const availableSlots = Math.max(0, targetTeam.maxMembers - activeInTeam);
        if (Number(bulkData.count) > availableSlots) {
          setError(
            t('acc.limit').replace('{team}', String(targetTeam.teamNo)).replace('{max}', String(targetTeam.maxMembers)).replace('{active}', String(activeInTeam)).replace('{free}', String(availableSlots)).replace('{asked}', String(bulkData.count))
          );
          setActionLoading(false);
          return;
        }
      }
    }

    const allCreds: CredentialSlipItem[] = [];
    const createdBatchIds: string[] = [];
    let remaining = Number(bulkData.count);

    try {
      while (remaining > 0) {
        const chunk = remaining > 100 ? 100 : remaining;
        const res = await api.createBulkAccounts({
          role: bulkData.role,
          count: chunk,
          teamId: targetTeamId,
        });

        if (res.batchId) {
          createdBatchIds.push(res.batchId);
        }

        const usersList = res?.users || res?.accounts || res?.data?.users || res?.data || [];
        for (const u of usersList) {
          allCreds.push({
            userCode: u?.userCode || u?.user_code || '',
            role: u?.role || bulkData.role,
            fullName: u?.fullName || '',
            initialPassword: u?.initialPassword || u?.initial_password || '',
          });
        }
        remaining -= chunk;
      }

      setShowBulkModal(false);
      setLatestCredentials(allCreds);
      fetchAccounts(undefined, true);
      api.getTeams().then(setTeams).catch(() => { });
      setSuccessMessage(t('acc.bulk_done').replace('{n}', String(allCreds.length)).replace('{batch}', createdBatchIds.join(', ')));
    } catch (err: any) {
      if (allCreds.length > 0) {
        setShowBulkModal(false);
        setLatestCredentials(allCreds);
        fetchAccounts(undefined, true);
        api.getTeams().then(setTeams).catch(() => { });
        setError(
          `${t('acc.bulk_partial').replace('{n}', String(allCreds.length))} ${err.message}`
        );
      } else {
        setError(`${t('acc.bulk_error')} ${err.message}`);
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleReissueBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reissueBatchId.trim()) return;
    setActionLoading(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await api.reissueBatch(reissueBatchId.trim());
      setShowReissueModal(false);
      const slips: CredentialSlipItem[] = (res.credentials || []).map((c: any) => ({
        userCode: c.userCode,
        fullName: c.fullName,
        role: c.role || (res as any).role || 'team_member',
        initialPassword: c.initialPassword,
      }));
      setLatestCredentials(slips);
      setSuccessMessage(
        t('acc.reissued').replace('{n}', String(res.totalReissued)).replace('{batch}', String(res.batchId))
      );
      if (res.failedCount) {
        setError(t('acc.reissue_partial').replace('{n}', String(res.failedCount)));
      }
    } catch (err: any) {
      setError(`${t('acc.reissue_failed')} ${err.message}`);
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeactivate = async (id: string) => {
    if (!(await askConfirm({ message: t('users.confirm_deactivate'), danger: true }))) return;
    setError(null);
    setSuccessMessage(null);
    try {
      await api.deactivateAccount(id);
      fetchAccounts(undefined, true);
      setSuccessMessage(t('acc.deactivated'));
    } catch (err: any) {
      setError(`${t('acc.deactivate_failed')} ${err.message}`);
    }
  };

  const handleReactivate = async (id: string) => {
    setError(null);
    setSuccessMessage(null);
    try {
      await api.reactivateAccount(id);
      fetchAccounts(undefined, true);
      setSuccessMessage(t('acc.reactivated'));
    } catch (err: any) {
      setError(`${t('acc.reactivate_failed')} ${err.message}`);
    }
  };

  const handleResetPassword = async (id: string) => {
    if (!(await askConfirm({ message: t('users.confirm_reset_pwd') }))) return;
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await api.resetAccountPassword(id);
      const acc = accounts.find((a) => a.id === id);
      const userObj = res?.user || res;
      const userCode = userObj?.userCode || userObj?.user_code || acc?.userCode || '';
      const role = userObj?.role || acc?.role || '';
      const fullName = userObj?.fullName || acc?.fullName || '';
      const initialPassword = userObj?.initialPassword || userObj?.initial_password || '';

      setLatestCredentials([
        {
          userCode,
          role,
          fullName,
          initialPassword,
        },
      ]);
      setSuccessMessage(t('acc.temp_password').replace('{code}', userCode));
    } catch (err: any) {
      setError(`${t('acc.password_failed')} ${err.message}`);
    }
  };

  const openEditModal = (acc: any) => {
    setModalError(null);
    setEditingAccount(acc);
    const lang = acc.preferredLanguage || acc.preferred_language || 'en';
    setEditForm({
      fullName: acc.fullName || acc.full_name || '',
      phoneE164: acc.phoneE164 || acc.phone_e164 || acc.phone || '',
      preferredLanguage: (['si', 'ta', 'en'].includes(lang) ? lang : 'en') as 'si' | 'ta' | 'en',
      teamId: acc.teamId || acc.team_id || '',
    });
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setActionLoading(true);
    setModalError(null);
    setError(null);
    setSuccessMessage(null);
    try {
      const payload: {
        fullName?: string;
        phoneE164?: string;
        preferredLanguage?: 'si' | 'ta' | 'en';
        teamId?: string | null;
      } = {
        fullName: editForm.fullName.trim(),
        phoneE164: editForm.phoneE164.trim(),
        preferredLanguage: editForm.preferredLanguage,
      };
      const originalTeamId = editingAccount.teamId || editingAccount.team_id || '';
      if (editingAccount.role === 'team_member' && editForm.teamId && editForm.teamId !== originalTeamId) {
        payload.teamId = editForm.teamId;
      }
      await api.updateAccount(editingAccount.id, payload);
      const code = editingAccount.userCode || editingAccount.user_code || '';
      setEditingAccount(null);
      setSuccessMessage(t('acc.updated').replace('{code}', code));
      fetchAccounts(undefined, true);
    } catch (err: any) {
      setModalError(err.message || t('acc.update_failed'));
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletingAccount) return;
    setActionLoading(true);
    setModalError(null);
    setError(null);
    setSuccessMessage(null);
    try {
      await api.deleteAccount(deletingAccount.id);
      const code = deletingAccount.userCode || deletingAccount.user_code || '';
      setDeletingAccount(null);
      setSuccessMessage(t('acc.deleted').replace('{code}', code));
      fetchAccounts(undefined, true);
      api.getTeams().then(setTeams).catch(() => { });
    } catch (err: any) {
      setModalError(err.message || t('acc.delete_failed'));
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <Shell>
      <div className="page dash">
        {/* Title & Action Bar */}
        <PageHeader title={t('users.title')} description={<>
          {t('acc.intro')}
        </>}>
          <button type="button" onClick={() => { setError(null); setShowReissueModal(true); }} className="btn-secondary">
            <KeyRound size={15} />
            <span>{t('users.reissue_batch')}</span>
          </button>
          {allowedSingleRoles.length > 0 && (
            <button type="button" onClick={handleOpenSingleModal} className="btn-secondary">
              <UserPlus size={15} />
              <span>{t('users.create_single')}</span>
            </button>
          )}
          {allowedBulkRoles.length > 0 && (
            <button type="button" onClick={handleOpenBulkModal} className="btn-primary">
              <Layers size={15} />
              <span>{t('users.create_bulk')}</span>
            </button>
          )}
        </PageHeader>

        {error && <div role="alert" className="dash-alert bad"><AlertCircle size={16} /> {error}</div>}
        {successMessage && <div role="status" className="dash-pill ok"><CheckCircle size={16} /> {successMessage}</div>}

        <section className="dash-card">
          <div className="dash-card-head">
            <h2>{t('users.title')} <span className="dash-count">{accounts.length}{hasMore ? '+' : ''}</span></h2>
            <div className="dash-tools">
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label={t('users.role')}>
                {user?.role === 'cdc_secretary' ? (
                  <option value="team_member">{t('users.team_members_assigned')}</option>
                ) : user?.role === 'sda' ? (
                  <>
                    <option value="">{t('users.all_roles')}</option>
                    <option value="team_member">{t('role.team_member')}</option>
                    <option value="cdc_secretary">{t('role.cdc_secretary')}</option>
                    <option value="sda">{t('role.sda')}</option>
                  </>
                ) : user?.role === 'dc' ? (
                  <>
                    <option value="">{t('users.all_roles')}</option>
                    <option value="team_member">{t('role.team_member')}</option>
                    <option value="cdc_secretary">{t('role.cdc_secretary')}</option>
                    <option value="sda">{t('role.sda')}</option>
                    <option value="dc">{t('role.dc')}</option>
                  </>
                ) : (
                  <>
                    <option value="">{t('users.all_roles')}</option>
                    <option value="team_member">{t('role.team_member')}</option>
                    <option value="cdc_secretary">{t('role.cdc_secretary')}</option>
                    <option value="sda">{t('role.sda')}</option>
                    <option value="dc">{t('role.dc')}</option>
                    <option value="cg">{t('role.cg')}</option>
                    <option value="admin">{t('role.admin')}</option>
                  </>
                )}
              </select>
              <label className="dash-search">
                <Search size={14} aria-hidden="true" />
                <input type="search" placeholder={t('dash.search')} aria-label={t('acc.search_by')} title={t('acc.search_by')}
                  value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <button type="button" onClick={() => fetchAccounts(undefined, true)} className="btn-secondary" title={t('acc.refresh')} aria-label={t('acc.refresh')}>
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>

          {/* Accounts Table */}
          <div className="dash-scroll">
            <table className="dash-table">
              <thead>
                <tr>
                  <th>{t('users.user_code')}</th>
                  <th>{t('users.name')}</th>
                  <th>{t('users.role')}</th>
                  <th>{t('users.phone')}</th>
                  <th>{t('users.status')}</th>
                  <th>{t('users.created_date')}</th>
                  <th style={{ textAlign: 'right' }}>{t('users.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {accounts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="dash-empty">
                      {loading ? t('acc.loading') : t('acc.none')}
                    </td>
                  </tr>
                ) : (
                  accounts.map((acc) => {
                    const isActive = acc.is_active ?? acc.isActive ?? true;
                    return (
                      <tr key={acc.id}>
                        <td><code>
                          {acc.user_code || acc.userCode}
                        </code></td>
                        <td><strong>
                          {acc.full_name || acc.fullName || '—'}
                        </strong></td>
                        <td>
                          <span className="dash-pill">
                            {t(`role.${acc.role}`)}
                          </span>
                        </td>
                        <td>{acc.phoneE164 || acc.phone_e164 || acc.phone || '—'}</td>
                        <td>
                          {isActive ? (
                            <span className="dash-pill ok">{t('users.active')}</span>
                          ) : (
                            <span className="dash-pill bad">{t('users.deactivated')}</span>
                          )}
                        </td>
                        <td style={{ fontSize: '12px', color: 'var(--slate-500)' }}>
                          {formatDate(acc.created_at || acc.createdAt)}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {/* Match backend rank hierarchy: callers can manage strictly lower roles within scope */}
                          {acc.id !== user?.id && (ROLE_RANK[user?.role || ''] ?? 0) > (ROLE_RANK[acc.role || ''] ?? 999) && (
                            <div className="dash-actions" style={{ flexWrap: 'nowrap' }}>
                              <button
                                type="button"
                                onClick={() => openEditModal(acc)}
                                title={t('users.edit')}
                                aria-label={t('users.edit')}
                                className="btn-secondary"
                                style={{ padding: '5px 8px', fontSize: '11px' }}
                              >
                                <Edit2 size={13} />
                              </button>

                              <button
                                type="button"
                                onClick={() => handleResetPassword(acc.id)}
                                title={t('users.reset_pwd')}
                                aria-label={t('users.reset_pwd')}
                                className="btn-secondary"
                                style={{ padding: '5px 8px', fontSize: '11px' }}
                              >
                                <KeyRound size={13} />
                              </button>

                              {isActive ? (
                                <button
                                  type="button"
                                  onClick={() => handleDeactivate(acc.id)}
                                  title={t('users.deactivate')}
                                  aria-label={t('users.deactivate')}
                                  className="btn-danger"
                                  style={{ padding: '5px 8px', fontSize: '11px' }}
                                >
                                  <UserX size={13} />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleReactivate(acc.id)}
                                  title={t('users.reactivate')}
                                  aria-label={t('users.reactivate')}
                                  className="btn-secondary"
                                  style={{ padding: '5px 8px', fontSize: '11px', color: 'var(--success)' }}
                                >
                                  <UserCheck size={13} />
                                </button>
                              )}

                              {canResetMfa && acc.id !== user?.id && (
                                <button
                                  type="button"
                                  onClick={() => setMfaTarget(acc)}
                                  title={t('users.reset_mfa')}
                                  aria-label={t('users.reset_mfa')}
                                  className="btn-secondary"
                                  style={{ padding: '5px 8px', fontSize: '11px' }}
                                >
                                  <ShieldOff size={13} />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setModalError(null);
                                  setDeletingAccount(acc);
                                }}
                                title={t('users.delete')}
                                aria-label={t('users.delete')}
                                className="btn-secondary"
                                style={{
                                  padding: '5px 8px',
                                  fontSize: '11px',
                                  color: 'var(--danger-text)',
                                  borderColor: 'var(--danger-border)',
                                }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Keyset */}
          {hasMore && (
            <div className="dash-pager">
              <button type="button" onClick={() => fetchAccounts(nextCursor || undefined)} disabled={loading} className="btn-secondary">
                {loading ? t('acc.loading_more') : t('acc.load_more')}
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Single Account Modal */}
      {showSingleModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-content" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                {t('users.create_single')}
              </h3>
              <button
                type="button"
                onClick={() => setShowSingleModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateSingle}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {error && <div role="alert" className="dash-alert bad"><AlertCircle size={16} /> {error}</div>}
                <div>
                  <label className="form-label">
                    {t('users.name')} *
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder={t('acc.example_name')}
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    required
                  />
                </div>

                <div>
                  <label className="form-label">
                    {t('users.role')} *
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) => {
                      const newRole = e.target.value;
                      setFormData((prev) => ({
                        ...prev,
                        role: newRole,
                        teamId: newRole === 'cdc_secretary'
                          ? (teams.find((t) => t.id === prev.teamId && !t.leaderId && !t.leader_id) ? prev.teamId : '')
                          : prev.teamId,
                      }));
                    }}
                    className="select-field"
                  >
                    {allowedSingleRoles.map((r) => (
                      <option key={r} value={r}>
                        {t(`role.${r}`)}
                      </option>
                    ))}
                  </select>
                </div>

                {formData.role === 'sda' && (
                  dsDivisions.length === 0 && !isSuperAdmin ? (
                    <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '10px 14px', borderRadius: 'var(--radius-sm)', fontSize: '12.5px', color: '#991b1b' }}>
                      <span>{t('acc.no_ds')}</span>
                    </div>
                  ) : (
                    <div>
                      <label className="form-label">
                        {t('acc.assign_ds')} {isSuperAdmin ? t('acc.optional') : '*'}
                      </label>
                      <select
                        value={formData.dsId}
                        onChange={(e) => setFormData({ ...formData, dsId: e.target.value })}
                        className="select-field"
                        required={!isSuperAdmin}
                      >
                        <option value="">
                          {isSuperAdmin ? t('acc.no_ds_later') : t('acc.select_ds')}
                        </option>
                        {dsDivisions.map((ds) => (
                          <option key={ds.id} value={ds.id}>
                            {ds.nameEn || ds.name_en}
                          </option>
                        ))}
                      </select>
                    </div>
                  )
                )}

                {user?.role === 'cdc_secretary' ? (
                  <div style={{ background: 'var(--slate-50)', border: '1px solid var(--border-subtle)', padding: '10px 14px', borderRadius: 'var(--radius-sm)', fontSize: '12.5px', color: 'var(--slate-600)' }}>
                    <span>{t('acc.field_team')} <strong>{t('acc.your_team')}</strong></span>
                  </div>
                ) : (
                  ['team_member', 'cdc_secretary'].includes(formData.role) && (
                    teams.length === 0 ? (
                      isSuperAdmin ? (
                        <div style={{ background: 'var(--slate-50)', border: '1px solid var(--border-subtle)', padding: '10px 14px', borderRadius: 'var(--radius-sm)', fontSize: '12.5px', color: 'var(--slate-600)' }}>
                          <span>{t('acc.assign_team_label')} <em>{t('acc.no_teams_single')}</em></span>
                        </div>
                      ) : (
                        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '10px 14px', borderRadius: 'var(--radius-sm)', fontSize: '12.5px', color: '#991b1b' }}>
                          {user?.role === 'dc' ? (
                            <span>
                              {t('acc.no_district_teams')}{' '}
                              <a href="/areas" style={{ fontWeight: 600, textDecoration: 'underline', color: 'inherit' }}>
                                {t('acc.areas_teams')}
                              </a>{' '}
                              {t('acc.before_members')}
                            </span>
                          ) : (
                            <span>
                              {t('acc.no_teams')}{user?.role === 'sda' ? t('acc.in_your_ds') : ''}{t('acc.create_team_first')}{' '}
                              <a href="/areas" style={{ fontWeight: 600, textDecoration: 'underline', color: 'inherit' }}>
                                {t('acc.areas_teams')}
                              </a>{' '}
                              {t('acc.before_creating')}
                            </span>
                          )}
                        </div>
                      )
                    ) : (
                      <div>
                        <label className="form-label">
                          {t('acc.assign_team')} {isSuperAdmin ? t('acc.optional') : '*'}
                        </label>
                        <select
                          value={formData.teamId}
                          onChange={(e) => setFormData({ ...formData, teamId: e.target.value })}
                          className="select-field"
                          required={!isSuperAdmin}
                        >
                          <option value="">
                            {isSuperAdmin
                              ? t('acc.no_team_later')
                              : formData.role === 'cdc_secretary'
                                ? t('acc.select_leaderless')
                                : t('acc.select_field_team')}
                          </option>
                          {(formData.role === 'cdc_secretary'
                            ? teams.filter((t) => !t.leaderId && !t.leader_id)
                            : teams
                          ).map((t) => (
                            <option key={t.id} value={t.id}>
                              {formatTeamOption(t)}
                            </option>
                          ))}
                        </select>
                        {formData.role === 'cdc_secretary' && teams.filter((t) => !t.leaderId && !t.leader_id).length === 0 && (
                          <p style={{ fontSize: '11px', color: isSuperAdmin ? 'var(--amber-600)' : 'var(--danger, #ef4444)', margin: '4px 0 0 0' }}>
                            {isSuperAdmin
                              ? t('acc.all_led_one')
                              : t('acc.all_led_new')}
                          </p>
                        )}
                      </div>
                    )
                  )
                )}

                <div>
                  <label className="form-label">
                    {t('users.phone')}
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="+94771234567"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" onClick={() => setShowSingleModal(false)} className="btn-secondary">
                  {t('acc.cancel')}
                </button>
                <button type="submit" disabled={actionLoading} className="btn-primary">
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : t('acc.generate_one')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Accounts Modal (M5.2 Chunked) */}
      {showBulkModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-content" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                  {t('users.create_bulk')}
                </h3>
                <p style={{ fontSize: '12px', color: 'var(--slate-500)', margin: '3px 0 0 0' }}>
                  {t('acc.chunked')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateBulk}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {error && <div role="alert" className="dash-alert bad"><AlertCircle size={16} /> {error}</div>}
                <div>
                  <label className="form-label">
                    {t('acc.batch_role')}
                  </label>
                  <select
                    value={bulkData.role}
                    onChange={(e) => {
                      const newRole = e.target.value;
                      setBulkData((prev) => ({
                        ...prev,
                        role: newRole,
                        count: newRole === 'cdc_secretary' ? 1 : (prev.count === 1 ? 10 : prev.count),
                        teamId: newRole === 'cdc_secretary'
                          ? (teams.find((t) => t.id === prev.teamId && !t.leaderId && !t.leader_id) ? prev.teamId : '')
                          : prev.teamId,
                      }));
                    }}
                    className="select-field"
                  >
                    {allowedBulkRoles.map((r) => (
                      <option key={r} value={r}>
                        {t(`role.${r}`)}
                      </option>
                    ))}
                  </select>
                </div>

                {user?.role === 'cdc_secretary' ? (
                  <div style={{ background: 'var(--slate-50)', border: '1px solid var(--border-subtle)', padding: '10px 14px', borderRadius: 'var(--radius-sm)', fontSize: '12.5px', color: 'var(--slate-600)' }}>
                    <span>{t('acc.field_team')} <strong>{t('acc.your_team')}</strong></span>
                  </div>
                ) : (
                  ['team_member', 'cdc_secretary'].includes(bulkData.role) && (
                    teams.length === 0 ? (
                      isSuperAdmin ? (
                        <div style={{ background: 'var(--slate-50)', border: '1px solid var(--border-subtle)', padding: '10px 14px', borderRadius: 'var(--radius-sm)', fontSize: '12.5px', color: 'var(--slate-600)' }}>
                          <span>{t('acc.assign_team_label')} <em>{t('acc.no_teams_bulk')}</em></span>
                        </div>
                      ) : (
                        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '10px 14px', borderRadius: 'var(--radius-sm)', fontSize: '12.5px', color: '#991b1b' }}>
                          {user?.role === 'dc' ? (
                            <span>
                              {t('acc.no_district_teams')}{' '}
                              <a href="/areas" style={{ fontWeight: 600, textDecoration: 'underline', color: 'inherit' }}>
                                {t('acc.areas_teams')}
                              </a>{' '}
                              {t('acc.before_generating')}
                            </span>
                          ) : (
                            <span>
                              {t('acc.no_teams')}{user?.role === 'sda' ? t('acc.in_your_ds') : ''}{t('acc.create_team_first')}{' '}
                              <a href="/areas" style={{ fontWeight: 600, textDecoration: 'underline', color: 'inherit' }}>
                                {t('acc.areas_teams')}
                              </a>{' '}
                              {t('acc.before_generating')}
                            </span>
                          )}
                        </div>
                      )
                    ) : (
                      <div>
                        <label className="form-label">
                          {t('acc.assign_team')} {isSuperAdmin ? t('acc.optional') : '*'}
                        </label>
                        <select
                          value={bulkData.teamId}
                          onChange={(e) => {
                            const newTeamId = e.target.value;
                            setBulkData((prev) => ({
                              ...prev,
                              teamId: newTeamId,
                              count: prev.role === 'cdc_secretary' && newTeamId ? 1 : prev.count,
                            }));
                          }}
                          className="select-field"
                          required={!isSuperAdmin}
                        >
                          <option value="">
                            {isSuperAdmin
                              ? t('acc.no_team')
                              : t('acc.select_team')}
                          </option>
                          {(bulkData.role === 'cdc_secretary'
                            ? teams.filter((t) => !t.leaderId && !t.leader_id)
                            : teams
                          ).map((t) => (
                            <option key={t.id} value={t.id}>
                              {formatTeamOption(t)}
                            </option>
                          ))}
                        </select>
                        {bulkData.role === 'cdc_secretary' && teams.filter((t) => !t.leaderId && !t.leader_id).length === 0 && (
                          <p style={{ fontSize: '11px', color: isSuperAdmin ? 'var(--amber-600)' : 'var(--danger, #ef4444)', margin: '4px 0 0 0' }}>
                            {isSuperAdmin
                              ? t('acc.all_led_many')
                              : t('acc.all_led_new')}
                          </p>
                        )}
                      </div>
                    )
                  )
                )}

                <div>
                  <label className="form-label">
                    {t('acc.total')} {bulkData.role === 'cdc_secretary' && bulkData.teamId ? t('acc.locked_one') : t('acc.max_100')} *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={bulkData.role === 'cdc_secretary' && bulkData.teamId ? 1 : 100}
                    className="input-field"
                    value={bulkData.count || ''}
                    disabled={bulkData.role === 'cdc_secretary' && !!bulkData.teamId}
                    onChange={(e) => setBulkData({ ...bulkData, count: Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0)) })}
                    required
                  />
                  {bulkData.role === 'cdc_secretary' && bulkData.teamId && (
                    <p style={{ fontSize: '11.5px', color: 'var(--slate-500)', margin: '4px 0 0 0' }}>
                      {t('acc.one_leader')}
                    </p>
                  )}
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" onClick={() => setShowBulkModal(false)} className="btn-secondary">
                  {t('acc.cancel')}
                </button>
                <button type="submit" disabled={actionLoading} className="btn-primary">
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : t('acc.generate_batch')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Reissue Modal */}
      {showReissueModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-content" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                  {t('acc.reissue_title')}
                </h3>
                <p style={{ fontSize: '12px', color: 'var(--slate-500)', margin: '3px 0 0 0' }}>
                  {t('acc.reissue_help')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReissueModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleReissueBatch}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {error && <div role="alert" className="dash-alert bad"><AlertCircle size={16} /> {error}</div>}
                <div>
                  <label className="form-label">
                    {t('acc.batch_id')}
                  </label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="e.g. 12345678-1234-1234-1234-123456789abc"
                    value={reissueBatchId}
                    onChange={(e) => setReissueBatchId(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" onClick={() => setShowReissueModal(false)} className="btn-secondary">
                  {t('acc.cancel')}
                </button>
                <button type="submit" disabled={actionLoading || !reissueBatchId.trim()} className="btn-primary">
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : t('acc.reissue_go')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Account Modal */}
      {editingAccount && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-content" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                  {t('users.edit')}
                </h3>
                <p style={{ fontSize: '12px', color: 'var(--slate-500)', margin: '2px 0 0 0' }}>
                  {editingAccount.userCode || editingAccount.user_code} ({editingAccount.role})
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setEditingAccount(null); setModalError(null); }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleUpdateAccount}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {modalError && (
                  <div
                    style={{
                      background: 'var(--danger-bg)',
                      border: '1px solid var(--danger-border)',
                      borderRadius: 'var(--radius-sm)',
                      padding: '10px 12px',
                      color: 'var(--danger-text)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '13px',
                    }}
                  >
                    <AlertCircle size={16} style={{ flexShrink: 0 }} />
                    <span>{modalError}</span>
                  </div>
                )}
                <div>
                  <label className="form-label">{t('users.name')} *</label>
                  <input
                    type="text"
                    className="input-field"
                    value={editForm.fullName}
                    onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                    required
                  />
                </div>
                <div>
                  <label className="form-label">{t('acc.phone_label')}</label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder={t('acc.phone_clear')}
                    value={editForm.phoneE164}
                    onChange={(e) => setEditForm({ ...editForm, phoneE164: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">{t('users.preferred_language')}</label>
                  <select
                    className="input-field"
                    value={editForm.preferredLanguage}
                    onChange={(e) => setEditForm({ ...editForm, preferredLanguage: e.target.value as 'si' | 'ta' | 'en' })}
                  >
                    <option value="en">English</option>
                    <option value="si">සිංහල</option>
                    <option value="ta">தமிழ்</option>
                  </select>
                </div>
                {editingAccount.role === 'team_member' && teams.length > 0 && (
                  <div>
                    <label className="form-label">{t('users.assigned_field_team')}</label>
                    <select
                      className="input-field"
                      value={editForm.teamId}
                      onChange={(e) => setEditForm({ ...editForm, teamId: e.target.value })}
                    >
                      <option value="">{t('users.keep_current_team')}</option>
                      {teams.map((tm) => (
                        <option key={tm.id} value={tm.id}>
                          {tm.name || tm.teamCode || formatTeamOption(tm, false)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => { setEditingAccount(null); setModalError(null); }} className="btn-secondary">
                  {t('acc.cancel')}
                </button>
                <button type="submit" disabled={actionLoading} className="btn-primary">
                  {actionLoading ? <Loader2 size={16} className="animate-spin" /> : t('common.save_changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Account Confirmation Modal */}
      {mfaTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="reset-mfa-title">
          <div className="modal-content" style={{ maxWidth: '440px' }}>
            <div className="modal-header">
              <h2 id="reset-mfa-title" style={{ fontSize: 16 }}>{t('users.reset_mfa')}</h2>
            </div>
            <div className="modal-body">
              <p><strong>{mfaTarget.fullName}</strong> ({mfaTarget.userCode})</p>
              <p style={{ marginTop: 8 }}>{t('users.reset_mfa_confirm')}</p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn-secondary" onClick={() => setMfaTarget(null)} disabled={resettingMfa}>
                {t('users.reset_mfa_cancel')}
              </button>
              <button type="button" className="btn-danger" onClick={() => void handleResetMfa()} disabled={resettingMfa}>
                {t('users.reset_mfa')}
              </button>
            </div>
          </div>
        </div>
      )}

      {deletingAccount && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-content" style={{ maxWidth: '440px' }}>
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--danger-text)' }}>
                  {t('users.delete')}
                </h3>
                <p style={{ fontSize: '12px', color: 'var(--slate-500)', margin: '2px 0 0 0' }}>
                  {deletingAccount.userCode || deletingAccount.user_code} — {deletingAccount.fullName || deletingAccount.full_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { setDeletingAccount(null); setModalError(null); }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {modalError && (
                <div
                  style={{
                    background: 'var(--danger-bg)',
                    border: '1px solid var(--danger-border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '10px 12px',
                    color: 'var(--danger-text)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '13px',
                  }}
                >
                  <AlertCircle size={16} style={{ flexShrink: 0 }} />
                  <span>{modalError}</span>
                </div>
              )}
              <p style={{ fontSize: '13.5px', color: 'var(--slate-700)', margin: 0, lineHeight: 1.5 }}>
                {t('acc.delete_confirm')} <strong>{deletingAccount.userCode || deletingAccount.user_code}</strong>{t('acc.delete_warn')}
              </p>
            </div>
            <div className="modal-footer">
              <button type="button" onClick={() => { setDeletingAccount(null); setModalError(null); }} className="btn-secondary">
                {t('acc.cancel')}
              </button>
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={actionLoading}
                className="btn-secondary"
                style={{
                  background: 'var(--danger-bg)',
                  borderColor: 'var(--danger-border)',
                  color: 'var(--danger-text)',
                  fontWeight: 600,
                }}
              >
                {actionLoading ? <Loader2 size={16} className="animate-spin" /> : t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Slips & Safe CSV Modal */}
      {latestCredentials && (
        <PrintableSlipsModal
          credentials={latestCredentials}
          onClose={() => setLatestCredentials(null)}
        />
      )}
    </Shell>
  );
}
