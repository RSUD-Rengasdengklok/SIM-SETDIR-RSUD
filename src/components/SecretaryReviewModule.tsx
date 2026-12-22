import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  FileText,
  Gavel,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  ArchiveDocument,
  BIDANG_LIST,
  BudgetTarget,
  PriorityLevel,
  resolveDirectorRouting,
  ROLES,
  STAGE_META,
  UnitRequest,
  UserRole,
} from '../types';
import { exportSecretaryRecapToExcel } from '../utils/excelExport';

export interface SecretaryTriagePayload {
  mode: 'ARSIP_SELESAI' | 'PERLU_KEPUTUSAN' | 'KEMBALIKAN_BIDANG';
  note: string;
  targetAnggaran: BudgetTarget;
  prioritas: PriorityLevel;
  judulArsip?: string;
}

interface SecretaryReviewModuleProps {
  requests: UnitRequest[];
  archives: ArchiveDocument[];
  activeRole: UserRole;
  currentUserName: string;
  onSelectRequest: (req: UnitRequest) => void;
  onSecretaryTriage: (requestId: string, payload: SecretaryTriagePayload) => void;
  onExportSuccess?: (msg: string) => void;
}

type ReviewTab = 'menunggu_tinjauan' | 'perlu_keputusan' | 'cukup_diketahui';

export const SecretaryReviewModule: React.FC<SecretaryReviewModuleProps> = ({
  requests,
  archives,
  activeRole,
  currentUserName,
  onSelectRequest,
  onSecretaryTriage,
  onExportSuccess,
}) => {
  const isDirector = activeRole === 'DIREKTUR';
  const canTriage = activeRole === 'SEKRETARIS' || activeRole === 'SUPER_ADMIN';

  const [activeTab, setActiveTab] = useState<ReviewTab>(
    isDirector ? 'perlu_keputusan' : 'menunggu_tinjauan'
  );
  const [search, setSearch] = useState('');
  const [bidangFilter, setBidangFilter] = useState<string>('ALL');

  // Quick triage modal state (for Secretary / Super Admin)
  const [triageTarget, setTriageTarget] = useState<UnitRequest | null>(null);
  const [triageMode, setTriageMode] = useState<'ARSIP_SELESAI' | 'PERLU_KEPUTUSAN'>(
    'ARSIP_SELESAI'
  );
  const [triageNote, setTriageNote] = useState('');
  const [triageBudget, setTriageBudget] = useState<BudgetTarget>('RBA 2027');
  const [triagePriority, setTriagePriority] = useState<PriorityLevel>('Tinggi');
  const [triageArchiveTitle, setTriageArchiveTitle] = useState('');

  const effectiveTab: ReviewTab =
    isDirector && activeTab === 'menunggu_tinjauan' ? 'perlu_keputusan' : activeTab;

  // Partition tickets cleanly
  const { pendingReview, needDirectorDecision, infoOnlyCompleted } = useMemo(() => {
    const pending: UnitRequest[] = [];
    const needDecision: UnitRequest[] = [];
    const infoOnly: UnitRequest[] = [];

    requests.forEach((req) => {
      const routing = resolveDirectorRouting(req);
      if (req.stage === 'VALIDASI_KABID') {
        pending.push(req);
      } else if (routing === 'PERLU_KEPUTUSAN' && req.stage !== 'SELESAI') {
        needDecision.push(req);
      } else if (routing === 'CUKUP_DIKETAHUI' || req.stage === 'SELESAI') {
        infoOnly.push(req);
      }
    });

    // Sort Director queue: unanswered (VERIFIKASI_SEKRETARIS) first, then Kritis
    const prioWeight: Record<PriorityLevel, number> = {
      Kritis: 0,
      Tinggi: 1,
      Sedang: 2,
    };
    needDecision.sort((a, b) => {
      const aWaiting = a.stage === 'VERIFIKASI_SEKRETARIS' ? 0 : 1;
      const bWaiting = b.stage === 'VERIFIKASI_SEKRETARIS' ? 0 : 1;
      if (aWaiting !== bWaiting) return aWaiting - bWaiting;
      return prioWeight[a.prioritas] - prioWeight[b.prioritas];
    });

    pending.sort((a, b) => prioWeight[a.prioritas] - prioWeight[b.prioritas]);

    return {
      pendingReview: pending,
      needDirectorDecision: needDecision,
      infoOnlyCompleted: infoOnly,
    };
  }, [requests]);

  const unansweredForDirector = useMemo(
    () =>
      needDirectorDecision.filter((r) => r.stage === 'VERIFIKASI_SEKRETARIS').length,
    [needDirectorDecision]
  );

  const activeList = useMemo(() => {
    const source =
      effectiveTab === 'menunggu_tinjauan'
        ? pendingReview
        : effectiveTab === 'perlu_keputusan'
        ? needDirectorDecision
        : infoOnlyCompleted;

    const q = search.trim().toLowerCase();
    return source.filter((r) => {
      if (bidangFilter !== 'ALL' && r.bidang !== bidangFilter) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.instalasi.toLowerCase().includes(q) ||
        r.pelapor.toLowerCase().includes(q) ||
        r.kendala.toLowerCase().includes(q) ||
        r.kebutuhan.toLowerCase().includes(q) ||
        r.masukanKabid.toLowerCase().includes(q) ||
        r.catatanSekretaris.toLowerCase().includes(q)
      );
    });
  }, [
    effectiveTab,
    pendingReview,
    needDirectorDecision,
    infoOnlyCompleted,
    search,
    bidangFilter,
  ]);

  const openQuickTriage = (
    req: UnitRequest,
    mode: 'ARSIP_SELESAI' | 'PERLU_KEPUTUSAN'
  ) => {
    setTriageTarget(req);
    setTriageMode(mode);
    setTriageBudget(req.targetAnggaran);
    setTriagePriority(req.prioritas);
    setTriageArchiveTitle(
      `Arsip Penyelesaian ${req.instalasi} (${req.id}) — ${req.kategori}`
    );
    if (req.catatanSekretaris) {
      setTriageNote(req.catatanSekretaris);
    } else if (mode === 'ARSIP_SELESAI') {
      setTriageNote(
        `Hasil validasi ${req.namaKabid || 'Kabid/Kabag'} telah ditinjau Sekretariat. Tindak lanjut dinyatakan selesai dan diarsipkan sebagai laporan cukup diketahui Direktur.`
      );
    } else {
      setTriageNote(
        `Telah diverifikasi Sekretariat berdasarkan masukan ${req.namaKabid || 'Kabid/Kabag'}. Mohon arahan dan keputusan resmi Direktur RSUD.`
      );
    }
  };

  const handleConfirmTriage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!triageTarget || !triageNote.trim()) return;
    onSecretaryTriage(triageTarget.id, {
      mode: triageMode,
      note: triageNote.trim(),
      targetAnggaran: triageBudget,
      prioritas: triagePriority,
      judulArsip:
        triageMode === 'ARSIP_SELESAI' ? triageArchiveTitle.trim() : undefined,
    });
    setTriageTarget(null);
  };

  const handleExportRecapExcel = () => {
    const tabLabel =
      effectiveTab === 'menunggu_tinjauan'
        ? 'Menunggu Tinjauan Sekretaris'
        : effectiveTab === 'perlu_keputusan'
        ? 'Perlu Keputusan Direktur'
        : 'Cukup Diketahui Direktur';
    const roleLabel = ROLES.find((r) => r.id === activeRole)?.label ?? activeRole;
    const count = exportSecretaryRecapToExcel(activeList, {
      tabLabel,
      pendingCount: pendingReview.length,
      needDecisionCount: needDirectorDecision.length,
      unansweredCount: unansweredForDirector,
      infoOnlyCount: infoOnlyCompleted.length,
      roleLabel,
      bidangFilter,
    });
    onExportSuccess?.(
      `Rekap ${tabLabel} (${count} baris, 2 sheet) berhasil diunduh ke Excel (.xlsx).`
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Executive Action Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-[#1E2F2D]">
            {isDirector
              ? 'Agenda Keputusan & Pantauan Direktur RSUD'
              : 'Rekap & Tinjauan Sekretaris atas Validasi Kabid / Kabag'}
          </h1>
          <p className="text-xs text-[#516663] mt-1 max-w-3xl leading-relaxed">
            {isDirector
              ? 'Pemisahan tegas antara usulan yang memerlukan keputusan/jawaban Anda dan usulan yang telah selesai ditindaklanjuti bidang serta otomatis diarsipkan (hanya lihat).'
              : 'Tinjau seluruh usulan yang sudah divalidasi Kepala Bidang / Bagian, lalu tentukan apakah langsung Selesai & Arsip Digital (Cukup Diketahui Direktur) atau diteruskan Membutuhkan Keputusan Direktur.'}
          </p>
        </div>

        <button
          type="button"
          disabled={activeList.length === 0}
          onClick={handleExportRecapExcel}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>
            Unduh Excel (
            <span className="font-mono tabular-nums">{activeList.length}</span>)
          </span>
        </button>
      </div>

      {/* Single-Elevation Summary Strip */}
      <div className="bg-white rounded-2xl border border-[#E6EEEC] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E6EEEC]">
        <div className="p-5">
          <div className="text-xs font-medium text-[#516663]">
            {isDirector
              ? 'Menunggu Tinjauan Sekretaris'
              : 'Antrean Validasi Kabid / Kabag'}
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-bold tabular-nums text-[#D97706]">
              {pendingReview.length}
            </span>
            <span className="text-xs text-[#7B8E8B]">
              usulan siap direkap &amp; dipilah
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#516663]">
            Perlu Keputusan / Jawaban Direktur
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-bold tabular-nums text-[#C83E3B]">
              {unansweredForDirector}
            </span>
            <span className="text-xs text-[#7B8E8B]">
              belum dijawab · {needDirectorDecision.length} total agenda eskalasi
            </span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-[#516663]">
            Cukup Diketahui (Selesai &amp; Arsip Digital)
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-mono font-bold tabular-nums text-[#16A34A]">
              {infoOnlyCompleted.length}
            </span>
            <span className="text-xs text-[#7B8E8B]">
              hanya lihat · tidak perlu disposisi
            </span>
          </div>
        </div>
      </div>

      {/* Segmented Tabs + Search & Bidang Filter */}
      <div className="bg-white rounded-2xl border border-[#E6EEEC] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6EEEC] flex flex-wrap items-center justify-between gap-3">
          {/* Interactive Segmented Control */}
          <div
            role="tablist"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#EDF2F1] rounded-xl"
          >
            {!isDirector && (
              <button
                type="button"
                role="tab"
                aria-selected={effectiveTab === 'menunggu_tinjauan'}
                onClick={() => setActiveTab('menunggu_tinjauan')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  effectiveTab === 'menunggu_tinjauan'
                    ? 'bg-[#3D5552] text-white shadow-xs'
                    : 'text-[#516663] hover:text-[#1E2F2D]'
                }`}
              >
                Menunggu Tinjauan ({pendingReview.length})
              </button>
            )}

            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'perlu_keputusan'}
              onClick={() => setActiveTab('perlu_keputusan')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                effectiveTab === 'perlu_keputusan'
                  ? 'bg-[#3D5552] text-white shadow-xs'
                  : 'text-[#516663] hover:text-[#1E2F2D]'
              }`}
            >
              Perlu Keputusan Direktur ({needDirectorDecision.length})
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'cukup_diketahui'}
              onClick={() => setActiveTab('cukup_diketahui')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                effectiveTab === 'cukup_diketahui'
                  ? 'bg-[#3D5552] text-white shadow-xs'
                  : 'text-[#516663] hover:text-[#1E2F2D]'
              }`}
            >
              Cukup Diketahui / Arsip Selesai ({infoOnlyCompleted.length})
            </button>
          </div>

          {/* Search & Bidang Filter */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7B8E8B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari unit, tiket, masukan Kabid..."
                className="pl-8 pr-3 py-2 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] w-56"
              />
            </div>

            <select
              value={bidangFilter}
              onChange={(e) => setBidangFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
            >
              <option value="ALL">Semua Bidang / Bagian</option>
              {BIDANG_LIST.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Contextual Banner explaining current tab mode */}
        <div className="px-5 py-3 bg-[#F7FAF9] border-b border-[#E6EEEC] text-xs text-[#516663] flex flex-wrap items-center justify-between gap-2">
          {effectiveTab === 'menunggu_tinjauan' && (
            <span>
              Daftar rekap usulan yang sudah divalidasi{' '}
              <strong className="text-[#1E2F2D]">Kepala Bidang / Bagian</strong>.
              Pilih <strong className="text-[#16A34A]">Selesai &amp; Arsipkan</strong>{' '}
              jika sudah tuntas di bidang, atau{' '}
              <strong className="text-[#C83E3B]">Ajukan ke Direktur</strong> jika
              membutuhkan keputusan pimpinan.
            </span>
          )}
          {effectiveTab === 'perlu_keputusan' && (
            <span>
              <strong className="text-[#C83E3B]">Membutuhkan Jawaban / Disposisi Direktur:</strong>{' '}
              Seluruh item di tab ini telah disaring Sekretaris sebagai agenda yang memerlukan arahan kebijakan atau persetujuan Direktur RSUD.
            </span>
          )}
          {effectiveTab === 'cukup_diketahui' && (
            <span>
              <strong className="text-[#16A34A]">Mode Hanya Lihat (Cukup Diketahui):</strong>{' '}
              Pengerjaan &amp; validasi bidang dinyatakan selesai oleh Sekretaris dan otomatis dicatat ke Arsip Digital. Direktur tidak perlu memberikan jawaban.
            </span>
          )}
          <span className="font-mono tabular-nums text-[#7B8E8B]">
            Menampilkan {activeList.length} usulan
          </span>
        </div>

        {/* Rows List */}
        {activeList.length === 0 ? (
          <div className="px-6 py-14 text-center space-y-2">
            <div className="text-sm font-semibold text-[#1E2F2D]">
              {effectiveTab === 'menunggu_tinjauan'
                ? 'Seluruh usulan tervalidasi Kabid/Kabag sudah ditinjau'
                : effectiveTab === 'perlu_keputusan'
                ? 'Tidak ada antrean yang menunggu keputusan Direktur'
                : 'Belum ada usulan berstatus Selesai & Diarsipkan'}
            </div>
            <p className="text-xs text-[#7B8E8B] max-w-md mx-auto">
              {effectiveTab === 'menunggu_tinjauan'
                ? 'Usulan baru akan muncul di sini segera setelah Kepala Bidang atau Kepala Bagian menyimpan validasinya.'
                : effectiveTab === 'perlu_keputusan'
                ? 'Saat Sekretaris mengajukan usulan yang membutuhkan kebijakan pimpinan, tiket akan tampil di tab ini.'
                : 'Ketika Sekretaris memilih "Selesai & Arsipkan", usulan beserta nomor Arsip Digitalnya akan tampil di tab ini untuk dipantau Direktur.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EDF2F1]">
            {activeList.map((req) => {
              const linkedDoc = archives.find((a) =>
                a.linkedRequestIds.includes(req.id)
              );
              const needsAnswerNow = req.stage === 'VERIFIKASI_SEKRETARIS';

              return (
                <div
                  key={req.id}
                  className="px-5 py-4 hover:bg-[#F7FAF9]/70 transition-colors flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    {/* Quiet unboxed metadata line (Zero-Pill) */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#516663]">
                      <span className="font-mono font-bold tabular-nums text-[#B5871B]">
                        {req.id}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#1E2F2D]">
                        {req.bidang}
                      </span>
                      {req.seksi && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{req.seksi}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          req.prioritas === 'Kritis'
                            ? 'font-semibold text-[#C83E3B]'
                            : req.prioritas === 'Tinggi'
                            ? 'font-semibold text-[#D97706]'
                            : 'text-[#516663]'
                        }
                      >
                        Prioritas {req.prioritas}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{req.targetAnggaran}</span>
                    </div>

                    {/* Title */}
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <button
                        type="button"
                        onClick={() => onSelectRequest(req)}
                        className="text-sm font-bold text-[#1E2F2D] hover:text-[#3D5552] hover:underline text-left cursor-pointer"
                      >
                        {req.instalasi}
                      </button>
                      <span className="text-xs text-[#7B8E8B]">
                        oleh {req.pelapor}
                      </span>
                    </div>

                    {/* Concise Issue & Kabid Validation Summary */}
                    <p className="text-xs text-[#394E4B] leading-relaxed line-clamp-2">
                      <strong className="font-semibold text-[#1E2F2D]">
                        Kebutuhan:
                      </strong>{' '}
                      {req.kebutuhan}
                    </p>

                    {req.masukanKabid && (
                      <p className="text-xs text-[#516663] leading-relaxed">
                        <strong className="font-semibold text-[#3D5552]">
                          Validasi {req.namaKabid || 'Kabid/Kabag'}:
                        </strong>{' '}
                        {req.masukanKabid}
                      </p>
                    )}

                    {req.catatanSekretaris && effectiveTab !== 'menunggu_tinjauan' && (
                      <p className="text-xs text-[#394E4B] leading-relaxed">
                        <strong className="font-semibold text-[#B5871B]">
                          Telaah Sekretaris:
                        </strong>{' '}
                        {req.catatanSekretaris}
                      </p>
                    )}

                    {/* Status & Linked Archive Line */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
                      {effectiveTab === 'perlu_keputusan' && (
                        <span
                          className={
                            needsAnswerNow
                              ? 'font-semibold text-[#C83E3B]'
                              : 'font-semibold text-[#16A34A]'
                          }
                        >
                          {needsAnswerNow
                            ? 'Status: Menunggu Jawaban / Disposisi Direktur'
                            : `Sudah Didisposisi: ${req.keputusanDirektur || 'Selesai'}`}
                        </span>
                      )}

                      {effectiveTab === 'cukup_diketahui' && (
                        <>
                          <span className="font-semibold text-[#16A34A] inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Selesai &amp; Cukup Diketahui (Hanya Lihat)
                          </span>
                          {linkedDoc && (
                            <span className="font-mono text-[11px] text-[#516663] inline-flex items-center gap-1">
                              <FileText className="w-3.5 h-3.5 text-[#CA9A24]" />
                              Arsip: {linkedDoc.nomorDokumen}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right Action Column */}
                  <div className="flex flex-wrap lg:flex-col items-center lg:items-end gap-2 shrink-0">
                    {effectiveTab === 'menunggu_tinjauan' && canTriage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openQuickTriage(req, 'ARSIP_SELESAI')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Archive className="w-3.5 h-3.5 text-[#F4C74E]" />
                          <span>Selesai &amp; Arsipkan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openQuickTriage(req, 'PERLU_KEPUTUSAN')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E2F2D] bg-[#FBF5E6] border border-[#CA9A24]/50 hover:bg-[#F5E7C1] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Gavel className="w-3.5 h-3.5 text-[#B5871B]" />
                          <span>Ajukan ke Direktur</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectRequest(req)}
                          className="text-xs font-medium text-[#516663] hover:text-[#1E2F2D] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          Lihat Detail Lengkap
                        </button>
                      </>
                    )}

                    {effectiveTab === 'perlu_keputusan' && (
                      <button
                        type="button"
                        onClick={() => onSelectRequest(req)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Gavel className="w-3.5 h-3.5 text-[#F4C74E]" />
                        <span>
                          {isDirector || activeRole === 'SUPER_ADMIN'
                            ? needsAnswerNow
                              ? 'Beri Keputusan & Disposisi'
                              : 'Lihat / Ubah Disposisi'
                            : 'Buka Detail Agenda'}
                        </span>
                      </button>
                    )}

                    {effectiveTab === 'cukup_diketahui' && (
                      <button
                        type="button"
                        onClick={() => onSelectRequest(req)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-white border border-[#DCE6E4] hover:border-[#3D5552] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#3D5552]" />
                        <span>Lihat Ringkasan &amp; Arsip</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Triage Modal (Secretary / Super Admin) */}
      {triageTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div
            className="w-full max-w-xl bg-white rounded-2xl shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Keputusan Tinjauan Sekretaris"
          >
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-mono tabular-nums text-[#F4C74E]">
                  {triageTarget.id} · {triageTarget.instalasi}
                </div>
                <h3 className="text-base font-bold mt-0.5">
                  {triageMode === 'ARSIP_SELESAI'
                    ? 'Selesaikan & Catat Otomatis ke Arsip Digital'
                    : 'Ajukan ke Agenda Keputusan Direktur RSUD'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTriageTarget(null)}
                aria-label="Tutup modal tinjauan"
                className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmTriage} className="p-6 space-y-4">
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 bg-[#EDF2F1] rounded-xl">
                <button
                  type="button"
                  onClick={() => setTriageMode('ARSIP_SELESAI')}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    triageMode === 'ARSIP_SELESAI'
                      ? 'bg-white text-[#1E2F2D] shadow-xs'
                      : 'text-[#516663]'
                  }`}
                >
                  Selesai &amp; Arsip (Cukup Diketahui)
                </button>
                <button
                  type="button"
                  onClick={() => setTriageMode('PERLU_KEPUTUSAN')}
                  className={`py-2 px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    triageMode === 'PERLU_KEPUTUSAN'
                      ? 'bg-white text-[#1E2F2D] shadow-xs'
                      : 'text-[#516663]'
                  }`}
                >
                  Butuh Keputusan Direktur
                </button>
              </div>

              <div className="p-3.5 bg-[#F7FAF9] border border-[#E6EEEC] rounded-xl text-xs text-[#394E4B] space-y-1">
                <div>
                  <strong className="text-[#1E2F2D]">Validasi Kabid/Kabag:</strong>{' '}
                  {triageTarget.masukanKabid || 'Sudah tervalidasi bidang.'}
                </div>
                <div className="text-[#7B8E8B]">
                  {triageMode === 'ARSIP_SELESAI'
                    ? 'Tindakan ini mengubah status menjadi SELESAI, menandai "Cukup Diketahui (Hanya Lihat)" bagi Direktur, dan otomatis membuat dokumen baru di Arsip Digital.'
                    : 'Tindakan ini menempatkan tiket pada tab "Perlu Keputusan Direktur" dan mengirim notifikasi prioritas agar Direktur memberikan jawaban/disposisi.'}
                </div>
              </div>

              {triageMode === 'ARSIP_SELESAI' && (
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    Judul Dokumen Arsip Digital Otomatis *
                  </label>
                  <input
                    type="text"
                    required
                    value={triageArchiveTitle}
                    onChange={(e) => setTriageArchiveTitle(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Prioritas
                  </label>
                  <select
                    value={triagePriority}
                    onChange={(e) =>
                      setTriagePriority(e.target.value as PriorityLevel)
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  >
                    <option value="Kritis">Kritis</option>
                    <option value="Tinggi">Tinggi</option>
                    <option value="Sedang">Sedang</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Klasifikasi Anggaran
                  </label>
                  <select
                    value={triageBudget}
                    onChange={(e) =>
                      setTriageBudget(e.target.value as BudgetTarget)
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                  >
                    <option value="Anggaran 2026">Anggaran 2026</option>
                    <option value="RBA 2027">RBA 2027</option>
                    <option value="Non-Anggaran / SOP">Non-Anggaran / SOP</option>
                    <option value="Evaluasi Anggaran">Evaluasi Anggaran</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                  Catatan Telaah Sekretaris ({currentUserName}) *
                </label>
                <textarea
                  rows={3}
                  required
                  value={triageNote}
                  onChange={(e) => setTriageNote(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div className="pt-2 border-t border-[#E6EEEC] flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setTriageTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>
                    {triageMode === 'ARSIP_SELESAI'
                      ? 'Simpan Selesai & Buat Arsip Otomatis'
                      : 'Kirim ke Agenda Keputusan Direktur'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
