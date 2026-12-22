import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSignature,
  FileSpreadsheet,
  Plus,
  Printer,
  QrCode,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  BIDANG_LIST,
  DEFAULT_MASTER_UNITS,
  LETTER_URGENCY_LIST,
  LetterLog,
  LetterStatus,
  LetterUrgency,
  MasterUnit,
  UserAccount,
} from '../types';
import { FIREBASE_PROJECT_ID } from '../firebase';
import { SignaturePad } from './SignaturePad';
import { buildLetterQrUrl, QrCodeImage } from './QrCodeImage';
import { formatIsoDateId, getUrgencyStyle } from './LetterQrKioskView';
import { exportLetterLogsToExcel } from '../utils/excelExport';

interface LetterExpeditionModuleProps {
  letterLogs: LetterLog[];
  currentUser: UserAccount;
  masterUnits: MasterUnit[];
  onCreateLetter: (input: {
    tglMasukSurat: string;
    namaPengaju: string;
    unitPengaju: string;
    urgensi: LetterUrgency;
    perihal?: string;
    ttdPengajuDataUrl: string;
  }) => Promise<LetterLog | null>;
  onCompleteHandover: (
    existingLog: LetterLog,
    input: {
      tglDiberikanSurat: string;
      namaPenerima: string;
      unitPenerima: string;
      catatanPenyerahan?: string;
      ttdPenerimaDataUrl: string;
    }
  ) => Promise<LetterLog | null>;
  onDeleteLetter: (letterId: string) => Promise<void>;
  onExportSuccess?: (msg: string) => void;
}

const ITEMS_PER_PAGE = 5;
const OTHER_UNIT_VALUE = '__CUSTOM_UNIT__';

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const LetterExpeditionModule: React.FC<LetterExpeditionModuleProps> = ({
  letterLogs,
  currentUser,
  masterUnits,
  onCreateLetter,
  onCompleteHandover,
  onDeleteLetter,
  onExportSuccess,
}) => {
  const canManageDesk =
    currentUser.role === 'SUPER_ADMIN' || currentUser.role === 'SEKRETARIS';
  const canDelete = canManageDesk;

  // Filters & Pagination
  const [statusFilter, setStatusFilter] = useState<'ALL' | LetterStatus>('ALL');
  const [urgencyFilter, setUrgencyFilter] = useState<'ALL' | LetterUrgency>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);

  // Modals
  const [posterModalOpen, setPosterModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [handoverTarget, setHandoverTarget] = useState<LetterLog | null>(null);
  const [handoverTab, setHandoverTab] = useState<'qr' | 'direct'>('qr');
  const [receiptModalLog, setReceiptModalLog] = useState<LetterLog | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LetterLog | null>(null);
  const [deletingNow, setDeletingNow] = useState(false);

  // QR Download / Copy states
  const [qrMasukPng, setQrMasukPng] = useState('');
  const [qrTerimaPng, setQrTerimaPng] = useState('');
  const [copiedUrlKey, setCopiedUrlKey] = useState<string | null>(null);

  // Create Letter Form State
  const defaultUnitName =
    (currentUser.role === 'UNIT' || currentUser.role === 'STAF_UNIT') &&
    currentUser.unitScope !== 'ALL'
      ? currentUser.unitScope
      : masterUnits[0]?.namaUnit || DEFAULT_MASTER_UNITS[0].namaUnit;

  const [tglMasukSurat, setTglMasukSurat] = useState(todayIsoDate());
  const [namaPengaju, setNamaPengaju] = useState('');
  const [unitPengajuSelect, setUnitPengajuSelect] = useState(defaultUnitName);
  const [unitPengajuCustom, setUnitPengajuCustom] = useState('');
  const [urgensi, setUrgensi] = useState<LetterUrgency>('Biasa');
  const [perihal, setPerihal] = useState('');
  const [ttdPengaju, setTtdPengaju] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Direct Handover Form State
  const [tglDiberikanSurat, setTglDiberikanSurat] = useState(todayIsoDate());
  const [namaPenerima, setNamaPenerima] = useState('');
  const [unitPenerimaSelect, setUnitPenerimaSelect] = useState(defaultUnitName);
  const [unitPenerimaCustom, setUnitPenerimaCustom] = useState('');
  const [catatanPenyerahan, setCatatanPenyerahan] = useState('');
  const [ttdPenerima, setTtdPenerima] = useState('');
  const [handoverBusy, setHandoverBusy] = useState(false);
  const [handoverError, setHandoverError] = useState<string | null>(null);

  const groupedUnits = useMemo(() => {
    const source = masterUnits.length > 0 ? masterUnits : DEFAULT_MASTER_UNITS;
    return BIDANG_LIST.map((bidang) => ({
      bidang,
      units: source.filter((u) => u.bidang === bidang),
    })).filter((g) => g.units.length > 0);
  }, [masterUnits]);

  // KPI metrics
  const kpi = useMemo(() => {
    const total = letterLogs.length;
    const pending = letterLogs.filter(
      (l) => l.status === 'DIAJUKAN_KE_SEKRETARIS'
    ).length;
    const urgentActive = letterLogs.filter(
      (l) =>
        l.status === 'DIAJUKAN_KE_SEKRETARIS' &&
        (l.urgensi === 'Sangat Segera' || l.urgensi === 'Segera')
    ).length;
    const completed = letterLogs.filter(
      (l) => l.status === 'DISERAHKAN_KE_UNIT'
    ).length;
    return { total, pending, urgentActive, completed };
  }, [letterLogs]);

  // Filtered list
  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return letterLogs.filter((l) => {
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
      if (urgencyFilter !== 'ALL' && l.urgensi !== urgencyFilter) return false;
      if (!q) return true;
      return (
        l.kodeAntrian.toLowerCase().includes(q) ||
        l.namaPengaju.toLowerCase().includes(q) ||
        l.unitPengaju.toLowerCase().includes(q) ||
        (l.namaPenerima || '').toLowerCase().includes(q) ||
        (l.unitPenerima || '').toLowerCase().includes(q) ||
        (l.perihal || '').toLowerCase().includes(q)
      );
    });
  }, [letterLogs, statusFilter, urgencyFilter, searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, urgencyFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedLogs = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredLogs.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredLogs, safePage]);

  // Sync live updates into open handover/receipt modals
  useEffect(() => {
    if (handoverTarget) {
      const fresh = letterLogs.find((l) => l.id === handoverTarget.id);
      if (fresh && fresh.status === 'DISERAHKAN_KE_UNIT') {
        setHandoverTarget(null);
        setReceiptModalLog(fresh);
      }
    }
  }, [letterLogs, handoverTarget]);

  const openCreateModal = () => {
    setTglMasukSurat(todayIsoDate());
    setNamaPengaju(
      currentUser.role === 'UNIT' || currentUser.role === 'STAF_UNIT'
        ? currentUser.namaLengkap
        : ''
    );
    setUnitPengajuSelect(defaultUnitName);
    setUnitPengajuCustom('');
    setUrgensi('Biasa');
    setPerihal('');
    setTtdPengaju('');
    setCreateError(null);
    setCreateModalOpen(true);
  };

  const openHandoverModal = (log: LetterLog) => {
    setHandoverTarget(log);
    setHandoverTab('qr');
    setTglDiberikanSurat(todayIsoDate());
    setNamaPenerima('');
    const source = masterUnits.length > 0 ? masterUnits : DEFAULT_MASTER_UNITS;
    const match = source.find((u) => u.namaUnit === log.unitPengaju);
    setUnitPenerimaSelect(match ? match.namaUnit : defaultUnitName);
    setUnitPenerimaCustom('');
    setCatatanPenyerahan('');
    setTtdPenerima('');
    setHandoverError(null);
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedUrlKey(key);
      setTimeout(() => setCopiedUrlKey(null), 2000);
    } catch {
      // ignore
    }
  };

  const handleDownloadDataUrl = (url: string, filename: string) => {
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const resolvedUnit =
      unitPengajuSelect === OTHER_UNIT_VALUE
        ? unitPengajuCustom.trim()
        : unitPengajuSelect.trim();

    if (!tglMasukSurat) {
      setCreateError('Tanggal masuk surat wajib diisi.');
      return;
    }
    if (namaPengaju.trim().length < 2) {
      setCreateError('Nama yang mengajukan wajib diisi (minimal 2 karakter).');
      return;
    }
    if (resolvedUnit.length < 2) {
      setCreateError('Unit pengaju wajib dipilih atau diisi.');
      return;
    }
    if (!ttdPengaju) {
      setCreateError('Tanda tangan digital pengaju wajib dibubuhkan.');
      return;
    }

    setCreateBusy(true);
    try {
      const created = await onCreateLetter({
        tglMasukSurat,
        namaPengaju: namaPengaju.trim(),
        unitPengaju: resolvedUnit,
        urgensi,
        perihal: perihal.trim(),
        ttdPengajuDataUrl: ttdPengaju,
      });
      if (created) {
        setCreateModalOpen(false);
        setReceiptModalLog(created);
      }
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Gagal menyimpan pengajuan surat.'
      );
    } finally {
      setCreateBusy(false);
    }
  };

  const handleSubmitDirectHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverTarget) return;
    setHandoverError(null);
    const resolvedUnit =
      unitPenerimaSelect === OTHER_UNIT_VALUE
        ? unitPenerimaCustom.trim()
        : unitPenerimaSelect.trim();

    if (!tglDiberikanSurat) {
      setHandoverError('Tanggal diberikan surat wajib diisi.');
      return;
    }
    if (namaPenerima.trim().length < 2) {
      setHandoverError('Nama penerima surat wajib diisi (minimal 2 karakter).');
      return;
    }
    if (resolvedUnit.length < 2) {
      setHandoverError('Unit penerima wajib dipilih atau diisi.');
      return;
    }
    if (!ttdPenerima) {
      setHandoverError('Tanda tangan digital penerima wajib dibubuhkan.');
      return;
    }

    setHandoverBusy(true);
    try {
      const updated = await onCompleteHandover(handoverTarget, {
        tglDiberikanSurat,
        namaPenerima: namaPenerima.trim(),
        unitPenerima: resolvedUnit,
        catatanPenyerahan: catatanPenyerahan.trim(),
        ttdPenerimaDataUrl: ttdPenerima,
      });
      if (updated) {
        setHandoverTarget(null);
        setReceiptModalLog(updated);
      }
    } catch (err) {
      setHandoverError(
        err instanceof Error ? err.message : 'Gagal menyimpan bukti serah-terima.'
      );
    } finally {
      setHandoverBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeletingNow(true);
    try {
      await onDeleteLetter(deleteTarget.id);
      setDeleteTarget(null);
    } finally {
      setDeletingNow(false);
    }
  };

  const qrMasukUrl = buildLetterQrUrl('surat-masuk');
  const qrTerimaUrl = buildLetterQrUrl('surat-terima');

  return (
    <div className="space-y-5">
      {/* Page Title & Action Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 no-print">
        <div>
          <h1 className="font-display font-bold text-xl sm:text-2xl text-[#1E2F2D] tracking-tight">
            Ekspedisi Arsip Surat
          </h1>
          <p className="text-xs sm:text-sm text-[#516663] mt-1">
            Pencatatan surat masuk ke Sekretaris &amp; penyerahan ke unit terkait berbasis QR Code, Kode Antrian otomatis, Urgensi Surat, dan TTD digital.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={filteredLogs.length === 0}
            onClick={() => {
              const count = exportLetterLogsToExcel(filteredLogs);
              onExportSuccess?.(
                `Rekap Ekspedisi Surat (${count} surat) berhasil diunduh ke Excel (.xlsx).`
              );
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
            <span>
              Unduh Excel (
              <span className="font-mono tabular-nums">
                {filteredLogs.length}
              </span>
              )
            </span>
          </button>
          {canManageDesk && (
            <button
              type="button"
              onClick={() => setPosterModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <QrCode className="w-4 h-4 text-[#CA9A24]" />
              <span>Poster QR Meja Sekretaris</span>
            </button>
          )}
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 text-[#F4C74E]" />
            <span>Catat Surat Masuk</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards (SIM-SETDIR Signature Palette) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        <div className="bg-[#CA9A24] text-white rounded-[22px] p-5 flex flex-col justify-between min-h-[112px]">
          <div className="text-xs font-medium text-white/90">Total Surat Tercatat</div>
          <div className="font-display font-bold text-3xl font-mono tabular-nums mt-2">
            {kpi.total}
          </div>
        </div>

        <div className="bg-[#344946] text-white rounded-[22px] p-5 flex flex-col justify-between min-h-[112px]">
          <div className="text-xs font-medium text-[#C8DAD7]">Menunggu Serah-Terima</div>
          <div className="font-display font-bold text-3xl font-mono tabular-nums text-[#F4C74E] mt-2">
            {kpi.pending}
          </div>
        </div>

        <div className="bg-white border border-[#DCE6E4] rounded-[22px] p-5 flex flex-col justify-between min-h-[112px]">
          <div className="text-xs font-medium text-[#516663]">
            Segera / Sangat Segera (Aktif)
          </div>
          <div className="font-display font-bold text-3xl font-mono tabular-nums text-[#B42318] mt-2">
            {kpi.urgentActive}
          </div>
        </div>

        <div className="bg-white border border-[#DCE6E4] rounded-[22px] p-5 flex flex-col justify-between min-h-[112px]">
          <div className="text-xs font-medium text-[#516663]">Sudah Diterima Unit</div>
          <div className="font-display font-bold text-3xl font-mono tabular-nums text-[#217A5A] mt-2">
            {kpi.completed}
          </div>
        </div>
      </div>

      {/* Main Ledger Surface */}
      <section className="bg-white border border-[#DCE6E4] rounded-[22px] p-5 space-y-4 no-print">
        {/* Filter Tabs + Urgency Select + Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EFF4F3] rounded-xl w-fit">
            {(
              [
                { id: 'ALL', label: `Semua (${kpi.total})` },
                { id: 'DIAJUKAN_KE_SEKRETARIS', label: `Menunggu Serah-Terima (${kpi.pending})` },
                { id: 'DISERAHKAN_KE_UNIT', label: `Diserahkan ke Unit (${kpi.completed})` },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#3D5552] text-white'
                      : 'text-[#516663] hover:text-[#1E2F2D]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter urgensi surat"
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value as 'ALL' | LetterUrgency)}
              className="px-3.5 py-2 text-xs font-semibold text-[#1E2F2D] bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl focus:outline-none focus:border-[#3D5552]"
            >
              <option value="ALL">Semua Urgensi</option>
              <option value="Sangat Segera">Sangat Segera</option>
              <option value="Segera">Segera</option>
              <option value="Biasa">Biasa</option>
            </select>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#7A908D] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kode antrian (SRT-...), nama pengaju, nama penerima, unit, atau perihal surat..."
            className="w-full pl-10 pr-4 py-2.5 text-xs sm:text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] placeholder:text-[#7A908D] focus:outline-none focus:border-[#3D5552]"
          />
        </div>

        {/* Empty State */}
        {filteredLogs.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-3 border-t border-[#EDF2F1]">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#F3F7F6] text-[#3D5552] flex items-center justify-center">
              <QrCode className="w-6 h-6 text-[#CA9A24]" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[#1E2F2D]">
                {letterLogs.length === 0
                  ? 'Belum Ada Catatan Ekspedisi Surat'
                  : 'Tidak Ada Surat yang Sesuai Filter'}
              </h3>
              <p className="text-xs text-[#667B78] max-w-md mx-auto leading-relaxed">
                {letterLogs.length === 0
                  ? 'Mulai catat pengajuan surat masuk langsung di sini atau cetak Poster QR Meja Sekretaris agar pegawai dapat memindai dari HP.'
                  : 'Ubah kata kunci pencarian, filter status, atau filter urgensi surat untuk melihat catatan lainnya.'}
              </p>
            </div>
            {letterLogs.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer"
                >
                  <Plus className="w-4 h-4 text-[#F4C74E]" />
                  <span>Catat Surat Pertama</span>
                </button>
                {canManageDesk && (
                  <button
                    type="button"
                    onClick={() => setPosterModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] rounded-xl cursor-pointer"
                  >
                    <QrCode className="w-4 h-4 text-[#CA9A24]" />
                    <span>Buka Poster QR Meja</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Clean Structured Ledger Rows */
          <div className="divide-y divide-[#EDF2F1] border-t border-[#EDF2F1]">
            {paginatedLogs.map((log) => {
              const isDone = log.status === 'DISERAHKAN_KE_UNIT';
              const urgStyle = getUrgencyStyle(log.urgensi);
              return (
                <article
                  key={log.id}
                  className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#FAFDFC] transition-colors px-2 -mx-2 rounded-xl"
                >
                  <div className="space-y-2 min-w-0 flex-1">
                    {/* Clean unboxed top metadata line */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-mono tabular-nums font-bold text-[#1E2F2D]">
                        {log.kodeAntrian}
                      </span>
                      <span aria-hidden="true" className="text-[#9FB2AF]">
                        ·
                      </span>
                      <span className={`font-bold ${urgStyle.textClass}`}>
                        {log.urgensi}
                      </span>
                      <span aria-hidden="true" className="text-[#9FB2AF]">
                        ·
                      </span>
                      <span
                        className={`font-semibold ${
                          isDone ? 'text-[#217A5A]' : 'text-[#A6780E]'
                        }`}
                      >
                        {isDone ? 'Diserahkan ke Unit' : 'Menunggu Serah-Terima'}
                      </span>
                    </div>

                    {log.perihal && (
                      <div className="text-sm font-semibold text-[#1E2F2D] leading-snug">
                        {log.perihal}
                      </div>
                    )}

                    {/* Stage 1 & Stage 2 clean grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-xs pt-0.5">
                      <div className="space-y-0.5">
                        <div className="text-[11px] font-semibold text-[#667B78]">
                          Tahap 1 · Pengajuan ke Sekretaris
                        </div>
                        <div className="text-[#1E2F2D] font-medium">
                          <span className="font-mono tabular-nums text-[#3D5552]">
                            {formatIsoDateId(log.tglMasukSurat)}
                          </span>{' '}
                          · {log.namaPengaju} ·{' '}
                          <span className="text-[#516663]">{log.unitPengaju}</span>
                        </div>
                        <div className="text-[11px] text-[#217A5A] font-medium">
                          TTD Pengaju tervalidasi ({log.submittedAtLabel})
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        <div className="text-[11px] font-semibold text-[#667B78]">
                          Tahap 2 · Pemberian ke Unit Terkait
                        </div>
                        {isDone ? (
                          <>
                            <div className="text-[#1E2F2D] font-medium">
                              <span className="font-mono tabular-nums text-[#3D5552]">
                                {formatIsoDateId(log.tglDiberikanSurat)}
                              </span>{' '}
                              · {log.namaPenerima} ·{' '}
                              <span className="text-[#516663]">{log.unitPenerima}</span>
                            </div>
                            <div className="text-[11px] text-[#217A5A] font-medium">
                              TTD Penerima tervalidasi ({log.handedOverAtLabel})
                            </div>
                          </>
                        ) : (
                          <div className="text-[#7A908D] italic">
                            Belum diserahkan ke unit penerima.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isDone && (
                      <button
                        type="button"
                        onClick={() => openHandoverModal(log)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <FileSignature className="w-3.5 h-3.5 text-[#F4C74E]" />
                        <span>Serahkan / QR</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setReceiptModalLog(log)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] border border-[#DCE6E4] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Resi &amp; TTD</span>
                    </button>

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(log)}
                        title="Hapus catatan ekspedisi surat"
                        className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#B42318] bg-[#FEF3F2] hover:bg-[#FEE4E2] border border-[#FECDCA] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden xl:inline">Hapus</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Numbered Pagination Footer (5 items per page) */}
        {filteredLogs.length > 0 && (
          <div className="pt-3 border-t border-[#EDF2F1] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#516663]">
            <div className="font-mono tabular-nums">
              Menampilkan {(safePage - 1) * ITEMS_PER_PAGE + 1}–
              {Math.min(safePage * ITEMS_PER_PAGE, filteredLogs.length)} dari{' '}
              {filteredLogs.length} surat
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE6E4] bg-white hover:bg-[#F3F7F6] disabled:opacity-40 font-semibold text-[#3D5552] cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>

              {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((page) => (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  className={`w-8 h-8 rounded-lg font-mono tabular-nums font-bold text-xs cursor-pointer transition-colors ${
                    page === safePage
                      ? 'bg-[#3D5552] text-white'
                      : 'bg-white border border-[#DCE6E4] text-[#516663] hover:bg-[#F3F7F6]'
                  }`}
                >
                  {page}
                </button>
              ))}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE6E4] bg-white hover:bg-[#F3F7F6] disabled:opacity-40 font-semibold text-[#3D5552] cursor-pointer"
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* MODAL 1: POSTER QR MEJA SEKRETARIS (PRINTABLE A4/A5) */}
      {/* ==================================================================== */}
      {posterModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#DCE6E4] rounded-2xl max-w-3xl w-full p-5 sm:p-6 space-y-5 my-auto shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EDF2F1] pb-4">
              <div>
                <h2 className="font-display font-bold text-lg text-[#1E2F2D]">
                  Poster QR Meja Sekretaris Direktur RSUD
                </h2>
                <p className="text-xs text-[#516663] mt-0.5">
                  Cetak dan letakkan di meja Sekretariat agar pegawai cukup memindai QR dari HP tanpa login.
                </p>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Cetak Poster</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPosterModalOpen(false)}
                  aria-label="Tutup modal poster QR"
                  className="p-2 text-[#516663] hover:text-[#1E2F2D] bg-[#F3F7F6] rounded-xl cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Poster QR 1: Pengajuan ke Sekretaris */}
              <div className="border border-[#DCE6E4] rounded-2xl p-5 bg-[#FAFDFC] flex flex-col items-center text-center space-y-3">
                <div className="text-xs font-bold text-[#3D5552]">
                  TAHAP 1 · PENGAJUAN SURAT KE SEKRETARIS
                </div>
                <QrCodeImage
                  value={qrMasukUrl}
                  size={200}
                  alt="QR Pengajuan Surat ke Sekretaris"
                  onDataUrlReady={setQrMasukPng}
                />
                <p className="text-xs text-[#516663] leading-relaxed">
                  Scan untuk mengisi <strong>Tgl Masuk</strong>, <strong>Nama Pengaju</strong>,{' '}
                  <strong>Unit</strong>, <strong>Urgensi Surat</strong>, dan <strong>TTD Digital</strong>.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1 no-print">
                  <button
                    type="button"
                    onClick={() => void handleCopyText('masuk', qrMasukUrl)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] rounded-lg cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedUrlKey === 'masuk' ? 'Tersalin!' : 'Salin Tautan'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadDataUrl(qrMasukPng, 'QR-Pengajuan-Surat-Sekretaris.png')
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#CA9A24]" />
                    <span>Unduh PNG</span>
                  </button>
                  <a
                    href={qrMasukUrl}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-lg"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>Uji Form</span>
                  </a>
                </div>
              </div>

              {/* Poster QR 2: Terima Surat dari Sekretaris */}
              <div className="border border-[#DCE6E4] rounded-2xl p-5 bg-[#FAFDFC] flex flex-col items-center text-center space-y-3">
                <div className="text-xs font-bold text-[#3D5552]">
                  TAHAP 2 · TERIMA SURAT DARI SEKRETARIS
                </div>
                <QrCodeImage
                  value={qrTerimaUrl}
                  size={200}
                  alt="QR Serah-Terima Surat ke Unit Terkait"
                  onDataUrlReady={setQrTerimaPng}
                />
                <p className="text-xs text-[#516663] leading-relaxed">
                  Scan untuk memasukkan <strong>Kode Antrian</strong> surat, lalu isi{' '}
                  <strong>Tgl Diberikan</strong>, <strong>Nama Penerima</strong>,{' '}
                  <strong>Unit</strong>, dan <strong>TTD Penerima</strong>.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1 no-print">
                  <button
                    type="button"
                    onClick={() => void handleCopyText('terima', qrTerimaUrl)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] rounded-lg cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedUrlKey === 'terima' ? 'Tersalin!' : 'Salin Tautan'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleDownloadDataUrl(qrTerimaPng, 'QR-Terima-Surat-Unit.png')
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] rounded-lg cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#CA9A24]" />
                    <span>Unduh PNG</span>
                  </button>
                  <a
                    href={qrTerimaUrl}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-lg"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>Uji Form</span>
                  </a>
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#FBF5E6] border border-[#EED38A] text-xs text-[#6B4E08] leading-relaxed no-print">
              <strong>Pengaturan Scan Tanpa Login (1 Kali Saja):</strong> Pastikan penyedia{' '}
              <strong>Anonymous</strong> sudah aktif di Firebase Console proyek{' '}
              <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span>{' '}
              (<em>Authentication → Sign-in method → Anonymous → Enable</em>) agar pegawai dapat
              langsung mengisi form QR dari HP tanpa layar login.
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 2: CATAT SURAT MASUK (STAGE 1 DESKTOP ENTRY) */}
      {/* ==================================================================== */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white border border-[#DCE6E4] rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-4 my-auto shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EDF2F1] pb-3.5">
              <div>
                <h2 className="font-display font-bold text-lg text-[#1E2F2D]">
                  Catat Pengajuan Surat ke Sekretaris
                </h2>
                <p className="text-xs text-[#667B78] mt-0.5">
                  Kode antrian otomatis dan QR unik surat akan terbit setelah disimpan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                aria-label="Tutup modal catat surat"
                className="p-2 text-[#516663] hover:text-[#1E2F2D] bg-[#F3F7F6] rounded-xl cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {createError && (
              <div className="p-3 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-xs font-medium text-[#B42318]">
                {createError}
              </div>
            )}

            <form onSubmit={handleSubmitCreate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    1. Tgl Masuk Surat <span className="text-[#C83E3B]">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={tglMasukSurat}
                    onChange={(e) => setTglMasukSurat(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    2. Nama yang Mengajukan <span className="text-[#C83E3B]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={namaPengaju}
                    onChange={(e) => setNamaPengaju(e.target.value)}
                    placeholder="Nama lengkap pengaju surat"
                    className="w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                  3. Unit Pengaju <span className="text-[#C83E3B]">*</span>
                </label>
                <select
                  value={unitPengajuSelect}
                  onChange={(e) => setUnitPengajuSelect(e.target.value)}
                  className="w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                >
                  {groupedUnits.map((group) => (
                    <optgroup key={group.bidang} label={group.bidang}>
                      {group.units.map((u) => (
                        <option key={u.id} value={u.namaUnit}>
                          {u.namaUnit}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <option value={OTHER_UNIT_VALUE}>
                    Unit / Instalasi / Pihak Eksternal Lainnya...
                  </option>
                </select>
                {unitPengajuSelect === OTHER_UNIT_VALUE && (
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={unitPengajuCustom}
                    onChange={(e) => setUnitPengajuCustom(e.target.value)}
                    placeholder="Ketik nama unit pengaju"
                    className="mt-2 w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                  4. Urgensi Surat <span className="text-[#C83E3B]">*</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {LETTER_URGENCY_LIST.map((lvl) => {
                    const active = urgensi === lvl;
                    const style = getUrgencyStyle(lvl);
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setUrgensi(lvl)}
                        className={`py-2 px-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? `${style.surfaceClass} ring-2 ring-[#3D5552]/25`
                            : 'bg-[#F7FAF9] border-[#D5E1DF] text-[#516663] hover:text-[#1E2F2D]'
                        }`}
                      >
                        {lvl}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                  Perihal / Nomor Surat Fisik{' '}
                  <span className="font-normal text-[#667B78]">(Opsional)</span>
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={perihal}
                  onChange={(e) => setPerihal(e.target.value)}
                  placeholder="Contoh: Nota Dinas Permintaan ATK / Usulan Cuti"
                  className="w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <SignaturePad
                label="Tanda Tangan Digital Pengaju"
                value={ttdPengaju}
                onChange={setTtdPengaju}
                disabled={createBusy}
              />

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EDF2F1]">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#516663] bg-[#F3F7F6] hover:bg-[#E7EFEE] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={createBusy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>{createBusy ? 'Menyimpan...' : 'Simpan & Terbitkan Kode'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 3: SERAHKAN SURAT KE UNIT TERKAIT (QR SCAN OR DIRECT SIGN) */}
      {/* ==================================================================== */}
      {handoverTarget && (
        <div className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="bg-white border border-[#DCE6E4] rounded-2xl max-w-xl w-full p-5 sm:p-6 space-y-4 my-auto shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EDF2F1] pb-3.5">
              <div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono tabular-nums font-bold text-[#1E2F2D]">
                    {handoverTarget.kodeAntrian}
                  </span>
                  <span className="text-[#9FB2AF]">·</span>
                  <span className={`font-bold ${getUrgencyStyle(handoverTarget.urgensi).textClass}`}>
                    Urgensi {handoverTarget.urgensi}
                  </span>
                </div>
                <h2 className="font-display font-bold text-lg text-[#1E2F2D] mt-0.5">
                  Penyerahan Surat ke Unit Terkait
                </h2>
                <p className="text-xs text-[#667B78] mt-0.5">
                  Pengaju: {handoverTarget.namaPengaju} ({handoverTarget.unitPengaju})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHandoverTarget(null)}
                aria-label="Tutup modal serah-terima"
                className="p-2 text-[#516663] hover:text-[#1E2F2D] bg-[#F3F7F6] rounded-xl cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 2-Tab Selector: Scan QR vs Sign Directly */}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#EFF4F3] rounded-xl">
              <button
                type="button"
                onClick={() => setHandoverTab('qr')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  handoverTab === 'qr'
                    ? 'bg-[#3D5552] text-white'
                    : 'text-[#516663] hover:text-[#1E2F2D]'
                }`}
              >
                Scan QR di HP Penerima
              </button>
              <button
                type="button"
                onClick={() => setHandoverTab('direct')}
                className={`py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  handoverTab === 'direct'
                    ? 'bg-[#3D5552] text-white'
                    : 'text-[#516663] hover:text-[#1E2F2D]'
                }`}
              >
                Tanda Tangan Langsung di Sini
              </button>
            </div>

            {handoverTab === 'qr' ? (
              <div className="py-3 flex flex-col items-center text-center space-y-3.5">
                <QrCodeImage
                  value={buildLetterQrUrl('surat-serah', handoverTarget.kodeAntrian)}
                  size={220}
                  alt={`QR Serah-Terima ${handoverTarget.kodeAntrian}`}
                />
                <div className="space-y-1 max-w-md">
                  <div className="font-mono tabular-nums font-bold text-base text-[#1E2F2D]">
                    {handoverTarget.kodeAntrian}
                  </div>
                  <p className="text-xs text-[#516663] leading-relaxed">
                    Minta pegawai penerima surat memindai QR ini dengan kamera HP untuk mengisi{' '}
                    <strong>Tgl Diberikan</strong>, <strong>Nama Penerima</strong>,{' '}
                    <strong>Unit</strong>, dan <strong>TTD Digital</strong>. Status dasbor akan
                    otomatis berubah seketika begitu penerima mengirim.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        'handover',
                        buildLetterQrUrl('surat-serah', handoverTarget.kodeAntrian)
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] rounded-xl cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>
                      {copiedUrlKey === 'handover' ? 'Tautan Tersalin!' : 'Salin Link Serah-Terima'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHandoverTab('direct')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer"
                  >
                    <FileSignature className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>Atau TTD di Perangkat Ini</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitDirectHandover} className="space-y-4">
                {handoverError && (
                  <div className="p-3 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-xs font-medium text-[#B42318]">
                    {handoverError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      1. Tgl Diberikan Surat <span className="text-[#C83E3B]">*</span>
                    </label>
                    <input
                      type="date"
                      required
                      value={tglDiberikanSurat}
                      onChange={(e) => setTglDiberikanSurat(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                      2. Nama Penerima <span className="text-[#C83E3B]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={namaPenerima}
                      onChange={(e) => setNamaPenerima(e.target.value)}
                      placeholder="Nama lengkap penerima di unit terkait"
                      className="w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    3. Unit Penerima <span className="text-[#C83E3B]">*</span>
                  </label>
                  <select
                    value={unitPenerimaSelect}
                    onChange={(e) => setUnitPenerimaSelect(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  >
                    {groupedUnits.map((group) => (
                      <optgroup key={group.bidang} label={group.bidang}>
                        {group.units.map((u) => (
                          <option key={u.id} value={u.namaUnit}>
                            {u.namaUnit}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    <option value={OTHER_UNIT_VALUE}>
                      Unit / Instalasi / Pihak Eksternal Lainnya...
                    </option>
                  </select>
                  {unitPenerimaSelect === OTHER_UNIT_VALUE && (
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={unitPenerimaCustom}
                      onChange={(e) => setUnitPenerimaCustom(e.target.value)}
                      placeholder="Ketik nama unit penerima"
                      className="mt-2 w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    Catatan Serah-Terima{' '}
                    <span className="font-normal text-[#667B78]">(Opsional)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={500}
                    value={catatanPenyerahan}
                    onChange={(e) => setCatatanPenyerahan(e.target.value)}
                    placeholder="Contoh: Lembar disposisi asli diterima lengkap"
                    className="w-full px-3.5 py-2 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>

                <SignaturePad
                  label="Tanda Tangan Digital Penerima"
                  value={ttdPenerima}
                  onChange={setTtdPenerima}
                  disabled={handoverBusy}
                />

                <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EDF2F1]">
                  <button
                    type="button"
                    onClick={() => setHandoverTarget(null)}
                    className="px-4 py-2 text-xs font-semibold text-[#516663] bg-[#F3F7F6] hover:bg-[#E7EFEE] rounded-xl cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={handoverBusy}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>
                      {handoverBusy ? 'Menyimpan...' : 'Konfirmasi Serah-Terima'}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 4: RESI & BUKTI VALIDASI DUAL TTD (PRINTABLE) */}
      {/* ==================================================================== */}
      {receiptModalLog && (
        <div className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#DCE6E4] rounded-2xl max-w-2xl w-full p-5 sm:p-6 space-y-5 my-auto shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EDF2F1] pb-4">
              <div>
                <div className="text-[11px] font-semibold text-[#667B78]">
                  SIM-SETDIR RSUD · Bukti Validasi Ekspedisi Surat
                </div>
                <h2 className="font-display font-bold text-lg text-[#1E2F2D] mt-0.5">
                  Lembar Resi &amp; Tanda Terima Surat
                </h2>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Cetak Resi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptModalLog(null)}
                  aria-label="Tutup modal resi"
                  className="p-2 text-[#516663] hover:text-[#1E2F2D] bg-[#F3F7F6] rounded-xl cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Header Block with Queue Code + Urgency + QR */}
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 items-center bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl p-4">
              <div className="space-y-2">
                <div>
                  <div className="text-[11px] text-[#667B78]">Kode Antrian</div>
                  <div className="font-mono tabular-nums text-2xl font-bold text-[#1E2F2D]">
                    {receiptModalLog.kodeAntrian}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span
                    className={`font-bold ${
                      getUrgencyStyle(receiptModalLog.urgensi).textClass
                    }`}
                  >
                    Urgensi: {receiptModalLog.urgensi}
                  </span>
                  <span className="text-[#9FB2AF]">·</span>
                  <span
                    className={`font-semibold ${
                      receiptModalLog.status === 'DISERAHKAN_KE_UNIT'
                        ? 'text-[#217A5A]'
                        : 'text-[#A6780E]'
                    }`}
                  >
                    {receiptModalLog.status === 'DISERAHKAN_KE_UNIT'
                      ? 'Status: Diserahkan ke Unit'
                      : 'Status: Menunggu Serah-Terima'}
                  </span>
                </div>
                {receiptModalLog.perihal && (
                  <div className="text-xs text-[#1E2F2D]">
                    <span className="text-[#667B78]">Perihal: </span>
                    {receiptModalLog.perihal}
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center gap-1">
                <QrCodeImage
                  value={buildLetterQrUrl('surat-serah', receiptModalLog.kodeAntrian)}
                  size={128}
                  alt={`QR Surat ${receiptModalLog.kodeAntrian}`}
                />
                <span className="text-[10px] text-[#667B78]">QR Unik Surat</span>
              </div>
            </div>

            {/* Dual Stage Details + Dual Signatures */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Stage 1 Card */}
              <div className="border border-[#DCE6E4] rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold text-[#3D5552] border-b border-[#EDF2F1] pb-2">
                  Tahap 1 · Pengajuan ke Sekretaris
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#667B78]">Tgl Masuk</span>
                    <span className="font-mono tabular-nums font-semibold text-[#1E2F2D]">
                      {formatIsoDateId(receiptModalLog.tglMasukSurat)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#667B78]">Pengaju</span>
                    <span className="font-semibold text-[#1E2F2D] text-right">
                      {receiptModalLog.namaPengaju}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#667B78]">Unit</span>
                    <span className="font-medium text-[#1E2F2D] text-right">
                      {receiptModalLog.unitPengaju}
                    </span>
                  </div>
                </div>
                <div className="pt-2 border-t border-[#EDF2F1] space-y-1">
                  <div className="text-[11px] font-semibold text-[#516663]">
                    TTD Digital Pengaju
                  </div>
                  <img
                    src={receiptModalLog.ttdPengajuDataUrl}
                    alt="TTD Digital Pengaju"
                    className="h-20 w-full object-contain bg-white rounded-lg border border-[#E6EFED]"
                  />
                  <div className="text-[10px] font-mono tabular-nums text-[#667B78]">
                    Waktu: {receiptModalLog.submittedAtLabel}
                  </div>
                </div>
              </div>

              {/* Stage 2 Card */}
              <div className="border border-[#DCE6E4] rounded-xl p-4 space-y-3">
                <div className="text-xs font-bold text-[#3D5552] border-b border-[#EDF2F1] pb-2">
                  Tahap 2 · Pemberian ke Unit Terkait
                </div>
                {receiptModalLog.status === 'DISERAHKAN_KE_UNIT' ? (
                  <>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#667B78]">Tgl Diberikan</span>
                        <span className="font-mono tabular-nums font-semibold text-[#1E2F2D]">
                          {formatIsoDateId(receiptModalLog.tglDiberikanSurat)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#667B78]">Penerima</span>
                        <span className="font-semibold text-[#1E2F2D] text-right">
                          {receiptModalLog.namaPenerima}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#667B78]">Unit</span>
                        <span className="font-medium text-[#1E2F2D] text-right">
                          {receiptModalLog.unitPenerima}
                        </span>
                      </div>
                      {receiptModalLog.catatanPenyerahan && (
                        <div className="text-[11px] text-[#516663] pt-1">
                          Catatan: {receiptModalLog.catatanPenyerahan}
                        </div>
                      )}
                    </div>
                    <div className="pt-2 border-t border-[#EDF2F1] space-y-1">
                      <div className="text-[11px] font-semibold text-[#516663]">
                        TTD Digital Penerima
                      </div>
                      {receiptModalLog.ttdPenerimaDataUrl && (
                        <img
                          src={receiptModalLog.ttdPenerimaDataUrl}
                          alt="TTD Digital Penerima"
                          className="h-20 w-full object-contain bg-white rounded-lg border border-[#E6EFED]"
                        />
                      )}
                      <div className="text-[10px] font-mono tabular-nums text-[#667B78]">
                        Waktu: {receiptModalLog.handedOverAtLabel}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="h-40 flex flex-col items-center justify-center text-center gap-2.5 text-xs text-[#667B78]">
                    <p>Surat masih berada di meja Sekretaris dan belum diserahkan ke unit.</p>
                    <button
                      type="button"
                      onClick={() => {
                        const target = receiptModalLog;
                        setReceiptModalLog(null);
                        openHandoverModal(target);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer no-print"
                    >
                      <FileSignature className="w-3.5 h-3.5 text-[#F4C74E]" />
                      <span>Proses Serah-Terima Sekarang</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 5: DELETE CONFIRMATION (SUPER ADMIN & SEKRETARIS ONLY) */}
      {/* ==================================================================== */}
      {deleteTarget && canDelete && (
        <div className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#DCE6E4] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="space-y-1.5">
              <h3 className="font-display font-bold text-base text-[#1E2F2D]">
                Hapus Catatan Ekspedisi Surat?
              </h3>
              <p className="text-xs text-[#516663] leading-relaxed">
                Catatan surat{' '}
                <span className="font-mono font-bold text-[#1E2F2D]">
                  {deleteTarget.kodeAntrian}
                </span>{' '}
                (pengaju <strong>{deleteTarget.namaPengaju}</strong> — {deleteTarget.unitPengaju})
                beserta bukti tanda tangan digitalnya akan dihapus permanen dari Firebase Firestore.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EDF2F1]">
              <button
                type="button"
                disabled={deletingNow}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-[#516663] bg-[#F3F7F6] hover:bg-[#E7EFEE] rounded-xl cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingNow}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#B42318] hover:bg-[#912018] disabled:opacity-60 rounded-xl cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingNow ? 'Menghapus...' : 'Ya, Hapus Permanen'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
