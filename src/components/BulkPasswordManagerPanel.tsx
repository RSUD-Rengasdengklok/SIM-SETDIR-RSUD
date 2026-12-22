import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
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
} from 'lucide-react';
import {
  getManagementStaffTitle,
  ROLES,
  UserAccount,
  UserRole,
} from '../types';
import {
  FIREBASE_PROJECT_ID,
  STAFF_EMAIL_DOMAIN,
  toStaffEmail,
} from '../firebase';

export type BulkPasswordMode = 'recover_forgotten' | 'update_with_old';

export interface BulkPasswordActionResult {
  error?: string;
  newUsername?: string;
  newEmail?: string;
}

interface RowOperationStatus {
  status: 'idle' | 'processing' | 'success' | 'error';
  message?: string;
}

interface CompletedCredentialRecord {
  key: string;
  mode: BulkPasswordMode;
  role: UserRole;
  oldUsername: string;
  newUsername: string;
  newPassword: string;
  namaLengkap: string;
  jabatan: string;
  bidangScope: string;
  seksiScope: string;
  unitScope: string;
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
    newPassword: string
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

function suggestReplacementUsername(
  currentUsername: string,
  takenUsernames: Set<string>
): string {
  const clean = sanitizeUsername(currentUsername) || 'pegawai';
  const match = /^(.*?)(\d+)$/.exec(clean);
  const base = match && match[1].length >= 2 ? match[1] : clean;
  let num = match && match[1].length >= 2 ? parseInt(match[2], 10) + 1 : 2;
  let candidate = `${base}${num}`;
  while (takenUsernames.has(candidate.toLowerCase())) {
    num += 1;
    candidate = `${base}${num}`;
  }
  return candidate;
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
  onSendPasswordReset,
  onBulkFinish,
  onOpenSelfPasswordModal,
}) => {
  const [mode, setMode] = useState<BulkPasswordMode>('recover_forgotten');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Password inputs
  const [oldUniformPassword, setOldUniformPassword] = useState('');
  const [newUniformPassword, setNewUniformPassword] = useState('');
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(true);

  // Mode B replacement username strategy & manual overrides
  const [usernameStrategy, setUsernameStrategy] = useState<'auto_new' | 'keep_same'>(
    'auto_new'
  );
  const [customReplacementMap, setCustomReplacementMap] = useState<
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

  // All active accounts across ALL RSUD roles (excluding current user & SUPER_ADMIN for anti-self-lockout)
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

  const allExistingUsernames = useMemo(
    () => new Set(accounts.map((a) => a.username.toLowerCase())),
    [accounts]
  );

  // Compute deterministic default replacement usernames for Mode B
  const defaultReplacementMap = useMemo(() => {
    const map: Record<string, string> = {};
    const reserved = new Set<string>(allExistingUsernames);
    eligibleAccounts.forEach((acc) => {
      if (usernameStrategy === 'keep_same') {
        map[acc.id] = sanitizeUsername(acc.username);
      } else {
        const suggested = suggestReplacementUsername(acc.username, reserved);
        reserved.add(suggested.toLowerCase());
        map[acc.id] = suggested;
      }
    });
    return map;
  }, [eligibleAccounts, allExistingUsernames, usernameStrategy]);

  const getReplacementUsername = (acc: UserAccount): string => {
    if (customReplacementMap[acc.id] !== undefined) {
      return customReplacementMap[acc.id];
    }
    return defaultReplacementMap[acc.id] || sanitizeUsername(`${acc.username}2`);
  };

  // Prune stale selected IDs whenever accounts list updates (e.g., after Mode B deletes old UID)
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
  }, [eligibleAccounts, roleFilter, searchQuery]);

  const selectedAccounts = useMemo(
    () => eligibleAccounts.filter((acc) => selectedIds.has(acc.id)),
    [eligibleAccounts, selectedIds]
  );

  // Detect duplicate replacement usernames in Mode B among selected rows
  const duplicateReplacementSet = useMemo(() => {
    if (mode !== 'recover_forgotten') return new Set<string>();
    const counts = new Map<string, number>();
    selectedAccounts.forEach((acc) => {
      const clean = sanitizeUsername(getReplacementUsername(acc));
      if (!clean) return;
      counts.set(clean, (counts.get(clean) || 0) + 1);
    });
    const dups = new Set<string>();
    counts.forEach((cnt, uname) => {
      if (cnt > 1) dups.add(uname);
    });
    return dups;
  }, [mode, selectedAccounts, customReplacementMap, defaultReplacementMap]);

  const validationError = useMemo(() => {
    if (selectedAccounts.length === 0) return null;
    if (mode === 'update_with_old' && oldUniformPassword.trim().length < 1) {
      return 'Masukkan Kata Sandi Lama Seragam terlebih dahulu untuk verifikasi akun.';
    }
    if (newUniformPassword.trim().length < 6) {
      return 'Kata Sandi Baru Seragam minimal 6 karakter sesuai standar Firebase Authentication.';
    }
    if (
      mode === 'update_with_old' &&
      oldUniformPassword.trim() === newUniformPassword.trim()
    ) {
      return 'Kata Sandi Baru harus berbeda dari Kata Sandi Lama.';
    }
    if (mode === 'recover_forgotten') {
      if (duplicateReplacementSet.size > 0) {
        return `Username login baru ganda pada baris terpilih: ${Array.from(
          duplicateReplacementSet
        )
          .map((u) => `@${u}`)
          .join(', ')}.`;
      }
      for (const acc of selectedAccounts) {
        const nextUname = sanitizeUsername(getReplacementUsername(acc));
        if (nextUname.length < 3) {
          return `Username baru untuk ${acc.namaLengkap} minimal 3 karakter.`;
        }
        // Disallow colliding with ANOTHER active user's username
        const collidesOther = accounts.some(
          (other) =>
            other.id !== acc.id &&
            other.username.toLowerCase() === nextUname.toLowerCase()
        );
        if (collidesOther) {
          return `Username baru @${nextUname} sudah dipakai akun lain. Pilih username berbeda.`;
        }
      }
    }
    return null;
  }, [
    mode,
    selectedAccounts,
    oldUniformPassword,
    newUniformPassword,
    duplicateReplacementSet,
    accounts,
    customReplacementMap,
    defaultReplacementMap,
  ]);

  const failedAccountIdsInModeA = useMemo(() => {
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

  const handleClearVisibleSelection = () => {
    if (isRunning) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredAccounts.forEach((acc) => next.delete(acc.id));
      return next;
    });
  };

  const handleSwitchStrategy = (nextStrategy: 'auto_new' | 'keep_same') => {
    setUsernameStrategy(nextStrategy);
    setCustomReplacementMap({});
  };

  const handleMoveFailedToRecovery = () => {
    if (failedAccountIdsInModeA.length === 0) return;
    setMode('recover_forgotten');
    setSelectedIds(new Set(failedAccountIdsInModeA));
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

    // Snapshot queue before Firestore onSnapshot mutates accounts in Mode B
    const queue = selectedAccounts.map((acc) => ({
      account: { ...acc },
      replacementUsername: sanitizeUsername(getReplacementUsername(acc)),
    }));
    const targetNewPassword = newUniformPassword.trim();
    const targetOldPassword = oldUniformPassword.trim();

    setIsRunning(true);
    setProgress({ current: 0, total: queue.length });
    setCompletedRecords([]);
    setFailedCountLastRun(0);

    let successCount = 0;
    let failedCount = 0;
    const newlyCompleted: CompletedCredentialRecord[] = [];

    for (let i = 0; i < queue.length; i += 1) {
      const { account, replacementUsername } = queue[i];
      setProgress({ current: i + 1, total: queue.length });
      setRowStatusMap((prev) => ({
        ...prev,
        [account.id]: {
          status: 'processing',
          message:
            mode === 'recover_forgotten'
              ? 'Menerbitkan ulang akun…'
              : 'Memperbarui sandi…',
        },
      }));

      const result =
        mode === 'recover_forgotten'
          ? await onRecoverForgottenAccount(
              account,
              replacementUsername,
              targetNewPassword
            )
          : await onBulkUpdateWithOldPassword(
              account,
              targetOldPassword,
              targetNewPassword
            );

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
        newlyCompleted.push({
          key: `${account.id}-${Date.now()}-${i}`,
          mode,
          role: account.role,
          oldUsername: account.username,
          newUsername: finalUsername,
          newPassword: targetNewPassword,
          namaLengkap: account.namaLengkap,
          jabatan: account.jabatan,
          bidangScope: account.bidangScope,
          seksiScope: account.seksiScope || 'ALL',
          unitScope: account.unitScope,
        });
        setRowStatusMap((prev) => ({
          ...prev,
          [account.id]: {
            status: 'success',
            message:
              mode === 'recover_forgotten'
                ? `Dipulihkan (@${finalUsername})`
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
        await new Promise((resolve) => setTimeout(resolve, 180));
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
      'Username Login Baru',
      'Kata Sandi Baru',
      'Nama Lengkap',
      'Jabatan',
      'Bidang / Bagian',
      'Seksi / Sub Bagian',
      'Unit / Instalasi',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...completedRecords.map((r) =>
        [
          r.mode === 'recover_forgotten'
            ? 'Pulihkan Akun Lupa Sandi'
            : 'Ubah Sandi Massal',
          ROLES.find((x) => x.id === r.role)?.label || r.role,
          r.oldUsername,
          r.newUsername,
          r.newPassword,
          r.namaLengkap,
          r.jabatan,
          r.bidangScope,
          r.seksiScope,
          r.unitScope,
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
    link.download = `kredensial-sandi-simsetdir-rsud-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopySummary = async () => {
    if (completedRecords.length === 0) return;
    const lines = [
      'PEMBARUAN KREDENSIAL AKUN SIM-SETDIR RSUD',
      `Total Akun Diproses: ${completedRecords.length}`,
      '----------------------------------------',
      ...completedRecords.map(
        (r, idx) =>
          `${idx + 1}. [${r.role}] ${r.namaLengkap}\n   Username Login: ${r.newUsername}\n   Kata Sandi Baru: ${r.newPassword}`
      ),
    ];
    await writeClipboard(lines.join('\n'));
    setCopiedAction('summary');
    setTimeout(() => setCopiedAction(null), 2500);
  };

  const progressPercent =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  const firebaseAuthConsoleUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/users`;

  return (
    <div className="space-y-5">
      {/* Mode Selector Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <button
          type="button"
          disabled={isRunning}
          onClick={() => {
            setMode('recover_forgotten');
            setRowStatusMap({});
          }}
          className={`text-left p-5 rounded-[20px] border transition-colors cursor-pointer disabled:opacity-60 ${
            mode === 'recover_forgotten'
              ? 'bg-[#3D5552] text-white border-[#3D5552]'
              : 'bg-white text-[#1E2F2D] border-[#DCE6E4] hover:border-[#3D5552]/50'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <RefreshCw
                className={`w-4 h-4 ${
                  mode === 'recover_forgotten' ? 'text-[#F4C74E]' : 'text-[#CA9A24]'
                }`}
              />
              <span className="text-sm font-bold">
                Mode 1 · Pulihkan Akun Lupa Sandi Total (Tanpa Sandi Lama)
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
            Untuk akun internal RSUD yang benar-benar lupa kata sandi lama. Sistem menerbitkan ulang akun Firebase Auth dengan sandi baru, menyalin penuh profil, jabatan, peran &amp; seluruh data unit/seksi/bidang, lalu membersihkan profil lama.
          </p>
        </button>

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
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound
                className={`w-4 h-4 ${
                  mode === 'update_with_old' ? 'text-[#F4C74E]' : 'text-[#CA9A24]'
                }`}
              />
              <span className="text-sm font-bold">
                Mode 2 · Ubah Sandi Massal (Ingat Sandi Lama Seragam)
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
            Untuk memperbarui kata sandi banyak akun sekaligus yang masih memakai sandi awal seragam (mis. <code className="font-mono">Rsud2026!</code>) ke kata sandi baru tanpa mengubah username dan tanpa memutus sesi Admin.
          </p>
        </button>
      </section>

      {/* Password Configuration & Action Card */}
      <section className="bg-white rounded-[22px] border border-[#DCE6E4] overflow-hidden">
        <div className="p-5 bg-[#F7FAF9] border-b border-[#E6EEEC] space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            {mode === 'update_with_old' && (
              <div className="lg:col-span-4">
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                  Kata Sandi Lama Seragam (untuk verifikasi) *
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#7B8E8B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showOldPassword ? 'text' : 'password'}
                    disabled={isRunning}
                    value={oldUniformPassword}
                    onChange={(e) => setOldUniformPassword(e.target.value)}
                    placeholder="Masukkan sandi lama, mis. Rsud2026!"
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

            <div className={mode === 'update_with_old' ? 'lg:col-span-4' : 'lg:col-span-5'}>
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

            <div
              className={`${
                mode === 'update_with_old' ? 'lg:col-span-4' : 'lg:col-span-7'
              } flex flex-wrap items-center lg:justify-end gap-3`}
            >
              <div className="text-xs text-[#516663] font-mono tabular-nums">
                Akun aktif:{' '}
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
                ) : mode === 'recover_forgotten' ? (
                  <RefreshCw className="w-4 h-4 text-[#F4C74E]" />
                ) : (
                  <KeyRound className="w-4 h-4 text-[#F4C74E]" />
                )}
                <span>
                  {isRunning
                    ? `Memproses ${progress.current}/${progress.total}…`
                    : mode === 'recover_forgotten'
                    ? `Pulihkan ${selectedAccounts.length} Akun Terpilih`
                    : `Ubah Sandi ${selectedAccounts.length} Akun Terpilih`}
                </span>
              </button>
            </div>
          </div>

          {/* Mode B Username Strategy & Exact-Username Console Helper */}
          {mode === 'recover_forgotten' && (
            <div className="p-3.5 bg-white border border-[#DCE6E4] rounded-xl flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-xs font-bold text-[#1E2F2D]">
                  Strategi Username Pengganti saat Terbit Ulang:
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleSwitchStrategy('auto_new')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      usernameStrategy === 'auto_new'
                        ? 'bg-[#3D5552] text-white border-[#3D5552]'
                        : 'bg-[#F7FAF9] text-[#516663] border-[#DCE6E4] hover:text-[#1E2F2D]'
                    }`}
                  >
                    Otomatis Username Baru (Langsung 1 Klik di Aplikasi)
                  </button>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleSwitchStrategy('keep_same')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      usernameStrategy === 'keep_same'
                        ? 'bg-[#3D5552] text-white border-[#3D5552]'
                        : 'bg-[#F7FAF9] text-[#516663] border-[#DCE6E4] hover:text-[#1E2F2D]'
                    }`}
                  >
                    Pertahankan Username Sama (Setelah Hapus Auth Lama di Console)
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
                Seluruh akun aktif lintas jabatan ditampilkan (Direktur, Sekretaris, Kabid, Kasi, Unit, Staf Manajemen, Staf Unit). Akun Super Admin &amp; akun yang sedang Anda pakai otomatis dikecualikan demi keamanan.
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
                    {mode === 'recover_forgotten'
                      ? 'Menerbitkan ulang akun & menyalin profil RBAC ke Firestore… (sesi Admin tetap aktif)'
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
                    {completedRecords.length} akun berhasil diperbarui!
                    {failedCountLastRun > 0
                      ? ` (${failedCountLastRun} akun gagal — periksa keterangan status di tabel)`
                      : ''}
                  </span>
                </div>
                <p className="text-[#516663]">
                  Kata sandi baru tidak pernah disimpan di database. Unduh CSV (Excel) atau salin teks sekarang untuk dibagikan kepada pegawai terkait.
                </p>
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

          {/* Smart Bridge: Failed Mode A rows -> Move directly to Mode B Recovery */}
          {!isRunning &&
            mode === 'update_with_old' &&
            failedAccountIdsInModeA.length > 0 && (
              <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#991B1B]">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>{failedAccountIdsInModeA.length} akun</strong> gagal karena kata sandi lama tidak cocok. Jika sandi lama akun tersebut benar-benar lupa, pindahkan langsung ke <strong>Mode 1 (Pulihkan Lupa Sandi Total)</strong>.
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

          {/* Filter Bar + Search + Working Pilih Semua / Batal Pilih */}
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
                <th className="py-3 px-3 font-semibold min-w-[200px]">
                  Akun &amp; Pejabat Aktif
                </th>
                <th className="py-3 px-3 font-semibold min-w-[220px]">
                  Peran &amp; Ruang Lingkup RSUD
                </th>
                {mode === 'recover_forgotten' && (
                  <th className="py-3 px-3 font-semibold min-w-[210px]">
                    Username Login Baru (dapat diedit)
                  </th>
                )}
                <th className="py-3 pl-3 pr-5 font-semibold text-right min-w-[190px]">
                  Status / Aksi Cepat
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F2]">
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td
                    colSpan={mode === 'recover_forgotten' ? 5 : 4}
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
                  const isInternalEmail = email
                    .toLowerCase()
                    .endsWith(`@${STAFF_EMAIL_DOMAIN}`);
                  const replacementValue = getReplacementUsername(acc);
                  const cleanReplacement = sanitizeUsername(replacementValue);
                  const isDupReplacement =
                    mode === 'recover_forgotten' &&
                    isSelected &&
                    (duplicateReplacementSet.has(cleanReplacement) ||
                      accounts.some(
                        (other) =>
                          other.id !== acc.id &&
                          other.username.toLowerCase() === cleanReplacement
                      ));

                  return (
                    <tr
                      key={acc.id}
                      className={`transition-colors ${
                        rowStatus?.status === 'success'
                          ? 'bg-[#F0FDF4]/60'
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
                        <div className="font-mono font-bold text-[#3D5552]">
                          @{acc.username}
                        </div>
                        <div className="font-semibold text-[#1E2F2D] mt-0.5">
                          {acc.namaLengkap}
                        </div>
                        <div className="text-[11px] text-[#7B8E8B]">
                          {acc.jabatan}
                        </div>
                        <div className="text-[10px] font-mono text-[#7B8E8B] mt-0.5 truncate max-w-[230px]">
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

                      {mode === 'recover_forgotten' && (
                        <td className="py-3 px-3 align-middle">
                          <div className="flex items-center gap-1">
                            <span className="text-[#7B8E8B] font-mono">@</span>
                            <input
                              type="text"
                              disabled={isRunning}
                              value={replacementValue}
                              onChange={(e) => {
                                const val = e.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9._-]/g, '');
                                setCustomReplacementMap((prev) => ({
                                  ...prev,
                                  [acc.id]: val,
                                }));
                              }}
                              className={`w-full max-w-[190px] px-2.5 py-1.5 text-xs font-mono rounded-lg border focus:outline-none ${
                                isDupReplacement
                                  ? 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]'
                                  : 'border-[#DCE6E4] bg-[#F7FAF9] focus:bg-white focus:border-[#3D5552] text-[#1E2F2D]'
                              } disabled:opacity-60`}
                            />
                          </div>
                          {cleanReplacement === acc.username.toLowerCase() && (
                            <div className="text-[10px] text-[#B5871B] mt-1">
                              Pastikan email lama sudah dihapus di Firebase Console.
                            </div>
                          )}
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
                          ) : rowStatus?.status === 'error' ? (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] max-w-[230px] text-right"
                              title={rowStatus.message}
                            >
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              <span className="line-clamp-2">
                                {rowStatus.message}
                              </span>
                            </span>
                          ) : isSelected ? (
                            <span className="text-[11px] font-semibold text-[#3D5552]">
                              {mode === 'recover_forgotten'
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
