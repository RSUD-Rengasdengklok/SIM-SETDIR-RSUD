import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  AccessLevel,
  ArchiveCategory,
  ArchiveDocument,
  UnitRequest,
  UserRole,
} from '../types';
import { exportArchivesToExcel } from '../utils/excelExport';

interface DigitalArchiveModuleProps {
  archives: ArchiveDocument[];
  requests: UnitRequest[];
  activeRole: UserRole;
  onAddArchive: (doc: Omit<ArchiveDocument, 'id'>) => void;
  onUpdateArchiveStatus: (
    id: string,
    status: ArchiveDocument['statusDokumen']
  ) => void;
  onDeleteArchive: (id: string) => Promise<void> | void;
  onSelectRequest: (req: UnitRequest) => void;
  onExportSuccess?: (msg: string) => void;
}

const ARCHIVE_CATEGORIES: ArchiveCategory[] = [
  'Nota Dinas',
  'SOP',
  'Kepdir / Perdir',
  'Dokumen RBA',
  'Berita Acara',
];

export const DigitalArchiveModule: React.FC<DigitalArchiveModuleProps> = ({
  archives,
  requests,
  activeRole,
  onAddArchive,
  onUpdateArchiveStatus,
  onDeleteArchive,
  onSelectRequest,
  onExportSuccess,
}) => {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [accessFilter, setAccessFilter] = useState<string>('ALL');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<ArchiveDocument | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ArchiveDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [nomorDokumen, setNomorDokumen] = useState('445/125/ND-SETDIR/XII/2026');
  const [judul, setJudul] = useState('');
  const [kategori, setKategori] = useState<ArchiveCategory>('Nota Dinas');
  const [unitTerkait, setUnitTerkait] = useState('Instalasi Pemeliharaan Sarana (IPSRS)');
  const [tingkatAkses, setTingkatAkses] = useState<AccessLevel>('Internal Bidang');
  const [penanggungJawab, setPenanggungJawab] = useState('Sekretaris Direktur RSUD');
  const [linkedId, setLinkedId] = useState('');
  const [ringkasan, setRingkasan] = useState('');

  const canManage =
    activeRole === 'SUPER_ADMIN' ||
    activeRole === 'SEKRETARIS' ||
    activeRole === 'DIREKTUR' ||
    activeRole === 'KABID';

  const canDelete = activeRole === 'SUPER_ADMIN' || activeRole === 'SEKRETARIS';

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canDelete || deleting) return;
    setDeleting(true);
    try {
      await onDeleteArchive(deleteTarget.id);
      if (selectedDoc?.id === deleteTarget.id) {
        setSelectedDoc(null);
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const filteredArchives = useMemo(() => {
    const q = search.trim().toLowerCase();
    return archives.filter((doc) => {
      if (categoryFilter !== 'ALL' && doc.kategori !== categoryFilter) return false;
      if (accessFilter !== 'ALL' && doc.tingkatAkses !== accessFilter) return false;
      if (!q) return true;
      return (
        doc.nomorDokumen.toLowerCase().includes(q) ||
        doc.judul.toLowerCase().includes(q) ||
        doc.unitTerkait.toLowerCase().includes(q) ||
        doc.penanggungJawab.toLowerCase().includes(q) ||
        doc.ringkasan.toLowerCase().includes(q)
      );
    });
  }, [archives, search, categoryFilter, accessFilter]);

  const handleDownloadSummary = (doc: ArchiveDocument) => {
    const content = [
      `ARSIP DIGITAL SIM-SETDIR RSUD`,
      `================================================`,
      `ID Arsip         : ${doc.id}`,
      `Nomor Dokumen    : ${doc.nomorDokumen}`,
      `Judul            : ${doc.judul}`,
      `Kategori         : ${doc.kategori}`,
      `Unit Terkait     : ${doc.unitTerkait}`,
      `Tingkat Akses    : ${doc.tingkatAkses}`,
      `Tanggal Terbit   : ${doc.tanggalTerbit}`,
      `Penanggung Jawab : ${doc.penanggungJawab}`,
      `Status Pengesahan: ${doc.statusDokumen}`,
      `Tiket Terkait    : ${doc.linkedRequestIds.join(', ') || '-'}`,
      ``,
      `Ringkasan Isi Dokumen:`,
      doc.ringkasan,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.id}_${doc.kategori.replace(/[^a-zA-Z0-9]/g, '_')}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateArchive = (e: React.FormEvent) => {
    e.preventDefault();
    if (!judul.trim() || !nomorDokumen.trim()) return;
    onAddArchive({
      nomorDokumen: nomorDokumen.trim(),
      judul: judul.trim(),
      kategori,
      unitTerkait: unitTerkait.trim(),
      tingkatAkses,
      tanggalTerbit: '03/12/2026',
      penanggungJawab: penanggungJawab.trim(),
      linkedRequestIds: linkedId ? [linkedId] : [],
      ukuranFile: '1.1 MB · PDF',
      ringkasan:
        ringkasan.trim() || 'Dokumen resmi diarsipkan melalui Sekretariat Direktur RSUD.',
      statusDokumen: activeRole === 'DIREKTUR' ? 'Disahkan Direktur' : 'Review Sekretaris',
    });
    setJudul('');
    setRingkasan('');
    setLinkedId('');
    setShowAddModal(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1E2F2D]">Modul Arsip Dokumen Digital</h1>
          <p className="text-sm text-[#516663] mt-0.5">
            Repositori terkendali untuk Nota Dinas, SOP, Kepdir/Perdir, Dokumen RBA, dan Berita Acara yang tertaut langsung ke tiket unit.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={filteredArchives.length === 0}
            onClick={() => {
              const count = exportArchivesToExcel(filteredArchives);
              onExportSuccess?.(
                `Rekap Arsip Digital (${count} dokumen) berhasil diunduh ke Excel (.xlsx).`
              );
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
            <span>
              Unduh Excel (
              <span className="font-mono tabular-nums">
                {filteredArchives.length}
              </span>
              )
            </span>
          </button>

          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 text-[#F4C74E]" />
              <span>Registrasi Arsip Baru</span>
            </button>
          )}
        </div>
      </div>

      {/* Summary Metric Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#C8961E] text-white rounded-[20px] p-5">
          <div className="text-xs text-white/90">Total Dokumen Terarsip</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums mt-1.5">
            {archives.length}
          </div>
        </div>
        <div className="bg-[#3D5552] text-white rounded-[20px] p-5">
          <div className="text-xs text-[#DCE7E6]">Disahkan Direktur</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-[#F4C74E] mt-1.5">
            {archives.filter((a) => a.statusDokumen === 'Disahkan Direktur').length}
          </div>
        </div>
        <div className="bg-white rounded-[20px] p-5">
          <div className="text-xs text-[#7B8E8B]">Review Sekretaris</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-[#B5871B] mt-1.5">
            {archives.filter((a) => a.statusDokumen === 'Review Sekretaris').length}
          </div>
        </div>
        <div className="bg-white rounded-[20px] p-5">
          <div className="text-xs text-[#7B8E8B]">Terbatas Direksi</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-[#3D5552] mt-1.5">
            {archives.filter((a) => a.tingkatAkses === 'Terbatas Direksi').length}
          </div>
        </div>
      </section>

      {/* Filters & Document List */}
      <section className="bg-white rounded-[22px] overflow-hidden">
        <div className="p-5 border-b border-[#E6EEEC] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#EDF2F1] rounded-xl overflow-x-auto">
              <button
                type="button"
                onClick={() => setCategoryFilter('ALL')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                  categoryFilter === 'ALL'
                    ? 'bg-[#3D5552] text-white'
                    : 'text-[#516663] hover:text-[#1E2F2D]'
                }`}
              >
                Semua ({archives.length})
              </button>
              {ARCHIVE_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-[#3D5552] text-white'
                      : 'text-[#516663] hover:text-[#1E2F2D]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <select
              aria-label="Filter tingkat akses"
              value={accessFilter}
              onChange={(e) => setAccessFilter(e.target.value)}
              className="py-2 px-3 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl text-[#1E2F2D]"
            >
              <option value="ALL">Semua Tingkat Akses</option>
              <option value="Umum RS">Umum RS</option>
              <option value="Internal Bidang">Internal Bidang</option>
              <option value="Terbatas Direksi">Terbatas Direksi</option>
            </select>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#7B8E8B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor naskah dinas, judul SOP/Kepdir, unit terkait, atau penanggung jawab..."
              className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
            />
          </div>
        </div>

        <div className="divide-y divide-[#EDF2F1]">
          {filteredArchives.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#7B8E8B]">
              Tidak ada dokumen arsip yang cocok dengan filter saat ini.
            </div>
          ) : (
            filteredArchives.map((doc) => {
              const restrictedForUnit =
                (activeRole === 'UNIT' ||
                  activeRole === 'STAF_MANAJEMEN' ||
                  activeRole === 'STAF_UNIT') &&
                doc.tingkatAkses === 'Terbatas Direksi';
              return (
                <div
                  key={doc.id}
                  className="p-5 hover:bg-[#F7FAF9] transition-colors flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-10 h-10 bg-[#EDF2F1] rounded-xl text-[#3D5552] flex items-center justify-center shrink-0 mt-0.5">
                      {doc.tingkatAkses === 'Terbatas Direksi' ? (
                        <Lock className="w-4 h-4 text-[#CA9A24]" />
                      ) : (
                        <FileText className="w-4 h-4 text-[#3D5552]" />
                      )}
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#7B8E8B]">
                        <span className="font-mono font-bold tabular-nums text-[#3D5552]">
                          {doc.nomorDokumen}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{doc.kategori}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            doc.tingkatAkses === 'Terbatas Direksi'
                              ? 'text-[#C83E3B] font-semibold'
                              : 'text-[#516663]'
                          }
                        >
                          {doc.tingkatAkses}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{doc.tanggalTerbit}</span>
                      </div>

                      <h3 className="text-sm font-bold text-[#1E2F2D] leading-snug">
                        {doc.judul}
                      </h3>

                      {restrictedForUnit ? (
                        <p className="text-xs text-[#7B8E8B] italic">
                          Isi dokumen bertingkat Terbatas Direksi disembunyikan untuk peran Kepala Unit. Alihkan peran ke Sekretaris atau Direktur untuk meninjau.
                        </p>
                      ) : (
                        <p className="text-xs text-[#516663] leading-relaxed max-w-3xl">
                          {doc.ringkasan}
                        </p>
                      )}

                      <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#7B8E8B]">
                        <span>Unit: {doc.unitTerkait}</span>
                        <span aria-hidden="true">·</span>
                        <span>PJ: {doc.penanggungJawab}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{doc.ukuranFile}</span>
                        {doc.linkedRequestIds.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="flex items-center gap-1.5">
                              Tautan Tiket:
                              {doc.linkedRequestIds.slice(0, 3).map((tid) => {
                                const target = requests.find((r) => r.id === tid);
                                return (
                                  <button
                                    key={tid}
                                    type="button"
                                    disabled={!target}
                                    onClick={() => target && onSelectRequest(target)}
                                    className="font-mono font-semibold text-[#B5871B] hover:underline cursor-pointer"
                                  >
                                    {tid}
                                  </button>
                                );
                              })}
                              {doc.linkedRequestIds.length > 3 && (
                                <span>+{doc.linkedRequestIds.length - 3}</span>
                              )}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap lg:flex-col items-center lg:items-end justify-between gap-2 shrink-0">
                    <div
                      className={`text-xs font-semibold flex items-center gap-1 ${
                        doc.statusDokumen === 'Disahkan Direktur'
                          ? 'text-[#16A34A]'
                          : doc.statusDokumen === 'Review Sekretaris'
                          ? 'text-[#B5871B]'
                          : 'text-[#516663]'
                      }`}
                    >
                      {doc.statusDokumen === 'Disahkan Direktur' && (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      <span>{doc.statusDokumen}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      {!restrictedForUnit && (
                        <button
                          type="button"
                          onClick={() => setSelectedDoc(doc)}
                          className="px-3 py-1.5 text-xs font-semibold text-[#1E2F2D] border border-[#DCE6E4] rounded-xl bg-white hover:bg-[#F4F7F6] cursor-pointer whitespace-nowrap"
                        >
                          Detail
                        </button>
                      )}
                      {!restrictedForUnit && (
                        <button
                          type="button"
                          onClick={() => handleDownloadSummary(doc)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5 text-[#F4C74E]" />
                          <span>Unduh</span>
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(doc)}
                          title="Hapus dokumen arsip"
                          aria-label={`Hapus arsip ${doc.nomorDokumen}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#C83E3B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl hover:bg-[#FEE2E2] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Preview Modal */}
      {selectedDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-xl bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <div>
                <div className="text-xs font-mono text-[#F4C74E]">{selectedDoc.nomorDokumen}</div>
                <h3 className="text-base font-bold mt-0.5">{selectedDoc.judul}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs bg-[#F4F7F6] rounded-xl p-4">
                <div>
                  <span className="text-[#7B8E8B] block">Kategori</span>
                  <strong className="text-[#1E2F2D]">{selectedDoc.kategori}</strong>
                </div>
                <div>
                  <span className="text-[#7B8E8B] block">Tingkat Akses</span>
                  <strong className="text-[#1E2F2D]">{selectedDoc.tingkatAkses}</strong>
                </div>
                <div>
                  <span className="text-[#7B8E8B] block">Unit Terkait</span>
                  <strong className="text-[#1E2F2D]">{selectedDoc.unitTerkait}</strong>
                </div>
                <div>
                  <span className="text-[#7B8E8B] block">Status Pengesahan</span>
                  <strong className="text-[#3D5552]">{selectedDoc.statusDokumen}</strong>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-[#516663] mb-1">Ringkasan Naskah</div>
                <p className="text-sm text-[#1E2F2D] leading-relaxed">{selectedDoc.ringkasan}</p>
              </div>

              {(activeRole === 'SUPER_ADMIN' ||
                activeRole === 'SEKRETARIS' ||
                activeRole === 'DIREKTUR') && (
                <div className="pt-3 border-t border-[#E6EEEC] flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs text-[#516663] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#CA9A24]" />
                    <span>Perbarui status pengesahan arsip:</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateArchiveStatus(selectedDoc.id, 'Review Sekretaris');
                        setSelectedDoc({ ...selectedDoc, statusDokumen: 'Review Sekretaris' });
                      }}
                      className="px-3 py-1.5 text-xs font-medium border border-[#DCE6E4] rounded-xl hover:bg-[#F4F7F6] cursor-pointer"
                    >
                      Review Sekretaris
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateArchiveStatus(selectedDoc.id, 'Disahkan Direktur');
                        setSelectedDoc({ ...selectedDoc, statusDokumen: 'Disahkan Direktur' });
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer"
                    >
                      Sahkan Dokumen
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(selectedDoc)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#C83E3B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl hover:bg-[#FEE2E2] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus Arsip</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Archive Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/45">
          <div className="w-full max-w-xl bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <h3 className="text-base font-bold">Registrasi Arsip Dokumen Digital</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateArchive} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Nomor Dokumen
                  </label>
                  <input
                    type="text"
                    required
                    value={nomorDokumen}
                    onChange={(e) => setNomorDokumen(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">Kategori</label>
                  <select
                    value={kategori}
                    onChange={(e) => setKategori(e.target.value as ArchiveCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                  >
                    {ARCHIVE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#516663] mb-1">
                  Judul Dokumen Resmi
                </label>
                <input
                  type="text"
                  required
                  value={judul}
                  onChange={(e) => setJudul(e.target.value)}
                  placeholder="Contoh: Nota Dinas Percepatan Perbaikan Ventilator ICU & Pengadaan UPS"
                  className="w-full px-3 py-2 text-sm border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Unit / Instalasi Terkait
                  </label>
                  <input
                    type="text"
                    value={unitTerkait}
                    onChange={(e) => setUnitTerkait(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#DCE6E4] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Tingkat Kerahasiaan
                  </label>
                  <select
                    value={tingkatAkses}
                    onChange={(e) => setTingkatAkses(e.target.value as AccessLevel)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl"
                  >
                    <option value="Umum RS">Umum RS</option>
                    <option value="Internal Bidang">Internal Bidang</option>
                    <option value="Terbatas Direksi">Terbatas Direksi</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Penanggung Jawab
                  </label>
                  <input
                    type="text"
                    value={penanggungJawab}
                    onChange={(e) => setPenanggungJawab(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-[#DCE6E4] rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#516663] mb-1">
                    Tautkan ke ID Tiket (Opsional)
                  </label>
                  <select
                    value={linkedId}
                    onChange={(e) => setLinkedId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#DCE6E4] rounded-xl font-mono"
                  >
                    <option value="">— Tanpa tautan tiket —</option>
                    {requests.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.id} · {r.instalasi}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#516663] mb-1">
                  Ringkasan Isi Dokumen
                </label>
                <textarea
                  rows={3}
                  value={ringkasan}
                  onChange={(e) => setRingkasan(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#DCE6E4] rounded-xl"
                />
              </div>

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
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer"
                >
                  Simpan ke Arsip Digital
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Archive Confirmation Modal (Super Admin & Sekretaris Only) */}
      {deleteTarget && canDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#1E2F2D]/50">
          <div className="w-full max-w-md bg-white rounded-[22px] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#C83E3B] text-white flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Trash2 className="w-4 h-4" />
                <span>Hapus Dokumen Arsip Digital</span>
              </h3>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-white/80 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-[#394E4B] leading-relaxed">
                Apakah Anda yakin ingin menghapus dokumen arsip ini secara permanen dari Firestore? Tindakan ini tidak dapat dibatalkan.
              </p>
              <div className="p-3.5 rounded-xl bg-[#F7FAF9] border border-[#DCE6E4] space-y-1 text-xs">
                <div className="font-mono font-bold text-[#3D5552]">
                  {deleteTarget.nomorDokumen}
                </div>
                <div className="font-semibold text-[#1E2F2D] leading-snug">
                  {deleteTarget.judul}
                </div>
                <div className="text-[11px] text-[#7B8E8B]">
                  {deleteTarget.kategori} · {deleteTarget.tingkatAkses} · {deleteTarget.unitTerkait}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl hover:bg-[#F7FAF9] disabled:opacity-40 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleConfirmDelete()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#C83E3B] rounded-xl hover:bg-[#991B1B] disabled:opacity-50 cursor-pointer"
                >
                  {deleting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  <span>{deleting ? 'Menghapus…' : 'Ya, Hapus Arsip'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
