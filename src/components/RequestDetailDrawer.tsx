import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  History,
  Send,
  X,
} from 'lucide-react';
import {
  ArchiveDocument,
  BudgetTarget,
  DirectorRoutingStatus,
  PriorityLevel,
  resolveDirectorRouting,
  ROLES,
  STAGE_META,
  UnitRequest,
  UserRole,
  ValidationStage,
} from '../types';

interface RequestDetailDrawerProps {
  request: UnitRequest | null;
  activeRole: UserRole;
  currentUserName: string;
  archives: ArchiveDocument[];
  onClose: () => void;
  onSaveValidation: (
    requestId: string,
    payload: {
      role: UserRole;
      actorName: string;
      note: string;
      nextStage: ValidationStage;
      targetAnggaran?: BudgetTarget;
      prioritas?: PriorityLevel;
      keputusanDirektur?: string;
      arahDirektur?: DirectorRoutingStatus;
      autoArchive?: boolean;
      judulArsip?: string;
    }
  ) => void;
}

const DIRECTOR_DECISIONS = [
  'Disetujui Anggaran 2026',
  'Masuk Prioritas RBA 2027',
  'Terbitkan Kepdir / SOP Baru',
  'Koordinasi Lintas Bidang & Sarpras',
  'Selesai / Teratasi di Lapangan',
];

const PIPELINE_STEPS: { key: ValidationStage; label: string }[] = [
  { key: 'DIAJUKAN_UNIT', label: '1. Unit' },
  { key: 'ANALISIS_KASI', label: '2. Kasi' },
  { key: 'VALIDASI_KABID', label: '3. Kabid' },
  { key: 'VERIFIKASI_SEKRETARIS', label: '4. Sekretaris' },
  { key: 'DISPOSISI_DIREKTUR', label: '5. Direktur' },
  { key: 'SELESAI', label: '6. Selesai' },
];

export const RequestDetailDrawer: React.FC<RequestDetailDrawerProps> = ({
  request,
  activeRole,
  currentUserName,
  archives,
  onClose,
  onSaveValidation,
}) => {
  const [actorName, setActorName] = useState('');
  const [note, setNote] = useState('');
  const [budget, setBudget] = useState<BudgetTarget>('RBA 2027');
  const [priority, setPriority] = useState<PriorityLevel>('Tinggi');
  const [secretaryAction, setSecretaryAction] = useState<ValidationStage>(
    'VERIFIKASI_SEKRETARIS'
  );
  const [archiveTitle, setArchiveTitle] = useState('');
  const [directorDecision, setDirectorDecision] = useState(DIRECTOR_DECISIONS[0]);
  const [markCompleted, setMarkCompleted] = useState(false);
  const [showOptionalDirectorForm, setShowOptionalDirectorForm] = useState(false);
  const [superAdminTargetRole, setSuperAdminTargetRole] =
    useState<UserRole>('SEKRETARIS');

  const effectiveRole: UserRole =
    activeRole === 'SUPER_ADMIN' ? superAdminTargetRole : activeRole;

  useEffect(() => {
    if (!request) return;
    setBudget(request.targetAnggaran);
    setPriority(request.prioritas);
    setArchiveTitle(
      `Arsip Penyelesaian ${request.instalasi} (${request.id}) — ${request.kategori}`
    );
    setShowOptionalDirectorForm(false);

    if (effectiveRole === 'KASI') {
      setActorName(currentUserName || request.namaKasi || 'Kepala Seksi');
      setNote(request.masukanKasi || '');
    } else if (effectiveRole === 'KABID') {
      setActorName(currentUserName || request.namaKabid || 'Kepala Bidang');
      setNote(request.masukanKabid || '');
    } else if (effectiveRole === 'SEKRETARIS') {
      setActorName(currentUserName || 'Sekretaris Direktur RSUD');
      setNote(request.catatanSekretaris || '');
      const routing = resolveDirectorRouting(request);
      setSecretaryAction(
        routing === 'CUKUP_DIKETAHUI' || request.stage === 'SELESAI'
          ? 'SELESAI'
          : 'VERIFIKASI_SEKRETARIS'
      );
    } else if (effectiveRole === 'DIREKTUR') {
      setActorName(currentUserName || 'Direktur RSUD');
      setNote(request.disposisiDirektur || '');
      setDirectorDecision(request.keputusanDirektur || DIRECTOR_DECISIONS[0]);
      setMarkCompleted(request.stage === 'SELESAI');
    } else {
      setActorName(currentUserName || request.pelapor);
      setNote('');
    }
  }, [request, effectiveRole, currentUserName]);

  if (!request) return null;

  const directorRouting = resolveDirectorRouting(request);
  const isDirectorInfoOnly =
    directorRouting === 'CUKUP_DIKETAHUI' || request.stage === 'SELESAI';

  const currentStep = STAGE_META[request.stage].step;
  const linkedArchives = archives.filter((a) => a.linkedRequestIds.includes(request.id));
  const roleLabel = ROLES.find((r) => r.id === activeRole)?.label ?? activeRole;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;

    if (effectiveRole === 'KASI') {
      onSaveValidation(request.id, {
        role: 'KASI',
        actorName: actorName.trim() || 'Kepala Seksi Terkait',
        note: note.trim(),
        nextStage: 'ANALISIS_KASI',
      });
    } else if (effectiveRole === 'KABID') {
      onSaveValidation(request.id, {
        role: 'KABID',
        actorName: actorName.trim() || 'Kepala Bidang Terkait',
        note: note.trim(),
        nextStage: 'VALIDASI_KABID',
        targetAnggaran: budget,
      });
    } else if (effectiveRole === 'SEKRETARIS') {
      const nextRouting: DirectorRoutingStatus =
        secretaryAction === 'SELESAI'
          ? 'CUKUP_DIKETAHUI'
          : secretaryAction === 'VERIFIKASI_SEKRETARIS'
          ? 'PERLU_KEPUTUSAN'
          : 'BELUM_DITENTUKAN';
      onSaveValidation(request.id, {
        role: 'SEKRETARIS',
        actorName: actorName.trim() || 'Sekretaris Direktur RSUD',
        note: note.trim(),
        nextStage: secretaryAction,
        targetAnggaran: budget,
        prioritas: priority,
        arahDirektur: nextRouting,
        autoArchive: secretaryAction === 'SELESAI',
        judulArsip:
          secretaryAction === 'SELESAI' ? archiveTitle.trim() : undefined,
      });
    } else if (effectiveRole === 'DIREKTUR') {
      onSaveValidation(request.id, {
        role: 'DIREKTUR',
        actorName: actorName.trim() || 'Direktur RSUD',
        note: note.trim(),
        nextStage: markCompleted ? 'SELESAI' : 'DISPOSISI_DIREKTUR',
        keputusanDirektur: directorDecision,
        arahDirektur: markCompleted ? 'CUKUP_DIKETAHUI' : 'PERLU_KEPUTUSAN',
      });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#1E2F2D]/40 backdrop-blur-[1px]">
      <div
        className="w-full max-w-2xl bg-white h-full flex flex-col shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label={`Detail Pengajuan ${request.id}`}
      >
        {/* Forest Green Drawer Header */}
        <div className="px-6 py-5 bg-[#3D5552] text-white flex items-start justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-[#DCE7E6]">
              <span className="font-bold text-[#F4C74E]">{request.id}</span>
              <span aria-hidden="true">·</span>
              <span>{request.timestamp || request.tanggal}</span>
              <span aria-hidden="true">·</span>
              <span className="font-sans font-semibold text-white">
                Prioritas {request.prioritas}
              </span>
            </div>
            <h2 className="text-lg font-bold mt-1">{request.instalasi}</h2>
            <div className="text-xs text-[#DCE7E6] mt-0.5 flex items-center gap-2 flex-wrap">
              <span>{request.pelapor}</span>
              <span aria-hidden="true">·</span>
              <span>{request.jabatan || 'Koordinator Unit'}</span>
              <span aria-hidden="true">·</span>
              <span>{request.bidang}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel detail"
            className="p-2 text-[#DCE7E6] hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 bg-[#EDF2F1]">
          {/* 6-Step Progress */}
          <div className="bg-white rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs mb-2.5">
              <span className="font-semibold text-[#516663]">Alur Validasi Berjenjang</span>
              <span className="font-bold text-[#3D5552]">{STAGE_META[request.stage].label}</span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {PIPELINE_STEPS.map((s, idx) => {
                const done = idx + 1 <= currentStep;
                const current = idx + 1 === currentStep;
                return (
                  <div key={s.key} className="space-y-1">
                    <div
                      className={`h-2 rounded-full ${
                        done ? 'bg-[#CA9A24]' : 'bg-[#E6EEEC]'
                      }`}
                    />
                    <div
                      className={`text-[11px] truncate ${
                        current
                          ? 'font-bold text-[#B5871B]'
                          : done
                          ? 'text-[#1E2F2D] font-medium'
                          : 'text-[#9FB2AF]'
                      }`}
                    >
                      {s.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {isDirectorInfoOnly ? (
            <div className="px-4 py-3.5 bg-[#ECFDF5] border border-[#A7F3D0] rounded-2xl flex items-start gap-3">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] mt-0.5 shrink-0" />
              <div className="text-xs text-[#166534] leading-relaxed">
                <strong className="font-semibold">
                  Cukup Diketahui Direktur (Hanya Lihat · Selesai &amp; Diarsipkan):
                </strong>{' '}
                Usulan ini telah ditinjau Sekretaris Direktur, dinyatakan selesai ditindaklanjuti bidang, dan tercatat di Arsip Digital. Tidak memerlukan jawaban atau disposisi Direktur.
              </div>
            </div>
          ) : directorRouting === 'PERLU_KEPUTUSAN' ||
            request.butuhKebijakanDirektur ? (
            <div className="px-4 py-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-2xl flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-[#C83E3B] mt-0.5 shrink-0" />
              <div className="text-xs text-[#991B1B] leading-relaxed">
                <strong className="font-semibold">
                  Memerlukan Keputusan / Jawaban Direktur:
                </strong>{' '}
                Pengajuan ini telah disaring untuk masuk agenda keputusan Direktur RSUD (kebijakan, SOP lintas bidang, atau persetujuan anggaran strategis).
              </div>
            </div>
          ) : null}

          {/* Core Details */}
          <div className="bg-white rounded-2xl divide-y divide-[#EDF2F1] overflow-hidden">
            <div className="p-4">
              <div className="text-xs font-bold text-[#516663]">
                Kendala Lapangan Dilaporkan Unit
              </div>
              <p className="mt-1.5 text-sm text-[#1E2F2D] whitespace-pre-line leading-relaxed">
                {request.kendala}
              </p>
            </div>
            <div className="p-4">
              <div className="text-xs font-bold text-[#516663]">
                Usulan Kebutuhan &amp; Solusi Unit
              </div>
              <p className="mt-1.5 text-sm text-[#1E2F2D] whitespace-pre-line leading-relaxed">
                {request.kebutuhan}
              </p>
            </div>
            <div className="px-4 py-3 bg-[#F7FAF9] flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#516663]">
              <span>
                Kategori: <strong className="text-[#1E2F2D]">{request.kategori}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Target Anggaran:{' '}
                <strong className="text-[#1E2F2D]">{request.targetAnggaran}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Asal Form:{' '}
                <strong className="text-[#1E2F2D]">
                  {request.asalInstalasiRaw || request.instalasi}
                </strong>
              </span>
            </div>
          </div>

          {/* Tiered Responses */}
          <div className="bg-white rounded-2xl overflow-hidden divide-y divide-[#EDF2F1]">
            <div className="px-4 py-3 bg-[#F7FAF9] text-xs font-bold text-[#1E2F2D]">
              Rekam Analisis &amp; Validasi Berjenjang
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#1E2F2D]">
                  1. Analisis Kepala Seksi / Kasubbag
                </span>
                <span className="text-[#7B8E8B]">{request.namaKasi || 'Belum ditunjuk'}</span>
              </div>
              {request.masukanKasi ? (
                <p className="mt-1.5 text-sm text-[#394E4B] whitespace-pre-line leading-relaxed">
                  {request.masukanKasi}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-[#C83E3B] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Belum ada analisis teknis dari Kasi/Kasubbag.
                </p>
              )}
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#1E2F2D]">
                  2. Validasi Kepala Bidang / Bagian
                </span>
                <span className="text-[#7B8E8B]">{request.namaKabid || 'Belum divalidasi'}</span>
              </div>
              {request.masukanKabid ? (
                <p className="mt-1.5 text-sm text-[#394E4B] whitespace-pre-line leading-relaxed">
                  {request.masukanKabid}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-[#B5871B] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Menunggu validasi dari Kepala Bidang/Bagian.
                </p>
              )}
            </div>

            <div className="p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#1E2F2D]">
                  3. Verifikasi Sekretaris Direktur
                </span>
                <span className="text-[#7B8E8B]">Sekretariat Direktur</span>
              </div>
              {request.catatanSekretaris ? (
                <p className="mt-1.5 text-sm text-[#394E4B] whitespace-pre-line leading-relaxed">
                  {request.catatanSekretaris}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-[#7B8E8B]">
                  Belum ada catatan verifikasi Sekretaris Direktur.
                </p>
              )}
            </div>

            <div className="p-4 bg-[#FBF5E6]/50">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#1E2F2D]">
                  4. Keputusan &amp; Disposisi Direktur RSUD
                </span>
                {request.keputusanDirektur && (
                  <span className="font-semibold text-[#16A34A] flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {request.keputusanDirektur}
                  </span>
                )}
              </div>
              {request.disposisiDirektur ? (
                <p className="mt-1.5 text-sm text-[#1E2F2D] whitespace-pre-line leading-relaxed">
                  {request.disposisiDirektur}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-[#7B8E8B]">
                  Menunggu penetapan disposisi resmi Direktur RSUD.
                </p>
              )}
            </div>
          </div>

          {linkedArchives.length > 0 && (
            <div className="bg-white rounded-2xl overflow-hidden divide-y divide-[#EDF2F1]">
              <div className="px-4 py-3 bg-[#F7FAF9] text-xs font-bold text-[#1E2F2D]">
                Dokumen Arsip Digital Terkait ({linkedArchives.length})
              </div>
              {linkedArchives.map((doc) => (
                <div key={doc.id} className="p-3.5 flex items-start gap-2.5">
                  <FileText className="w-4 h-4 text-[#CA9A24] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-[#1E2F2D]">{doc.judul}</div>
                    <div className="text-[11px] text-[#7B8E8B] font-mono tabular-nums mt-0.5">
                      {doc.nomorDokumen} · {doc.kategori} · {doc.statusDokumen}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Role-Aware Action Panel (Locked strictly to logged-in user role) */}
          <div className="bg-white rounded-2xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#1E2F2D]">
                Tindakan Validasi — {roleLabel}
              </h3>
              <p className="text-xs text-[#7B8E8B] mt-0.5">
                Kewenangan terkunci sesuai akun aktif ({currentUserName}). Perubahan akan tercatat di jejak audit dan mengirim notifikasi otomatis.
              </p>
            </div>

            {activeRole === 'SUPER_ADMIN' && (
              <div className="p-3 bg-[#FBF5E6] border border-[#CA9A24]/40 rounded-xl flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1E2F2D]">
                  Mode Otoritas Super Admin (Pilih Tahap Validasi):
                </span>
                <div className="flex items-center gap-1">
                  {(['KASI', 'KABID', 'SEKRETARIS', 'DIREKTUR'] as UserRole[]).map(
                    (r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSuperAdminTargetRole(r)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg cursor-pointer ${
                          superAdminTargetRole === r
                            ? 'bg-[#3D5552] text-white'
                            : 'bg-white text-[#516663] border border-[#DCE6E4]'
                        }`}
                      >
                        {r}
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {effectiveRole === 'UNIT' ||
            effectiveRole === 'STAF_UNIT' ||
            effectiveRole === 'STAF_MANAJEMEN' ? (
              <div className="text-xs text-[#516663] bg-[#F7FAF9] rounded-xl p-3.5 leading-relaxed">
                {effectiveRole === 'STAF_UNIT' ? (
                  <>
                    Pada akun <strong>Staf Unit / Instalasi</strong>, Anda berada dalam mode pemantauan (baca saja) untuk melihat progres analisis Kasi, validasi Kabid, hingga disposisi Direktur atas pengajuan unit Anda. Pengisian validasi hanya dapat dilakukan oleh Kasi, Kabid, Sekretaris, Direktur, atau Super Admin.
                  </>
                ) : effectiveRole === 'STAF_MANAJEMEN' ? (
                  <>
                    Pada akun <strong>Staf Manajemen</strong>, Anda berada dalam mode pemantauan (baca saja) sesuai lingkup Seksi / Sub Bagian penempatan Anda untuk melihat progres analisis Kasi, validasi Kabid, dan disposisi Direktur. Pengisian validasi hanya dapat dilakukan oleh Kasi, Kabid, Sekretaris, Direktur, atau Super Admin.
                  </>
                ) : (
                  <>
                    Pada akun <strong>Kepala Unit / Instalasi</strong>, Anda dapat memantau status analisis Kasi, validasi Kabid, dan disposisi Direktur secara transparan. Proses validasi selanjutnya hanya dapat diisi oleh akun Kasi, Kabid, Sekretaris, Direktur, atau Super Admin.
                  </>
                )}
              </div>
            ) : effectiveRole === 'DIREKTUR' &&
              isDirectorInfoOnly &&
              !showOptionalDirectorForm ? (
              <div className="space-y-3 bg-[#F7FAF9] border border-[#E6EEEC] rounded-xl p-4">
                <div className="text-xs text-[#1E2F2D] leading-relaxed">
                  <strong className="font-semibold text-[#16A34A]">
                    Mode Hanya Lihat (Cukup Diketahui):
                  </strong>{' '}
                  Sekretaris Direktur telah menandai usulan ini selesai dan menyimpannya ke Arsip Digital sehingga tidak perlu diberikan jawaban.
                </div>
                <button
                  type="button"
                  onClick={() => setShowOptionalDirectorForm(true)}
                  className="px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-white border border-[#DCE6E4] hover:border-[#3D5552] rounded-xl transition-colors cursor-pointer"
                >
                  Tambahkan Catatan / Arahan Tambahan (Opsional)
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#516663] mb-1">
                      Nama Pejabat ({effectiveRole})
                    </label>
                    <input
                      type="text"
                      value={actorName}
                      onChange={(e) => setActorName(e.target.value)}
                      required
                      className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
                    />
                  </div>

                  {(effectiveRole === 'KABID' || effectiveRole === 'SEKRETARIS') && (
                    <div>
                      <label className="block text-xs font-medium text-[#516663] mb-1">
                        Klasifikasi Target Anggaran
                      </label>
                      <select
                        value={budget}
                        onChange={(e) => setBudget(e.target.value as BudgetTarget)}
                        className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                      >
                        <option value="Anggaran 2026">Anggaran 2026</option>
                        <option value="RBA 2027">RBA 2027</option>
                        <option value="Non-Anggaran / SOP">Non-Anggaran / SOP</option>
                        <option value="Evaluasi Anggaran">Evaluasi Anggaran</option>
                      </select>
                    </div>
                  )}

                  {effectiveRole === 'DIREKTUR' && (
                    <div>
                      <label className="block text-xs font-medium text-[#516663] mb-1">
                        Keputusan Resmi Direktur
                      </label>
                      <select
                        value={directorDecision}
                        onChange={(e) => setDirectorDecision(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                      >
                        {DIRECTOR_DECISIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {effectiveRole === 'SEKRETARIS' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-[#516663] mb-1">
                          Tingkat Prioritas
                        </label>
                        <select
                          value={priority}
                          onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                          className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                        >
                          <option value="Kritis">Kritis (Segera)</option>
                          <option value="Tinggi">Tinggi</option>
                          <option value="Sedang">Sedang</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#516663] mb-1">
                          Keputusan Tinjauan Sekretaris
                        </label>
                        <select
                          value={secretaryAction}
                          onChange={(e) => setSecretaryAction(e.target.value as ValidationStage)}
                          className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl"
                        >
                          <option value="SELESAI">
                            Selesai &amp; Otomatis Arsip Digital (Cukup Diketahui Direktur)
                          </option>
                          <option value="VERIFIKASI_SEKRETARIS">
                            Eskalasi: Membutuhkan Keputusan / Jawaban Direktur
                          </option>
                          <option value="ANALISIS_KASI">
                            Kembalikan ke Kasi / Kabid untuk Dilengkapi
                          </option>
                        </select>
                      </div>
                    </div>

                    {secretaryAction === 'SELESAI' && (
                      <div className="p-3 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl space-y-2">
                        <label className="block text-xs font-semibold text-[#1E2F2D]">
                          Judul Dokumen Arsip Digital Otomatis
                        </label>
                        <input
                          type="text"
                          value={archiveTitle}
                          onChange={(e) => setArchiveTitle(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                        />
                        <div className="text-[11px] text-[#516663]">
                          Otomatis tercatat di Arsip Digital &amp; tampil pada tab{' '}
                          <strong>Cukup Diketahui (Hanya Lihat)</strong> di dashboard Direktur.
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    {effectiveRole === 'KASI' && 'Analisis Teknis & Rekomendasi Kasi / Kasubbag'}
                    {effectiveRole === 'KABID' && 'Validasi & Arahan Kepala Bidang / Bagian'}
                    {effectiveRole === 'SEKRETARIS' && 'Catatan Verifikasi & Telaah Sekretaris Direktur'}
                    {effectiveRole === 'DIREKTUR' && 'Instruksi Disposisi Direktur RSUD'}
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Tuliskan hasil analisis, arahan nota dinas, atau instruksi disposisi secara jelas..."
                    className="w-full px-3 py-2 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
                  />
                </div>

                {effectiveRole === 'DIREKTUR' && (
                  <label className="flex items-center gap-2 text-xs text-[#516663] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={markCompleted}
                      onChange={(e) => setMarkCompleted(e.target.checked)}
                      className="rounded border-[#CBD5E1]"
                    />
                    Tandai pengajuan ini langsung Selesai / Teratasi setelah disposisi disimpan
                  </label>
                )}

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>Simpan &amp; Kirim Notifikasi Tahap Berikutnya</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Audit Trail */}
          <div className="bg-white rounded-2xl overflow-hidden divide-y divide-[#EDF2F1]">
            <div className="px-4 py-3 bg-[#F7FAF9] flex items-center gap-1.5 text-xs font-bold text-[#1E2F2D]">
              <History className="w-4 h-4 text-[#CA9A24]" />
              <span>Jejak Audit Validasi ({request.auditTrail.length})</span>
            </div>
            {request.auditTrail.map((entry) => (
              <div key={entry.id} className="p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#1E2F2D]">{entry.action}</span>
                  <span className="font-mono tabular-nums text-[11px] text-[#7B8E8B]">
                    {entry.timestamp}
                  </span>
                </div>
                <div className="text-[#516663] mt-0.5">
                  {entry.actor} · <span className="text-[#7B8E8B]">{entry.role}</span>
                </div>
                <p className="text-[#7B8E8B] mt-1 leading-relaxed">{entry.note}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
