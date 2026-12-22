import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import { MasterUnit, ORG_STRUCTURE, UserAccount, UserRole } from '../types';
import { FIREBASE_PROJECT_ID } from '../firebase';
import type { CreateAccountResult } from './UserManagementModule';

export interface BulkAccountCandidate {
  key: string;
  role: 'KASI' | 'UNIT';
  username: string;
  namaLengkap: string;
  jabatan: string;
  bidangScope: string;
  seksiScope: string;
  unitScope: string;
  selected: boolean;
  alreadyExists: boolean;
  existingUsername?: string;
  status: 'idle' | 'processing' | 'success' | 'error';
  errorMessage?: string;
  createdPassword?: string;
}

interface BulkAccountProvisionModalProps {
  open: boolean;
  accounts: UserAccount[];
  masterUnits: MasterUnit[];
  onClose: () => void;
  onCreateAccount: (
    account: Omit<UserAccount, 'id' | 'createdAt'>,
    options?: { suppressToast?: boolean }
  ) => Promise<CreateAccountResult>;
  onBulkFinish?: (createdCount: number, failedCount: number) => void;
  onSwitchToBulkPassword?: () => void;
}

const SEKSI_USERNAME_MAP: Record<string, { username: string; title: string }> = {
  'Seksi Pelayanan Medik dan Penunjang Medik': {
    username: 'kasi.pelmed',
    title: 'Kasi Pelayanan Medik & Penunjang Medik',
  },
  'Seksi Keperawatan dan Kebidanan': {
    username: 'kasi.keperawatan',
    title: 'Kasi Keperawatan & Kebidanan',
  },
  'Seksi Pelayanan Non Medik': {
    username: 'kasi.nonmedik',
    title: 'Kasi Pelayanan Non Medik',
  },
  'Seksi Sarana Prasarana': {
    username: 'kasi.sarpras',
    title: 'Kasi Sarana Prasarana',
  },
  'Seksi SDM': {
    username: 'kasi.sdm',
    title: 'Kasi SDM',
  },
  'Sub Bagian Umum dan Kepegawaian': {
    username: 'kasubbag.umum',
    title: 'Kasubbag Umum & Kepegawaian',
  },
  'Sub Bagian Perencanaan': {
    username: 'kasubbag.perencanaan',
    title: 'Kasubbag Perencanaan',
  },
  'Sub Bagian Keuangan': {
    username: 'kasubbag.keuangan',
    title: 'Kasubbag Keuangan',
  },
};

function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48);
}

function buildUnitUsername(namaUnit: string): string {
  const lower = namaUnit.toLowerCase();
  if (lower.includes('igd') || lower.includes('gawat darurat')) return 'unit.igd';
  if (lower.includes('ibs') || lower.includes('bedah sentral')) return 'unit.ibs';
  if (lower.includes('rawat jalan')) return 'unit.rajal';
  if (lower.includes('farmasi')) return 'unit.farmasi';
  if (lower.includes('laboratorium')) return 'unit.lab';
  if (lower.includes('radiologi')) return 'unit.radiologi';
  if (lower.includes('rekam medis')) return 'unit.rm';
  if (lower.includes('nicu') || lower.includes('perinatologi')) return 'unit.nicu';
  if (lower.includes('ponek') || lower.includes('vk')) return 'unit.ponek';
  if (lower.includes('zona soekarno') || (lower.includes('soekarno') && !lower.includes('soekarni')))
    return 'unit.soekarno';
  if (lower.includes('hatta')) return 'unit.hatta';
  if (lower.includes('syahrir') || lower.includes('picu')) return 'unit.syahrir';
  if (lower.includes('soekarni')) return 'unit.soekarni';
  if (lower.includes('fatmawati')) return 'unit.fatmawati';
  if (lower.includes('gizi')) return 'unit.gizi';
  if (lower.includes('cssd') || lower.includes('laundry')) return 'unit.cssd';
  if (lower.includes('sanitasi') || lower.includes('kesling')) return 'unit.sanitasi';
  if (lower.includes('jenazah') || lower.includes('pemulasaraan')) return 'unit.jenazah';
  if (lower.includes('ipsrs') || lower.includes('pemeliharaan sarana')) return 'unit.ipsrs';
  if (lower.includes('sim rs') || lower.includes('simrs')) return 'unit.simrs';
  if (lower.includes('humas')) return 'unit.humas';
  if (lower.includes('kasir') || lower.includes('keuangan')) return 'unit.kasir';
  if (lower.includes('casemix')) return 'unit.casemix';
  if (lower.includes('sdm') || lower.includes('diklat')) return 'unit.diklat';
  if (lower.includes('perencanaan')) return 'unit.perencanaan';

  const stripped = lower
    .replace(/\b(instalasi|ruang|unit|rawat|inap|bagian|seksi|dan|sub)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const slug = stripped
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .join('.');
  return sanitizeUsername(`unit.${slug || 'rsud'}`);
}

function buildUnitDefaultTitle(namaUnit: string): string {
  const trimmed = namaUnit.trim();
  if (/^kepala\s/i.test(trimmed)) return trimmed;
  if (/^(instalasi|ruang|rawat inap)/i.test(trimmed)) {
    return `Kepala ${trimmed}`;
  }
  return `Kepala Unit ${trimmed}`;
}

export function buildBulkAccountCandidates(
  masterUnits: MasterUnit[],
  existingAccounts: UserAccount[]
): BulkAccountCandidate[] {
  const usedUsernames = new Set<string>(
    existingAccounts.map((a) => a.username.toLowerCase())
  );
  const generatedUsernames = new Set<string>();

  const ensureUniqueUsername = (base: string): string => {
    let candidate = sanitizeUsername(base) || 'pegawai.rsud';
    let suffix = 2;
    while (generatedUsernames.has(candidate)) {
      candidate = `${sanitizeUsername(base)}${suffix}`;
      suffix += 1;
    }
    generatedUsernames.add(candidate);
    return candidate;
  };

  const candidates: BulkAccountCandidate[] = [];

  // 1. All 8 Kasi / Kasubbag from official 3-Bidang ORG_STRUCTURE
  Object.entries(ORG_STRUCTURE).forEach(([bidang, seksiList]) => {
    seksiList.forEach((seksi) => {
      const mapped = SEKSI_USERNAME_MAP[seksi];
      const baseUsername =
        mapped?.username ||
        sanitizeUsername(
          `${seksi.toLowerCase().startsWith('sub bagian') ? 'kasubbag' : 'kasi'}.${seksi
            .replace(/^(Seksi|Sub Bagian)\s+/i, '')
            .split(/\s+/)
            .slice(0, 2)
            .join('.')}`
        );
      const username = ensureUniqueUsername(baseUsername);
      const title =
        mapped?.title ||
        (seksi.toLowerCase().startsWith('sub bagian')
          ? `Kasubbag ${seksi.replace(/^Sub Bagian\s+/i, '')}`
          : `Kasi ${seksi.replace(/^Seksi\s+/i, '')}`);

      const matchedAccount = existingAccounts.find(
        (acc) =>
          (acc.role === 'KASI' &&
            (acc.seksiScope || '').toLowerCase() === seksi.toLowerCase()) ||
          acc.username.toLowerCase() === username.toLowerCase()
      );

      candidates.push({
        key: `KASI::${seksi}`,
        role: 'KASI',
        username: matchedAccount ? matchedAccount.username : username,
        namaLengkap: matchedAccount ? matchedAccount.namaLengkap : title,
        jabatan: title,
        bidangScope: bidang,
        seksiScope: seksi,
        unitScope: 'ALL',
        selected: !matchedAccount,
        alreadyExists: Boolean(matchedAccount),
        existingUsername: matchedAccount?.username,
        status: 'idle',
      });
    });
  });

  // 2. All active Master Units from Firestore (including custom units like Casemix, Humas, Kasir)
  masterUnits.forEach((unit) => {
    const baseUsername = buildUnitUsername(unit.namaUnit);
    const username = ensureUniqueUsername(baseUsername);
    const title = buildUnitDefaultTitle(unit.namaUnit);

    const matchedAccount = existingAccounts.find(
      (acc) =>
        (acc.role === 'UNIT' &&
          acc.unitScope.toLowerCase() === unit.namaUnit.toLowerCase()) ||
        acc.username.toLowerCase() === username.toLowerCase()
    );

    const conflictWithExisting =
      !matchedAccount && usedUsernames.has(username.toLowerCase());

    candidates.push({
      key: `UNIT::${unit.id}::${unit.namaUnit}`,
      role: 'UNIT',
      username: matchedAccount
        ? matchedAccount.username
        : conflictWithExisting
        ? `${username}.2`
        : username,
      namaLengkap: matchedAccount ? matchedAccount.namaLengkap : title,
      jabatan: title,
      bidangScope: unit.bidang,
      seksiScope: unit.seksi,
      unitScope: unit.namaUnit,
      selected: !matchedAccount,
      alreadyExists: Boolean(matchedAccount),
      existingUsername: matchedAccount?.username,
      status: 'idle',
    });
  });

  return candidates;
}

function escapeCsvCell(value: string): string {
  const safe = String(value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

export const BulkAccountProvisionModal: React.FC<BulkAccountProvisionModalProps> = ({
  open,
  accounts,
  masterUnits,
  onClose,
  onCreateAccount,
  onBulkFinish,
  onSwitchToBulkPassword,
}) => {
  const [rows, setRows] = useState<BulkAccountCandidate[]>([]);
  const [uniformPassword, setUniformPassword] = useState('Rsud2026!');
  const [showPassword, setShowPassword] = useState(true);
  const [roleTab, setRoleTab] = useState<'ALL' | 'KASI' | 'UNIT'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [needsEmailPassGuide, setNeedsEmailPassGuide] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Rebuild candidate list fresh whenever modal opens
  useEffect(() => {
    if (!open) return;
    setRows(buildBulkAccountCandidates(masterUnits, accounts));
    setRoleTab('ALL');
    setSearchQuery('');
    setProgress({ current: 0, total: 0 });
    setNeedsEmailPassGuide(false);
    setCopiedSummary(false);
  }, [open]);

  const existingUsernameSet = useMemo(
    () => new Set(accounts.map((a) => a.username.toLowerCase())),
    [accounts]
  );

  // Detect duplicate usernames among currently selected (not yet created) rows
  const duplicateUsernames = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach((r) => {
      if (!r.selected || r.alreadyExists || r.status === 'success') return;
      const clean = sanitizeUsername(r.username);
      if (!clean) return;
      counts.set(clean, (counts.get(clean) || 0) + 1);
    });
    const dups = new Set<string>();
    counts.forEach((count, uname) => {
      if (count > 1) dups.add(uname);
    });
    return dups;
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (roleTab !== 'ALL' && r.role !== roleTab) return false;
      if (!q) return true;
      return (
        r.username.toLowerCase().includes(q) ||
        r.namaLengkap.toLowerCase().includes(q) ||
        r.bidangScope.toLowerCase().includes(q) ||
        r.seksiScope.toLowerCase().includes(q) ||
        r.unitScope.toLowerCase().includes(q)
      );
    });
  }, [rows, roleTab, searchQuery]);

  const counts = useMemo(() => {
    const totalKasi = rows.filter((r) => r.role === 'KASI').length;
    const totalUnit = rows.filter((r) => r.role === 'UNIT').length;
    const readyCount = rows.filter(
      (r) => !r.alreadyExists && r.status !== 'success'
    ).length;
    const selectedReady = rows.filter(
      (r) => r.selected && !r.alreadyExists && r.status !== 'success'
    );
    const createdRows = rows.filter((r) => r.status === 'success');
    const failedRows = rows.filter((r) => r.status === 'error');
    const existingCount = rows.filter((r) => r.alreadyExists).length;
    return {
      totalKasi,
      totalUnit,
      readyCount,
      selectedReady,
      createdRows,
      failedRows,
      existingCount,
    };
  }, [rows]);

  const validationError = useMemo(() => {
    if (uniformPassword.trim().length < 6) {
      return 'Kata sandi awal seragam minimal 6 karakter sesuai syarat Firebase Authentication.';
    }
    if (counts.selectedReady.length === 0) {
      return null;
    }
    if (duplicateUsernames.size > 0) {
      return `Terdapat username ganda pada baris yang dicentang: ${Array.from(
        duplicateUsernames
      )
        .map((u) => `@${u}`)
        .join(', ')}.`;
    }
    for (const row of counts.selectedReady) {
      const clean = sanitizeUsername(row.username);
      if (clean.length < 2) {
        return `Username untuk "${row.jabatan}" minimal 2 karakter.`;
      }
      if (existingUsernameSet.has(clean)) {
        return `Username @${clean} sudah terdaftar di sistem. Ubah username atau hapus centangnya.`;
      }
      if (row.namaLengkap.trim().length < 2) {
        return `Nama lengkap untuk @${clean} minimal 2 karakter.`;
      }
    }
    return null;
  }, [uniformPassword, counts.selectedReady, duplicateUsernames, existingUsernameSet]);

  if (!open) return null;

  const updateRow = (
    key: string,
    patch: Partial<Pick<BulkAccountCandidate, 'selected' | 'username' | 'namaLengkap'>>
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row;
        return {
          ...row,
          ...patch,
          status: row.status === 'error' ? 'idle' : row.status,
          errorMessage: row.status === 'error' ? undefined : row.errorMessage,
        };
      })
    );
  };

  const handleToggleAllVisible = (checked: boolean) => {
    const visibleKeys = new Set(filteredRows.map((r) => r.key));
    setRows((prev) =>
      prev.map((row) => {
        if (!visibleKeys.has(row.key) || row.alreadyExists || row.status === 'success') {
          return row;
        }
        return { ...row, selected: checked };
      })
    );
  };

  const handleResetCandidates = () => {
    if (isRunning) return;
    setRows(buildBulkAccountCandidates(masterUnits, accounts));
    setNeedsEmailPassGuide(false);
  };

  const handleRunBulkProvision = async () => {
    if (isRunning || validationError) return;
    const queue = counts.selectedReady;
    if (queue.length === 0) return;

    const chosenPassword = uniformPassword.trim();
    setIsRunning(true);
    setNeedsEmailPassGuide(false);
    setProgress({ current: 0, total: queue.length });

    let successCount = 0;
    let failedCount = 0;

    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];
      const cleanUsername = sanitizeUsername(item.username);
      const cleanNama = item.namaLengkap.trim() || item.jabatan;

      setProgress({ current: i + 1, total: queue.length });
      setRows((prev) =>
        prev.map((r) =>
          r.key === item.key
            ? { ...r, username: cleanUsername, status: 'processing', errorMessage: undefined }
            : r
        )
      );

      const result = await onCreateAccount(
        {
          username: cleanUsername,
          password: chosenPassword,
          namaLengkap: cleanNama,
          jabatan: item.jabatan,
          role: item.role as UserRole,
          unitScope: item.unitScope,
          bidangScope: item.bidangScope,
          seksiScope: item.seksiScope,
          active: true,
        },
        { suppressToast: true }
      );

      if (result.error) {
        failedCount += 1;
        setRows((prev) =>
          prev.map((r) =>
            r.key === item.key
              ? { ...r, status: 'error', errorMessage: result.error }
              : r
          )
        );
        if (result.needsEmailPasswordEnable) {
          setNeedsEmailPassGuide(true);
          break;
        }
      } else {
        successCount += 1;
        setRows((prev) =>
          prev.map((r) =>
            r.key === item.key
              ? {
                  ...r,
                  username: cleanUsername,
                  namaLengkap: cleanNama,
                  status: 'success',
                  selected: false,
                  createdPassword: chosenPassword,
                }
              : r
          )
        );
      }

      // Brief pause between sequential Auth creations to avoid rate limiting
      if (i < queue.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 160));
      }
    }

    setIsRunning(false);
    if (onBulkFinish) {
      onBulkFinish(successCount, failedCount);
    }
  };

  const handleDownloadCsv = () => {
    const created = counts.createdRows;
    if (created.length === 0) return;

    const headers = [
      'Peran',
      'Username Login',
      'Kata Sandi Awal',
      'Nama Lengkap',
      'Jabatan',
      'Bidang / Bagian',
      'Seksi / Sub Bagian',
      'Unit / Instalasi',
    ];

    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...created.map((r) =>
        [
          r.role === 'KASI' ? 'Kasi / Kasubbag' : 'Kepala Unit / Instalasi',
          r.username,
          r.createdPassword || uniformPassword.trim(),
          r.namaLengkap,
          r.jabatan,
          r.bidangScope,
          r.seksiScope,
          r.unitScope === 'ALL' ? 'Seluruh Unit dalam Seksi' : r.unitScope,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const link = document.createElement('a');
    link.href = url;
    link.download = `daftar-akun-simsetdir-rsud-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyCredentials = async () => {
    const created = counts.createdRows;
    if (created.length === 0) return;

    const lines = [
      'DAFTAR AKUN BARU SIM-SETDIR RSUD',
      `Total Akun Dibuat: ${created.length}`,
      '----------------------------------------',
      ...created.map(
        (r, idx) =>
          `${idx + 1}. [${r.role}] ${r.namaLengkap}\n   Username: ${r.username} | Sandi Awal: ${
            r.createdPassword || uniformPassword.trim()
          }\n   Lingkup: ${
            r.role === 'KASI'
              ? `${r.bidangScope} · ${r.seksiScope}`
              : `${r.unitScope} (${r.seksiScope})`
          }`
      ),
    ];

    const text = lines.join('\n');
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
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2500);
  };

  const progressPercent =
    progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#1E2F2D]/50">
      <div className="w-full max-w-6xl max-h-[92vh] bg-white rounded-[24px] shadow-2xl border border-[#DCE6E4] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#F4C74E]" />
              <span>Generator Akun Massal — Kasi/Kasubbag &amp; Unit/Instalasi RSUD</span>
            </h2>
            <p className="text-xs text-[#DCE7E6] mt-0.5">
              Membaca otomatis 8 Seksi/Sub Bagian resmi dan {masterUnits.length} Master Unit aktif · Akun yang sudah terdaftar otomatis dilewati.
            </p>
          </div>
          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            className="p-1.5 text-white/80 hover:text-white disabled:opacity-40 cursor-pointer rounded-lg"
            title={isRunning ? 'Tunggu proses pembuatan akun selesai' : 'Tutup jendela'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Top Config & Uniform Password Bar */}
        <div className="px-6 py-4 bg-[#F7FAF9] border-b border-[#E6EEEC] space-y-3 shrink-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
            <div className="lg:col-span-5">
              <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                Kata Sandi Awal Seragam (berlaku untuk seluruh akun yang dicentang)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#7B8E8B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  disabled={isRunning}
                  value={uniformPassword}
                  onChange={(e) => setUniformPassword(e.target.value)}
                  placeholder="Minimal 6 karakter, mis. Rsud2026!"
                  className="w-full pl-9 pr-10 py-2 text-sm font-mono bg-white border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] disabled:bg-[#EDF2F1]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                  title={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-[#516663] mt-1">
                Sandi terenkripsi di Firebase Auth &amp; tidak disimpan di database. Anda dapat mengunduh CSV kredensial sesaat setelah selesai.
              </p>
            </div>

            <div className="lg:col-span-7 flex flex-wrap items-center justify-between lg:justify-end gap-4 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#516663] font-mono tabular-nums">
                <span>
                  Siap dibuat:{' '}
                  <strong className="text-[#1E2F2D]">{counts.readyCount}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Dicentang:{' '}
                  <strong className="text-[#3D5552]">
                    {counts.selectedReady.length}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Sudah terdaftar:{' '}
                  <strong className="text-[#7B8E8B]">{counts.existingCount}</strong>
                </span>
              </div>

              <button
                type="button"
                disabled={isRunning}
                onClick={handleResetCandidates}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#516663] bg-white border border-[#DCE6E4] rounded-xl hover:text-[#1E2F2D] hover:border-[#3D5552]/40 disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Muat Ulang Daftar</span>
              </button>
            </div>
          </div>

          {/* Filter Tabs + Search + Select All Controls */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1 p-1 bg-[#EDF2F1] rounded-xl w-fit">
              {(
                [
                  { id: 'ALL', label: `Semua (${rows.length})` },
                  { id: 'KASI', label: `Kasi / Kasubbag (${counts.totalKasi})` },
                  { id: 'UNIT', label: `Unit / Instalasi (${counts.totalUnit})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRoleTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    roleTab === tab.id
                      ? 'bg-[#3D5552] text-white'
                      : 'text-[#516663] hover:text-[#1E2F2D]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 md:justify-end">
              <div className="relative flex-1 md:max-w-xs min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[#7B8E8B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari unit, seksi, atau username..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <button
                type="button"
                disabled={isRunning}
                onClick={() => handleToggleAllVisible(true)}
                className="px-3 py-1.5 text-xs font-semibold text-[#3D5552] bg-white border border-[#DCE6E4] rounded-xl hover:bg-[#EDF2F1] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                Pilih Semua
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => handleToggleAllVisible(false)}
                className="px-3 py-1.5 text-xs font-medium text-[#516663] bg-white border border-[#DCE6E4] rounded-xl hover:bg-[#EDF2F1] disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                Batal Pilih
              </button>
            </div>
          </div>

          {/* Guide Banner when all Kasi/Unit accounts already exist */}
          {!isRunning && counts.readyCount === 0 && counts.createdRows.length === 0 && (
            <div className="p-3.5 bg-[#FBF5E6] border border-[#CA9A24]/45 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#394E4B] space-y-0.5">
                <div className="font-bold text-[#1E2F2D]">
                  Seluruh akun bawaan sudah terdaftar — jendela ini khusus pembuatan akun baru.
                </div>
                <p>
                  Tombol <strong>Pilih Semua</strong> tidak mencentang akun yang sudah ada. Untuk mereset atau memulihkan kata sandi akun aktif secara massal, gunakan tab <strong>Kelola &amp; Reset Sandi Massal</strong>.
                </p>
              </div>
              {onSwitchToBulkPassword && (
                <button
                  type="button"
                  onClick={onSwitchToBulkPassword}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Buka Kelola &amp; Reset Sandi Massal</span>
                </button>
              )}
            </div>
          )}

          {/* Live Progress Bar during execution */}
          {isRunning && (
            <div className="p-3 bg-white border border-[#DCE6E4] rounded-xl space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#1E2F2D] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3D5552]" />
                  <span>
                    Mendaftarkan akun ke Firebase Auth &amp; Firestore… (sesi Super Admin tetap aktif)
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

          {/* Post-run Credential Export Banner */}
          {!isRunning && counts.createdRows.length > 0 && (
            <div className="p-3.5 bg-[#FBF5E6] border border-[#CA9A24]/40 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-[#1E2F2D] space-y-0.5">
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                  <span>
                    {counts.createdRows.length} akun baru berhasil dibuat di Firebase!
                    {counts.failedRows.length > 0
                      ? ` (${counts.failedRows.length} akun memerlukan perbaikan)`
                      : ''}
                  </span>
                </div>
                <p className="text-[#516663]">
                  Unduh berkas CSV (siap buka di Excel) atau salin teks sekarang untuk dibagikan kepada Kasi/Kasubbag dan Kepala Unit.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Unduh CSV (Excel)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyCredentials()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E2F2D] bg-white border border-[#CA9A24]/50 rounded-xl hover:bg-[#FEFCE8] transition-colors cursor-pointer whitespace-nowrap"
                >
                  {copiedSummary ? (
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#CA9A24]" />
                  )}
                  <span>{copiedSummary ? 'Tersalin!' : 'Salin Daftar'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Email/Password Provider Warning */}
          {needsEmailPassGuide && (
            <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B] space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>Metode Login Email/Password Belum Aktif di Firebase Console</span>
              </div>
              <p>
                Buka Firebase Console proyek <code className="font-mono">{FIREBASE_PROJECT_ID}</code> →{' '}
                <strong>Authentication → Sign-in method → Email/Password → Enable</strong>, lalu jalankan ulang.
              </p>
            </div>
          )}

          {/* Validation Notice */}
          {!isRunning && validationError && (
            <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}
        </div>

        {/* Editable Preview Table */}
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-[#F7FAF9] border-b border-[#E6EEEC] text-[11px] font-semibold text-[#516663]">
              <tr>
                <th className="py-2.5 pl-6 pr-2 w-10">Pilih</th>
                <th className="py-2.5 px-3 w-48">Username Login</th>
                <th className="py-2.5 px-3 min-w-[230px]">
                  Nama Lengkap Pejabat (dapat diedit)
                </th>
                <th className="py-2.5 px-3 min-w-[260px]">
                  Peran &amp; Pemetaan Hierarki RSUD
                </th>
                <th className="py-2.5 pl-3 pr-6 w-44 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF3F2] text-xs">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[#7B8E8B]">
                    Tidak ada calon akun yang cocok dengan pencarian Anda.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const cleanUname = sanitizeUsername(row.username);
                  const isDup =
                    row.selected &&
                    !row.alreadyExists &&
                    row.status !== 'success' &&
                    (duplicateUsernames.has(cleanUname) ||
                      existingUsernameSet.has(cleanUname));
                  const disabledRow =
                    isRunning || row.alreadyExists || row.status === 'success';

                  return (
                    <tr
                      key={row.key}
                      className={`transition-colors ${
                        row.status === 'success'
                          ? 'bg-[#F0FDF4]/60'
                          : row.status === 'error'
                          ? 'bg-[#FEF2F2]/60'
                          : row.alreadyExists
                          ? 'bg-[#F7FAF9]/70 text-[#7B8E8B]'
                          : row.selected
                          ? 'bg-white hover:bg-[#F7FAF9]'
                          : 'bg-white/70 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <td className="py-2.5 pl-6 pr-2 align-middle">
                        <input
                          type="checkbox"
                          checked={row.selected}
                          disabled={disabledRow}
                          onChange={(e) =>
                            updateRow(row.key, { selected: e.target.checked })
                          }
                          className="w-4 h-4 accent-[#3D5552] rounded cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>

                      <td className="py-2.5 px-3 align-middle">
                        <div className="flex items-center gap-1">
                          <span className="text-[#7B8E8B] font-mono">@</span>
                          <input
                            type="text"
                            disabled={disabledRow}
                            value={row.username}
                            onChange={(e) =>
                              updateRow(row.key, {
                                username: e.target.value
                                  .toLowerCase()
                                  .replace(/[^a-z0-9._-]/g, ''),
                              })
                            }
                            className={`w-full px-2 py-1 text-xs font-mono rounded-lg border focus:outline-none ${
                              isDup
                                ? 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]'
                                : 'border-[#DCE6E4] bg-[#F7FAF9] focus:bg-white focus:border-[#3D5552] text-[#1E2F2D]'
                            } disabled:bg-transparent disabled:border-transparent disabled:px-0`}
                          />
                        </div>
                      </td>

                      <td className="py-2.5 px-3 align-middle">
                        <input
                          type="text"
                          disabled={disabledRow}
                          value={row.namaLengkap}
                          onChange={(e) =>
                            updateRow(row.key, { namaLengkap: e.target.value })
                          }
                          placeholder={row.jabatan}
                          className="w-full px-2.5 py-1 text-xs text-[#1E2F2D] bg-[#F7FAF9] border border-[#DCE6E4] rounded-lg focus:outline-none focus:bg-white focus:border-[#3D5552] disabled:bg-transparent disabled:border-transparent disabled:px-0 disabled:text-[#516663]"
                        />
                      </td>

                      <td className="py-2.5 px-3 align-middle">
                        <div className="font-semibold text-[#1E2F2D]">
                          {row.role === 'KASI'
                            ? 'Kasi / Kasubbag'
                            : `Kepala Unit · ${row.unitScope}`}
                        </div>
                        <div className="text-[11px] text-[#516663] mt-0.5">
                          <span>{row.bidangScope}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{row.seksiScope}</span>
                        </div>
                      </td>

                      <td className="py-2.5 pl-3 pr-6 align-middle text-right whitespace-nowrap">
                        {row.alreadyExists ? (
                          <span className="text-[11px] font-medium text-[#7B8E8B]">
                            Sudah terdaftar (@{row.existingUsername})
                          </span>
                        ) : row.status === 'processing' ? (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3D5552]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Membuat akun…</span>
                          </span>
                        ) : row.status === 'success' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16A34A]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Berhasil dibuat</span>
                          </span>
                        ) : row.status === 'error' ? (
                          <span
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] max-w-[180px] truncate"
                            title={row.errorMessage}
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">
                              {row.errorMessage || 'Gagal membuat akun'}
                            </span>
                          </span>
                        ) : row.selected ? (
                          <span className="text-[11px] font-semibold text-[#3D5552]">
                            Siap dibuat
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#7B8E8B]">Dilewati</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Action Bar */}
        <div className="px-6 py-4 bg-[#F7FAF9] border-t border-[#E6EEEC] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#516663]">
            {counts.readyCount === 0 && counts.createdRows.length === 0 ? (
              <span>
                Seluruh akun 8 Kasi/Kasubbag dan {masterUnits.length} Master Unit sudah terdaftar di Firebase.
              </span>
            ) : (
              <span>
                Tips: Nama pejabat bisa dibiarkan sesuai jabatan dulu, lalu diubah kapan saja lewat tombol{' '}
                <strong className="text-[#1E2F2D]">Edit Akun</strong>.
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={isRunning}
              onClick={onClose}
              className="px-4 py-2.5 text-xs font-semibold text-[#516663] bg-white border border-[#DCE6E4] rounded-xl hover:text-[#1E2F2D] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              {counts.createdRows.length > 0 ? 'Selesai & Tutup' : 'Batal'}
            </button>

            <button
              type="button"
              disabled={
                isRunning ||
                Boolean(validationError) ||
                counts.selectedReady.length === 0
              }
              onClick={() => void handleRunBulkProvision()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
            >
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#F4C74E]" />
              ) : (
                <UserPlus className="w-4 h-4 text-[#F4C74E]" />
              )}
              <span>
                {isRunning
                  ? `Memproses ${progress.current}/${progress.total}…`
                  : `Buat ${counts.selectedReady.length} Akun ke Firebase`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
