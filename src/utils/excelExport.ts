import * as XLSX from 'xlsx';
import {
  ArchiveDocument,
  BIDANG_LIST,
  BudgetTarget,
  IssueCategory,
  LetterLog,
  MasterUnit,
  MeetingRoom,
  resolveDirectorRouting,
  ROLES,
  RoomBooking,
  STAGE_META,
  UnitRequest,
  UserAccount,
} from '../types';

const FORMULA_INJECTION_REGEX = /^[=+\-@\t\r]/;

function sanitizeExcelCell(value: unknown): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'boolean') {
    return value ? 'Ya' : 'Tidak';
  }
  const str = String(value).replace(/\r\n/g, '\n').trim();
  if (!str) return '';
  if (FORMULA_INJECTION_REGEX.test(str)) {
    return `'${str}`;
  }
  return str;
}

function sanitizeSheetName(name: string, usedNames: Set<string>): string {
  const cleaned = name
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet';

  let candidate = cleaned;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` ${counter}`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function getLocalDateStamp(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getExportTimestampLabel(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function slugifyFilenamePart(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

function buildAutoStyledSheet(
  headers: string[],
  rows: unknown[][]
): XLSX.WorkSheet {
  const sanitizedHeaders = headers.map((h) => sanitizeExcelCell(h));
  const sanitizedRows = rows.map((row) =>
    row.map((cell) => sanitizeExcelCell(cell))
  );

  const aoa: (string | number)[][] = [sanitizedHeaders, ...sanitizedRows];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  const colCount = headers.length;
  const colWidths: XLSX.ColInfo[] = [];

  for (let c = 0; c < colCount; c += 1) {
    let maxLen = String(sanitizedHeaders[c] ?? '').length;
    for (let r = 0; r < sanitizedRows.length; r += 1) {
      const cellStr = String(sanitizedRows[r]?.[c] ?? '');
      const longestLine = cellStr
        .split('\n')
        .reduce((acc, line) => Math.max(acc, line.length), 0);
      if (longestLine > maxLen) {
        maxLen = longestLine;
      }
    }
    colWidths.push({
      wch: Math.min(54, Math.max(11, maxLen + 3)),
    });
  }

  ws['!cols'] = colWidths;

  if (colCount > 0 && sanitizedRows.length > 0) {
    ws['!autofilter'] = {
      ref: XLSX.utils.encode_range({
        s: { r: 0, c: 0 },
        e: { r: sanitizedRows.length, c: colCount - 1 },
      }),
    };
  }

  return ws;
}

function appendSheet(
  wb: XLSX.WorkBook,
  usedNames: Set<string>,
  sheetName: string,
  headers: string[],
  rows: unknown[][]
): void {
  const safeName = sanitizeSheetName(sheetName, usedNames);
  const ws = buildAutoStyledSheet(headers, rows);
  XLSX.utils.book_append_sheet(wb, ws, safeName);
}

function downloadWorkbook(wb: XLSX.WorkBook, baseFilename: string): void {
  const safeFilename = baseFilename.endsWith('.xlsx')
    ? baseFilename
    : `${baseFilename}.xlsx`;
  XLSX.writeFile(wb, safeFilename, { compression: true });
}

function formatRoutingLabel(req: UnitRequest): string {
  const routing = resolveDirectorRouting(req);
  if (routing === 'PERLU_KEPUTUSAN') return 'Perlu Keputusan Direktur';
  if (routing === 'CUKUP_DIKETAHUI') return 'Cukup Diketahui Direktur';
  return 'Belum Ditentukan';
}

function buildRequestsSheetData(requests: UnitRequest[]): {
  headers: string[];
  rows: unknown[][];
} {
  const headers = [
    'No',
    'ID Tiket',
    'Tanggal',
    'Timestamp',
    'Instalasi / Unit',
    'Seksi / Sub Bagian',
    'Bidang / Bagian',
    'Pelapor',
    'Jabatan',
    'Kategori Isu',
    'Prioritas',
    'Target Anggaran',
    'Tahap Validasi',
    'Arah Direktur',
    'Kendala Lapangan',
    'Kebutuhan / Usulan',
    'Nama Kasi',
    'Masukan Kasi',
    'Nama Kabid',
    'Masukan Kabid',
    'Catatan Sekretaris',
    'Keputusan Direktur',
    'Disposisi Direktur',
  ];

  const rows = requests.map((r, idx) => [
    idx + 1,
    r.id,
    r.tanggal || '—',
    r.timestamp || '—',
    r.instalasi,
    r.seksi || '—',
    r.bidang,
    r.pelapor,
    r.jabatan || '—',
    r.kategori,
    r.prioritas,
    r.targetAnggaran,
    STAGE_META[r.stage]?.label ?? r.stage,
    formatRoutingLabel(r),
    r.kendala,
    r.kebutuhan,
    r.namaKasi || '—',
    r.masukanKasi || '—',
    r.namaKabid || '—',
    r.masukanKabid || '—',
    r.catatanSekretaris || '—',
    r.keputusanDirektur || '—',
    r.disposisiDirektur || '—',
  ]);

  return { headers, rows };
}

function buildAnalyticsSheetsData(requests: UnitRequest[]) {
  const total = requests.length;
  const uniqueUnits = new Set(requests.map((r) => r.instalasi)).size;
  const criticalCount = requests.filter((r) => r.prioritas === 'Kritis').length;
  const directorAgenda = requests.filter((r) => r.butuhKebijakanDirektur);
  const completedCount = requests.filter(
    (r) => r.stage === 'DISPOSISI_DIREKTUR' || r.stage === 'SELESAI'
  ).length;
  const waitingKasiCount = requests.filter(
    (r) => r.stage === 'DIAJUKAN_UNIT'
  ).length;
  const waitingKabidCount = requests.filter(
    (r) => r.stage === 'ANALISIS_KASI'
  ).length;
  const waitingSekretarisCount = requests.filter(
    (r) => r.stage === 'VALIDASI_KABID'
  ).length;
  const completionPct =
    total > 0 ? Math.round((completedCount / total) * 100) : 0;

  const kpiHeaders = ['Indikator Kinerja', 'Nilai', 'Keterangan'];
  const kpiRows: unknown[][] = [
    ['Tanggal Ekspor', getExportTimestampLabel(), 'Rekap analitik kebijakan SIM-SETDIR RSUD'],
    ['Total Pengajuan Tercakup', total, 'Sesuai ruang lingkup peran dan filter aktif'],
    ['Total Unit / Instalasi Terdampak', uniqueUnits, 'Jumlah instalasi unik yang mengajukan'],
    ['Isu Prioritas Kritis', criticalCount, 'Memerlukan perhatian dan eskalasi segera'],
    ['Agenda Kebijakan Direktur', directorAgenda.length, 'Butuh keputusan atau regulasi Direktur RSUD'],
    ['Sudah Disposisi / Selesai', completedCount, `${completionPct}% dari total pengajuan`],
    ['Menunggu Analisis Kasi', waitingKasiCount, 'Tahap awal validasi teknis'],
    ['Menunggu Validasi Kabid', waitingKabidCount, 'Tahap validasi tingkat bidang'],
    ['Menunggu Verifikasi Sekretaris', waitingSekretarisCount, 'Siap ditelaah Sekretaris Direktur'],
  ];

  const categories: IssueCategory[] = [
    'Alkes & Medis',
    'SIM RS & IT',
    'SDM & Kompetensi',
    'Sarpras & Fasilitas',
    'SOP & Kebijakan',
    'Farmasi & Logistik',
  ];
  const categoryHeaders = ['Kategori Isu', 'Jumlah Pengajuan', 'Persentase (%)'];
  const categoryRows = categories
    .map((cat) => {
      const count = requests.filter((r) => r.kategori === cat).length;
      const pct = total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0;
      return [cat, count, pct];
    })
    .filter((row) => (row[1] as number) > 0)
    .sort((a, b) => (b[1] as number) - (a[1] as number));

  const budgets: BudgetTarget[] = [
    'Anggaran 2026',
    'RBA 2027',
    'Non-Anggaran / SOP',
    'Evaluasi Anggaran',
  ];
  const budgetHeaders = ['Target Anggaran', 'Jumlah Pengajuan', 'Persentase (%)'];
  const budgetRows = budgets
    .map((b) => {
      const count = requests.filter((r) => r.targetAnggaran === b).length;
      const pct = total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0;
      return [b, count, pct];
    })
    .filter((row) => (row[1] as number) > 0)
    .sort((a, b) => (b[1] as number) - (a[1] as number));

  const bidangSet = new Set<string>([
    ...BIDANG_LIST,
    ...requests.map((r) => r.bidang).filter(Boolean),
  ]);
  const bidangHeaders = [
    'Bidang / Bagian',
    'Total Pengajuan',
    'Prioritas Kritis',
    'Agenda Direktur',
    'Disposisi / Selesai',
    'Menunggu Kasi',
  ];
  const bidangRows = Array.from(bidangSet)
    .map((bidang) => {
      const list = requests.filter((r) => r.bidang === bidang);
      return [
        bidang,
        list.length,
        list.filter((r) => r.prioritas === 'Kritis').length,
        list.filter((r) => r.butuhKebijakanDirektur).length,
        list.filter((r) => r.stage === 'DISPOSISI_DIREKTUR' || r.stage === 'SELESAI').length,
        list.filter((r) => r.stage === 'DIAJUKAN_UNIT').length,
      ];
    })
    .filter((row) => (row[1] as number) > 0)
    .sort((a, b) => (b[1] as number) - (a[1] as number));

  const clusterDefs = [
    {
      title: 'Gangguan Server & Aplikasi SIM RS NUHA',
      match: (r: UnitRequest) =>
        `${r.kendala} ${r.kebutuhan}`.toLowerCase().includes('nuha') ||
        r.kategori === 'SIM RS & IT',
      recommendation:
        'Audit infrastruktur server NUHA, pengadaan UPS sentral/per lantai, dan percepatan bridging alat medis (LIS/PACS).',
    },
    {
      title: 'Pemeliharaan & Kalibrasi Alat Medis / IPSRS',
      match: (r: UnitRequest) =>
        r.kategori === 'Alkes & Medis' ||
        `${r.kendala} ${r.kebutuhan}`.toLowerCase().includes('ventilator') ||
        `${r.kendala} ${r.kebutuhan}`.toLowerCase().includes('kalibrasi'),
      recommendation:
        'Bentuk tim respon cepat IPSRS, alokasi kontrak servis berkala 2026 untuk alat penunjang hidup, dan usulan penggantian alat di RBA 2027.',
    },
    {
      title: 'Kekurangan & Kompetensi SDM Klinis',
      match: (r: UnitRequest) => r.kategori === 'SDM & Kompetensi',
      recommendation:
        'Laksanakan Analisis Beban Kerja (ABK), rekrutmen/redistribusi perawat, TTK, dan diklat pelatihan kritis (PICU/NICU/BTCLS).',
    },
    {
      title: 'Renovasi Gedung, Pipa, AC & Listrik/UPS',
      match: (r: UnitRequest) => r.kategori === 'Sarpras & Fasilitas',
      recommendation:
        'Prioritaskan perbaikan kebocoran air, perbaikan ruang OK/Rawat Inap/Dapur Gizi pada anggaran pemeliharaan 2026.',
    },
    {
      title: 'Standarisasi SOP, Kebijakan & Regulasi',
      match: (r: UnitRequest) =>
        r.kategori === 'SOP & Kebijakan' || r.butuhKebijakanDirektur,
      recommendation:
        'Tetapkan Kepdir/SOP operasional terkait jadwal DPJP PONEK, kunci depo Farmasi IGD, pemusnahan limbah, dan pedoman tarif.',
    },
  ];

  const clusterHeaders = [
    'Klaster Isu Sistemik',
    'Jumlah Tiket',
    'Jumlah Unit Terdampak',
    'Daftar Unit Terdampak',
    'Rekomendasi Strategis',
  ];
  const clusterRows = clusterDefs
    .map((def) => {
      const matched = requests.filter(def.match);
      const units = Array.from(new Set(matched.map((m) => m.instalasi)));
      return [
        def.title,
        matched.length,
        units.length,
        units.join(', ') || '—',
        def.recommendation,
      ];
    })
    .filter((row) => (row[1] as number) > 0)
    .sort((a, b) => (b[1] as number) - (a[1] as number));

  const agendaHeaders = [
    'No',
    'ID Tiket',
    'Instalasi / Unit',
    'Bidang / Bagian',
    'Prioritas',
    'Kategori',
    'Target Anggaran',
    'Tahap Validasi',
    'Kendala',
    'Kebutuhan',
    'Catatan Sekretaris',
    'Keputusan Direktur',
    'Disposisi Direktur',
  ];
  const agendaRows = directorAgenda.map((r, idx) => [
    idx + 1,
    r.id,
    r.instalasi,
    r.bidang,
    r.prioritas,
    r.kategori,
    r.targetAnggaran,
    STAGE_META[r.stage]?.label ?? r.stage,
    r.kendala,
    r.kebutuhan,
    r.catatanSekretaris || '—',
    r.keputusanDirektur || '—',
    r.disposisiDirektur || '—',
  ]);

  return {
    kpiHeaders,
    kpiRows,
    clusterHeaders,
    clusterRows,
    bidangHeaders,
    bidangRows,
    categoryHeaders,
    categoryRows,
    budgetHeaders,
    budgetRows,
    agendaHeaders,
    agendaRows,
  };
}

function buildArchivesSheetData(archives: ArchiveDocument[]): {
  headers: string[];
  rows: unknown[][];
} {
  const headers = [
    'No',
    'ID Arsip',
    'Nomor Dokumen',
    'Judul Dokumen',
    'Kategori',
    'Status Dokumen',
    'Tingkat Akses',
    'Unit Terkait',
    'Tanggal Terbit',
    'Penanggung Jawab',
    'Tiket Terkait',
    'Ukuran File',
    'Ringkasan',
  ];

  const rows = archives.map((doc, idx) => [
    idx + 1,
    doc.id,
    doc.nomorDokumen,
    doc.judul,
    doc.kategori,
    doc.statusDokumen,
    doc.tingkatAkses,
    doc.unitTerkait,
    doc.tanggalTerbit,
    doc.penanggungJawab,
    doc.linkedRequestIds.join(', ') || '—',
    doc.ukuranFile || '—',
    doc.ringkasan,
  ]);

  return { headers, rows };
}

function buildLetterLogsSheetData(logs: LetterLog[]): {
  headers: string[];
  rows: unknown[][];
} {
  const headers = [
    'No',
    'Kode Antrian',
    'Status Ekspedisi',
    'Urgensi',
    'Perihal / No. Surat',
    'Tgl Masuk Surat',
    'Nama Pengaju',
    'Unit Pengaju',
    'Seksi Pengaju',
    'Bidang Pengaju',
    'TTD Pengaju',
    'Waktu Catat Masuk',
    'Tgl Diberikan Surat',
    'Nama Penerima',
    'Unit Penerima',
    'Seksi Penerima',
    'Bidang Penerima',
    'TTD Penerima',
    'Waktu Serah-Terima',
    'Catatan Penyerahan',
  ];

  const rows = logs.map((l, idx) => [
    idx + 1,
    l.kodeAntrian,
    l.status === 'DISERAHKAN_KE_UNIT'
      ? 'Diserahkan ke Unit'
      : 'Menunggu Serah-Terima',
    l.urgensi,
    l.perihal || '—',
    l.tglMasukSurat || '—',
    l.namaPengaju,
    l.unitPengaju,
    l.seksiPengaju || '—',
    l.bidangPengaju || '—',
    l.ttdPengajuDataUrl ? 'Sudah TTD' : 'Belum TTD',
    l.submittedAtLabel || '—',
    l.tglDiberikanSurat || '—',
    l.namaPenerima || '—',
    l.unitPenerima || '—',
    l.seksiPenerima || '—',
    l.bidangPenerima || '—',
    l.ttdPenerimaDataUrl ? 'Sudah TTD' : 'Belum TTD',
    l.handedOverAtLabel || '—',
    l.catatanPenyerahan || '—',
  ]);

  return { headers, rows };
}

function buildRoomBookingsSheetData(bookings: RoomBooking[]): {
  headers: string[];
  rows: unknown[][];
} {
  const headers = [
    'No',
    'ID Booking',
    'Tanggal',
    'Jam Mulai',
    'Jam Selesai',
    'Durasi (Menit)',
    'Nama Ruangan',
    'Judul Kegiatan',
    'Unit / Penyelenggara',
    'PIC / Penanggung Jawab',
    'Jumlah Peserta',
    'Status',
    'Catatan',
    'Alasan Pembatalan',
    'Dipesan Oleh',
    'Waktu Dibuat',
  ];

  const rows = bookings.map((b, idx) => [
    idx + 1,
    b.id,
    b.tanggal,
    b.jamMulai,
    b.jamSelesai,
    Math.max(0, (b.endMinutes || 0) - (b.startMinutes || 0)),
    b.roomName,
    b.judulKegiatan,
    b.penyelenggara,
    b.picNama,
    b.jumlahPeserta || 0,
    b.status === 'TERJADWAL' ? 'Terjadwal' : 'Dibatalkan',
    b.catatan || '—',
    b.alasanBatal || '—',
    b.createdByName || '—',
    b.createdAtLabel || '—',
  ]);

  return { headers, rows };
}

function buildMeetingRoomsSheetData(rooms: MeetingRoom[]): {
  headers: string[];
  rows: unknown[][];
} {
  const headers = [
    'No',
    'ID Ruangan',
    'Nama Ruangan',
    'Lokasi',
    'Kapasitas (Orang)',
    'Deskripsi',
    'Status Ruangan',
    'Urutan Tampil',
  ];

  const rows = rooms.map((r, idx) => [
    idx + 1,
    r.id,
    r.namaRuangan,
    r.lokasi || '—',
    r.kapasitas,
    r.deskripsi || '—',
    r.active ? 'Aktif' : 'Nonaktif',
    r.sortOrder,
  ]);

  return { headers, rows };
}

function buildAccountsSheetData(accounts: UserAccount[]): {
  headers: string[];
  rows: unknown[][];
} {
  const headers = [
    'No',
    'Username',
    'Email Auth',
    'Nama Lengkap',
    'Jabatan',
    'Kode Peran',
    'Label Peran',
    'Ruang Lingkup Unit',
    'Ruang Lingkup Seksi',
    'Ruang Lingkup Bidang',
    'Status Akun',
    'Tanggal Dibuat',
  ];

  const rows = accounts.map((acc, idx) => {
    const roleLabel =
      ROLES.find((r) => r.id === acc.role)?.label ?? acc.role;
    return [
      idx + 1,
      acc.username,
      acc.email || '—',
      acc.namaLengkap,
      acc.jabatan,
      acc.role,
      roleLabel,
      acc.unitScope === 'ALL' ? 'Semua Unit' : acc.unitScope,
      !acc.seksiScope || acc.seksiScope === 'ALL'
        ? 'Semua Seksi'
        : acc.seksiScope,
      acc.bidangScope === 'ALL' ? 'Semua Bidang' : acc.bidangScope,
      acc.active ? 'Aktif' : 'Nonaktif',
      acc.createdAt || '—',
    ];
  });

  return { headers, rows };
}

function buildMasterUnitsSheetData(units: MasterUnit[]): {
  headers: string[];
  rows: unknown[][];
} {
  const headers = [
    'No',
    'ID Unit',
    'Nama Unit / Instalasi',
    'Seksi / Sub Bagian',
    'Bidang / Bagian',
  ];

  const rows = units.map((u, idx) => [
    idx + 1,
    u.id,
    u.namaUnit,
    u.seksi,
    u.bidang,
  ]);

  return { headers, rows };
}

// ============================================================================
// PUBLIC MODULE EXCEL EXPORTERS (.xlsx)
// ============================================================================

export function exportRequestsToExcel(
  requests: UnitRequest[],
  filenameSuffix?: string
): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const { headers, rows } = buildRequestsSheetData(requests);
  appendSheet(wb, usedNames, 'Pengajuan Unit', headers, rows);

  const suffix = filenameSuffix ? `_${slugifyFilenamePart(filenameSuffix)}` : '';
  downloadWorkbook(
    wb,
    `SIM-SETDIR_Pengajuan_Unit${suffix}_${getLocalDateStamp()}.xlsx`
  );
  return requests.length;
}

export interface SecretaryRecapSummary {
  tabLabel: string;
  pendingCount: number;
  needDecisionCount: number;
  unansweredCount: number;
  infoOnlyCount: number;
  roleLabel: string;
  bidangFilter: string;
}

export function exportSecretaryRecapToExcel(
  activeList: UnitRequest[],
  summary: SecretaryRecapSummary
): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  appendSheet(
    wb,
    usedNames,
    'Ringkasan Eksekutif',
    ['Parameter Rekap', 'Nilai'],
    [
      ['Tanggal Ekspor', getExportTimestampLabel()],
      ['Tampilan / Tab Aktif', summary.tabLabel],
      ['Filter Bidang', summary.bidangFilter === 'ALL' ? 'Semua Bidang / Bagian' : summary.bidangFilter],
      ['Peran Pengekspor', summary.roleLabel],
      ['Jumlah Baris Diekspor', activeList.length],
      ['Total Menunggu Telaah Sekretaris', summary.pendingCount],
      ['Total Agenda Perlu Keputusan Direktur', summary.needDecisionCount],
      ['Agenda Direktur Belum Diputuskan', summary.unansweredCount],
      ['Total Selesai (Cukup Diketahui Direktur)', summary.infoOnlyCount],
    ]
  );

  const { headers, rows } = buildRequestsSheetData(activeList);
  appendSheet(wb, usedNames, 'Daftar Agenda Tinjauan', headers, rows);

  const tabSlug = slugifyFilenamePart(summary.tabLabel);
  downloadWorkbook(
    wb,
    `SIM-SETDIR_Rekap_Tinjauan_${tabSlug}_${getLocalDateStamp()}.xlsx`
  );
  return activeList.length;
}

export function exportAnalyticsToExcel(requests: UnitRequest[]): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const analytics = buildAnalyticsSheetsData(requests);
  const fullData = buildRequestsSheetData(requests);

  appendSheet(wb, usedNames, 'Ringkasan KPI', analytics.kpiHeaders, analytics.kpiRows);
  appendSheet(wb, usedNames, 'Klaster Sistemik', analytics.clusterHeaders, analytics.clusterRows);
  appendSheet(wb, usedNames, 'Per Bidang & Bagian', analytics.bidangHeaders, analytics.bidangRows);
  appendSheet(wb, usedNames, 'Per Kategori Isu', analytics.categoryHeaders, analytics.categoryRows);
  appendSheet(wb, usedNames, 'Per Target Anggaran', analytics.budgetHeaders, analytics.budgetRows);
  appendSheet(wb, usedNames, 'Agenda Direktur', analytics.agendaHeaders, analytics.agendaRows);
  appendSheet(wb, usedNames, 'Data Pengajuan', fullData.headers, fullData.rows);

  downloadWorkbook(
    wb,
    `SIM-SETDIR_Analitik_Kebijakan_${getLocalDateStamp()}.xlsx`
  );
  return requests.length;
}

export function exportArchivesToExcel(archives: ArchiveDocument[]): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const { headers, rows } = buildArchivesSheetData(archives);
  appendSheet(wb, usedNames, 'Arsip Digital', headers, rows);

  downloadWorkbook(
    wb,
    `SIM-SETDIR_Arsip_Digital_${getLocalDateStamp()}.xlsx`
  );
  return archives.length;
}

export function exportLetterLogsToExcel(logs: LetterLog[]): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const { headers, rows } = buildLetterLogsSheetData(logs);
  appendSheet(wb, usedNames, 'Ekspedisi Arsip Surat', headers, rows);

  downloadWorkbook(
    wb,
    `SIM-SETDIR_Ekspedisi_Surat_${getLocalDateStamp()}.xlsx`
  );
  return logs.length;
}

export function exportRoomBookingsToExcel(
  bookings: RoomBooking[],
  contextLabel?: string
): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const { headers, rows } = buildRoomBookingsSheetData(bookings);
  appendSheet(wb, usedNames, 'Booking Ruangan', headers, rows);

  const suffix = contextLabel ? `_${slugifyFilenamePart(contextLabel)}` : '';
  downloadWorkbook(
    wb,
    `SIM-SETDIR_Booking_Ruangan${suffix}_${getLocalDateStamp()}.xlsx`
  );
  return bookings.length;
}

export function exportMeetingRoomsToExcel(rooms: MeetingRoom[]): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const { headers, rows } = buildMeetingRoomsSheetData(rooms);
  appendSheet(wb, usedNames, 'Master Ruangan', headers, rows);

  downloadWorkbook(
    wb,
    `SIM-SETDIR_Master_Ruangan_${getLocalDateStamp()}.xlsx`
  );
  return rooms.length;
}

export function exportAccountsToExcel(accounts: UserAccount[]): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const { headers, rows } = buildAccountsSheetData(accounts);
  appendSheet(wb, usedNames, 'Daftar Akun RSUD', headers, rows);

  downloadWorkbook(
    wb,
    `SIM-SETDIR_Daftar_Akun_${getLocalDateStamp()}.xlsx`
  );
  return accounts.length;
}

export function exportMasterUnitsToExcel(units: MasterUnit[]): number {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();
  const { headers, rows } = buildMasterUnitsSheetData(units);
  appendSheet(wb, usedNames, 'Master Unit RSUD', headers, rows);

  downloadWorkbook(
    wb,
    `SIM-SETDIR_Master_Unit_${getLocalDateStamp()}.xlsx`
  );
  return units.length;
}

export interface MasterRecapBundle {
  requests: UnitRequest[];
  archives: ArchiveDocument[];
  letterLogs: LetterLog[];
  roomBookings: RoomBooking[];
  meetingRooms: MeetingRoom[];
  masterUnits: MasterUnit[];
  accounts?: UserAccount[];
  exportedBy: string;
  roleLabel: string;
}

export function exportAllRecapsWorkbookToExcel(
  bundle: MasterRecapBundle
): { totalRows: number; sheetCount: number } {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set<string>();

  const includeAccounts =
    Array.isArray(bundle.accounts) && bundle.accounts.length > 0;

  const summaryRows: unknown[][] = [
    ['Aplikasi', 'SIM-SETDIR RSUD', 'Sistem Informasi Manajemen & Sekretariat Direktur'],
    ['Waktu Ekspor', getExportTimestampLabel(), 'Format Microsoft Excel (.xlsx) Multi-Sheet'],
    ['Diekspor Oleh', bundle.exportedBy, bundle.roleLabel],
    ['Pengajuan Unit', bundle.requests.length, 'Sheet: Pengajuan Unit'],
    ['Analitik Kebijakan', bundle.requests.length, 'Sheet: Ringkasan Analitik & Klaster Sistemik'],
    ['Arsip Digital', bundle.archives.length, 'Sheet: Arsip Digital'],
    ['Ekspedisi Arsip Surat', bundle.letterLogs.length, 'Sheet: Ekspedisi Surat (TTD tervalidasi tanpa gambar mentah)'],
    ['Booking Ruangan', bundle.roomBookings.length, 'Sheet: Booking Ruangan'],
    ['Master Ruangan', bundle.meetingRooms.length, 'Sheet: Master Ruangan'],
    ['Master Unit & Instalasi', bundle.masterUnits.length, 'Sheet: Master Unit'],
  ];
  if (includeAccounts && bundle.accounts) {
    summaryRows.push([
      'Daftar Akun Pengguna',
      bundle.accounts.length,
      'Sheet: Daftar Akun (tanpa kata sandi)',
    ]);
  }

  appendSheet(
    wb,
    usedNames,
    'Ringkasan RSUD',
    ['Modul / Metadata', 'Jumlah / Nilai', 'Keterangan'],
    summaryRows
  );

  const reqData = buildRequestsSheetData(bundle.requests);
  appendSheet(wb, usedNames, 'Pengajuan Unit', reqData.headers, reqData.rows);

  const analytics = buildAnalyticsSheetsData(bundle.requests);
  appendSheet(
    wb,
    usedNames,
    'Ringkasan Analitik',
    analytics.kpiHeaders,
    analytics.kpiRows
  );
  appendSheet(
    wb,
    usedNames,
    'Klaster Sistemik',
    analytics.clusterHeaders,
    analytics.clusterRows
  );

  const arcData = buildArchivesSheetData(bundle.archives);
  appendSheet(wb, usedNames, 'Arsip Digital', arcData.headers, arcData.rows);

  const letData = buildLetterLogsSheetData(bundle.letterLogs);
  appendSheet(wb, usedNames, 'Ekspedisi Surat', letData.headers, letData.rows);

  const bkgData = buildRoomBookingsSheetData(bundle.roomBookings);
  appendSheet(wb, usedNames, 'Booking Ruangan', bkgData.headers, bkgData.rows);

  const roomData = buildMeetingRoomsSheetData(bundle.meetingRooms);
  appendSheet(wb, usedNames, 'Master Ruangan', roomData.headers, roomData.rows);

  const unitData = buildMasterUnitsSheetData(bundle.masterUnits);
  appendSheet(wb, usedNames, 'Master Unit', unitData.headers, unitData.rows);

  if (includeAccounts && bundle.accounts) {
    const accData = buildAccountsSheetData(bundle.accounts);
    appendSheet(wb, usedNames, 'Daftar Akun', accData.headers, accData.rows);
  }

  downloadWorkbook(
    wb,
    `SIM-SETDIR_RSUD_Rekap_Lengkap_${getLocalDateStamp()}.xlsx`
  );

  const totalRows =
    bundle.requests.length +
    bundle.archives.length +
    bundle.letterLogs.length +
    bundle.roomBookings.length +
    bundle.meetingRooms.length +
    bundle.masterUnits.length +
    (includeAccounts && bundle.accounts ? bundle.accounts.length : 0);

  return {
    totalRows,
    sheetCount: wb.SheetNames.length,
  };
}
