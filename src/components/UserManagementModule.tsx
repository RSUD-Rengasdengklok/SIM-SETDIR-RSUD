import React, { useState } from 'react';
import {
  Building2,
  Check,
  Copy,
  Edit3,
  FileSpreadsheet,
  GitBranch,
  KeyRound,
  Layers,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  UserX,
  X,
} from 'lucide-react';
import {
  BIDANG_LIST,
  getBidangBySeksi,
  getManagementStaffTitle,
  getSeksiByBidang,
  MasterUnit,
  ORG_STRUCTURE,
  resolveUnitMapping,
  ROLES,
  SEKSI_LIST,
  UserAccount,
  UserRole,
} from '../types';
import {
  FIREBASE_PROJECT_ID,
  isInternalStaffEmail,
  toStaffEmail,
} from '../firebase';
import {
  BulkAccountProvisionModal,
  buildBulkAccountCandidates,
} from './BulkAccountProvisionModal';
import {
  BulkPasswordActionResult,
  BulkPasswordManagerPanel,
  BulkPasswordMode,
} from './BulkPasswordManagerPanel';
import {
  exportAccountsToExcel,
  exportMasterUnitsToExcel,
} from '../utils/excelExport';

export interface CreateAccountResult {
  error?: string;
  needsEmailPasswordEnable?: boolean;
}

interface UserManagementModuleProps {
  accounts: UserAccount[];
  masterUnits: MasterUnit[];
  currentUserId: string;
  onAddAccount: (
    account: Omit<UserAccount, 'id' | 'createdAt'>,
    options?: { suppressToast?: boolean }
  ) => Promise<CreateAccountResult>;
  onBulkAccountFinish?: (createdCount: number, failedCount: number) => void;
  onUpdateAccount: (
    userId: string,
    updates: Omit<UserAccount, 'id' | 'createdAt' | 'password'>
  ) => Promise<void> | void;
  onDeleteAccount: (userId: string) => Promise<void> | void;
  onSendPasswordReset: (email: string) => Promise<string | null>;
  onBulkUpdateWithOldPassword: (
    account: UserAccount,
    oldPassword: string,
    newPassword: string
  ) => Promise<BulkPasswordActionResult>;
  onRecoverForgottenAccount: (
    account: UserAccount,
    newUsername: string,
    newPassword: string
  ) => Promise<BulkPasswordActionResult>;
  onCleanNumberedAccount: (
    account: UserAccount,
    cleanUsername: string,
    currentOldPassword: string,
    targetNewPassword: string
  ) => Promise<BulkPasswordActionResult>;
  onBulkPasswordFinish?: (
    mode: BulkPasswordMode,
    successCount: number,
    failedCount: number
  ) => void;
  onOpenSelfPasswordModal?: () => void;
  onToggleActive: (userId: string) => Promise<void> | void;
  onAddMasterUnit: (unit: Omit<MasterUnit, 'id'>) => Promise<void> | void;
  onUpdateMasterUnit: (
    unitId: string,
    updates: Omit<MasterUnit, 'id'>
  ) => Promise<void> | void;
  onDeleteMasterUnit: (unitId: string) => Promise<void> | void;
  onExportSuccess?: (msg: string) => void;
}

export const UserManagementModule: React.FC<UserManagementModuleProps> = ({
  accounts,
  masterUnits,
  currentUserId,
  onAddAccount,
  onBulkAccountFinish,
  onUpdateAccount,
  onDeleteAccount,
  onSendPasswordReset,
  onBulkUpdateWithOldPassword,
  onRecoverForgottenAccount,
  onCleanNumberedAccount,
  onBulkPasswordFinish,
  onOpenSelfPasswordModal,
  onToggleActive,
  onAddMasterUnit,
  onUpdateMasterUnit,
  onDeleteMasterUnit,
  onExportSuccess,
}) => {
  const [activeTab, setActiveTab] = useState<
    'akun' | 'kelola_sandi' | 'struktur_unit'
  >('akun');
  const [showBulkModal, setShowBulkModal] = useState(false);

  // Account list filter state
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lastCreatedCred, setLastCreatedCred] = useState<{
    username: string;
    password: string;
    namaLengkap: string;
    role: UserRole;
  } | null>(null);

  const unitNames = masterUnits.map((u) => u.namaUnit);
  const defaultUnitName = unitNames[0] || 'Instalasi Gawat Darurat (IGD)';
  const existingSuperAdmin = accounts.find((a) => a.role === 'SUPER_ADMIN');
  const pendingBulkCount = buildBulkAccountCandidates(masterUnits, accounts).filter(
    (c) => !c.alreadyExists
  ).length;

  // Add account modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [jabatan, setJabatan] = useState('Kepala Instalasi / Ruangan');
  const [role, setRole] = useState<UserRole>('UNIT');
  const [unitScope, setUnitScope] = useState(defaultUnitName);
  const [customUnitScope, setCustomUnitScope] = useState('');
  const [bidangScope, setBidangScope] = useState(BIDANG_LIST[0]);
  const [seksiScope, setSeksiScope] = useState(getSeksiByBidang(BIDANG_LIST[0])[0]);
  const [mgmtSeksiScope, setMgmtSeksiScope] = useState<string>(SEKSI_LIST[0]);
  const [addActive, setAddActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [needsEmailPassGuide, setNeedsEmailPassGuide] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);

  // Reset password modal state
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [resetFeedback, setResetFeedback] = useState<string | null>(null);
  const [sendingReset, setSendingReset] = useState(false);

  // Full Edit Account modal state
  const [editTarget, setEditTarget] = useState<UserAccount | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editNamaLengkap, setEditNamaLengkap] = useState('');
  const [editJabatan, setEditJabatan] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('UNIT');
  const [editUnit, setEditUnit] = useState(defaultUnitName);
  const [editCustomUnit, setEditCustomUnit] = useState('');
  const [editBidang, setEditBidang] = useState(BIDANG_LIST[0]);
  const [editSeksi, setEditSeksi] = useState(getSeksiByBidang(BIDANG_LIST[0])[0]);
  const [editMgmtSeksiScope, setEditMgmtSeksiScope] = useState<string>(SEKSI_LIST[0]);
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);

  const isAutoSuggestedJabatan = (currentVal: string): boolean => {
    const trimmed = currentVal.trim();
    if (!trimmed) return true;
    const baseDefaults = [
      'Kepala Instalasi / Ruangan',
      'Staf Unit / Instalasi',
      'Staf Manajemen RSUD',
      'Staf Manajemen Lintas RSUD',
      'Kepala Seksi / Kasubbag',
      'Kepala Bidang / Bagian',
    ];
    if (baseDefaults.includes(trimmed)) return true;
    return SEKSI_LIST.some((s) => getManagementStaffTitle(s) === trimmed);
  };

  // Delete account confirmation modal state
  const [deleteTarget, setDeleteTarget] = useState<UserAccount | null>(null);

  // Master Unit management state (Tab 2)
  const [unitSearch, setUnitSearch] = useState('');
  const [unitBidangFilter, setUnitBidangFilter] = useState<string>('ALL');
  const [showAddUnitModal, setShowAddUnitModal] = useState(false);
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitBidang, setNewUnitBidang] = useState(BIDANG_LIST[0]);
  const [newUnitSeksi, setNewUnitSeksi] = useState(
    getSeksiByBidang(BIDANG_LIST[0])[0]
  );
  const [unitFormError, setUnitFormError] = useState<string | null>(null);

  const [editUnitTarget, setEditUnitTarget] = useState<MasterUnit | null>(null);
  const [editUnitName, setEditUnitName] = useState('');
  const [editUnitBidang, setEditUnitBidang] = useState(BIDANG_LIST[0]);
  const [editUnitSeksi, setEditUnitSeksi] = useState(
    getSeksiByBidang(BIDANG_LIST[0])[0]
  );
  const [editUnitError, setEditUnitError] = useState<string | null>(null);
  const [deleteUnitTarget, setDeleteUnitTarget] = useState<MasterUnit | null>(null);

  const filteredAccounts = accounts.filter((acc) => {
    if (roleFilter !== 'ALL' && acc.role !== roleFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      acc.username.toLowerCase().includes(q) ||
      acc.namaLengkap.toLowerCase().includes(q) ||
      acc.jabatan.toLowerCase().includes(q) ||
      acc.unitScope.toLowerCase().includes(q) ||
      acc.bidangScope.toLowerCase().includes(q) ||
      (acc.seksiScope || '').toLowerCase().includes(q)
    );
  });

  const filteredMasterUnits = masterUnits.filter((u) => {
    if (unitBidangFilter !== 'ALL' && u.bidang !== unitBidangFilter) return false;
    const q = unitSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.namaUnit.toLowerCase().includes(q) ||
      u.bidang.toLowerCase().includes(q) ||
      u.seksi.toLowerCase().includes(q)
    );
  });

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCopyUsernameInfo = async (acc: UserAccount) => {
    const text = `Akun SIM-SETDIR RSUD\nNama: ${acc.namaLengkap}\nUsername Login: ${acc.username}\nPeran: ${acc.role}\n(Kata sandi terenkripsi di Firebase Authentication)`;
    await copyText(text, acc.id);
  };

  // Auto-sync Bidang & Seksi when selecting a Unit in Create Account modal
  const handleSelectCreateUnit = (val: string) => {
    setUnitScope(val);
    if (val !== '__CUSTOM__') {
      const mapping = resolveUnitMapping(val, masterUnits);
      setBidangScope(mapping.bidang);
      setSeksiScope(mapping.seksi);
    }
  };

  const handleSelectCreateBidang = (val: string) => {
    setBidangScope(val);
    const seksiOptions = getSeksiByBidang(val);
    if (!seksiOptions.includes(seksiScope)) {
      setSeksiScope(seksiOptions[0]);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNeedsEmailPassGuide(false);
    const cleanUser = username.trim().toLowerCase();
    if (cleanUser.length < 3) {
      setFormError('Username minimal 3 karakter.');
      return;
    }
    if (accounts.some((a) => a.username.toLowerCase() === cleanUser)) {
      setFormError(`Username "${cleanUser}" sudah digunakan. Pilih username lain.`);
      return;
    }
    if (password.trim().length < 6) {
      setFormError('Kata sandi Firebase Auth minimal 6 karakter.');
      return;
    }
    if (role === 'SUPER_ADMIN' && existingSuperAdmin) {
      setFormError(
        `Sistem dikunci hanya untuk 1 Super Admin (saat ini: @${existingSuperAdmin.username}).`
      );
      return;
    }

    let finalUnit = 'ALL';
    let finalBidang = 'ALL';
    let finalSeksi = 'ALL';

    if (role === 'UNIT' || role === 'STAF_UNIT') {
      if (unitScope === '__CUSTOM__') {
        const customName = customUnitScope.trim() || defaultUnitName;
        finalUnit = customName;
        finalBidang = bidangScope;
        finalSeksi = seksiScope;
        if (
          !masterUnits.some(
            (u) => u.namaUnit.toLowerCase() === customName.toLowerCase()
          )
        ) {
          await onAddMasterUnit({
            namaUnit: customName,
            bidang: finalBidang,
            seksi: finalSeksi,
          });
        }
      } else {
        finalUnit = unitScope;
        const mapped = resolveUnitMapping(unitScope, masterUnits);
        finalBidang = mapped.bidang;
        finalSeksi = mapped.seksi;
      }
    } else if (role === 'STAF_MANAJEMEN') {
      finalUnit = 'ALL';
      if (mgmtSeksiScope === 'ALL') {
        finalBidang = 'ALL';
        finalSeksi = 'ALL';
      } else {
        finalBidang = getBidangBySeksi(mgmtSeksiScope);
        finalSeksi = mgmtSeksiScope;
      }
    } else if (role === 'KASI') {
      finalUnit = 'ALL';
      finalBidang = bidangScope;
      finalSeksi = seksiScope;
    } else if (role === 'KABID') {
      finalUnit = 'ALL';
      finalBidang = bidangScope;
      finalSeksi = 'ALL';
    }

    setCreatingAccount(true);
    try {
      const result = await onAddAccount({
        username: cleanUser,
        email: toStaffEmail(cleanUser),
        password: password.trim(),
        namaLengkap: namaLengkap.trim(),
        jabatan: jabatan.trim(),
        role,
        unitScope: finalUnit,
        bidangScope: finalBidang,
        seksiScope: finalSeksi,
        active: addActive,
      });

      if (result.error) {
        setFormError(result.error);
        setNeedsEmailPassGuide(Boolean(result.needsEmailPasswordEnable));
        return;
      }

      setLastCreatedCred({
        username: cleanUser,
        password: password.trim(),
        namaLengkap: namaLengkap.trim(),
        role,
      });
      setUsername('');
      setPassword('');
      setNamaLengkap('');
      setCustomUnitScope('');
      setShowAddModal(false);
    } finally {
      setCreatingAccount(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    const email = resetTarget.email || toStaffEmail(resetTarget.username);
    if (isInternalStaffEmail(email)) {
      setResetFeedback(
        `Akun internal (@${resetTarget.username}) tidak terhubung kotak masuk email. Gunakan tombol "Pulihkan / Reset di Tab Massal" untuk mengganti sandi atau memulihkan akun tanpa angka.`
      );
      return;
    }
    setSendingReset(true);
    setResetFeedback(null);
    try {
      const err = await onSendPasswordReset(email);
      if (err) {
        setResetFeedback(err);
      } else {
        setResetFeedback(`Tautan reset sandi Firebase telah dikirim ke ${email}.`);
      }
    } finally {
      setSendingReset(false);
    }
  };

  const openFullEditModal = (acc: UserAccount) => {
    setEditTarget(acc);
    setEditUsername(acc.username);
    setEditNamaLengkap(acc.namaLengkap);
    setEditJabatan(acc.jabatan);
    setEditRole(acc.role);

    const isKnownUnit = unitNames.includes(acc.unitScope);
    if (acc.unitScope === 'ALL') {
      setEditUnit(defaultUnitName);
      setEditCustomUnit('');
    } else if (isKnownUnit) {
      setEditUnit(acc.unitScope);
      setEditCustomUnit('');
    } else {
      setEditUnit('__CUSTOM__');
      setEditCustomUnit(acc.unitScope);
    }

    const initialBidang =
      acc.bidangScope && BIDANG_LIST.includes(acc.bidangScope)
        ? acc.bidangScope
        : acc.unitScope !== 'ALL'
        ? resolveUnitMapping(acc.unitScope, masterUnits).bidang
        : BIDANG_LIST[0];
    setEditBidang(initialBidang);

    const validSeksiForBidang = getSeksiByBidang(initialBidang);
    const initialSeksi =
      acc.seksiScope && validSeksiForBidang.includes(acc.seksiScope)
        ? acc.seksiScope
        : acc.unitScope !== 'ALL'
        ? resolveUnitMapping(acc.unitScope, masterUnits).seksi
        : validSeksiForBidang[0];
    setEditSeksi(initialSeksi);
    if (acc.role === 'STAF_MANAJEMEN') {
      setEditMgmtSeksiScope(
        acc.seksiScope &&
          acc.seksiScope !== 'ALL' &&
          SEKSI_LIST.includes(acc.seksiScope)
          ? acc.seksiScope
          : 'ALL'
      );
    } else {
      setEditMgmtSeksiScope(initialSeksi);
    }

    setEditActive(acc.active);
    setEditError(null);
  };

  const handleSelectEditUnit = (val: string) => {
    setEditUnit(val);
    if (val !== '__CUSTOM__') {
      const mapping = resolveUnitMapping(val, masterUnits);
      setEditBidang(mapping.bidang);
      setEditSeksi(mapping.seksi);
    }
  };

  const handleSelectEditBidang = (val: string) => {
    setEditBidang(val);
    const seksiOptions = getSeksiByBidang(val);
    if (!seksiOptions.includes(editSeksi)) {
      setEditSeksi(seksiOptions[0]);
    }
  };

  const handleFullEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditError(null);

    const cleanUser = editUsername.trim().toLowerCase();
    if (cleanUser.length < 3) {
      setEditError('Username minimal 3 karakter.');
      return;
    }
    if (
      accounts.some(
        (a) => a.id !== editTarget.id && a.username.toLowerCase() === cleanUser
      )
    ) {
      setEditError(`Username "${cleanUser}" sudah dipakai akun lain.`);
      return;
    }
    if (!editNamaLengkap.trim() || !editJabatan.trim()) {
      setEditError('Nama lengkap dan jabatan wajib diisi.');
      return;
    }
    if (
      editRole === 'SUPER_ADMIN' &&
      existingSuperAdmin &&
      existingSuperAdmin.id !== editTarget.id
    ) {
      setEditError(
        `Sistem dikunci hanya untuk 1 Super Admin (saat ini: @${existingSuperAdmin.username}).`
      );
      return;
    }

    let finalUnit = 'ALL';
    let finalBidang = 'ALL';
    let finalSeksi = 'ALL';

    if (editRole === 'UNIT' || editRole === 'STAF_UNIT') {
      if (editUnit === '__CUSTOM__') {
        const customName = editCustomUnit.trim() || defaultUnitName;
        finalUnit = customName;
        finalBidang = editBidang;
        finalSeksi = editSeksi;
        if (
          !masterUnits.some(
            (u) => u.namaUnit.toLowerCase() === customName.toLowerCase()
          )
        ) {
          onAddMasterUnit({
            namaUnit: customName,
            bidang: finalBidang,
            seksi: finalSeksi,
          });
        }
      } else {
        finalUnit = editUnit;
        const mapped = resolveUnitMapping(editUnit, masterUnits);
        finalBidang = mapped.bidang;
        finalSeksi = mapped.seksi;
      }
    } else if (editRole === 'STAF_MANAJEMEN') {
      finalUnit = 'ALL';
      if (editMgmtSeksiScope === 'ALL') {
        finalBidang = 'ALL';
        finalSeksi = 'ALL';
      } else {
        finalBidang = getBidangBySeksi(editMgmtSeksiScope);
        finalSeksi = editMgmtSeksiScope;
      }
    } else if (editRole === 'KASI') {
      finalUnit = 'ALL';
      finalBidang = editBidang;
      finalSeksi = editSeksi;
    } else if (editRole === 'KABID') {
      finalUnit = 'ALL';
      finalBidang = editBidang;
      finalSeksi = 'ALL';
    }

    onUpdateAccount(editTarget.id, {
      username: cleanUser,
      email: editTarget.email,
      namaLengkap: editNamaLengkap.trim(),
      jabatan: editJabatan.trim(),
      role: editRole,
      unitScope: finalUnit,
      bidangScope: finalBidang,
      seksiScope: finalSeksi,
      active: editTarget.id === currentUserId ? true : editActive,
    });
    setEditTarget(null);
  };

  // Master Unit CRUD handlers
  const handleAddMasterUnitSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setUnitFormError(null);
    const cleanName = newUnitName.trim();
    if (cleanName.length < 3) {
      setUnitFormError('Nama Unit / Instalasi minimal 3 karakter.');
      return;
    }
    if (
      masterUnits.some(
        (u) => u.namaUnit.toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      setUnitFormError(`Unit "${cleanName}" sudah terdaftar di Master Unit.`);
      return;
    }
    onAddMasterUnit({
      namaUnit: cleanName,
      bidang: newUnitBidang,
      seksi: newUnitSeksi,
    });
    setNewUnitName('');
    setShowAddUnitModal(false);
  };

  const openEditUnitModal = (unit: MasterUnit) => {
    setEditUnitTarget(unit);
    setEditUnitName(unit.namaUnit);
    const validBidang = BIDANG_LIST.includes(unit.bidang)
      ? unit.bidang
      : BIDANG_LIST[0];
    setEditUnitBidang(validBidang);
    const seksiOpts = getSeksiByBidang(validBidang);
    setEditUnitSeksi(
      seksiOpts.includes(unit.seksi) ? unit.seksi : seksiOpts[0]
    );
    setEditUnitError(null);
  };

  const handleEditUnitSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUnitTarget) return;
    setEditUnitError(null);
    const cleanName = editUnitName.trim();
    if (cleanName.length < 3) {
      setEditUnitError('Nama Unit / Instalasi minimal 3 karakter.');
      return;
    }
    if (
      masterUnits.some(
        (u) =>
          u.id !== editUnitTarget.id &&
          u.namaUnit.toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      setEditUnitError(`Nama unit "${cleanName}" sudah digunakan unit lain.`);
      return;
    }
    onUpdateMasterUnit(editUnitTarget.id, {
      namaUnit: cleanName,
      bidang: editUnitBidang,
      seksi: editUnitSeksi,
    });
    setEditUnitTarget(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1E2F2D]">
            Kelola Akun, Hak Akses &amp; Struktur Unit RSUD
          </h1>
          <p className="text-sm text-[#516663] mt-0.5">
            Otoritas Super Admin (<code>chandra</code>) &amp; Sekretaris Direktur: kelola akun pengguna serta pemetaan Unit/Instalasi ke dalam 3 Bidang/Bagian dan 8 Seksi/Sub Bagian resmi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeTab === 'akun' ? (
            <>
              <button
                type="button"
                disabled={filteredAccounts.length === 0}
                onClick={() => {
                  const count = exportAccountsToExcel(filteredAccounts);
                  onExportSuccess?.(
                    `Daftar Akun RSUD (${count} akun, tanpa kata sandi) berhasil diunduh ke Excel (.xlsx).`
                  );
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
                <span>
                  Unduh Excel (
                  <span className="font-mono tabular-nums">
                    {filteredAccounts.length}
                  </span>
                  )
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('kelola_sandi')}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-white border border-[#DCE6E4] rounded-xl hover:border-[#3D5552]/50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-4 h-4 text-[#CA9A24]" />
                <span>Reset Sandi Massal</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBulkModal(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#1E2F2D] bg-[#FBF5E6] border border-[#CA9A24]/50 rounded-xl hover:bg-[#F5E8C3] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-4 h-4 text-[#9A7110]" />
                <span>
                  Generate Akun Massal
                  {pendingBulkCount > 0 ? ` (${pendingBulkCount})` : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setShowAddModal(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 text-[#F4C74E]" />
                <span>Tambah Akun Pengguna</span>
              </button>
            </>
          ) : activeTab === 'struktur_unit' ? (
            <>
              <button
                type="button"
                disabled={filteredMasterUnits.length === 0}
                onClick={() => {
                  const count = exportMasterUnitsToExcel(filteredMasterUnits);
                  onExportSuccess?.(
                    `Daftar Master Unit (${count} unit) berhasil diunduh ke Excel (.xlsx).`
                  );
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
                <span>
                  Unduh Excel (
                  <span className="font-mono tabular-nums">
                    {filteredMasterUnits.length}
                  </span>
                  )
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnitFormError(null);
                  setShowAddUnitModal(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4 text-[#F4C74E]" />
                <span>Tambah Unit / Instalasi Baru</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setActiveTab('akun')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-white border border-[#DCE6E4] rounded-xl hover:border-[#3D5552]/50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Users className="w-4 h-4 text-[#CA9A24]" />
              <span>Kembali ke Daftar Akun</span>
            </button>
          )}
        </div>
      </div>

      {/* Top Module Switcher: Daftar Akun vs Kelola & Reset Sandi Massal vs Struktur & Master Unit */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 bg-white rounded-2xl border border-[#DCE6E4] w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('akun')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
            activeTab === 'akun'
              ? 'bg-[#3D5552] text-white'
              : 'text-[#516663] hover:text-[#1E2F2D]'
          }`}
        >
          <Users className="w-4 h-4 text-[#CA9A24]" />
          <span>Daftar Akun &amp; Hak Akses ({accounts.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('kelola_sandi')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
            activeTab === 'kelola_sandi'
              ? 'bg-[#3D5552] text-white'
              : 'text-[#516663] hover:text-[#1E2F2D]'
          }`}
        >
          <KeyRound className="w-4 h-4 text-[#CA9A24]" />
          <span>Kelola &amp; Reset Sandi Massal</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('struktur_unit')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition-colors cursor-pointer ${
            activeTab === 'struktur_unit'
              ? 'bg-[#3D5552] text-white'
              : 'text-[#516663] hover:text-[#1E2F2D]'
          }`}
        >
          <GitBranch className="w-4 h-4 text-[#CA9A24]" />
          <span>
            Kelola Struktur Bidang/Seksi &amp; Master Unit ({masterUnits.length} Unit)
          </span>
        </button>
      </div>

      {activeTab === 'kelola_sandi' ? (
        <BulkPasswordManagerPanel
          accounts={accounts}
          currentUserId={currentUserId}
          onBulkUpdateWithOldPassword={onBulkUpdateWithOldPassword}
          onRecoverForgottenAccount={onRecoverForgottenAccount}
          onCleanNumberedAccount={onCleanNumberedAccount}
          onSendPasswordReset={onSendPasswordReset}
          onBulkFinish={onBulkPasswordFinish}
          onOpenSelfPasswordModal={onOpenSelfPasswordModal}
        />
      ) : activeTab === 'akun' ? (
        <>
          {/* Summary Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#C8961E] text-white rounded-[20px] p-5">
              <div className="text-xs text-white/90">Total Akun Terdaftar</div>
              <div className="text-2xl font-display font-bold font-mono tabular-nums mt-1.5">
                {accounts.length}
              </div>
            </div>
            <div className="bg-[#3D5552] text-white rounded-[20px] p-5">
              <div className="text-xs text-[#DCE7E6]">Super Admin &amp; Eksekutif</div>
              <div className="text-2xl font-display font-bold font-mono tabular-nums text-[#F4C74E] mt-1.5">
                {
                  accounts.filter(
                    (a) =>
                      a.role === 'SUPER_ADMIN' ||
                      a.role === 'SEKRETARIS' ||
                      a.role === 'DIREKTUR'
                  ).length
                }
              </div>
            </div>
            <div className="bg-white rounded-[20px] p-5">
              <div className="text-xs text-[#7B8E8B]">Akun Unit &amp; Staf</div>
              <div className="text-2xl font-display font-bold font-mono tabular-nums text-[#1E2F2D] mt-1.5">
                {
                  accounts.filter(
                    (a) =>
                      a.role === 'UNIT' ||
                      a.role === 'STAF_UNIT' ||
                      a.role === 'STAF_MANAJEMEN'
                  ).length
                }
              </div>
            </div>
            <div className="bg-white rounded-[20px] p-5">
              <div className="text-xs text-[#7B8E8B]">
                Validator (Kabid/Kabag &amp; Kasi/Kasubbag)
              </div>
              <div className="text-2xl font-display font-bold font-mono tabular-nums text-[#3D5552] mt-1.5">
                {
                  accounts.filter((a) => a.role === 'KASI' || a.role === 'KABID')
                    .length
                }
              </div>
            </div>
          </section>

          {/* One-time newly created credential copy banner (never persisted in Firestore) */}
          {lastCreatedCred && (
            <div className="p-4 bg-[#FBF5E6] border border-[#CA9A24]/40 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#394E4B] space-y-0.5">
                <div className="font-bold text-[#1E2F2D]">
                  Akun Pegawai Baru Berhasil Dibuat di Firebase Auth! (Salin sekarang — sandi tidak disimpan di database)
                </div>
                <div className="font-mono">
                  Username: <strong>{lastCreatedCred.username}</strong> · Sandi Awal:{' '}
                  <strong>{lastCreatedCred.password}</strong> · Peran: {lastCreatedCred.role}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      `Akun SIM-SETDIR RSUD\nNama: ${lastCreatedCred.namaLengkap}\nUsername: ${lastCreatedCred.username}\nKata Sandi Awal: ${lastCreatedCred.password}\nPeran: ${lastCreatedCred.role}`,
                      'new-cred'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#3D5552] rounded-lg hover:bg-[#2E423F] cursor-pointer"
                >
                  {copiedId === 'new-cred' ? (
                    <Check className="w-3.5 h-3.5 text-[#F4C74E]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#F4C74E]" />
                  )}
                  <span>{copiedId === 'new-cred' ? 'Tersalin' : 'Salin Kredensial'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLastCreatedCred(null)}
                  className="p-1.5 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Accounts Table Card */}
          <section className="bg-white rounded-[22px] overflow-hidden">
            <div className="p-5 border-b border-[#E6EEEC] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#7B8E8B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari username (chandra), nama pejabat, unit, seksi, atau bidang..."
                  className="w-full pl-10 pr-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#EDF2F1] rounded-xl overflow-x-auto">
                {(
                  [
                    'ALL',
                    'SUPER_ADMIN',
                    'SEKRETARIS',
                    'DIREKTUR',
                    'KABID',
                    'KASI',
                    'UNIT',
                    'STAF_MANAJEMEN',
                    'STAF_UNIT',
                  ] as const
                ).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRoleFilter(r)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                      roleFilter === r
                        ? 'bg-[#3D5552] text-white'
                        : 'text-[#516663] hover:text-[#1E2F2D]'
                    }`}
                  >
                    {r === 'ALL'
                      ? 'Semua'
                      : r === 'SUPER_ADMIN'
                      ? 'SUPER ADMIN'
                      : r === 'STAF_MANAJEMEN'
                      ? 'STAF MANAJEMEN'
                      : r === 'STAF_UNIT'
                      ? 'STAF UNIT'
                      : r}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F7FAF9] border-b border-[#E6EEEC] text-[#516663]">
                    <th className="py-3.5 px-5 font-semibold">
                      Username &amp; Pejabat
                    </th>
                    <th className="py-3.5 px-4 font-semibold">
                      Peran &amp; Hierarki Organisasi (Bidang / Seksi / Unit)
                    </th>
                    <th className="py-3.5 px-4 font-semibold">
                      Autentikasi Firebase
                    </th>
                    <th className="py-3.5 px-4 font-semibold">Status</th>
                    <th className="py-3.5 px-5 font-semibold text-right">
                      Aksi Pengelolaan
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2F1]">
                  {filteredAccounts.map((acc) => {
                    const isSelf = acc.id === currentUserId;
                    const unitMap =
                      (acc.role === 'UNIT' || acc.role === 'STAF_UNIT') &&
                      acc.unitScope !== 'ALL'
                        ? resolveUnitMapping(acc.unitScope, masterUnits)
                        : null;
                    return (
                      <tr key={acc.id} className="hover:bg-[#F7FAF9]">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#3D5552]">
                              @{acc.username}
                            </span>
                            {acc.role === 'SUPER_ADMIN' && (
                              <span className="px-2 py-0.5 text-[10px] font-bold bg-[#CA9A24] text-white rounded-md">
                                SUPER ADMIN
                              </span>
                            )}
                            {isSelf && (
                              <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#EDF2F1] text-[#3D5552] rounded-md">
                                Anda
                              </span>
                            )}
                          </div>
                          <div className="font-semibold text-[#1E2F2D] mt-0.5">
                            {acc.namaLengkap}
                          </div>
                          <div className="text-[11px] text-[#7B8E8B]">
                            {acc.jabatan}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-bold text-[#1E2F2D]">
                            {ROLES.find((r) => r.id === acc.role)?.label ??
                              acc.role}
                          </div>
                          {acc.role === 'UNIT' || acc.role === 'STAF_UNIT' ? (
                            <div className="text-[11px] text-[#516663] mt-0.5 space-y-0.5">
                              <div>
                                <span className="font-semibold text-[#1E2F2D]">
                                  Unit:
                                </span>{' '}
                                {acc.unitScope}
                                {acc.role === 'STAF_UNIT' && (
                                  <span className="text-[#B5871B] font-semibold">
                                    {' '}
                                    · Mode Pantau &amp; Ekspedisi Surat
                                  </span>
                                )}
                              </div>
                              <div className="text-[#7B8E8B]">
                                {acc.seksiScope && acc.seksiScope !== 'ALL'
                                  ? acc.seksiScope
                                  : unitMap?.seksi}{' '}
                                ·{' '}
                                {acc.bidangScope && acc.bidangScope !== 'ALL'
                                  ? acc.bidangScope
                                  : unitMap?.bidang}
                              </div>
                            </div>
                          ) : acc.role === 'STAF_MANAJEMEN' ? (
                            <div className="text-[11px] text-[#516663] mt-0.5 space-y-0.5">
                              <div>
                                <span className="font-semibold text-[#1E2F2D]">
                                  {getManagementStaffTitle(acc.seksiScope)}
                                </span>
                                <span className="text-[#B5871B] font-semibold">
                                  {' '}
                                  · Mode Pantau
                                </span>
                              </div>
                              <div className="text-[#7B8E8B]">
                                {acc.seksiScope && acc.seksiScope !== 'ALL' ? (
                                  <>
                                    {acc.seksiScope} · {acc.bidangScope}
                                  </>
                                ) : (
                                  <>
                                    Lintas RSUD · Arsip Umum &amp; Internal Bidang · Ekspedisi Surat
                                  </>
                                )}
                              </div>
                            </div>
                          ) : acc.role === 'KASI' ? (
                            <div className="text-[11px] text-[#516663] mt-0.5 space-y-0.5">
                              <div>
                                <span className="font-semibold text-[#1E2F2D]">
                                  Seksi/Subbag:
                                </span>{' '}
                                {acc.seksiScope && acc.seksiScope !== 'ALL'
                                  ? acc.seksiScope
                                  : 'Semua Seksi'}
                              </div>
                              <div className="text-[#7B8E8B]">
                                {acc.bidangScope}
                              </div>
                            </div>
                          ) : acc.role === 'KABID' ? (
                            <div className="text-[11px] text-[#516663] mt-0.5">
                              <span className="font-semibold text-[#1E2F2D]">
                                Bidang/Bagian:
                              </span>{' '}
                              {acc.bidangScope} (Seluruh Seksi/Subbag)
                            </div>
                          ) : (
                            <div className="text-[11px] text-[#516663] mt-0.5">
                              Akses Penuh Seluruh RSUD (3 Bidang &amp; 8 Seksi)
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2 bg-[#F4F7F6] border border-[#E6EEEC] rounded-lg px-2.5 py-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                            <span className="text-[11px] font-medium text-[#394E4B]">
                              Terenkripsi Firebase Auth
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyUsernameInfo(acc)}
                              title="Salin info username login untuk pegawai"
                              className="text-[#B5871B] hover:text-[#3D5552] cursor-pointer"
                            >
                              {copiedId === acc.id ? (
                                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                          {acc.email && (
                            <div className="text-[10px] font-mono text-[#7B8E8B] mt-1 truncate max-w-[210px]">
                              {acc.email}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-semibold inline-flex items-center gap-1 ${
                              acc.active ? 'text-[#16A34A]' : 'text-[#C83E3B]'
                            }`}
                          >
                            {acc.active ? (
                              <UserCheck className="w-3.5 h-3.5" />
                            ) : (
                              <UserX className="w-3.5 h-3.5" />
                            )}
                            {acc.active ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>

                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openFullEditModal(acc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#3D5552] rounded-lg hover:bg-[#2E423F] cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3 text-[#F4C74E]" />
                              <span>Edit Akun</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(acc);
                                setResetFeedback(null);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#CA9A24] rounded-lg hover:bg-[#B5871B] cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Info Sandi</span>
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => onToggleActive(acc.id)}
                                className="px-2.5 py-1.5 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-lg bg-white hover:text-[#1E2F2D] cursor-pointer"
                              >
                                {acc.active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                            )}
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(acc)}
                                title="Hapus akun"
                                className="p-1.5 text-[#7B8E8B] hover:text-[#C83E3B] border border-[#DCE6E4] rounded-lg bg-white cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        /* TAB 2: KELOLA STRUKTUR ORGANISASI (3 BIDANG & 8 SEKSI) & MASTER UNIT */
        <div className="space-y-5">
          {/* Official 3 Bidang/Bagian & 8 Seksi/Sub Bagian Hierarchy Overview Cards */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {BIDANG_LIST.map((bidang, idx) => {
              const seksiList = ORG_STRUCTURE[bidang] || [];
              const totalUnitsInBidang = masterUnits.filter(
                (u) => u.bidang === bidang
              ).length;
              return (
                <div
                  key={bidang}
                  className="bg-white rounded-[22px] p-5 border border-[#DCE6E4] flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono font-bold text-[#B5871B]">
                          0{idx + 1} · STRUKTUR RESMI RSUD
                        </span>
                        <h3 className="text-sm font-bold text-[#1E2F2D] mt-0.5">
                          {bidang}
                        </h3>
                      </div>
                      <span className="px-2.5 py-1 text-xs font-mono font-bold bg-[#EDF2F1] text-[#3D5552] rounded-lg shrink-0">
                        {totalUnitsInBidang} Unit
                      </span>
                    </div>

                    <div className="mt-3.5 space-y-2">
                      {seksiList.map((seksi) => {
                        const unitsInSeksi = masterUnits.filter(
                          (u) => u.seksi === seksi
                        );
                        return (
                          <div
                            key={seksi}
                            className="p-2.5 rounded-xl bg-[#F7FAF9] border border-[#E6EEEC]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#1E2F2D]">
                                {seksi}
                              </span>
                              <span className="text-[11px] font-mono font-semibold text-[#516663] shrink-0">
                                {unitsInSeksi.length} unit
                              </span>
                            </div>
                            {unitsInSeksi.length > 0 && (
                              <div className="text-[11px] text-[#7B8E8B] mt-1 line-clamp-2">
                                {unitsInSeksi.map((u) => u.namaUnit).join(' · ')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-[#EDF2F1] flex items-center justify-between">
                    <span className="text-[11px] text-[#7B8E8B]">
                      {seksiList.length} Seksi / Sub Bagian
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNewUnitBidang(bidang);
                        setNewUnitSeksi(seksiList[0]);
                        setUnitFormError(null);
                        setShowAddUnitModal(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#3D5552] hover:text-[#B5871B] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Unit ke Bidang Ini</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Master Unit Table & Pemetaan Bidang / Seksi */}
          <section className="bg-white rounded-[22px] overflow-hidden">
            <div className="p-5 border-b border-[#E6EEEC] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#7B8E8B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={unitSearch}
                  onChange={(e) => setUnitSearch(e.target.value)}
                  placeholder="Cari nama unit/instalasi, seksi/sub bagian, atau bidang..."
                  className="w-full pl-10 pr-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#EDF2F1] rounded-xl overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setUnitBidangFilter('ALL')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                    unitBidangFilter === 'ALL'
                      ? 'bg-[#3D5552] text-white'
                      : 'text-[#516663] hover:text-[#1E2F2D]'
                  }`}
                >
                  Semua Bidang ({masterUnits.length})
                </button>
                {BIDANG_LIST.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setUnitBidangFilter(b)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                      unitBidangFilter === b
                        ? 'bg-[#3D5552] text-white'
                        : 'text-[#516663] hover:text-[#1E2F2D]'
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#F7FAF9] border-b border-[#E6EEEC] text-[#516663]">
                    <th className="py-3.5 px-5 font-semibold">Kode</th>
                    <th className="py-3.5 px-4 font-semibold">
                      Nama Unit / Instalasi / Ruangan
                    </th>
                    <th className="py-3.5 px-4 font-semibold">
                      Seksi / Sub Bagian (Lingkup Kasi/Kasubbag)
                    </th>
                    <th className="py-3.5 px-4 font-semibold">
                      Bidang / Bagian (Lingkup Kabid/Kabag)
                    </th>
                    <th className="py-3.5 px-5 font-semibold text-right">
                      Aksi Super Admin
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2F1]">
                  {filteredMasterUnits.map((unit) => (
                    <tr key={unit.id} className="hover:bg-[#F7FAF9]">
                      <td className="py-3.5 px-5 font-mono font-semibold text-[#7B8E8B]">
                        {unit.id}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-[#1E2F2D] flex items-center gap-2">
                          <Building2 className="w-3.5 h-3.5 text-[#CA9A24] shrink-0" />
                          <span>{unit.namaUnit}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-[#3D5552]">
                        {unit.seksi}
                      </td>
                      <td className="py-3.5 px-4 text-[#516663]">
                        {unit.bidang}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditUnitModal(unit)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#3D5552] rounded-lg hover:bg-[#2E423F] cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3 text-[#F4C74E]" />
                            <span>Edit Pemetaan</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteUnitTarget(unit)}
                            title="Hapus unit"
                            className="p-1.5 text-[#7B8E8B] hover:text-[#C83E3B] border border-[#DCE6E4] rounded-lg bg-white cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Add User Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-xl bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <h3 className="text-base font-bold">
                Tambah Akun &amp; Hak Akses Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateSubmit(e)} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B] space-y-1.5">
                  <div>{formError}</div>
                  {needsEmailPassGuide && (
                    <div className="text-[#394E4B] pt-1 border-t border-[#FECACA]">
                      Buka Firebase Console proyek <code className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</code> →{' '}
                      <strong>Authentication → Sign-in method → Email/Password → Enable</strong>, lalu simpan dan coba kembali.
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Username Login *
                  </label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: sekretaris / unit.igd / kasi.sdm"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Kata Sandi Awal (Min. 6 Karakter) *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Contoh: rsud2026"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Nama Lengkap Pejabat / Petugas *
                  </label>
                  <input
                    type="text"
                    required
                    value={namaLengkap}
                    onChange={(e) => setNamaLengkap(e.target.value)}
                    placeholder="Contoh: Chandra / dr. Nurlisha"
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Jabatan *
                  </label>
                  <input
                    type="text"
                    required
                    value={jabatan}
                    onChange={(e) => setJabatan(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Peran / Hak Akses *
                  </label>
                  <select
                    value={role}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setRole(nextRole);
                      if (
                        (nextRole === 'UNIT' || nextRole === 'STAF_UNIT') &&
                        unitScope !== '__CUSTOM__'
                      ) {
                        const m = resolveUnitMapping(unitScope, masterUnits);
                        setBidangScope(m.bidang);
                        setSeksiScope(m.seksi);
                      }
                      if (isAutoSuggestedJabatan(jabatan)) {
                        if (nextRole === 'STAF_UNIT') setJabatan('Staf Unit / Instalasi');
                        else if (nextRole === 'STAF_MANAJEMEN')
                          setJabatan(getManagementStaffTitle(mgmtSeksiScope));
                        else if (nextRole === 'UNIT') setJabatan('Kepala Instalasi / Ruangan');
                        else if (nextRole === 'KASI') setJabatan('Kepala Seksi / Kasubbag');
                        else if (nextRole === 'KABID') setJabatan('Kepala Bidang / Bagian');
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  >
                    {ROLES.map((r) => {
                      const isLockedSuper =
                        r.id === 'SUPER_ADMIN' && !!existingSuperAdmin;
                      return (
                        <option
                          key={r.id}
                          value={r.id}
                          disabled={isLockedSuper}
                        >
                          {r.label} ({r.id})
                          {isLockedSuper ? ' — Sudah Terisi (Maks. 1)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Status Akun
                  </label>
                  <select
                    value={addActive ? 'AKTIF' : 'NONAKTIF'}
                    onChange={(e) => setAddActive(e.target.value === 'AKTIF')}
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  >
                    <option value="AKTIF">Aktif (Dapat Login)</option>
                    <option value="NONAKTIF">Nonaktif (Terkunci)</option>
                  </select>
                </div>
              </div>

              {(role === 'UNIT' || role === 'STAF_UNIT') && (
                <div className="space-y-3 p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Pilih Unit / Instalasi (Master Unit RSUD)
                    </label>
                    <select
                      value={unitScope}
                      onChange={(e) => handleSelectCreateUnit(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      {masterUnits.map((u) => (
                        <option key={u.id} value={u.namaUnit}>
                          {u.namaUnit} — ({u.seksi})
                        </option>
                      ))}
                      <option value="__CUSTOM__">
                        + Tambah &amp; Daftarkan Unit / Instalasi Baru...
                      </option>
                    </select>
                  </div>

                  {unitScope === '__CUSTOM__' ? (
                    <div className="space-y-3 pt-1">
                      <div>
                        <label className="block text-xs font-medium text-[#516663] mb-1">
                          Nama Unit / Instalasi Baru *
                        </label>
                        <input
                          type="text"
                          required
                          value={customUnitScope}
                          onChange={(e) => setCustomUnitScope(e.target.value)}
                          placeholder="Masukkan nama unit baru..."
                          className="w-full px-3 py-2 text-sm bg-white border border-[#3D5552] rounded-xl"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-[#516663] mb-1">
                            Masuk ke Bidang / Bagian *
                          </label>
                          <select
                            value={bidangScope}
                            onChange={(e) =>
                              handleSelectCreateBidang(e.target.value)
                            }
                            className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                          >
                            {BIDANG_LIST.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#516663] mb-1">
                            Masuk ke Seksi / Sub Bagian *
                          </label>
                          <select
                            value={seksiScope}
                            onChange={(e) => setSeksiScope(e.target.value)}
                            className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                          >
                            {getSeksiByBidang(bidangScope).map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[#516663] flex flex-wrap items-center gap-2">
                      <span>Terpetakan otomatis ke:</span>
                      <span className="font-semibold text-[#3D5552]">
                        {seksiScope}
                      </span>
                      <span>·</span>
                      <span className="font-semibold text-[#1E2F2D]">
                        {bidangScope}
                      </span>
                    </div>
                  )}
                  {role === 'STAF_UNIT' && (
                    <div className="text-[11px] text-[#516663] pt-1 border-t border-[#E6EEEC]">
                      Hak akses <strong>Staf Unit</strong> dibatasi pada unit di atas: hanya memantau progres pengajuan unit (baca saja) dan Ekspedisi Arsip Surat. Tidak memiliki akses input pengajuan, validasi, maupun Arsip Digital.
                    </div>
                  )}
                </div>
              )}

              {role === 'STAF_MANAJEMEN' && (
                <div className="space-y-3 p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Penempatan Staf Manajemen (Seksi / Sub Bagian) *
                    </label>
                    <select
                      value={mgmtSeksiScope}
                      onChange={(e) => {
                        const nextSeksi = e.target.value;
                        setMgmtSeksiScope(nextSeksi);
                        if (isAutoSuggestedJabatan(jabatan)) {
                          setJabatan(getManagementStaffTitle(nextSeksi));
                        }
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      <optgroup label="Cakupan Lintas RSUD">
                        <option value="ALL">
                          Staf Manajemen Lintas RSUD — (Seluruh Bidang &amp; Seksi)
                        </option>
                      </optgroup>
                      {BIDANG_LIST.map((b) => (
                        <optgroup key={b} label={b}>
                          {getSeksiByBidang(b).map((s) => (
                            <option key={s} value={s}>
                              {getManagementStaffTitle(s)} — ({s})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <div className="text-xs text-[#516663] flex flex-wrap items-center gap-2">
                    <span>Lingkup data aktif:</span>
                    {mgmtSeksiScope === 'ALL' ? (
                      <span className="font-semibold text-[#1E2F2D]">
                        Seluruh RSUD (Lintas 3 Bidang &amp; 8 Seksi)
                      </span>
                    ) : (
                      <>
                        <span className="font-semibold text-[#3D5552]">
                          {mgmtSeksiScope}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-[#1E2F2D]">
                          {getBidangBySeksi(mgmtSeksiScope)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-[#516663] pt-1 border-t border-[#E6EEEC] leading-relaxed">
                    Hak akses <strong>{getManagementStaffTitle(mgmtSeksiScope)}</strong>: memantau pengajuan &amp; analitik sesuai lingkup di atas (baca saja), membaca/mengunduh Arsip Digital tingkat <strong>Umum RS</strong> &amp; <strong>Internal Bidang</strong>, serta mencatat dan memantau Ekspedisi Arsip Surat.
                  </div>
                </div>
              )}

              {role === 'KASI' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Bidang / Bagian Induk *
                    </label>
                    <select
                      value={bidangScope}
                      onChange={(e) => handleSelectCreateBidang(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      {BIDANG_LIST.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Seksi / Sub Bagian Binaan (Lingkup Kasi/Kasubbag) *
                    </label>
                    <select
                      value={seksiScope}
                      onChange={(e) => setSeksiScope(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      {getSeksiByBidang(bidangScope).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {role === 'KABID' && (
                <div className="p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    Bidang / Bagian Binaan (Lingkup Kabid / Kabag) *
                  </label>
                  <select
                    value={bidangScope}
                    onChange={(e) => handleSelectCreateBidang(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                  >
                    {BIDANG_LIST.map((b) => (
                      <option key={b} value={b}>
                        {b} (Mencakup: {getSeksiByBidang(b).join(', ')})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="pt-3 border-t border-[#E6EEEC] flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={creatingAccount}
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] disabled:opacity-60 cursor-pointer"
                >
                  {creatingAccount ? 'Mendaftarkan ke Firebase Auth...' : 'Simpan Akun Baru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full Edit Account Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-xl bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono text-[#F4C74E]">
                  EDIT LENGKAP AKUN · {editTarget.id}
                </div>
                <h3 className="text-base font-bold">
                  Edit Akun &amp; Hak Akses: @{editTarget.username}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleFullEditSubmit} className="p-6 space-y-4">
              {editError && (
                <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B]">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Username Login *
                  </label>
                  <input
                    type="text"
                    required
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Identitas Firebase Auth
                  </label>
                  <input
                    type="text"
                    disabled
                    value={editTarget.email || toStaffEmail(editTarget.username)}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#EDF2F1] text-[#516663] border border-[#DCE6E4] rounded-xl"
                  />
                  <p className="text-[10px] text-[#7B8E8B] mt-1">
                    Untuk menyamakan atau membersihkan angka pada email Auth, gunakan tab Kelola &amp; Reset Sandi Massal.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Nama Lengkap Pejabat / Petugas *
                  </label>
                  <input
                    type="text"
                    required
                    value={editNamaLengkap}
                    onChange={(e) => setEditNamaLengkap(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Jabatan *
                  </label>
                  <input
                    type="text"
                    required
                    value={editJabatan}
                    onChange={(e) => setEditJabatan(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Peran / Hak Akses *
                  </label>
                  <select
                    value={editRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setEditRole(nextRole);
                      if (
                        (nextRole === 'UNIT' || nextRole === 'STAF_UNIT') &&
                        editUnit !== '__CUSTOM__'
                      ) {
                        const m = resolveUnitMapping(editUnit, masterUnits);
                        setEditBidang(m.bidang);
                        setEditSeksi(m.seksi);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  >
                    {ROLES.map((r) => {
                      const isLockedSuper =
                        r.id === 'SUPER_ADMIN' &&
                        !!existingSuperAdmin &&
                        existingSuperAdmin.id !== editTarget.id;
                      return (
                        <option
                          key={r.id}
                          value={r.id}
                          disabled={isLockedSuper}
                        >
                          {r.label} ({r.id})
                          {isLockedSuper ? ' — Sudah Terisi (Maks. 1)' : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Status Keaktifan
                  </label>
                  <select
                    disabled={editTarget.id === currentUserId}
                    value={editActive ? 'AKTIF' : 'NONAKTIF'}
                    onChange={(e) => setEditActive(e.target.value === 'AKTIF')}
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl disabled:opacity-60"
                  >
                    <option value="AKTIF">Aktif (Dapat Login)</option>
                    <option value="NONAKTIF">Nonaktif (Akses Ditutup)</option>
                  </select>
                </div>
              </div>

              {(editRole === 'UNIT' || editRole === 'STAF_UNIT') && (
                <div className="space-y-3 p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Instalasi Terkunci (Master Unit RSUD)
                    </label>
                    <select
                      value={editUnit}
                      onChange={(e) => handleSelectEditUnit(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      {masterUnits.map((u) => (
                        <option key={u.id} value={u.namaUnit}>
                          {u.namaUnit} — ({u.seksi})
                        </option>
                      ))}
                      <option value="__CUSTOM__">
                        + Tambah &amp; Daftarkan Unit / Instalasi Baru...
                      </option>
                    </select>
                  </div>

                  {editUnit === '__CUSTOM__' ? (
                    <div className="space-y-3 pt-1">
                      <input
                        type="text"
                        required
                        value={editCustomUnit}
                        onChange={(e) => setEditCustomUnit(e.target.value)}
                        placeholder="Masukkan nama instalasi/ruangan..."
                        className="w-full px-3 py-2 text-sm bg-white border border-[#3D5552] rounded-xl"
                      />
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-[#516663] mb-1">
                            Masuk ke Bidang / Bagian *
                          </label>
                          <select
                            value={editBidang}
                            onChange={(e) =>
                              handleSelectEditBidang(e.target.value)
                            }
                            className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                          >
                            {BIDANG_LIST.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#516663] mb-1">
                            Masuk ke Seksi / Sub Bagian *
                          </label>
                          <select
                            value={editSeksi}
                            onChange={(e) => setEditSeksi(e.target.value)}
                            className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                          >
                            {getSeksiByBidang(editBidang).map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-[#516663] flex flex-wrap items-center gap-2">
                      <span>Terpetakan ke:</span>
                      <span className="font-semibold text-[#3D5552]">
                        {editSeksi}
                      </span>
                      <span>·</span>
                      <span className="font-semibold text-[#1E2F2D]">
                        {editBidang}
                      </span>
                    </div>
                  )}
                  {editRole === 'STAF_UNIT' && (
                    <div className="text-[11px] text-[#516663] pt-1 border-t border-[#E6EEEC]">
                      Hak akses <strong>Staf Unit</strong>: baca saja data unit ini + Ekspedisi Arsip Surat.
                    </div>
                  )}
                </div>
              )}

              {editRole === 'STAF_MANAJEMEN' && (
                <div className="space-y-3 p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Penempatan Staf Manajemen (Seksi / Sub Bagian) *
                    </label>
                    <select
                      value={editMgmtSeksiScope}
                      onChange={(e) => {
                        const nextSeksi = e.target.value;
                        setEditMgmtSeksiScope(nextSeksi);
                        if (isAutoSuggestedJabatan(editJabatan)) {
                          setEditJabatan(getManagementStaffTitle(nextSeksi));
                        }
                      }}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      <optgroup label="Cakupan Lintas RSUD">
                        <option value="ALL">
                          Staf Manajemen Lintas RSUD — (Seluruh Bidang &amp; Seksi)
                        </option>
                      </optgroup>
                      {BIDANG_LIST.map((b) => (
                        <optgroup key={b} label={b}>
                          {getSeksiByBidang(b).map((s) => (
                            <option key={s} value={s}>
                              {getManagementStaffTitle(s)} — ({s})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                  <div className="text-xs text-[#516663] flex flex-wrap items-center gap-2">
                    <span>Lingkup data aktif:</span>
                    {editMgmtSeksiScope === 'ALL' ? (
                      <span className="font-semibold text-[#1E2F2D]">
                        Seluruh RSUD (Lintas 3 Bidang &amp; 8 Seksi)
                      </span>
                    ) : (
                      <>
                        <span className="font-semibold text-[#3D5552]">
                          {editMgmtSeksiScope}
                        </span>
                        <span>·</span>
                        <span className="font-semibold text-[#1E2F2D]">
                          {getBidangBySeksi(editMgmtSeksiScope)}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-[11px] text-[#516663] pt-1 border-t border-[#E6EEEC] leading-relaxed">
                    Mode baca saja pengajuan &amp; analitik sesuai lingkup di atas, Arsip Digital tingkat <strong>Umum RS</strong> &amp; <strong>Internal Bidang</strong>, serta Ekspedisi Arsip Surat.
                  </div>
                </div>
              )}

              {editRole === 'KASI' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Bidang / Bagian Induk *
                    </label>
                    <select
                      value={editBidang}
                      onChange={(e) => handleSelectEditBidang(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      {BIDANG_LIST.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      Seksi / Sub Bagian Binaan (Lingkup Kasi/Kasubbag) *
                    </label>
                    <select
                      value={editSeksi}
                      onChange={(e) => setEditSeksi(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                    >
                      {getSeksiByBidang(editBidang).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {editRole === 'KABID' && (
                <div className="p-3.5 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl">
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    Bidang / Bagian Binaan (Lingkup Kabid / Kabag) *
                  </label>
                  <select
                    value={editBidang}
                    onChange={(e) => handleSelectEditBidang(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                  >
                    {BIDANG_LIST.map((b) => (
                      <option key={b} value={b}>
                        {b} (Mencakup: {getSeksiByBidang(b).join(', ')})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="pt-3 border-t border-[#E6EEEC] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer"
                >
                  Simpan Perubahan Akun
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Master Unit Modal (Super Admin) */}
      {showAddUnitModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-lg bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono text-[#F4C74E]">
                  MASTER_UNIT_PEJABAT · SUPER ADMIN
                </div>
                <h3 className="text-base font-bold">
                  Tambah Unit / Instalasi &amp; Pemetaan Bidang/Seksi
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddUnitModal(false)}
                className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddMasterUnitSubmit} className="p-6 space-y-4">
              {unitFormError && (
                <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B]">
                  {unitFormError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Nama Unit / Instalasi / Ruangan Baru *
                </label>
                <input
                  type="text"
                  required
                  value={newUnitName}
                  onChange={(e) => setNewUnitName(e.target.value)}
                  placeholder="Contoh: Instalasi Hemodialisa / Ruang ICU Terpadu"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Masuk di Bidang / Bagian Mana? *
                </label>
                <select
                  value={newUnitBidang}
                  onChange={(e) => {
                    const nextBidang = e.target.value;
                    setNewUnitBidang(nextBidang);
                    setNewUnitSeksi(getSeksiByBidang(nextBidang)[0]);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                >
                  {BIDANG_LIST.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Masuk di Seksi / Sub Bagian Mana? *
                </label>
                <select
                  value={newUnitSeksi}
                  onChange={(e) => setNewUnitSeksi(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                >
                  {getSeksiByBidang(newUnitBidang).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-3 border-t border-[#E6EEEC] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddUnitModal(false)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer"
                >
                  Simpan Unit ke Struktur RSUD
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Master Unit Modal */}
      {editUnitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-lg bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono text-[#F4C74E]">
                  EDIT PEMETAAN UNIT · {editUnitTarget.id}
                </div>
                <h3 className="text-base font-bold">
                  Ubah Unit &amp; Pemetaan Bidang / Seksi
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditUnitTarget(null)}
                className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleEditUnitSubmit} className="p-6 space-y-4">
              {editUnitError && (
                <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B]">
                  {editUnitError}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Nama Unit / Instalasi / Ruangan *
                </label>
                <input
                  type="text"
                  required
                  value={editUnitName}
                  onChange={(e) => setEditUnitName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Bidang / Bagian Induk *
                </label>
                <select
                  value={editUnitBidang}
                  onChange={(e) => {
                    const nextBidang = e.target.value;
                    setEditUnitBidang(nextBidang);
                    setEditUnitSeksi(getSeksiByBidang(nextBidang)[0]);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                >
                  {BIDANG_LIST.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Seksi / Sub Bagian *
                </label>
                <select
                  value={editUnitSeksi}
                  onChange={(e) => setEditUnitSeksi(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                >
                  {getSeksiByBidang(editUnitBidang).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-3 border-t border-[#E6EEEC] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditUnitTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer"
                >
                  Simpan Pemetaan Unit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Master Unit Confirmation Modal */}
      {deleteUnitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-md bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#C83E3B] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Hapus Unit dari Master Unit</h3>
              <button
                type="button"
                onClick={() => setDeleteUnitTarget(null)}
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-[#394E4B] leading-relaxed">
                Apakah Anda yakin ingin menghapus unit{' '}
                <strong>{deleteUnitTarget.namaUnit}</strong> (
                {deleteUnitTarget.seksi} · {deleteUnitTarget.bidang}) dari
                daftar Master Unit RSUD?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteUnitTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteMasterUnit(deleteUnitTarget.id);
                    setDeleteUnitTarget(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#C83E3B] rounded-xl hover:bg-[#991B1B] cursor-pointer"
                >
                  Ya, Hapus Unit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Firebase Auth Password Reset Info Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-md bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                Pengelolaan Sandi Firebase: @{resetTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="p-1 text-[#DCE7E6] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleResetSubmit(e)} className="p-6 space-y-4">
              <p className="text-xs text-[#516663] leading-relaxed">
                Kata sandi akun <strong>{resetTarget.namaLengkap}</strong> dienkripsi secara penuh oleh{' '}
                <strong>Firebase Authentication</strong> dan tidak pernah disimpan dalam bentuk teks di Firestore.
              </p>
              <div className="p-3 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl text-xs font-mono text-[#1E2F2D]">
                Auth ID: {resetTarget.email || toStaffEmail(resetTarget.username)}
              </div>
              {resetFeedback && (
                <div className="p-3 bg-[#FBF5E6] border border-[#CA9A24]/40 rounded-xl text-xs text-[#394E4B] leading-relaxed">
                  {resetFeedback}
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setResetTarget(null);
                    setActiveTab('kelola_sandi');
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer"
                >
                  Pulihkan / Reset di Tab Massal
                </button>
                <button
                  type="submit"
                  disabled={sendingReset}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#CA9A24] rounded-xl hover:bg-[#B5871B] disabled:opacity-60 cursor-pointer"
                >
                  {sendingReset ? 'Memproses...' : 'Kirim / Cek Reset Sandi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Account Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-md bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#C83E3B] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">Hapus Akun Pengguna</h3>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-[#394E4B] leading-relaxed">
                Apakah Anda yakin ingin menghapus akun{' '}
                <strong className="font-mono">@{deleteTarget.username}</strong>{' '}
                (<strong>{deleteTarget.namaLengkap}</strong> ·{' '}
                {deleteTarget.role}) dari daftar <code>Users_HakAkses</code>?
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAccount(deleteTarget.id);
                    setDeleteTarget(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#C83E3B] rounded-xl hover:bg-[#991B1B] cursor-pointer"
                >
                  Ya, Hapus Akun
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Account Provisioning Modal (8 Kasi/Kasubbag + All Active Master Units) */}
      <BulkAccountProvisionModal
        open={showBulkModal}
        accounts={accounts}
        masterUnits={masterUnits}
        onClose={() => setShowBulkModal(false)}
        onCreateAccount={onAddAccount}
        onBulkFinish={onBulkAccountFinish}
        onSwitchToBulkPassword={() => {
          setShowBulkModal(false);
          setActiveTab('kelola_sandi');
        }}
      />
    </div>
  );
};
