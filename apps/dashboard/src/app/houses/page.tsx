'use client';

import { useDialogs } from '../../components/Dialogs';
import type { FormAnswers } from '../../lib/api';

import React, { useState, useEffect, useRef } from 'react';
import { ExtraQuestions } from '../../components/ExtraQuestions';
import { formText } from '../../lib/formText';
import { Shell } from '@/components/Shell';
import RecordsPanel from '@/components/RecordsPanel';
import { useLanguage } from '@/context/LanguageContext';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { getAreaScopeLocks, loadScopedAreaLists } from '@/lib/area-scope';
import { isHouseholdFinished } from '@/lib/utils';
import {
  AlertCircle, ArrowRight, Check, CheckCircle, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, ClipboardCheck,
  ClipboardList, Eye, Filter, Headset, House, Loader2, Mail, Pencil, Plus, RotateCcw,
  Search, Settings, Trash2, X, ChartColumn, FilterX, Columns2, Rows3,
} from 'lucide-react';
import PageHero from '../../components/PageHero';
import { HouseArt } from '../../components/HouseArt';

const PAGE_SIZE = 10;
const FETCH_SIZE = 30;
const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'umeshbandara08@gmail.com';

export default function HousesPage() {
  const [newExtra, setNewExtra] = useState<FormAnswers | null>(null);
  const [editExtra, setEditExtra] = useState<FormAnswers | null>(null);
  const { t, lang: language } = useLanguage();
  const { confirm: askConfirm } = useDialogs();
  const { user, isLoading: authLoading } = useAuth();

  // Focus filter: when a user clicks "Records" on a specific household
  const [selectedHouseholdFilter, setSelectedHouseholdFilter] = useState<{
    id: string;
    houseNo: string;
    leaderName: string;
  } | null>(null);

  // Total records count in this scope for KPI card
  const [totalRecordsCount, setTotalRecordsCount] = useState<number>(0);

  // Overall GN scope totals for KPI strip & status tabs
  const [kpiStats, setKpiStats] = useState<{
    total: number;
    unassigned: number;
    assigned: number;
    finished: number;
  }>({
    total: 0,
    unassigned: 0,
    assigned: 0,
    finished: 0,
  });

  // 'stacked' opens a household's records under its row; 'split' shows them beside the list.
  const [viewMode, setViewMode] = useState<'stacked' | 'split'>('stacked');
  // The all-records panel stays mounted (it supplies the record count) and opens on request.
  const [showRecords, setShowRecords] = useState(false);
  const [recordsVersion, setRecordsVersion] = useState(0);
  const recordsChanged = () => setRecordsVersion((v) => v + 1);
  const scrollTo = (id: string) => {
    // Wait for the section to be shown before scrolling to it.
    setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 60);
  };
  const openRecords = () => {
    setShowRecords(true);
    scrollTo('records-section');
  };
  const chooseView = (mode: 'stacked' | 'split') => {
    setViewMode(mode);
    try {
      localStorage.setItem('grs:houses:view', mode);
    } catch {
      // The choice then lasts until the page is left.
    }
  };

  useEffect(() => {
    try {
      if (localStorage.getItem('grs:houses:view') === 'split') setViewMode('split');
    } catch {
      // Storage is unavailable; keep the default.
    }
  }, []);

  // Geographic selectors
  const [districts, setDistricts] = useState<any[]>([]);
  const [dsDivisions, setDsDivisions] = useState<any[]>([]);
  const [gnDivisions, setGnDivisions] = useState<any[]>([]);
  const [teams, setTeams] = useState<any[]>([]);

  const [selectedDistrict, setSelectedDistrict] = useState<string>('');
  const [selectedDs, setSelectedDs] = useState<string>('');
  const [selectedGn, setSelectedGn] = useState<string>('');

  // Households list
  const [households, setHouseholds] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [houseSearch, setHouseSearch] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'assigned' | 'unassigned' | 'finished'>('all');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  /** Rows matching the current search and status, including ones not loaded yet. */
  const [matching, setMatching] = useState(0);
  const [viewingHouse, setViewingHouse] = useState<any>(null);
  const fetchSeq = useRef(0);
  const gnSeq = useRef(0);
  const areaSeq = useRef(0);

  // Selection for team assignment
  const [selectedHouseIds, setSelectedHouseIds] = useState<string[]>([]);
  const [targetTeamId, setTargetTeamId] = useState<string>('');
  const [assigning, setAssigning] = useState<boolean>(false);

  // Modals
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showGnModal, setShowGnModal] = useState<boolean>(false);
  const [editingHouse, setEditingHouse] = useState<any>(null);
  const [editHouseForm, setEditHouseForm] = useState({
    houseNo: '',
    houseLeaderName: '',
    villageName: '',
    address: '',
    targetFemale: 0,
    targetMale: 0,
    isSamurdhi: false,
    isNonBeneficiary: false,
    isAswesuma: false,
    isEpf: false,
    isEtf: false,
    hasSpecialNeeds: false,
    langSinhala: false,
    langTamil: false,
    langEnglish: false,
  });
  const [deletingHouse, setDeletingHouse] = useState<any>(null);
  const [deleteHouseReason, setDeleteHouseReason] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const canMutateHouse = ['super_admin', 'sda', 'cdc_secretary'].includes(user?.role || '');
  const canDeleteHouse = ['super_admin', 'sda'].includes(user?.role || '');
  const isSdo = user?.role === 'sda';
  const isReadOnlyHouses = Boolean(user && !canMutateHouse);
  const areaLocks = getAreaScopeLocks(user?.role);

  // Banners
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Add Household form
  const [newHouseNo, setNewHouseNo] = useState('');
  const [newHeadName, setNewHeadName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [newVillageName, setNewVillageName] = useState('');
  const [newIsEpf, setNewIsEpf] = useState(false);
  const [newIsEtf, setNewIsEtf] = useState(false);
  const [newIsAswesuma, setNewIsAswesuma] = useState(false);
  const [newIsSamurdhi, setNewIsSamurdhi] = useState(false);
  const [newIsNonBeneficiary, setNewIsNonBeneficiary] = useState(false);
  const [newHasSpecialNeeds, setNewHasSpecialNeeds] = useState(false);

  // GN Setup form
  const [gnSecretaryName, setGnSecretaryName] = useState('');
  const [gnSecretaryContact, setGnSecretaryContact] = useState('');
  const [gnSecretaryEmail, setGnSecretaryEmail] = useState('');

  useEffect(() => {
    if (authLoading || !user) return;
    loadDistricts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id, user?.role, user?.districtId, user?.dsId, user?.gnId]);

  async function loadDistricts(reset?: { search: string; status: typeof statusFilter }) {
    if (authLoading || !user) return;
    try {
      setLoading(true);
      setErrorBanner(null);
      const res = await loadScopedAreaLists(api, user, { autoSelectFirst: true });
      setDistricts(res.districts);
      setDsDivisions(res.dsDivisions);
      setGnDivisions(res.gnDivisions);
      setSelectedDistrict(res.selectedDistrict);
      setSelectedDs(res.selectedDs);
      setSelectedGn(res.selectedGn);
      if (res.selectedGn) {
        loadGnData(res.selectedGn, res.gnDivisions, reset);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to load area data.');
    } finally {
      setLoading(false);
    }
  }

  async function loadGnData(gnId: string, currentGnList?: any[], reset?: { search: string; status: typeof statusFilter }) {
    const seq = ++gnSeq.current;
    setSelectedGn(gnId);
    setSelectedHouseIds([]);
    setSelectedHouseholdFilter(null);
    try {
      const teamList = await api.getTeams(gnId);
      // Another GN division was chosen while this one was loading.
      if (seq !== gnSeq.current) return;
      setTeams(teamList);
      if (user?.role === 'cdc_secretary' && user.teamId) {
        setTargetTeamId(user.teamId);
      } else if (teamList.length > 0) {
        setTargetTeamId(teamList[0].id);
      } else {
        setTargetTeamId('');
      }

      // Populate GN setup values
      const gns = currentGnList || gnDivisions;
      // The list omits secretary details, so read this GN on its own.
      const curGn: any = await api.getGnDivision(gnId).catch(() => gns.find((g) => g.id === gnId));
      if (seq !== gnSeq.current) return;
      setGnSecretaryName(curGn?.secretaryName || '');
      setGnSecretaryContact(curGn?.secretaryContact || '');
      setGnSecretaryEmail(curGn?.secretaryEmail || '');
      setGnDivisions((prev) =>
        prev.map((g) =>
          g.id === gnId
            ? {
              ...g,
              secretaryName: curGn?.secretaryName || '',
              secretaryContact: curGn?.secretaryContact || '',
              secretaryEmail: curGn?.secretaryEmail || '',
            }
            : g,
        ),
      );

      await fetchHouseholds(gnId, reset?.search, reset?.status);
    } catch (err: any) {
      if (seq !== gnSeq.current) return;
      // Do not leave the previous GN's teams and houses under the new one.
      setTeams([]);
      setTargetTeamId('');
      setHouseholds([]);
      setMatching(0);
      setKpiStats({ total: 0, unassigned: 0, assigned: 0, finished: 0 });
      setErrorBanner(err.message || 'Failed to load area data.');
    }
  }

  function houseQuery(gnId: string, search: string, status: typeof statusFilter, cursor?: string) {
    return api.getHouseholds({
      gnId,
      search: search.trim() || undefined,
      limit: FETCH_SIZE,
      cursor,
      status: status !== 'all' ? status : undefined,
    });
  }

  /** Reloads from the first page. */
  async function fetchHouseholds(
    gnId: string,
    searchOverride?: string,
    statusOverride?: typeof statusFilter,
  ) {
    if (!gnId) return;
    const seq = ++fetchSeq.current;
    try {
      setLoading(true);
      const res = await houseQuery(gnId, searchOverride ?? houseSearch, statusOverride ?? statusFilter);
      if (seq !== fetchSeq.current) return;

      const list = Array.isArray(res) ? res : res?.households || res?.items || [];
      const total = typeof res?.totalCount === 'number' ? res.totalCount : list.length;
      setHouseholds(list);
      setPage(0);
      setMatching(total);
      setNextCursor(res?.nextCursor || null);
      setKpiStats(res?.stats ?? {
        total,
        unassigned: list.filter((h: any) => !h.teamId).length,
        assigned: list.filter((h: any) => Boolean(h.teamId)).length,
        finished: list.filter((h: any) => isHouseholdFinished(h)).length,
      });
    } catch (err: any) {
      if (seq === fetchSeq.current) setErrorBanner(err.message || 'Failed to fetch households.');
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }

  /** Loads as many further batches as the requested page needs. */
  async function goToPage(target: number) {
    if (households.length >= (target + 1) * PAGE_SIZE || !nextCursor) {
      setPage(target);
      return;
    }
    const seq = ++fetchSeq.current;
    try {
      setLoading(true);
      let list = households;
      let cursor: string | undefined = nextCursor;
      while (cursor && list.length < (target + 1) * PAGE_SIZE) {
        const res: any = await houseQuery(selectedGn, houseSearch, statusFilter, cursor);
        if (seq !== fetchSeq.current) return;
        list = [...list, ...(res?.households || res?.items || [])];
        cursor = res?.nextCursor || undefined;
      }
      setHouseholds(list);
      setNextCursor(cursor ?? null);
      setPage(target);
    } catch (err: any) {
      if (seq === fetchSeq.current) setErrorBanner(err.message || 'Failed to fetch households.');
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }

  function chooseStatus(status: typeof statusFilter) {
    setStatusFilter(status);
    setSelectedHouseIds([]);
    fetchHouseholds(selectedGn, undefined, status);
  }

  function clearFilters() {
    setHouseSearch('');
    setStatusFilter('all');
    setSelectedHouseholdFilter(null);
    setSelectedHouseIds([]);
    // Returns the area selectors to the caller's default scope.
    loadDistricts({ search: '', status: 'all' });
  }

  async function handleDistrictChange(distId: string) {
    if (areaLocks.isDistrictLocked) return;
    const seq = ++areaSeq.current;
    setSelectedDistrict(distId);
    try {
      const dsList = await api.getDsDivisions(distId);
      if (seq !== areaSeq.current) return;
      setDsDivisions(dsList);
      if (dsList.length > 0) {
        setSelectedDs(dsList[0].id);
        const gnList = await api.getGnDivisions(dsList[0].id);
        if (seq !== areaSeq.current) return;
        setGnDivisions(gnList);
        if (gnList.length > 0) {
          loadGnData(gnList[0].id, gnList);
        } else {
          setSelectedGn('');
          setHouseholds([]);
          setMatching(0);
          setTeams([]);
          setKpiStats({ total: 0, unassigned: 0, assigned: 0, finished: 0 });
        }
      } else {
        setSelectedDs('');
        setGnDivisions([]);
        setSelectedGn('');
        setHouseholds([]);
        setMatching(0);
        setTeams([]);
        setKpiStats({ total: 0, unassigned: 0, assigned: 0, finished: 0 });
      }
    } catch (err: any) {
      setErrorBanner(err.message);
    }
  }

  async function handleDsChange(dsId: string) {
    if (areaLocks.isDsLocked) return;
    const seq = ++areaSeq.current;
    setSelectedDs(dsId);
    try {
      const gnList = await api.getGnDivisions(dsId);
      if (seq !== areaSeq.current) return;
      setGnDivisions(gnList);
      if (gnList.length > 0) {
        loadGnData(gnList[0].id, gnList);
      } else {
        setSelectedGn('');
        setHouseholds([]);
        setMatching(0);
        setTeams([]);
        setKpiStats({ total: 0, unassigned: 0, assigned: 0, finished: 0 });
      }
    } catch (err: any) {
      setErrorBanner(err.message);
    }
  }

  const handleToggleSelectHouse = (houseId: string) => {
    setSelectedHouseIds((prev) =>
      prev.includes(houseId) ? prev.filter((id) => id !== houseId) : [...prev, houseId]
    );
  };

  const handleSelectAllUnassigned = () => {
    const unassigned = households.filter((h) => !h.teamId).map((h) => h.id);
    setSelectedHouseIds(unassigned);
  };

  const handleClearSelection = () => {
    setSelectedHouseIds([]);
  };

  // Assign houses to team (chunked in batches of ≤200 to comply with API cap)
  async function handleAssignSelected() {
    if (!targetTeamId || selectedHouseIds.length === 0) return;
    setAssigning(true);
    setErrorBanner(null);
    setSuccessBanner(null);
    const BATCH_SIZE = 200;
    const totalToAssign = selectedHouseIds.length;
    let assignedCount = 0;
    try {
      for (let i = 0; i < totalToAssign; i += BATCH_SIZE) {
        const batch = selectedHouseIds.slice(i, i + BATCH_SIZE);
        await api.assignHousesToTeam(targetTeamId, batch);
        assignedCount += batch.length;
      }
      setSuccessBanner(`Successfully assigned ${assignedCount} house(s) to team.`);
      setSelectedHouseIds([]);
      fetchHouseholds(selectedGn);
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to assign houses.');
      if (assignedCount > 0) {
        setSelectedHouseIds(selectedHouseIds.slice(assignedCount));
        fetchHouseholds(selectedGn);
      }
    } finally {
      setAssigning(false);
    }
  }

  // Unassign house from team
  async function handleUnassign(house: any) {
    if (!house.teamId) return;
    if (!(await askConfirm({ message: t('houses.confirm_unassign').replace('{houseNo}', house.houseNo), danger: true }))) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await api.unassignHouseFromTeam(house.teamId, house.id);
      setSuccessBanner(`House #${house.houseNo} unassigned from team.`);
      fetchHouseholds(selectedGn);
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to unassign house.');
    }
  }

  // Finish house
  async function handleFinish(house: any) {
    if (!(await askConfirm({ message: t('houses.confirm_finish').replace('{houseNo}', house.houseNo) }))) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await api.finishHousehold(house.id);
      setSuccessBanner(`House #${house.houseNo} marked as finished.`);
      fetchHouseholds(selectedGn);
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to finish house.');
    }
  }

  // Reopen house
  async function handleReopen(house: any) {
    if (!(await askConfirm({ message: t('houses.confirm_reopen').replace('{houseNo}', house.houseNo) }))) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await api.reopenHousehold(house.id);
      setSuccessBanner(t('houses.reopened'));
      fetchHouseholds(selectedGn);
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to reopen house.');
    }
  }

  useEffect(() => {
    if (showAddModal || showGnModal) setModalError(null);
  }, [showAddModal, showGnModal]);

  // Add Household
  async function handleAddHousehold(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedGn) return;
    if (newExtra?.missing.length) {
      setModalError(`${formText('pleaseAnswer', language)}: ${newExtra.missing.join(', ')}`);
      return;
    }
    setActionLoading(true);
    setModalError(null);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const created = await api.createHousehold({
        gnId: selectedGn,
        houseNo: newHouseNo.trim(),
        houseLeaderName: newHeadName.trim(),
        address: newAddress.trim() || undefined,
        villageName: newVillageName.trim() || undefined,
        isEpf: newIsEpf,
        isEtf: newIsEtf,
        isAswesuma: newIsAswesuma,
        isSamurdhi: newIsSamurdhi,
        isNonBeneficiary: newIsNonBeneficiary,
        hasSpecialNeeds: newHasSpecialNeeds,
      });
      await api.saveFormAnswers('household', created.id, newExtra).catch(() => setErrorBanner(formText('houseNotSaved', language)));
      setNewExtra(null);
      setShowAddModal(false);
      setSuccessBanner(t('houses.house_added'));
      setNewHouseNo('');
      setNewHeadName('');
      setNewAddress('');
      setNewVillageName('');
      setNewIsEpf(false);
      setNewIsEtf(false);
      setNewIsAswesuma(false);
      setNewIsSamurdhi(false);
      setNewIsNonBeneficiary(false);
      setNewHasSpecialNeeds(false);
      fetchHouseholds(selectedGn);
    } catch (err: any) {
      setModalError(`Failed to add household: ${err.message}`);
    } finally {
      setActionLoading(false);
    }
  }

  function openEditHouse(house: any) {
    setModalError(null);
    setEditExtra(null);
    setEditingHouse(house);
    setEditHouseForm({
      houseNo: house.houseNo || '',
      houseLeaderName: house.houseLeaderName || '',
      villageName: house.villageName || '',
      address: house.address || '',
      targetFemale: Number(house.targetFemale ?? 0),
      targetMale: Number(house.targetMale ?? 0),
      isSamurdhi: Boolean(house.isSamurdhi),
      isNonBeneficiary: Boolean(house.isNonBeneficiary),
      isAswesuma: Boolean(house.isAswesuma),
      isEpf: Boolean(house.isEpf),
      isEtf: Boolean(house.isEtf),
      hasSpecialNeeds: Boolean(house.hasSpecialNeeds),
      langSinhala: Boolean(house.langSinhala),
      langTamil: Boolean(house.langTamil),
      langEnglish: Boolean(house.langEnglish),
    });
  }

  async function handleUpdateHousehold(e: React.FormEvent) {
    e.preventDefault();
    if (!editingHouse) return;
    if (editExtra?.missing.length) {
      setModalError(`${formText('pleaseAnswer', language)}: ${editExtra.missing.join(', ')}`);
      return;
    }
    setActionLoading(true);
    setModalError(null);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await api.updateHousehold(editingHouse.id, {
        houseNo: editHouseForm.houseNo.trim(),
        houseLeaderName: editHouseForm.houseLeaderName.trim(),
        villageName: editHouseForm.villageName.trim(),
        address: editHouseForm.address.trim(),
        targetFemale: Number(editHouseForm.targetFemale) || 0,
        targetMale: Number(editHouseForm.targetMale) || 0,
        isSamurdhi: editHouseForm.isSamurdhi,
        isNonBeneficiary: editHouseForm.isNonBeneficiary,
        isAswesuma: editHouseForm.isAswesuma,
        isEpf: editHouseForm.isEpf,
        isEtf: editHouseForm.isEtf,
        hasSpecialNeeds: editHouseForm.hasSpecialNeeds,
        langSinhala: editHouseForm.langSinhala,
        langTamil: editHouseForm.langTamil,
        langEnglish: editHouseForm.langEnglish,
      });
      await api.saveFormAnswers('household', editingHouse.id, editExtra);
      setEditingHouse(null);
      setSuccessBanner(`House #${editHouseForm.houseNo.trim()} updated successfully.`);
      fetchHouseholds(selectedGn);
    } catch (err: any) {
      setModalError(err.message || 'Failed to update household.');
    } finally {
      setActionLoading(false);
    }
  }

  async function handleDeleteHousehold() {
    if (!deletingHouse || !canDeleteHouse) return;
    setActionLoading(true);
    setModalError(null);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await api.deleteHousehold(
        deletingHouse.id,
        deleteHouseReason.trim() || undefined
      );
      const removedNo = deletingHouse.houseNo;
      const removedId = deletingHouse.id;
      setDeletingHouse(null);
      setDeleteHouseReason('');
      setSelectedHouseIds((prev) => prev.filter((id) => id !== removedId));
      setSuccessBanner(`House #${removedNo} deleted successfully.`);
      fetchHouseholds(selectedGn);
    } catch (err: any) {
      setModalError(err.message || 'Failed to delete household.');
    } finally {
      setActionLoading(false);
    }
  }

  // GN Setup
  // Cancelling drops unsaved typing and shows the saved secretary details again.
  function closeGnModal() {
    const saved = gnDivisions.find((g) => g.id === selectedGn);
    setGnSecretaryName(saved?.secretaryName || '');
    setGnSecretaryContact(saved?.secretaryContact || '');
    setGnSecretaryEmail(saved?.secretaryEmail || '');
    setShowGnModal(false);
  }

  async function handleUpdateGnSetup(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedGn) return;
    setActionLoading(true);
    setModalError(null);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      // Send only what changed, so a field can be cleared but is never erased by accident.
      const saved: any = gnDivisions.find((g) => g.id === selectedGn);
      const changed = (value: string, before?: string) =>
        value.trim() === (before || '') ? undefined : value.trim();
      await api.updateGnDivision(selectedGn, {
        secretaryName: changed(gnSecretaryName, saved?.secretaryName),
        secretaryContact: changed(gnSecretaryContact, saved?.secretaryContact),
        secretaryEmail: changed(gnSecretaryEmail, saved?.secretaryEmail),
      });
      setShowGnModal(false);
      setSuccessBanner(t('houses.gn_updated'));
      setGnDivisions((prev) =>
        prev.map((g) =>
          g.id === selectedGn
            ? {
              ...g,
              secretaryName: gnSecretaryName.trim(),
              secretaryContact: gnSecretaryContact.trim(),
              secretaryEmail: gnSecretaryEmail.trim(),
            }
            : g
        )
      );
    } catch (err: any) {
      setModalError(`Failed to update GN setup: ${err.message}`);
    } finally {
      setActionLoading(false);
    }
  }

  const displayedHouseholds = households.filter((h) => {
    if (statusFilter === 'unassigned') return !h.teamId;
    if (statusFilter === 'assigned') return Boolean(h.teamId);
    if (statusFilter === 'finished') return isHouseholdFinished(h);
    return true;
  });

  const pages = Math.max(1, Math.ceil(matching / PAGE_SIZE));
  const start = page * PAGE_SIZE;
  const pageRows = displayedHouseholds.slice(start, start + PAGE_SIZE);
  const pageNumbers = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((n) => n >= 0 && n < pages);
  const unassignedIds = households.filter((h) => !h.teamId).map((h) => h.id);
  const allSelected = unassignedIds.length > 0 && unassignedIds.every((id) => selectedHouseIds.includes(id));

  const split = viewMode === 'split';
  const columnCount = split ? (isReadOnlyHouses ? 4 : 5) : (isReadOnlyHouses ? 8 : 9);

  const toggleHouseRecords = (h: any) => {
    if (selectedHouseholdFilter?.id === h.id) {
      setSelectedHouseholdFilter(null);
      return;
    }
    setSelectedHouseholdFilter({ id: h.id, houseNo: h.houseNo, leaderName: h.houseLeaderName });
    // Below this width the side panel sits under the list.
    if (split && window.innerWidth <= 1100) scrollTo('house-records-panel');
  };

  const teamLabel = (h: any) => {
    if (!h.teamId) return t('houses.unassigned');
    const team = teams.find((x) => x.id === h.teamId);
    return `Team ${team?.teamNo ?? h.team?.teamNo ?? h.teamId.slice(0, 8)}`;
  };
  const statusOf = (h: any): [string, string] => {
    if (isHouseholdFinished(h)) return ['done', t('houses.finished')];
    if (h.teamId) return ['busy', t('houses.in_progress')];
    return ['ready', t('houses.ready')];
  };

  const tiles = [
    ['blue', House, t('houses.total'), kpiStats.total, t('houses.total_note')],
    ['amber', ClipboardList, t('houses.unassigned'), kpiStats.unassigned, t('houses.unassigned_note')],
    ['green', CircleCheck, t('houses.assigned'), kpiStats.assigned, t('houses.assigned_note')],
    ['violet', CircleCheck, t('houses.finished'), kpiStats.finished, t('houses.finished_note')],
  ] as const;

  const quickActions = [
    [t('houses.quick_gn'), () => setShowGnModal(true)],
    [t('houses.quick_assign'), () => chooseStatus('unassigned')],
    [t('houses.quick_finish'), () => chooseStatus('assigned')],
  ] as const;

  return (
    <Shell activePath="/houses">
      <div className="page-container dash hs-page">
        <PageHero group="nav.group.field" icon={<House size={44} strokeWidth={2.4} />} current={t('nav.houses')} title={t('houses.page_title')} description={t(isReadOnlyHouses ? 'houses.subtitle_view' : 'houses.subtitle')}>
          {!isReadOnlyHouses && (
            <>
              <button type="button" onClick={() => setShowGnModal(true)} className="rp-btn page-hero-btn">
                <Settings size={17} />{t('houses.gn_setup')}
              </button>
              <button type="button" onClick={() => setShowAddModal(true)} className="rp-btn primary page-hero-btn">
                <Plus size={18} />{t('houses.add_house')}
              </button>
            </>
          )}
        </PageHero>

        {errorBanner && <p role="alert" className="dash-alert bad"><AlertCircle size={16} />{errorBanner}</p>}
        {successBanner && <p role="status" className="dash-alert hs-ok"><CheckCircle size={16} />{successBanner}</p>}

        <div className="dash-card hs-filters">
          <div className="dash-field">
            <label htmlFor="hs-district">{t('houses.district')}</label>
            <select id="hs-district" className="select-field" value={selectedDistrict} onChange={(e) => handleDistrictChange(e.target.value)} disabled={areaLocks.isDistrictLocked}>
              {districts.map((d) => <option key={d.id} value={d.id}>{d.nameEn || d.name}</option>)}
            </select>
          </div>
          <div className="dash-field">
            <label htmlFor="hs-ds">{t('houses.ds')}</label>
            <select id="hs-ds" className="select-field" value={selectedDs} onChange={(e) => handleDsChange(e.target.value)} disabled={areaLocks.isDsLocked}>
              {dsDivisions.map((ds) => <option key={ds.id} value={ds.id}>{ds.nameEn || ds.name}</option>)}
            </select>
          </div>
          <div className="dash-field">
            <label htmlFor="hs-gn">{t('houses.gn')}</label>
            <select id="hs-gn" className="select-field" value={selectedGn} onChange={(e) => loadGnData(e.target.value)} disabled={areaLocks.isGnLocked}>
              {gnDivisions.map((gn) => (
                <option key={gn.id} value={gn.id}>{gn.gnNumber || gn.gnCode} — {gn.gnName || gn.nameEn || gn.name}</option>
              ))}
            </select>
          </div>
          <button type="button" className="rp-btn hs-apply" disabled={!selectedGn || loading} onClick={() => loadGnData(selectedGn)}>
            <Filter size={15} />{t('houses.apply')}
          </button>
          <button type="button" className="rp-btn" onClick={clearFilters}>
            <FilterX size={15} />{t('houses.clear')}
          </button>
        </div>

        <dl className="sk-tiles hs-tiles">
          {tiles.map(([tone, Icon, label, value, note]) => (
            <div key={label} className={tone}>
              <span aria-hidden="true"><Icon size={26} /></span>
              <dt>{label}</dt>
              <dd>{value.toLocaleString()}</dd>
              <dd className="sk-note">{note}</dd>
            </div>
          ))}
          <div className="blue hs-records-tile">
            <span aria-hidden="true"><ChartColumn size={26} /></span>
            <dt><button type="button" aria-expanded={showRecords} aria-controls="records-section" onClick={() => (showRecords ? setShowRecords(false) : openRecords())}>{t('records.title')}</button></dt>
            <dd>{totalRecordsCount.toLocaleString()}</dd>
            <dd className="sk-note">{t('houses.records_note')}</dd>
          </div>
        </dl>

        <div className={split ? 'hs-split' : undefined}>
          <section className="dash-card">
            <div className="dash-card-head">
              <h2><House size={20} aria-hidden="true" />{t('houses.list')} <span className="dash-count">{t('houses.count').replace('{count}', matching.toLocaleString())}</span></h2>
              <div className="dash-tools">
                <div className="hs-views" role="group">
                  <button type="button" aria-pressed={!split} onClick={() => chooseView('stacked')}><Rows3 size={14} />{t('houses.stacked_view')}</button>
                  <button type="button" aria-pressed={split} onClick={() => chooseView('split')}><Columns2 size={14} />{t('houses.split_view')}</button>
                </div>
                <label className="dash-search hs-search">
                  <Search size={15} aria-hidden="true" />
                  <input type="search" value={houseSearch} placeholder={t('houses.search')} aria-label={t('houses.search')}
                    onChange={(e) => {
                      setHouseSearch(e.target.value);
                      setSelectedHouseIds([]);
                      fetchHouseholds(selectedGn, e.target.value);
                    }} />
                </label>
                <span className="sk-select">
                  <Filter size={15} aria-hidden="true" />
                  <select value={statusFilter} aria-label={t('houses.filter')} onChange={(e) => chooseStatus(e.target.value as typeof statusFilter)}>
                    <option value="all">{statusFilter === 'all' ? t('houses.filter') : t('houses.all')}</option>
                    <option value="unassigned">{t('houses.unassigned')}</option>
                    <option value="assigned">{t('houses.assigned')}</option>
                    <option value="finished">{t('houses.finished')}</option>
                  </select>
                </span>
              </div>
            </div>

            {!isReadOnlyHouses && selectedHouseIds.length > 0 && (
              <div className="hs-bulk">
                <strong>{t('houses.selected').replace('{count}', String(selectedHouseIds.length))}</strong>
                <button type="button" className="rp-btn small" onClick={handleClearSelection}>{t('houses.clear')}</button>
                <select className="select-field" aria-label={t('houses.team_assigned')} value={targetTeamId} onChange={(e) => setTargetTeamId(e.target.value)} disabled={teams.length === 0}>
                  {teams.length === 0 ? (
                    <option value="">{t('houses.no_teams_in_gn')}</option>
                  ) : (
                    teams.map((team) => (
                      <option key={team.id} value={team.id}>
                        Team {team.teamNo} ({team.activeMembers ?? team.memberLimit ?? 0}/{team.maxMembers} members)
                      </option>
                    ))
                  )}
                </select>
                <button type="button" className="rp-btn small primary" onClick={handleAssignSelected} disabled={assigning || !targetTeamId}>
                  {assigning ? <Loader2 size={14} className="animate-spin" /> : <ArrowRight size={14} />}
                  {t('houses.assign_btn')}
                </button>
              </div>
            )}

            <div className="dash-scroll">
              <table className="dash-table hs-table">
                <thead>
                  <tr>
                    {!isReadOnlyHouses && (
                      <th>
                        <input type="checkbox" aria-label={t('houses.select_all')} title={t('houses.select_all')} checked={allSelected} disabled={unassignedIds.length === 0}
                          onChange={() => (allSelected ? handleClearSelection() : handleSelectAllUnassigned())} />
                      </th>
                    )}
                    {!split && <th>#</th>}
                    <th>{t('houses.house_no')}</th>
                    <th>{t('houses.head_name')}</th>
                    {!split && <th>{t('houses.village_name')}</th>}
                    {!split && <th>{t('houses.team_assigned')}</th>}
                    <th>{t('houses.status')}</th>
                    {!split && <th>{t('houses.view_records')}</th>}
                    <th className="numeric">{t('houses.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr><td colSpan={columnCount} className="dash-empty">{t(loading ? 'houses.loading' : 'houses.none')}</td></tr>
                  ) : (
                    pageRows.map((h, i) => {
                      const [tone, status] = statusOf(h);
                      const filtered = selectedHouseholdFilter?.id === h.id;
                      return (
                        <React.Fragment key={h.id}>
                          <tr
                            className={filtered ? 'on' : split ? 'pick' : undefined}
                            onClick={split ? (e) => {
                              // Buttons and checkboxes in the row keep their own action.
                              if (!(e.target as HTMLElement).closest('button, input')) toggleHouseRecords(h);
                            } : undefined}>
                            {!isReadOnlyHouses && (
                              <td>
                                <input type="checkbox" aria-label={`${t('houses.house_no')} ${h.houseNo}`} disabled={Boolean(h.teamId)}
                                  checked={selectedHouseIds.includes(h.id)} onChange={() => handleToggleSelectHouse(h.id)} />
                              </td>
                            )}
                            {!split && <td><strong>{start + i + 1}</strong></td>}
                            <td><strong>#{h.houseNo}</strong></td>
                            <td>
                              <strong>{h.houseLeaderName}</strong>
                              {split && <small>{h.villageName || h.address || '—'}</small>}
                            </td>
                            {!split && <td>{h.villageName || h.address || '—'}</td>}
                            {!split && <td><span className={`hs-pill ${h.teamId ? 'team' : 'none'}`}>{teamLabel(h)}</span></td>}
                            <td>
                              <span className={`hs-pill ${tone}`}>{status}</span>
                              {split && <small>{teamLabel(h)}</small>}
                            </td>
                            {!split && (
                              <td>
                                <button type="button" className="hs-icon-btn wide" aria-expanded={filtered} aria-pressed={filtered} onClick={() => toggleHouseRecords(h)}>
                                  <ClipboardCheck size={14} />{t('houses.view_records')}
                                  <ChevronDown size={13} className={filtered ? 'hs-turn' : undefined} />
                                </button>
                              </td>
                            )}
                            <td>
                              <div className="hs-actions">
                                {split && (
                                  <button type="button" className="hs-icon-btn" aria-pressed={filtered} title={t('houses.view_records')} aria-label={t('houses.view_records')} onClick={() => toggleHouseRecords(h)}>
                                    <ClipboardCheck size={14} />
                                  </button>
                                )}
                                <button type="button" className="hs-icon-btn" onClick={() => setViewingHouse(h)} title={t('houses.view')} aria-label={t('houses.view')}>
                                  <Eye size={15} />
                                </button>
                                {canMutateHouse && (
                                  <button type="button" className="hs-icon-btn" onClick={() => openEditHouse(h)} title={t('houses.edit_house')} aria-label={t('houses.edit_house')}>
                                    <Pencil size={14} />
                                  </button>
                                )}
                                {canDeleteHouse && (
                                  <button type="button" className="hs-icon-btn danger" title={t('houses.delete_house')} aria-label={t('houses.delete_house')}
                                    onClick={() => {
                                      setModalError(null);
                                      setDeleteHouseReason('');
                                      setDeletingHouse(h);
                                    }}>
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {!split && filtered && selectedHouseholdFilter && (
                            <tr className="hs-inline">
                              <td colSpan={columnCount}>
                                <RecordsPanel
                                  key={h.id}
                                  compact
                                  hideAreaSelectors
                                  districtId={selectedDistrict}
                                  dsId={selectedDs}
                                  gnId={selectedGn}
                                  householdFilter={selectedHouseholdFilter}
                                  onClearHouseholdFilter={() => setSelectedHouseholdFilter(null)}
                                  refreshKey={recordsVersion}
                                  onChanged={recordsChanged}
                                />
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {matching > 0 && (
              <div className="rp-pager">
                <span>{t('houses.showing').replace('{from}', String(start + 1)).replace('{to}', String(Math.min(start + PAGE_SIZE, matching))).replace('{total}', matching.toLocaleString())}</span>
                <nav>
                  <button type="button" onClick={() => goToPage(page - 1)} disabled={loading || page === 0} aria-label={t('houses.prev')}><ChevronLeft size={14} /></button>
                  {pageNumbers.map((n, i) => (
                    <React.Fragment key={n}>
                      {i > 0 && n - pageNumbers[i - 1] > 1 && <span>…</span>}
                      <button type="button" aria-current={n === page ? 'page' : undefined} disabled={loading} onClick={() => goToPage(n)}>{n + 1}</button>
                    </React.Fragment>
                  ))}
                  <button type="button" onClick={() => goToPage(page + 1)} disabled={loading || page >= pages - 1} aria-label={t('houses.next')}><ChevronRight size={14} /></button>
                </nav>
              </div>
            )}
          </section>

          {split && (
            <aside id="house-records-panel" className="dash-card hs-side">
              <RecordsPanel
                key={selectedHouseholdFilter?.id ?? 'all'}
                compact
                hideAreaSelectors
                districtId={selectedDistrict}
                dsId={selectedDs}
                gnId={selectedGn}
                householdFilter={selectedHouseholdFilter}
                onClearHouseholdFilter={() => setSelectedHouseholdFilter(null)}
                refreshKey={recordsVersion}
                onChanged={recordsChanged}
              />
            </aside>
          )}
        </div>

        <div id="records-section" className={showRecords ? undefined : 'hs-hidden'}>
          <div className="hs-records-head">
            <button type="button" className="rp-btn small" onClick={() => setShowRecords(false)}><X size={13} />{t('houses.hide_records')}</button>
          </div>
          <RecordsPanel
            hideAreaSelectors={true}
            showHeader={false}
            districtId={selectedDistrict}
            dsId={selectedDs}
            gnId={selectedGn}
            onRecordCountChange={setTotalRecordsCount}
            refreshKey={recordsVersion}
            onChanged={recordsChanged}
          />
        </div>

        <section className="sk-about hs-support">
          <div>
            <span className="hs-support-icon" aria-hidden="true"><Headset size={34} /></span>
            <div>
              <h2>{t('houses.support_title')}</h2>
              <p>{t('houses.support_text')}</p>
              {selectedGn && (
                <p>
                  {t('houses.secretary')}: <strong>{gnSecretaryName || t('houses.not_set')}{gnSecretaryContact ? ` (${gnSecretaryContact})` : ''}</strong>
                  {' · '}{t('houses.teams')}: <strong>{teams.length}</strong>
                </p>
              )}
              <a className="rp-btn primary" href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('GRS support')}`}>
                <Mail size={15} />{t('houses.contact')}<ArrowRight size={15} />
              </a>
            </div>
          </div>
          <div>
            <span className="sk-tick big" aria-hidden="true"><Check size={15} /></span>
            <div>
              <h2>{t('houses.quick')}</h2>
              <ul>
                {quickActions.map(([label, run]) => (
                  <li key={label}>
                    <span className="sk-tick" aria-hidden="true"><Check size={11} /></span>
                    {isReadOnlyHouses ? label : <button type="button" onClick={run}>{label}</button>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <HouseArt />
        </section>

        {/* Add Household Modal */}
        {showAddModal && (
          <div className="modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal-content" style={{ maxWidth: '520px' }}>
              <div className="modal-header">
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                  {t('houses.add_house')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
                >
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleAddHousehold}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {modalError && (
                    <div role="alert" style={{ color: 'var(--danger-text)', background: 'var(--danger-bg)', padding: '10px 12px', borderRadius: 'var(--radius-sm)', fontSize: '13px' }}>{modalError}</div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label className="form-label">{t('houses.house_number')} *</label>
                      <input
                        type="text"
                        className="input-field"
                        placeholder="e.g. 102/B"
                        value={newHouseNo}
                        onChange={(e) => setNewHouseNo(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label">{t('houses.head_of_household')} *</label>
                      <input
                        type="text"
                        className="input-field"
                        placeholder="e.g. K. Perera"
                        value={newHeadName}
                        onChange={(e) => setNewHeadName(e.target.value)}
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="form-label">{t('houses.village_street')}</label>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. Pallekele"
                      value={newVillageName}
                      onChange={(e) => setNewVillageName(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="form-label">{t('houses.full_postal_address')}</label>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. No. 102/B, Temple Road"
                      value={newAddress}
                      onChange={(e) => setNewAddress(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="form-label">{t('houses.welfare_identifiers')}</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', fontSize: '13px', marginTop: '4px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={newIsSamurdhi}
                          onChange={(e) => {
                            setNewIsSamurdhi(e.target.checked);
                            if (e.target.checked) setNewIsNonBeneficiary(false);
                          }}
                        />
                        <span>Samurdhi</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={newIsAswesuma}
                          onChange={(e) => {
                            setNewIsAswesuma(e.target.checked);
                            if (e.target.checked) setNewIsNonBeneficiary(false);
                          }}
                        />
                        <span>Aswesuma</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={newIsEpf}
                          onChange={(e) => {
                            setNewIsEpf(e.target.checked);
                            if (e.target.checked) setNewIsNonBeneficiary(false);
                          }}
                        />
                        <span>EPF</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={newIsEtf}
                          onChange={(e) => {
                            setNewIsEtf(e.target.checked);
                            if (e.target.checked) setNewIsNonBeneficiary(false);
                          }}
                        />
                        <span>ETF</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={newIsNonBeneficiary}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setNewIsNonBeneficiary(checked);
                            if (checked) {
                              setNewIsSamurdhi(false);
                              setNewIsAswesuma(false);
                              setNewIsEpf(false);
                              setNewIsEtf(false);
                            }
                          }}
                        />
                        <span>Non-beneficiary</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input type="checkbox" checked={newHasSpecialNeeds} onChange={(e) => setNewHasSpecialNeeds(e.target.checked)} />
                        <span>Special Needs</span>
                      </label>
                    </div>
                  </div>
                </div>

                <ExtraQuestions target="household" gnId={selectedGn} value={newExtra} onChange={setNewExtra} />
                <div className="modal-footer">
                  <button type="button" onClick={() => setShowAddModal(false)} className="btn-secondary">
                    Cancel
                  </button>
                  <button type="submit" disabled={actionLoading} className="btn-primary">
                    {actionLoading ? <Loader2 size={16} className="animate-spin" /> : 'Register House'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {viewingHouse && (
          <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="house-view-title">
            <div className="modal-content" style={{ maxWidth: '440px' }}>
              <div className="modal-header">
                <h3 id="house-view-title" style={{ fontSize: '16px', fontWeight: 700 }}>
                  #{viewingHouse.houseNo} — {viewingHouse.houseLeaderName}
                </h3>
                <button type="button" className="hs-icon-btn" onClick={() => setViewingHouse(null)} aria-label={t('houses.close')}>
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body">
                <dl className="hs-facts">
                  <dt>{t('houses.village_name')}</dt><dd>{viewingHouse.villageName || '—'}</dd>
                  <dt>{t('houses.address')}</dt><dd>{viewingHouse.address || '—'}</dd>
                  <dt>{t('houses.team_assigned')}</dt><dd>{teamLabel(viewingHouse)}</dd>
                  <dt>{t('houses.status')}</dt><dd>{statusOf(viewingHouse)[1]}</dd>
                </dl>
              </div>
              {!isReadOnlyHouses && (viewingHouse.teamId || isHouseholdFinished(viewingHouse)) && (
                <div className="modal-footer">
                  {isHouseholdFinished(viewingHouse) ? (
                    <button type="button" className="btn-secondary" onClick={() => { setViewingHouse(null); handleReopen(viewingHouse); }}>
                      <RotateCcw size={13} />{t('houses.reopen_house')}
                    </button>
                  ) : (
                    <button type="button" className="btn-primary" onClick={() => { setViewingHouse(null); handleFinish(viewingHouse); }}>
                      <Check size={13} />{t('houses.finish_house')}
                    </button>
                  )}
                  {viewingHouse.teamId && (
                    <button type="button" className="btn-danger" onClick={() => { setViewingHouse(null); handleUnassign(viewingHouse); }}>
                      {t('houses.unassign')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* GN Setup Modal */}
        {showGnModal && (
          <div className="modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal-content" style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                  {t('houses.gn_setup')}
                </h3>
                <button
                  type="button"
                  onClick={closeGnModal}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
                >
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleUpdateGnSetup}>
                <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  {modalError && (
                    <div role="alert" style={{ color: 'var(--danger-text)', background: 'var(--danger-bg)', padding: '10px 12px', borderRadius: 'var(--radius-sm)', fontSize: '13px' }}>{modalError}</div>
                  )}
                  <div>
                    <label className="form-label">{t('houses.secretary_name')}</label>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. W.M. Jayawardena"
                      value={gnSecretaryName}
                      onChange={(e) => setGnSecretaryName(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="form-label">{t('houses.secretary_phone')}</label>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. +94771234567"
                      value={gnSecretaryContact}
                      onChange={(e) => setGnSecretaryContact(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="form-label">{t('houses.secretary_email')}</label>
                    <input
                      type="email"
                      className="input-field"
                      placeholder="e.g. secretary.gn101@grs.gov.lk"
                      value={gnSecretaryEmail}
                      onChange={(e) => setGnSecretaryEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div className="modal-footer">
                  <button type="button" onClick={closeGnModal} className="btn-secondary">
                    Cancel
                  </button>
                  <button type="submit" disabled={actionLoading} className="btn-primary">
                    {actionLoading ? <Loader2 size={16} className="animate-spin" /> : 'Save Setup'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Household Modal */}
        {editingHouse && (
          <div className="modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal-content" style={{ maxWidth: '560px' }}>
              <div className="modal-header">
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                    {t('houses.edit_house')}
                  </h3>
                  <p style={{ fontSize: '12px', color: 'var(--slate-500)', margin: '2px 0 0 0' }}>
                    House #{editingHouse.houseNo} — {editingHouse.houseLeaderName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setEditingHouse(null); setModalError(null); }}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--slate-400)', padding: '4px' }}
                >
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleUpdateHousehold}>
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

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label className="form-label">{t('houses.house_number')} *</label>
                      <input
                        type="text"
                        className="input-field"
                        value={editHouseForm.houseNo}
                        onChange={(e) => setEditHouseForm({ ...editHouseForm, houseNo: e.target.value })}
                        required
                      />
                    </div>
                    <div>
                      <label className="form-label">{t('houses.head_of_household')} *</label>
                      <input
                        type="text"
                        className="input-field"
                        value={editHouseForm.houseLeaderName}
                        onChange={(e) => setEditHouseForm({ ...editHouseForm, houseLeaderName: e.target.value })}
                        required
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label className="form-label">{t('houses.village_street')}</label>
                      <input
                        type="text"
                        className="input-field"
                        value={editHouseForm.villageName}
                        onChange={(e) => setEditHouseForm({ ...editHouseForm, villageName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="form-label">{t('houses.full_postal_address')}</label>
                      <input
                        type="text"
                        className="input-field"
                        value={editHouseForm.address}
                        onChange={(e) => setEditHouseForm({ ...editHouseForm, address: e.target.value })}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label className="form-label">{t('houses.target_female_count')}</label>
                      <input
                        type="number"
                        min="0"
                        max="99"
                        className="input-field"
                        value={editHouseForm.targetFemale}
                        onChange={(e) => setEditHouseForm({ ...editHouseForm, targetFemale: parseInt(e.target.value) || 0 })}
                      />
                    </div>
                    <div>
                      <label className="form-label">{t('houses.target_male_count')}</label>
                      <input
                        type="number"
                        min="0"
                        max="99"
                        className="input-field"
                        value={editHouseForm.targetMale}
                        onChange={(e) => setEditHouseForm({ ...editHouseForm, targetMale: parseInt(e.target.value) || 0 })}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="form-label">{t('houses.welfare_identifiers')}</label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '8px', fontSize: '13px', marginTop: '4px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={editHouseForm.isSamurdhi}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditHouseForm({
                              ...editHouseForm,
                              isSamurdhi: checked,
                              ...(checked ? { isNonBeneficiary: false } : {}),
                            });
                          }}
                        />
                        <span>Samurdhi</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={editHouseForm.isAswesuma}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditHouseForm({
                              ...editHouseForm,
                              isAswesuma: checked,
                              ...(checked ? { isNonBeneficiary: false } : {}),
                            });
                          }}
                        />
                        <span>Aswesuma</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={editHouseForm.isEpf}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditHouseForm({
                              ...editHouseForm,
                              isEpf: checked,
                              ...(checked ? { isNonBeneficiary: false } : {}),
                            });
                          }}
                        />
                        <span>EPF</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={editHouseForm.isEtf}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditHouseForm({
                              ...editHouseForm,
                              isEtf: checked,
                              ...(checked ? { isNonBeneficiary: false } : {}),
                            });
                          }}
                        />
                        <span>ETF</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={editHouseForm.isNonBeneficiary}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditHouseForm({
                              ...editHouseForm,
                              isNonBeneficiary: checked,
                              ...(checked ? { isSamurdhi: false, isAswesuma: false, isEpf: false, isEtf: false } : {}),
                            });
                          }}
                        />
                        <span>Non-beneficiary</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input type="checkbox" checked={editHouseForm.hasSpecialNeeds} onChange={(e) => setEditHouseForm({ ...editHouseForm, hasSpecialNeeds: e.target.checked })} />
                        <span>Special Needs</span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="form-label">{t('houses.household_languages')}</label>
                    <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '13px', marginTop: '4px' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input type="checkbox" checked={editHouseForm.langSinhala} onChange={(e) => setEditHouseForm({ ...editHouseForm, langSinhala: e.target.checked })} />
                        <span>Sinhala</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input type="checkbox" checked={editHouseForm.langTamil} onChange={(e) => setEditHouseForm({ ...editHouseForm, langTamil: e.target.checked })} />
                        <span>Tamil</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input type="checkbox" checked={editHouseForm.langEnglish} onChange={(e) => setEditHouseForm({ ...editHouseForm, langEnglish: e.target.checked })} />
                        <span>English</span>
                      </label>
                    </div>
                  </div>
                </div>

                <ExtraQuestions target="household" gnId={selectedGn} recordId={editingHouse?.id} value={editExtra} onChange={setEditExtra} />
                <div className="modal-footer">
                  <button type="button" onClick={() => { setEditingHouse(null); setModalError(null); }} className="btn-secondary">
                    Cancel
                  </button>
                  <button type="submit" disabled={actionLoading} className="btn-primary">
                    {actionLoading ? <Loader2 size={16} className="animate-spin" /> : t('common.save_changes')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Delete Household Confirmation Modal */}
        {deletingHouse && canDeleteHouse && (
          <div className="modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal-content" style={{ maxWidth: '440px' }}>
              <div className="modal-header">
                <div>
                  <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--danger-text)' }}>
                    {t('houses.delete_house')}
                  </h3>
                  <p style={{ fontSize: '12px', color: 'var(--slate-500)', margin: '2px 0 0 0' }}>
                    House #{deletingHouse.houseNo} — {deletingHouse.houseLeaderName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setDeletingHouse(null); setModalError(null); }}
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
                  Are you sure you want to delete household <strong>#{deletingHouse.houseNo}</strong>? Households with active client survey records attached cannot be deleted until those client records are removed or reassigned (Decision C6).
                </p>
                <div>
                  <label className="form-label">{t('houses.deletion_reason')}</label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="e.g. Duplicate or entered in wrong GN"
                    value={deleteHouseReason}
                    onChange={(e) => setDeleteHouseReason(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" onClick={() => { setDeletingHouse(null); setModalError(null); }} className="btn-secondary">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDeleteHousehold}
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
      </div>
    </Shell>
  );
}
