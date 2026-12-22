import React, { useRef } from 'react';
import {
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  HardDriveDownload,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ArchiveDocument,
  BackupConfig,
  BackupSnapshot,
  LetterLog,
  MasterUnit,
  MeetingRoom,
  ROLES,
  RoomBooking,
  UnitRequest,
  UserAccount,
} from '../types';
import {
  exportAllRecapsWorkbookToExcel,
  exportRequestsToExcel,
} from '../utils/excelExport';

interface BackupSecurityModuleProps {
  requests: UnitRequest[];
  archives: ArchiveDocument[];
  letterLogs: LetterLog[];
  roomBookings: RoomBooking[];
  meetingRooms: MeetingRoom[];
  masterUnits: MasterUnit[];
  accounts?: UserAccount[];
  currentUser: UserAccount;
  snapshots: BackupSnapshot[];
  config: BackupConfig;
  onUpdateConfig: (next: BackupConfig) => void;
  onRunManualBackup: () => void;
  onRestoreSnapshot: (snapshot: BackupSnapshot) => void;
  onDeleteSnapshot: (id: string) => void;
  onImportCSV: (csvText: string, filename: string) => void;
  onResetDefaultCSV: () => void;
  onExportSuccess?: (msg: string) => void;
}

export const BackupSecurityModule: React.FC<BackupSecurityModuleProps> = ({
  requests,
  archives,
  letterLogs,
  roomBookings,
  meetingRooms,
  masterUnits,
  accounts,
  currentUser,
  snapshots,
  config,
  onUpdateConfig,
  onRunManualBackup,
  onRestoreSnapshot,
  onDeleteSnapshot,
  onImportCSV,
  onResetDefaultCSV,
  onExportSuccess,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const includeAccountsSheet = Boolean(accounts && accounts.length > 0);
  const masterSheetCount = includeAccountsSheet ? 10 : 9;

  const handleExportAllRecapsExcel = () => {
    const roleLabel =
      ROLES.find((r) => r.id === currentUser.role)?.label ?? currentUser.role;
    const { totalRows, sheetCount } = exportAllRecapsWorkbookToExcel({
      requests,
      archives,
      letterLogs,
      roomBookings,
      meetingRooms,
      masterUnits,
      accounts: includeAccountsSheet ? accounts : undefined,
      exportedBy: currentUser.namaLengkap,
      roleLabel,
    });
    onExportSuccess?.(
      `Rekap Lengkap RSUD (${sheetCount} sheet, ${totalRows} data) berhasil diunduh ke Excel (.xlsx).`
    );
  };

  const handleExportRequestsExcel = () => {
    const count = exportRequestsToExcel(requests, 'Semua_Pengajuan');
    onExportSuccess?.(
      `Rekap Pengajuan Unit (${count} baris) berhasil diunduh ke Excel (.xlsx).`
    );
  };

  const handleExportJSON = (snapshot?: BackupSnapshot) => {
    const data = snapshot
      ? snapshot
      : {
          exportedAt: new Date().toISOString(),
          application: 'SIM-SETDIR RSUD',
          requestCount: requests.length,
          archiveCount: archives.length,
          requests,
          archives,
        };
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = snapshot
      ? `${snapshot.id}_Backup.json`
      : `SIM-SETDIR_RSUD_FullBackup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCSVUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportCSV(reader.result, file.name);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1E2F2D]">
            Backup Data Otomatis, Pemulihan &amp; Ekspor
          </h1>
          <p className="text-sm text-[#516663] mt-0.5">
            Pengamanan berkala seluruh pengajuan unit, jejak audit validasi, dan registri arsip digital lengkap dengan verifikasi checksum integritas.
          </p>
        </div>

        <button
          type="button"
          onClick={onRunManualBackup}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <HardDriveDownload className="w-4 h-4 text-[#F4C74E]" />
          <span>Buat Snapshot Backup Sekarang</span>
        </button>
      </div>

      {/* Auto-Backup Configuration & Quick Export Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <section className="bg-white rounded-[22px] p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#1E2F2D]">
                Jadwal Backup Otomatis Terintegrasi
              </h2>
              <p className="text-xs text-[#7B8E8B] mt-0.5">
                Menyimpan titik pemulihan (restore point) berkala pada penyimpanan lokal serta mencerminkan jadwal trigger 23:00 WIB di Google Apps Script.
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-[#CA9A24] shrink-0" />
          </div>

          <div className="divide-y divide-[#EDF2F1] border border-[#E6EEEC] rounded-2xl overflow-hidden">
            <div className="p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-[#1E2F2D]">
                  Status Auto-Backup Sesi
                </div>
                <div className="text-[11px] text-[#7B8E8B]">
                  Otomatis merekam snapshot saat interval tercapai
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateConfig({ ...config, enabled: !config.enabled })}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-colors cursor-pointer whitespace-nowrap ${
                  config.enabled
                    ? 'bg-[#3D5552] text-[#F4C74E]'
                    : 'bg-[#EDF2F1] text-[#7B8E8B]'
                }`}
              >
                {config.enabled ? 'Aktif' : 'Nonaktif'}
              </button>
            </div>

            <div className="p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-semibold text-[#1E2F2D]">Interval Snapshot Lokal</div>
                <div className="text-[11px] text-[#7B8E8B]">
                  Pada Google Drive Apps Script: Harian pukul 23:00 WIB
                </div>
              </div>
              <select
                aria-label="Interval backup"
                value={config.intervalMinutes}
                onChange={(e) =>
                  onUpdateConfig({ ...config, intervalMinutes: Number(e.target.value) })
                }
                className="px-3 py-1.5 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl font-mono"
              >
                <option value={5}>Setiap 5 menit</option>
                <option value={15}>Setiap 15 menit</option>
                <option value={30}>Setiap 30 menit</option>
                <option value={60}>Setiap 60 menit</option>
              </select>
            </div>

            <div className="p-4 flex items-center justify-between gap-4 text-xs bg-[#F7FAF9]">
              <span className="text-[#516663]">Backup Terakhir Tercatat</span>
              <span className="font-mono tabular-nums font-semibold text-[#1E2F2D]">
                {config.lastRunAt || 'Belum pernah dijalankan'}
              </span>
            </div>
          </div>
        </section>

        <section className="bg-white rounded-[22px] p-6 space-y-4 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#1E2F2D]">
              Ekspor Rekap Excel (.xlsx) &amp; Sinkronisasi Data
            </h2>
            <p className="text-xs text-[#7B8E8B] mt-0.5">
              Unduh seluruh rekap operasional RSUD dalam satu berkas Excel multi-sheet yang rapi atau ekspor cadangan JSON utuh.
            </p>
          </div>

          <div className="space-y-3">
            {/* Master Multi-Sheet Excel Export */}
            <button
              type="button"
              onClick={handleExportAllRecapsExcel}
              className="w-full p-4 bg-[#3D5552] hover:bg-[#2E423F] text-white rounded-2xl text-left transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <FileSpreadsheet className="w-4 h-4 text-[#F4C74E] shrink-0" />
                  <span>Unduh Semua Rekap RSUD (.xlsx Multi-Sheet)</span>
                </div>
                <span className="text-[11px] font-mono tabular-nums font-bold text-[#F4C74E] whitespace-nowrap shrink-0">
                  {masterSheetCount} Sheet
                </span>
              </div>
              <p className="text-[11px] text-[#DCE7E6] mt-1.5 leading-relaxed">
                Mencakup Ringkasan, Pengajuan ({requests.length}), Analitik, Arsip ({archives.length}), Ekspedisi Surat ({letterLogs.length}), Booking Ruangan ({roomBookings.length}), Master Ruangan ({meetingRooms.length}), Master Unit ({masterUnits.length})
                {includeAccountsSheet && accounts
                  ? `, dan Daftar Akun (${accounts.length}, tanpa sandi)`
                  : ''}.
              </p>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={requests.length === 0}
                onClick={handleExportRequestsExcel}
                className="p-4 border border-[#DCE6E4] rounded-2xl text-left hover:border-[#CA9A24] hover:bg-[#FBF5E6]/40 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#1E2F2D]">
                  <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
                  <span>Ekspor Pengajuan (.xlsx)</span>
                </div>
                <p className="text-[11px] text-[#516663] mt-1.5 leading-relaxed">
                  Berisi {requests.length} baris pengajuan unit lengkap dengan validasi &amp; disposisi.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleExportJSON()}
                className="p-4 border border-[#DCE6E4] rounded-2xl text-left hover:border-[#3D5552] hover:bg-[#F4F7F6] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-[#1E2F2D]">
                  <FileJson className="w-4 h-4 text-[#3D5552]" />
                  <span>Ekspor Cadangan JSON Utuh</span>
                </div>
                <p className="text-[11px] text-[#516663] mt-1.5 leading-relaxed">
                  Mencakup seluruh pengajuan, riwayat audit trail, dan {archives.length} arsip digital.
                </p>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E6EEEC] flex flex-wrap items-center justify-between gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleCSVUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#1E2F2D] border border-[#DCE6E4] rounded-xl bg-white hover:bg-[#F4F7F6] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#CA9A24]" />
              <span>Impor CSV Baru dari Google Form</span>
            </button>
            <button
              type="button"
              onClick={onResetDefaultCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#7B8E8B] hover:text-[#C83E3B] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Muat Ulang Data CSV Awal (25 Baris)</span>
            </button>
          </div>
        </section>
      </div>

      {/* Snapshot History Table */}
      <section className="bg-white rounded-[22px] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EEEC] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#CA9A24]" />
            <h2 className="text-sm font-bold text-[#1E2F2D]">
              Riwayat Snapshot Backup &amp; Titik Pemulihan ({snapshots.length})
            </h2>
          </div>
          <span className="text-xs text-[#7B8E8B]">
            Retensi maksimum: {config.maxSnapshots} snapshot
          </span>
        </div>

        {snapshots.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#7B8E8B]">
            Belum ada snapshot tersimpan. Klik tombol Buat Snapshot Backup Sekarang untuk membuat titik pemulihan pertama.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F7FAF9] border-b border-[#E6EEEC] text-[#516663]">
                  <th className="py-3.5 px-6 font-semibold">ID Snapshot</th>
                  <th className="py-3.5 px-4 font-semibold">Waktu Pembuatan</th>
                  <th className="py-3.5 px-4 font-semibold">Pemicu</th>
                  <th className="py-3.5 px-4 font-semibold text-right">Data Tercakup</th>
                  <th className="py-3.5 px-4 font-semibold">Checksum Integritas</th>
                  <th className="py-3.5 px-6 font-semibold text-right">Aksi Pemulihan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F1]">
                {snapshots.map((snap) => (
                  <tr key={snap.id} className="hover:bg-[#F7FAF9]">
                    <td className="py-3.5 px-6 font-mono font-bold tabular-nums text-[#3D5552]">
                      {snap.id}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-[#516663]">
                      {snap.createdAt}
                    </td>
                    <td className="py-3.5 px-4 text-[#1E2F2D] font-medium">{snap.trigger}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#516663]">
                      {snap.requestCount} tiket · {snap.archiveCount} arsip · {snap.sizeKb} KB
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[11px] font-semibold text-[#B5871B]">
                      {snap.checksum}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onRestoreSnapshot(snap)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#3D5552] rounded-lg hover:bg-[#2E423F] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3 text-[#F4C74E]" />
                          <span>Pulihkan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportJSON(snap)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-lg bg-white hover:text-[#1E2F2D] cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>JSON</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteSnapshot(snap.id)}
                          aria-label={`Hapus snapshot ${snap.id}`}
                          className="p-1.5 text-[#9FB2AF] hover:text-[#C83E3B] cursor-pointer"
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
        )}
      </section>
    </div>
  );
};
