import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  getManagementStaffTitle,
  ROLES,
  UserAccount,
  UserRole,
} from '../types';
import {
  FIREBASE_PROJECT_ID,
  isInternalStaffEmail,
  STAFF_CLEAN_EMAIL_DOMAIN,
  toStaffEmail,
} from '../firebase';

export type BulkPasswordMode =
  | 'clean_numbered'
  | 'recover_forgotten'
  | 'update_with_old';

export interface BulkPasswordActionResult {
  error?: string;
  warning?: string;
  newUsername?: string;
  newEmail?: string;
  oldAuthDeleted?: boolean;
}

interface RowOperationStatus {
  status: 'idle' | 'processing' | 'success' | 'warning' | 'error';
  message?: string;
}

interface CompletedCredentialRecord {
  key: string;
  mode: BulkPasswordMode;
  role: UserRole;
  oldUsername: string;
  newUsername: string;
  newEmail: string;
  newPassword: string;
  namaLengkap: string;
  jabatan: string;
  bidangScope: string;
  seksiScope: string;
  unitScope: string;
  oldAuthDeleted?: boolean;
  note?: string;
}

interface BulkPasswordManagerPanelProps {
  accounts: UserAccount[];
  currentUserId: string;
  onBulkUpdateWithOldPassword: (
    account: UserAccount,
    oldPassword: string,
    newPassword: string
  ) => Promise<BulkPasswordActionResult>;
  onRecoverForgottenAccount: (
    account: UserAccount,
    newUsername: string,
    newPassword: string,
    useCleanDomain?: boolean
  ) => Promise<BulkPasswordActionResult>;
  onCleanNumberedAccount: (
    account: UserAccount,
    cleanUsername: string,
    currentOldPassword: string,
    targetNewPassword: string
  ) => Promise<BulkPasswordActionResult>;
  onSendPasswordReset: (email: string) => Promise<string | null>;
  onBulkFinish?: (
    mode: BulkPasswordMode,
    successCount: number,
    failedCount: number
  ) => void;
  onOpenSelfPasswordModal?: () => void;
}

const ROLE_ORDER: Record<UserRole, number> = {
  SUPER_ADMIN: 0,
  DIREKTUR: 1,
  SEKRETARIS: 2,
  KABID: 3,
  KASI: 4,
  UNIT: 5,
  STAF_MANAJEMEN: 6,
  STAF_UNIT: 7,
};

const ROLE_FILTER_OPTIONS: { id: 'ALL' | UserRole; label: string }[] = [
  { id: 'ALL', label: 'Semua Peran' },
  { id: 'DIREKTUR', label: 'Direktur' },
  { id: 'SEKRETARIS', label: 'Sekretaris' },
  { id: 'KABID', label: 'Kabid / Kabag' },
  { id: 'KASI', label: 'Kasi / Kasubbag' },
  { id: 'UNIT', label: 'Unit / Instalasi' },
  { id: 'STAF_MANAJEMEN', label: 'Staf Manajemen' },
  { id: 'STAF_UNIT', label: 'Staf Unit' },
];

function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48);
}

function hasTrailingDigits(username: string): boolean {
  const clean = sanitizeUsername(username);
  return /^([a-z][a-z0-9._-]{1,})\d+$/.test(clean);
}

function stripTrailingDigits(username: string): string {
  const clean = sanitizeUsername(username) || 'pegawai';
  const stripped = clean.replace(/\d+$/, '').replace(/[._-]+$/, '');
  return stripped.length >= 2 ? stripped : clean;
}

function escapeCsvCell(value: string): string {
  const safe = String(value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

async function writeClipboard(text: string): Promise<void> {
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
}

function formatScopeSummary(acc: UserAccount): string {
  if (acc.role === 'UNIT' || acc.role === 'STAF_UNIT') {
    return `${acc.unitScope}${acc.seksiScope && acc.seksiScope !== 'ALL' ? ` · ${acc.seksiScope}` : ''}`;
  }
  if (acc.role === 'STAF_MANAJEMEN') {
    return acc.seksiScope && acc.seksiScope !== 'ALL'
      ? `${getManagementStaffTitle(acc.seksiScope)} (${acc.bidangScope})`
      : 'Lintas RSUD (Seluruh Bidang & Seksi)';
  }
  if (acc.role === 'KASI') {
    return `${acc.seksiScope !== 'ALL' ? acc.seksiScope : 'Semua Seksi'} · ${acc.bidangScope}`;
  }
  if (acc.role === 'KABID') {
    return acc.bidangScope;
  }
  return 'Seluruh RSUD (3 Bidang & 8 Seksi)';
}

export const BulkPasswordManagerPanel: React.FC<BulkPasswordManagerPanelProps> = ({
  accounts,
  currentUserId,
  onBulkUpdateWithOldPassword,
  onRecoverForgottenAccount,
  onCleanNumberedAccount,
  onSendPasswordReset,
  onBulkFinish,
  onOpenSelfPasswordModal,
}) => {
  // All active accounts across ALL RSUD roles (excluding current user & SUPER_ADMIN)
  const eligibleAccounts = useMemo(() => {
    return accounts
      .filter(
        (acc) =>
          acc.active &&
          acc.id !== currentUserId &&
          acc.role !== 'SUPER_ADMIN'
      )
      .sort((a, b) => {
        const orderDiff = (ROLE_ORDER[a.role] ?? 99) - (ROLE_ORDER[b.role] ?? 99);
        if (orderDiff !== 0) return orderDiff;
        return a.namaLengkap.localeCompare(b.namaLengkap, 'id');
      });
  }, [accounts, currentUserId]);

  const numberedAccounts = useMemo(
    () => eligibleAccounts.filter((acc) => hasTrailingDigits(acc.username)),
    [eligibleAccounts]
  );

  const [mode, setMode] = useState<BulkPasswordMode>(() =>
    accounts.some(
      (a) =>
        a.active &&
        a.id !== currentUserId &&
        a.role !== 'SUPER_ADMIN' &&
        hasTrailingDigits(a.username)
    )
      ? 'clean_numbered'
      : 'recover_forgotten'
  );
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [onlyNumberedFilter, setOnlyNumberedFilter] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Password inputs
  const [oldUniformPassword, setOldUniformPassword] = useState('');
  const [newUniformPassword, setNewUniformPassword] = useState('');
  const [keepSamePasswordInCleanMode, setKeepSamePasswordInCleanMode] =
    useState(true);
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(true);

  // Mode B (recover_forgotten) domain strategy: default clean domain (NO numbers!)
  const [recoverDomainStrategy, setRecoverDomainStrategy] = useState<
    'clean_domain' | 'legacy_same_domain'
  >('clean_domain');
  const [customTargetUsernameMap, setCustomTargetUsernameMap] = useState<
    Record<string, string>
  >({});

  // Execution state
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [rowStatusMap, setRowStatusMap] = useState<
    Record<string, RowOperationStatus>
  >({});
  const [completedRecords, setCompletedRecords] = useState<
    CompletedCredentialRecord[]
  >([]);
  const [failedCountLastRun, setFailedCountLastRun] = useState(0);
  const [sendingResetId, setSendingResetId] = useState<string | null>(null);
  const [copiedAction, setCopiedAction] = useState<
    null | 'summary' | 'emails'
  >(null);

  const getTargetUsername = (acc: UserAccount): string => {
    if (customTargetUsernameMap[acc.id] !== undefined) {
      return customTargetUsernameMap[acc.id];
    }
    if (mode === 'clean_numbered') {
      return stripTrailingDigits(acc.username);
    }
    // In recover_forgotten, keep clean username without trailing digits!
    return sanitizeUsername(acc.username);
  };

  // Prune stale selected IDs whenever accounts list updates after migration/recovery
  useEffect(() => {
    const validIds = new Set(eligibleAccounts.map((a) => a.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [eligibleAccounts]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: eligibleAccounts.length };
    eligibleAccounts.forEach((acc) => {
      counts[acc.role] = (counts[acc.role] || 0) + 1;
    });
    return counts;
  }, [eligibleAccounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return eligibleAccounts.filter((acc) => {
      if (roleFilter !== 'ALL' && acc.role !== roleFilter) return false;
      if (mode === 'clean_numbered' && onlyNumberedFilter && !hasTrailingDigits(acc.username)) {
        return false;
      }
      if (!q) return true;
      return (
        acc.username.toLowerCase().includes(q) ||
        (acc.email || '').toLowerCase().includes(q) ||
        acc.namaLengkap.toLowerCase().includes(q) ||
        acc.jabatan.toLowerCase().includes(q) ||
        acc.unitScope.toLowerCase().includes(q) ||
        acc.bidangScope.toLowerCase().includes(q) ||
        (acc.seksiScope || '').toLowerCase().includes(q)
      );
    });
  }, [eligibleAccounts, roleFilter, onlyNumberedFilter, mode, searchQuery]);

  const selectedAccounts = useMemo(
    () => eligibleAccounts.filter((acc) => selectedIds.has(acc.id)),
    [eligibleAccounts, selectedIds]
  );

  // Detect duplicate target usernames among selected rows (in clean_numbered or recover_forgotten)
  const duplicateTargetUsernameSet = useMemo(() => {
    if (mode === 'update_with_old') return new Set<string>();
    const counts = new Map<string, number>();
    selectedAccounts.forEach((acc) => {
      const clean = sanitizeUsername(getTargetUsername(acc));
      if (!clean) return;
      counts.set(clean, (counts.get(clean) || 0) + 1);
    });
    const dups = new Set<string>();
    counts.forEach((cnt, uname) => {
      if (cnt > 1) dups.add(uname);
    });
    return dups;
  }, [mode, selectedAccounts, customTargetUsernameMap]);

  const effectiveCleanNewPassword =
    mode === 'clean_numbered' && keepSamePasswordInCleanMode
      ? oldUniformPassword.trim()
      : newUniformPassword.trim();

  const validationError = useMemo(() => {
    if (selectedAccounts.length === 0) return null;

    if (mode === 'clean_numbered') {
      if (oldUniformPassword.trim().length < 6) {
        return 'Masukkan Kata Sandi Akun Berangka Saat Ini (min. 6 karakter) agar sistem dapat otomatis menghapus akun berangka 2 dari Firebase Auth.';
      }
      if (!keepSamePasswordInCleanMode && newUniformPassword.trim().length < 6) {
        return 'Kata Sandi Baru untuk akun bersih tanpa angka minimal 6 karakter.';
      }
    } else if (mode === 'update_with_old') {
      if (oldUniformPassword.trim().length < 1) {
        return 'Masukkan Kata Sandi Lama Seragam terlebih dahulu untuk verifikasi akun.';
      }
      if (newUniformPassword.trim().length < 6) {
        return 'Kata Sandi Baru Seragam minimal 6 karakter sesuai standar Firebase Authentication.';
      }
      if (oldUniformPassword.trim() === newUniformPassword.trim()) {
        return 'Kata Sandi Baru harus berbeda dari Kata Sandi Lama.';
      }
    } else {
      // recover_forgotten
      if (newUniformPassword.trim().length < 6) {
        return 'Kata Sandi Baru Seragam minimal 6 karakter sesuai standar Firebase Authentication.';
      }
    }

    if (mode === 'clean_numbered' || mode === 'recover_forgotten') {
      if (duplicateTargetUsernameSet.size > 0) {
        return `Username tujuan ganda pada baris terpilih: ${Array.from(
          duplicateTargetUsernameSet
        )
          .map((u) => `@${u}`)
          .join(', ')}.`;
      }
      for (const acc of selectedAccounts) {
        const nextUname = sanitizeUsername(getTargetUsername(acc));
        if (nextUname.length < 3) {
          return `Username tujuan untuk ${acc.namaLengkap} minimal 3 karakter.`;
        }
        const collidesOther = accounts.some(
          (other) =>
            other.id !== acc.id &&
            other.username.toLowerCase() === nextUname.toLowerCase()
        );
        if (collidesOther) {
          return `Username @${nextUname} sudah dipakai akun aktif lain. Edit username tujuan pada baris tersebut.`;
        }
      }
    }

    return null;
  }, [
    mode,
    selectedAccounts,
    oldUniformPassword,
    newUniformPassword,
    keepSamePasswordInCleanMode,
    duplicateTargetUsernameSet,
    accounts,
    customTargetUsernameMap,
  ]);

  const failedAccountIdsInModeOld = useMemo(() => {
    if (mode !== 'update_with_old') return [];
    return eligibleAccounts
      .filter((acc) => rowStatusMap[acc.id]?.status === 'error')
      .map((acc) => acc.id);
  }, [mode, eligibleAccounts, rowStatusMap]);

  const toggleSelectRow = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (isRunning) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredAccounts.forEach((acc) => next.add(acc.id));
      return next;
    });
  };

  const handleSelectAllNumbered = () => {
    if (isRunning) return;
    setSelectedIds(new Set(numberedAccounts.map((acc) => acc.id)));
  };

  const handleClearVisibleSelection = () => {
    if (isRunning) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredAccounts.forEach((acc) => next.delete(acc.id));
      return next;
    });
  };

  const handleMoveFailedToRecovery = () => {
    if (failedAccountIdsInModeOld.length === 0) return;
    setMode('recover_forgotten');
    setSelectedIds(new Set(failedAccountIdsInModeOld));
    setRowStatusMap({});
  };

  const handleSendRowResetEmail = async (acc: UserAccount) => {
    const email = acc.email || toStaffEmail(acc.username);
    setSendingResetId(acc.id);
    try {
      const err = await onSendPasswordReset(email);
      setRowStatusMap((prev) => ({
        ...prev,
        [acc.id]: err
          ? { status: 'error', message: err }
          : { status: 'success', message: `Email reset terkirim ke ${email}` },
      }));
    } finally {
      setSendingResetId(null);
    }
  };

  const handleCopySelectedEmails = async () => {
    const targetList =
      selectedAccounts.length > 0 ? selectedAccounts : filteredAccounts;
    const lines = targetList.map(
      (acc) =>
        `${acc.email || toStaffEmail(acc.username)}  (${acc.namaLengkap} · ${acc.role})`
    );
    await writeClipboard(lines.join('\n'));
    setCopiedAction('emails');
    setTimeout(() => setCopiedAction(null), 2500);
  };

  const handleExecuteBulk = async () => {
    if (isRunning || validationError || selectedAccounts.length === 0) return;

    // Snapshot queue before Firestore onSnapshot mutates accounts
    const queue = selectedAccounts.map((acc) => ({
      account: { ...acc },
      targetUsername: sanitizeUsername(getTargetUsername(acc)),
    }));
    const targetOldPassword = oldUniformPassword.trim();
    const targetNewPassword =
      mode === 'clean_numbered'
        ? effectiveCleanNewPassword
        : newUniformPassword.trim();

    setIsRunning(true);
    setProgress({ current: 0, total: queue.length });
    setCompletedRecords([]);
    setFailedCountLastRun(0);

    let successCount = 0;
    let failedCount = 0;
    const newlyCompleted: CompletedCredentialRecord[] = [];

    for (let i = 0; i < queue.length; i += 1) {
      const { account, targetUsername } = queue[i];
      setProgress({ current: i + 1, total: queue.length });
      setRowStatusMap((prev) => ({
        ...prev,
        [account.id]: {
          status: 'processing',
          message:
            mode === 'clean_numbered'
              ? `Memindahkan @${account.username} → @${targetUsername} & hapus akun lama…`
              : mode === 'recover_forgotten'
              ? 'Menerbitkan ulang akun bersih tanpa angka…'
              : 'Memperbarui sandi…',
        },
      }));

      let result: BulkPasswordActionResult;
      if (mode === 'clean_numbered') {
        result = await onCleanNumberedAccount(
          account,
          targetUsername,
          targetOldPassword,
          targetNewPassword
        );
      } else if (mode === 'recover_forgotten') {
        result = await onRecoverForgottenAccount(
          account,
          targetUsername,
          targetNewPassword,
          recoverDomainStrategy === 'clean_domain'
        );
      } else {
        result = await onBulkUpdateWithOldPassword(
          account,
          targetOldPassword,
          targetNewPassword
        );
      }

      if (result.error) {
        failedCount += 1;
        setRowStatusMap((prev) => ({
          ...prev,
          [account.id]: {
            status: 'error',
            message: result.error,
          },
        }));
      } else {
        successCount += 1;
        const finalUsername = result.newUsername || account.username;
        const finalEmail = result.newEmail || account.email || toStaffEmail(finalUsername);
        newlyCompleted.push({
          key: `${account.id}-${Date.now()}-${i}`,
          mode,
          role: account.role,
          oldUsername: account.username,
          newUsername: finalUsername,
          newEmail: finalEmail,
          newPassword: targetNewPassword,
          namaLengkap: account.namaLengkap,
          jabatan: account.jabatan,
          bidangScope: account.bidangScope,
          seksiScope: account.seksiScope || 'ALL',
          unitScope: account.unitScope,
          oldAuthDeleted: result.oldAuthDeleted,
          note: result.warning,
        });
        setRowStatusMap((prev) => ({
          ...prev,
          [account.id]: result.warning
            ? { status: 'warning', message: result.warning }
            : {
                status: 'success',
                message:
                  mode === 'clean_numbered'
                    ? `@${finalUsername} aktif & @${account.username} dihapus dari Auth`
                    : mode === 'recover_forgotten'
                    ? `Dipulihkan tanpa angka (@${finalUsername})`
                    : 'Sandi berhasil diperbarui',
              },
        }));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(account.id);
          return next;
        });
      }

      if (i < queue.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }

    setCompletedRecords(newlyCompleted);
    setFailedCountLastRun(failedCount);
    setIsRunning(false);
    if (onBulkFinish) {
      onBulkFinish(mode, successCount, failedCount);
    }
  };

  const handleDownloadCsv = () => {
    if (completedRecords.length === 0) return;
    const headers = [
      'Mode Operasi',
      'Peran',
      'Username Lama',
      'Username Login Bersih',
      'Email Internal Firebase',
      'Kata Sandi',
      'Nama Lengkap',
      'Jabatan',
      'Bidang / Bagian',
      'Seksi / Sub Bagian',
      'Unit / Instalasi',
      'Status Hapus Akun Berangka',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...completedRecords.map((r) =>
        [
          r.mode === 'clean_numbered'
            ? 'Kembalikan Tanpa Angka'
            : r.mode === 'recover_forgotten'
            ? 'Pulihkan Lupa Sandi'
            : 'Ubah Sandi Massal',
          ROLES.find((x) => x.id === r.role)?.label || r.role,
          r.oldUsername,
          r.newUsername,
          r.newEmail,
          r.newPassword,
          r.namaLengkap,
          r.jabatan,
          r.bidangScope,
          r.seksiScope,
          r.unitScope,
          r.mode === 'clean_numbered'
            ? r.oldAuthDeleted
              ? 'Terhapus Otomatis'
              : r.note || 'Perlu cek manual'
            : '-',
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const link = document.createElement('a');
    link.href = url;
    link.download = `kredensial-bersih-simsetdir-rsud-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopySummary = async () => {
    if (completedRecords.length === 0) return;
    const lines = [
      'DAFTAR LOGIN AKUN SIM-SETDIR RSUD (TANPA ANGKA)',
      `Total Akun Diproses: ${completedRecords.length}`,
      '----------------------------------------',
      ...completedRecords.map(
        (r, idx) =>
          `${idx + 1}. [${r.role}] ${r.namaLengkap}\n   Username Login: ${r.newUsername}\n   Kata Sandi: ${r.newPassword}`
      ),
    ];
    await writeClipboard(lines.join('\n'));
    setCopiedAction('summary');
    setTimeout(() => setCopiedAction(null), 2500);
  };

  const progressPercent =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  const firebaseAuthConsoleUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/users`;
  const warningRecords = completedRecords.filter((r) => Boolean(r.note));

  return (
    <div className="space-y-5">
      {/* 3-Mode Selector Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Mode 1: Clean Numbered Accounts (zea2 -> zea + auto-delete zea2) */}
        <button
          type="button"
          disabled={isRunning}
          onClick={() => {
            setMode('clean_numbered');
            setRowStatusMap({});
            setCustomTargetUsernameMap({});
          }}
          className={`text-left p-5 rounded-[20px] border transition-colors cursor-pointer disabled:opacity-60 ${
            mode === 'clean_numbered'
              ? 'bg-[#3D5552] text-white border-[#3D5552]'
              : 'bg-white text-[#1E2F2D] border-[#DCE6E4] hover:border-[#3D5552]/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles
                className={`w-4 h-4 shrink-0 ${
                  mode === 'clean_numbered' ? 'text-[#F4C74E]' : 'text-[#CA9A24]'
                }`}
              />
              <span className="text-xs sm:text-sm font-bold leading-snug">
                Kembalikan Tanpa Angka (Hapus `...2`)
              </span>
            </div>
            {numberedAccounts.length > 0 && (
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold bg-[#CA9A24] text-white rounded-md shrink-0">
                {numberedAccounts.length} akun
              </span>
            )}
          </div>
          <p
            className={`text-xs mt-2 leading-relaxed ${
              mode === 'clean_numbered' ? 'text-[#DCE7E6]' : 'text-[#516663]'
            }`}
          >
            Ubah otomatis <code className="font-mono">zea2 → zea</code> tanpa hapus manual di Console (pakai domain internal bersih), sekaligus <strong>menghapus otomatis akun `...2`</strong> dari Firebase Auth.
          </p>
        </button>

        {/* Mode 2: Recover Forgotten Password (Clean Domain — Zero Numbers!) */}
        <button
          type="button"
          disabled={isRunning}
          onClick={() => {
            setMode('recover_forgotten');
            setRowStatusMap({});
            setCustomTargetUsernameMap({});
          }}
          className={`text-left p-5 rounded-[20px] border transition-colors cursor-pointer disabled:opacity-60 ${
            mode === 'recover_forgotten'
              ? 'bg-[#3D5552] text-white border-[#3D5552]'
              : 'bg-white text-[#1E2F2D] border-[#DCE6E4] hover:border-[#3D5552]/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${
                  mode === 'recover_forgotten' ? 'text-[#F4C74E]' : 'text-[#CA9A24]'
                }`}
              />
              <span className="text-xs sm:text-sm font-bold leading-snug">
                Pulihkan Lupa Sandi Total (Tanpa Angka)
              </span>
            </div>
            {mode === 'recover_forgotten' && (
              <span className="px-2 py-0.5 text-[10px] font-bold bg-[#CA9A24] text-white rounded-md shrink-0">
                AKTIF
              </span>
            )}
          </div>
          <p
            className={`text-xs mt-2 leading-relaxed ${
              mode === 'recover_forgotten' ? 'text-[#DCE7E6]' : 'text-[#516663]'
            }`}
          >
            Untuk akun yang benar-benar lupa sandi lama. Terbitkan ulang dengan <strong>username asli tetap tanpa angka</strong> menggunakan domain internal bersih dan salin seluruh hak akses RBAC.
          </p>
        </button>

        {/* Mode 3: Bulk Update with Known Old Password */}
        <button
          type="button"
          disabled={isRunning}
          onClick={() => {
            setMode('update_with_old');
            setRowStatusMap({});
          }}
          className={`text-left p-5 rounded-[20px] border transition-colors cursor-pointer disabled:opacity-60 ${
            mode === 'update_with_old'
              ? 'bg-[#3D5552] text-white border-[#3D5552]'
              : 'bg-white text-[#1E2F2D] border-[#DCE6E4] hover:border-[#3D5552]/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound
                className={`w-4 h-4 shrink-0 ${
                  mode === 'update_with_old' ? 'text-[#F4C74E]' : 'text-[#CA9A24]'
                }`}
              />
              <span className="text-xs sm:text-sm font-bold leading-snug">
                Ubah Sandi Massal (Ingat Sandi Lama)
              </span>
            </div>
            {mode === 'update_with_old' && (
              <span className="px-2 py-0.5 text-[10px] font-bold bg-[#CA9A24] text-white rounded-md shrink-0">
                AKTIF
              </span>
            )}
          </div>
          <p
            className={`text-xs mt-2 leading-relaxed ${
              mode === 'update_with_old' ? 'text-[#DCE7E6]' : 'text-[#516663]'
            }`}
          >
            Perbarui kata sandi banyak akun sekaligus yang masih memakai sandi seragam lama ke sandi baru melalui sesi autentikasi terisolasi tanpa memutus sesi Admin.
          </p>
        </button>
      </section>

      {/* Configuration & Action Card */}
      <section className="bg-white rounded-[22px] border border-[#DCE6E4] overflow-hidden">
        <div className="p-5 bg-[#F7FAF9] border-b border-[#E6EEEC] space-y-4">
          {/* Password Inputs Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            {(mode === 'clean_numbered' || mode === 'update_with_old') && (
              <div className="lg:col-span-4">
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                  {mode === 'clean_numbered'
                    ? 'Kata Sandi Akun Berangka Saat Ini (untuk hapus ...2) *'
                    : 'Kata Sandi Lama Seragam (untuk verifikasi) *'}
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#7B8E8B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showOldPassword ? 'text' : 'password'}
                    disabled={isRunning}
                    value={oldUniformPassword}
                    onChange={(e) => setOldUniformPassword(e.target.value)}
                    placeholder={
                      mode === 'clean_numbered'
                        ? 'Sandi akun zea2, wiwi2 saat ini'
                        : 'Masukkan sandi lama, mis. Rsud2026!'
                    }
                    className="w-full pl-9 pr-10 py-2 text-sm font-mono bg-white border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] disabled:bg-[#EDF2F1]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOldPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                    title={showOldPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                  >
                    {showOldPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            {mode === 'clean_numbered' ? (
              <div className="lg:col-span-4 space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1E2F2D] cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isRunning}
                    checked={keepSamePasswordInCleanMode}
                    onChange={(e) =>
                      setKeepSamePasswordInCleanMode(e.target.checked)
                    }
                    className="w-4 h-4 accent-[#3D5552] rounded cursor-pointer"
                  />
                  <span>Gunakan sandi yang sama untuk akun tanpa angka</span>
                </label>
                {!keepSamePasswordInCleanMode ? (
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#CA9A24] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showNewPassword ? 'text' : 'password'}
                      disabled={isRunning}
                      value={newUniformPassword}
                      onChange={(e) => setNewUniformPassword(e.target.value)}
                      placeholder="Sandi baru min. 6 karakter"
                      className="w-full pl-9 pr-10 py-2 text-sm font-mono bg-white border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] disabled:bg-[#EDF2F1]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                    >
                      {showNewPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#516663] leading-relaxed">
                    Pegawai tetap memakai sandi yang sama seperti akun <code className="font-mono">...2</code> saat ini—cukup login tanpa mengetik angka <code className="font-mono">2</code>.
                  </p>
                )}
              </div>
            ) : (
              <div
                className={
                  mode === 'update_with_old' ? 'lg:col-span-4' : 'lg:col-span-5'
                }
              >
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                  Kata Sandi Baru Seragam (min. 6 karakter) *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#CA9A24] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    disabled={isRunning}
                    value={newUniformPassword}
                    onChange={(e) => setNewUniformPassword(e.target.value)}
                    placeholder="Contoh: RsudBaru2026!"
                    className="w-full pl-9 pr-10 py-2 text-sm font-mono bg-white border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] disabled:bg-[#EDF2F1]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                    title={showNewPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                  >
                    {showNewPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            )}

            <div
              className={`${
                mode === 'recover_forgotten' ? 'lg:col-span-7' : 'lg:col-span-4'
              } flex flex-wrap items-center lg:justify-end gap-3`}
            >
              <div className="text-xs text-[#516663] font-mono tabular-nums">
                Aktif:{' '}
                <strong className="text-[#1E2F2D]">{eligibleAccounts.length}</strong>{' '}
                · Dipilih:{' '}
                <strong className="text-[#3D5552]">{selectedAccounts.length}</strong>
              </div>

              <button
                type="button"
                disabled={
                  isRunning ||
                  Boolean(validationError) ||
                  selectedAccounts.length === 0
                }
                onClick={() => void handleExecuteBulk()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
              >
                {isRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#F4C74E]" />
                ) : mode === 'clean_numbered' ? (
                  <Sparkles className="w-4 h-4 text-[#F4C74E]" />
                ) : mode === 'recover_forgotten' ? (
                  <RefreshCw className="w-4 h-4 text-[#F4C74E]" />
                ) : (
                  <KeyRound className="w-4 h-4 text-[#F4C74E]" />
                )}
                <span>
                  {isRunning
                    ? `Memproses ${progress.current}/${progress.total}…`
                    : mode === 'clean_numbered'
                    ? `Bersihkan ${selectedAccounts.length} Akun & Hapus ...2`
                    : mode === 'recover_forgotten'
                    ? `Pulihkan ${selectedAccounts.length} Akun Tanpa Angka`
                    : `Ubah Sandi ${selectedAccounts.length} Akun Terpilih`}
                </span>
              </button>
            </div>
          </div>

          {/* Mode 1 (clean_numbered) Quick Helper Banner */}
          {mode === 'clean_numbered' && (
            <div className="p-3.5 bg-white border border-[#DCE6E4] rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="text-xs text-[#394E4B] space-y-1">
                <div className="font-bold text-[#1E2F2D]">
                  Otomatis Tanpa Hapus Manual di Firebase Console · Format Email Bersih: <code className="font-mono text-[#3D5552]">@{STAFF_CLEAN_EMAIL_DOMAIN}</code>
                </div>
                <p className="text-[#516663]">
                  Sistem membuat akun baru tanpa angka (<code className="font-mono">zea@{STAFF_CLEAN_EMAIL_DOMAIN}</code>), menyalin penuh data profil &amp; hak akses RSUD, lalu menghapus otomatis akun berangka (<code className="font-mono">zea2</code>) dari Firebase Auth. Halaman login otomatis mengenali username singkat <code className="font-mono">zea</code>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {numberedAccounts.length > 0 && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={handleSelectAllNumbered}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#CA9A24] hover:bg-[#B5871B] rounded-lg cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Pilih Semua Akun Berangka ({numberedAccounts.length})</span>
                  </button>
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#3D5552] bg-[#F7FAF9] border border-[#DCE6E4] rounded-lg cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={onlyNumberedFilter}
                    onChange={(e) => setOnlyNumberedFilter(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#3D5552]"
                  />
                  <span>Tampilkan Hanya Akun Berangka</span>
                </label>
              </div>
            </div>
          )}

          {/* Mode 2 (recover_forgotten) Domain Strategy */}
          {mode === 'recover_forgotten' && (
            <div className="p-3.5 bg-white border border-[#DCE6E4] rounded-xl flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-[#1E2F2D]">
                  Format Email Pemulihan (Username Tetap Tanpa Angka):
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setRecoverDomainStrategy('clean_domain')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      recoverDomainStrategy === 'clean_domain'
                        ? 'bg-[#3D5552] text-white border-[#3D5552]'
                        : 'bg-[#F7FAF9] text-[#516663] border-[#DCE6E4] hover:text-[#1E2F2D]'
                    }`}
                  >
                    Domain Internal Bersih (@{STAFF_CLEAN_EMAIL_DOMAIN} — Tanpa Hapus Console)
                  </button>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => setRecoverDomainStrategy('legacy_same_domain')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      recoverDomainStrategy === 'legacy_same_domain'
                        ? 'bg-[#3D5552] text-white border-[#3D5552]'
                        : 'bg-[#F7FAF9] text-[#516663] border-[#DCE6E4] hover:text-[#1E2F2D]'
                    }`}
                  >
                    Domain Lama (@simsetdir.rsud.local — Jika Auth Lama Sudah Dihapus di Console)
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopySelectedEmails()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#3D5552] bg-[#F7FAF9] border border-[#DCE6E4] rounded-lg hover:bg-[#EDF2F1] cursor-pointer whitespace-nowrap"
                >
                  {copiedAction === 'emails' ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#CA9A24]" />
                  )}
                  <span>
                    {copiedAction === 'emails'
                      ? 'Email Tersalin'
                      : `Salin Daftar Email (${
                          selectedAccounts.length > 0
                            ? selectedAccounts.length
                            : filteredAccounts.length
                        })`}
                  </span>
                </button>
                <a
                  href={firebaseAuthConsoleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1E2F2D] bg-[#FBF5E6] border border-[#CA9A24]/50 rounded-lg hover:bg-[#F5E8C3] whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#9A7110]" />
                  <span>Buka Firebase Console Auth</span>
                </a>
              </div>
            </div>
          )}

          {/* Anti-Self-Lockout Note + Quick Link to Self-Service Password Change */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#516663]">
            <div className="flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#3D5552] shrink-0" />
              <span>
                Seluruh akun aktif lintas jabatan ditampilkan (Direktur, Sekretaris, Kabid, Kasi, Unit, Staf Manajemen, Staf Unit). Akun Super Admin &amp; akun aktif Anda dikecualikan demi keamanan.
              </span>
            </div>
            {onOpenSelfPasswordModal && (
              <button
                type="button"
                onClick={onOpenSelfPasswordModal}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#3D5552] hover:text-[#B5871B] underline underline-offset-2 shrink-0 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Ganti Sandi Akun Saya Sendiri</span>
              </button>
            )}
          </div>

          {/* Live Progress Bar */}
          {isRunning && (
            <div className="p-3 bg-white border border-[#DCE6E4] rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1E2F2D] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3D5552]" />
                  <span>
                    {mode === 'clean_numbered'
                      ? 'Mengembalikan akun ke username tanpa angka & menghapus akun berangka dari Firebase Auth… (sesi Admin tetap aktif)'
                      : mode === 'recover_forgotten'
                      ? 'Menerbitkan ulang akun tanpa angka & menyalin profil RBAC ke Firestore… (sesi Admin tetap aktif)'
                      : 'Memperbarui kata sandi melalui sesi Firebase terisolasi… (sesi Admin tetap aktif)'}
                  </span>
                </span>
                <span className="font-mono tabular-nums font-bold text-[#3D5552]">
                  {progress.current} / {progress.total} ({progressPercent}%)
                </span>
              </div>
              <div className="h-2 bg-[#EDF2F1] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#3D5552] transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {/* Post-Run Credential Export Banner */}
          {!isRunning && completedRecords.length > 0 && (
            <div className="p-4 bg-[#FBF5E6] border border-[#CA9A24]/45 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="text-xs text-[#1E2F2D] space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                  <span>
                    {completedRecords.length} akun berhasil diproses!
                    {mode === 'clean_numbered' &&
                      ` (${
                        completedRecords.filter((r) => r.oldAuthDeleted).length
                      } akun berangka dihapus otomatis dari Firebase Auth)`}
                    {failedCountLastRun > 0
                      ? ` · ${failedCountLastRun} gagal`
                      : ''}
                  </span>
                </div>
                <p className="text-[#516663]">
                  Unduh CSV (Excel) atau salin teks sekarang untuk dibagikan kepada pegawai. Pegawai cukup mengetik username tanpa angka di halaman login.
                </p>
                {warningRecords.length > 0 && (
                  <p className="text-[#92400E] font-medium">
                    Catatan: {warningRecords.length} akun bersih sudah aktif, namun akun berangka lamanya tidak terhapus otomatis karena kata sandi akun berangka tersebut sudah berbeda.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Unduh CSV Kredensial</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopySummary()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E2F2D] bg-white border border-[#CA9A24]/50 rounded-xl hover:bg-[#FEFCE8] cursor-pointer whitespace-nowrap"
                >
                  {copiedAction === 'summary' ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#CA9A24]" />
                  )}
                  <span>
                    {copiedAction === 'summary' ? 'Tersalin!' : 'Salin Daftar Teks'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Smart Bridge: Failed Mode 3 rows -> Move directly to Mode 2 Recovery */}
          {!isRunning &&
            mode === 'update_with_old' &&
            failedAccountIdsInModeOld.length > 0 && (
              <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#991B1B]">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>{failedAccountIdsInModeOld.length} akun</strong> gagal karena kata sandi lama tidak cocok. Pindahkan langsung ke <strong>Pulihkan Lupa Sandi Total (Tanpa Angka)</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleMoveFailedToRecovery}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#991B1B] rounded-lg hover:bg-[#7F1D1D] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Pindahkan ke Mode Pulihkan</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

          {/* Validation Notice */}
          {!isRunning && validationError && (
            <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Role Filter Bar + Search + Working Pilih Semua / Batal Pilih */}
          <div className="pt-2 border-t border-[#E6EEEC] flex flex-col gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#EDF2F1] rounded-xl overflow-x-auto">
              {ROLE_FILTER_OPTIONS.map((opt) => {
                const count = roleCounts[opt.id] || 0;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRoleFilter(opt.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                      roleFilter === opt.id
                        ? 'bg-[#3D5552] text-white'
                        : 'text-[#516663] hover:text-[#1E2F2D]'
                    }`}
                  >
                    {opt.label} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1 max-w-md">
                <Search className="w-3.5 h-3.5 text-[#7B8E8B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari username, nama pejabat, jabatan, unit, seksi, atau bidang..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isRunning || filteredAccounts.length === 0}
                  onClick={handleSelectAllVisible}
                  className="px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-white border border-[#3D5552]/40 rounded-xl hover:bg-[#EDF2F1] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Pilih Semua ({filteredAccounts.length})
                </button>
                <button
                  type="button"
                  disabled={isRunning || selectedIds.size === 0}
                  onClick={handleClearVisibleSelection}
                  className="px-3.5 py-2 text-xs font-medium text-[#516663] bg-white border border-[#DCE6E4] rounded-xl hover:bg-[#EDF2F1] disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  Batal Pilih
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Active Accounts Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F7FAF9] border-b border-[#E6EEEC] text-[#516663]">
                <th className="py-3 pl-5 pr-2 w-12 font-semibold">Pilih</th>
                <th className="py-3 px-3 font-semibold min-w-[210px]">
                  Akun &amp; Pejabat Saat Ini
                </th>
                <th className="py-3 px-3 font-semibold min-w-[210px]">
                  Peran &amp; Ruang Lingkup RSUD
                </th>
                {(mode === 'clean_numbered' || mode === 'recover_forgotten') && (
                  <th className="py-3 px-3 font-semibold min-w-[240px]">
                    {mode === 'clean_numbered'
                      ? 'Username & Email Bersih Tujuan'
                      : 'Username Login Pemulihan (Tanpa Angka)'}
                  </th>
                )}
                <th className="py-3 pl-3 pr-5 font-semibold text-right min-w-[200px]">
                  Status / Aksi Cepat
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F2]">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td
                    colSpan={mode === 'update_with_old' ? 4 : 5}
                    className="py-10 text-center text-[#7B8E8B]"
                  >
                    Tidak ada akun aktif yang cocok dengan filter pencarian Anda.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const isSelected = selectedIds.has(acc.id);
                  const rowStatus = rowStatusMap[acc.id];
                  const email = acc.email || toStaffEmail(acc.username);
                  const isInternalEmail = isInternalStaffEmail(email);
                  const isNumbered = hasTrailingDigits(acc.username);
                  const targetValue = getTargetUsername(acc);
                  const cleanTarget = sanitizeUsername(targetValue);
                  const isDupTarget =
                    mode !== 'update_with_old' &&
                    isSelected &&
                    (duplicateTargetUsernameSet.has(cleanTarget) ||
                      accounts.some(
                        (other) =>
                          other.id !== acc.id &&
                          other.username.toLowerCase() === cleanTarget
                      ));

                  const previewDomain =
                    mode === 'recover_forgotten' &&
                    recoverDomainStrategy === 'legacy_same_domain'
                      ? 'simsetdir.rsud.local'
                      : STAFF_CLEAN_EMAIL_DOMAIN;

                  return (
                    <tr
                      key={acc.id}
                      className={`transition-colors ${
                        rowStatus?.status === 'success'
                          ? 'bg-[#F0FDF4]/60'
                          : rowStatus?.status === 'warning'
                          ? 'bg-[#FFFBEB]/70'
                          : rowStatus?.status === 'error'
                          ? 'bg-[#FEF2F2]/60'
                          : isSelected
                          ? 'bg-[#FBF5E6]/40 hover:bg-[#FBF5E6]/65'
                          : 'bg-white hover:bg-[#F7FAF9]'
                      }`}
                    >
                      <td className="py-3 pl-5 pr-2 align-middle">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={isRunning}
                          onChange={(e) =>
                            toggleSelectRow(acc.id, e.target.checked)
                          }
                          aria-label={`Pilih akun ${acc.username}`}
                          className="w-4 h-4 accent-[#3D5552] rounded cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>

                      <td className="py-3 px-3 align-middle">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-[#3D5552]">
                            @{acc.username}
                          </span>
                          {isNumbered && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-[#FBF5E6] text-[#9A7110] border border-[#CA9A24]/40 rounded">
                              berangka
                            </span>
                          )}
                        </div>
                        <div className="font-semibold text-[#1E2F2D] mt-0.5">
                          {acc.namaLengkap}
                        </div>
                        <div className="text-[11px] text-[#7B8E8B]">
                          {acc.jabatan}
                        </div>
                        <div className="text-[10px] font-mono text-[#7B8E8B] mt-0.5 truncate max-w-[240px]">
                          {email}
                        </div>
                      </td>

                      <td className="py-3 px-3 align-middle">
                        <div className="font-bold text-[#1E2F2D]">
                          {ROLES.find((r) => r.id === acc.role)?.label ?? acc.role}
                        </div>
                        <div className="text-[11px] text-[#516663] mt-0.5">
                          {formatScopeSummary(acc)}
                        </div>
                      </td>

                      {(mode === 'clean_numbered' || mode === 'recover_forgotten') && (
                        <td className="py-3 px-3 align-middle">
                          <div className="flex items-center gap-1">
                            <span className="text-[#7B8E8B] font-mono">@</span>
                            <input
                              type="text"
                              disabled={isRunning}
                              value={targetValue}
                              onChange={(e) => {
                                const val = e.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9._-]/g, '');
                                setCustomTargetUsernameMap((prev) => ({
                                  ...prev,
                                  [acc.id]: val,
                                }));
                              }}
                              className={`w-full max-w-[180px] px-2.5 py-1.5 text-xs font-mono rounded-lg border focus:outline-none ${
                                isDupTarget
                                  ? 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]'
                                  : 'border-[#DCE6E4] bg-[#F7FAF9] focus:bg-white focus:border-[#3D5552] text-[#1E2F2D]'
                              } disabled:opacity-60`}
                            />
                          </div>
                          <div className="text-[10px] font-mono text-[#516663] mt-1 truncate max-w-[240px]">
                            → {cleanTarget || 'username'}@{previewDomain}
                          </div>
                        </td>
                      )}

                      <td className="py-3 pl-3 pr-5 align-middle text-right">
                        <div className="flex flex-col items-end gap-1.5">
                          {rowStatus?.status === 'processing' ? (
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3D5552]">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{rowStatus.message}</span>
                            </span>
                          ) : rowStatus?.status === 'success' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16A34A]">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{rowStatus.message}</span>
                            </span>
                          ) : rowStatus?.status === 'warning' ? (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B45309] max-w-[240px] text-right"
                              title={rowStatus.message}
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span className="line-clamp-2">
                                {rowStatus.message}
                              </span>
                            </span>
                          ) : rowStatus?.status === 'error' ? (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] max-w-[240px] text-right"
                              title={rowStatus.message}
                            >
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span className="line-clamp-2">
                                {rowStatus.message}
                              </span>
                            </span>
                          ) : isSelected ? (
                            <span className="text-[11px] font-semibold text-[#3D5552]">
                              {mode === 'clean_numbered'
                                ? `Siap → @${cleanTarget}`
                                : mode === 'recover_forgotten'
                                ? 'Siap dipulihkan'
                                : 'Siap diubah sandi'}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#7B8E8B]">
                              Belum dipilih
                            </span>
                          )}

                          {!isInternalEmail && (
                            <button
                              type="button"
                              disabled={isRunning || sendingResetId === acc.id}
                              onClick={() => void handleSendRowResetEmail(acc)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#3D5552] bg-[#EDF2F1] hover:bg-[#DCE7E6] rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <Mail className="w-3 h-3 text-[#CA9A24]" />
                              <span>
                                {sendingResetId === acc.id
                                  ? 'Mengirim…'
                                  : 'Kirim Email Reset'}
                              </span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
