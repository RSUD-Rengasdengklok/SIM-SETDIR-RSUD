export type UserRole =
  | 'SUPER_ADMIN'
  | 'UNIT'
  | 'STAF_UNIT'
  | 'STAF_MANAJEMEN'
  | 'KASI'
  | 'KABID'
  | 'SEKRETARIS'
  | 'DIREKTUR';

export type ValidationStage =
  | 'DIAJUKAN_UNIT'
  | 'ANALISIS_KASI'
  | 'VALIDASI_KABID'
  | 'VERIFIKASI_SEKRETARIS'
  | 'DISPOSISI_DIREKTUR'
  | 'SELESAI';

export type IssueCategory =
  | 'Alkes & Medis'
  | 'SIM RS & IT'
  | 'SDM & Kompetensi'
  | 'Sarpras & Fasilitas'
  | 'SOP & Kebijakan'
  | 'Farmasi & Logistik';

export type BudgetTarget =
  | 'Anggaran 2026'
  | 'RBA 2027'
  | 'Non-Anggaran / SOP'
  | 'Evaluasi Anggaran';

export type PriorityLevel = 'Kritis' | 'Tinggi' | 'Sedang';

export type DirectorRoutingStatus =
  | 'BELUM_DITENTUKAN'
  | 'PERLU_KEPUTUSAN'
  | 'CUKUP_DIKETAHUI';

export type NavSection =
  | 'ikhtisar'
  | 'rekap_sekretaris'
  | 'input_pengajuan'
  | 'analitik'
  | 'arsip'
  | 'ekspedisi_surat'
  | 'booking_ruangan'
  | 'backup'
  | 'kelola_akun'
  | 'blueprint';

export interface MasterUnit {
  id: string;
  namaUnit: string;
  bidang: string;
  seksi: string;
}

export interface UserAccount {
  id: string;
  username: string;
  email?: string;
  password: string;
  namaLengkap: string;
  jabatan: string;
  role: UserRole;
  unitScope: string; // 'ALL' or specific Instalasi/Unit name
  bidangScope: string; // 'ALL' or one of the 3 official Bidang/Bagian
  seksiScope?: string; // 'ALL' or one of the 8 official Seksi/Sub Bagian
  active: boolean;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  user: UserAccount;
  loggedInAt: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  action: string;
  note: string;
}

export interface UnitRequest {
  id: string;
  rowNumber: number;
  timestamp: string;
  tanggal: string;
  pelapor: string;
  jabatan: string;
  asalInstalasiRaw: string;
  instalasi: string;
  bidang: string;
  seksi?: string;
  kendala: string;
  kebutuhan: string;
  namaKasi: string;
  masukanKasi: string;
  namaKabid: string;
  masukanKabid: string;
  catatanSekretaris: string;
  disposisiDirektur: string;
  keputusanDirektur: string;
  kategori: IssueCategory;
  targetAnggaran: BudgetTarget;
  prioritas: PriorityLevel;
  butuhKebijakanDirektur: boolean;
  arahDirektur?: DirectorRoutingStatus;
  stage: ValidationStage;
  auditTrail: AuditEntry[];
}

export function resolveDirectorRouting(req: UnitRequest): DirectorRoutingStatus {
  if (
    req.arahDirektur === 'PERLU_KEPUTUSAN' ||
    req.arahDirektur === 'CUKUP_DIKETAHUI'
  ) {
    return req.arahDirektur;
  }
  if (req.stage === 'SELESAI') {
    return 'CUKUP_DIKETAHUI';
  }
  if (
    req.stage === 'VERIFIKASI_SEKRETARIS' ||
    req.stage === 'DISPOSISI_DIREKTUR'
  ) {
    return 'PERLU_KEPUTUSAN';
  }
  return 'BELUM_DITENTUKAN';
}

export interface SystemNotification {
  id: string;
  timestamp: string;
  title: string;
  message: string;
  requestId?: string;
  targetRoles: UserRole[];
  severity: 'info' | 'warning' | 'urgent' | 'success';
  read: boolean;
}

export type ArchiveCategory =
  | 'Nota Dinas'
  | 'SOP'
  | 'Kepdir / Perdir'
  | 'Dokumen RBA'
  | 'Berita Acara';

export type AccessLevel = 'Umum RS' | 'Internal Bidang' | 'Terbatas Direksi';

export interface ArchiveDocument {
  id: string;
  nomorDokumen: string;
  judul: string;
  kategori: ArchiveCategory;
  unitTerkait: string;
  tingkatAkses: AccessLevel;
  tanggalTerbit: string;
  penanggungJawab: string;
  linkedRequestIds: string[];
  ukuranFile: string;
  ringkasan: string;
  statusDokumen: 'Draft' | 'Review Sekretaris' | 'Disahkan Direktur';
}

export type LetterUrgency = 'Biasa' | 'Segera' | 'Sangat Segera';

export const LETTER_URGENCY_LIST: LetterUrgency[] = [
  'Biasa',
  'Segera',
  'Sangat Segera',
];

export type LetterStatus =
  | 'DIAJUKAN_KE_SEKRETARIS'
  | 'DISERAHKAN_KE_UNIT';

export interface LetterLog {
  id: string;
  kodeAntrian: string;
  handoverToken: string;
  urgensi: LetterUrgency;
  status: LetterStatus;
  createdByUid: string;
  tglMasukSurat: string;
  namaPengaju: string;
  unitPengaju: string;
  bidangPengaju: string;
  seksiPengaju: string;
  perihal?: string;
  ttdPengajuDataUrl: string;
  submittedAtLabel: string;
  tglDiberikanSurat?: string;
  namaPenerima?: string;
  unitPenerima?: string;
  bidangPenerima?: string;
  seksiPenerima?: string;
  catatanPenyerahan?: string;
  ttdPenerimaDataUrl?: string;
  handedOverAtLabel?: string;
  handedOverByUid?: string;
  involvedUnits: string[];
  involvedBidangs: string[];
  involvedSeksis: string[];
}

export interface BackupSnapshot {
  id: string;
  createdAt: string;
  trigger: 'Otomatis Terjadwal' | 'Manual';
  requestCount: number;
  archiveCount: number;
  checksum: string;
  sizeKb: number;
  payload: {
    requests: UnitRequest[];
    archives: ArchiveDocument[];
  };
}

export interface BackupConfig {
  enabled: boolean;
  intervalMinutes: number;
  maxSnapshots: number;
  lastRunAt: string | null;
}

export interface RoleDefinition {
  id: UserRole;
  label: string;
  shortLabel: string;
  officerName: string;
  title: string;
  scopeDescription: string;
}

/**
 * Official 3-Tier RSUD Organizational Structure:
 * Bidang / Bagian -> Seksi / Sub Bagian -> Unit / Instalasi
 */
export const ORG_STRUCTURE: Record<string, string[]> = {
  'Bidang Pelayanan Kesehatan': [
    'Seksi Pelayanan Medik dan Penunjang Medik',
    'Seksi Keperawatan dan Kebidanan',
    'Seksi Pelayanan Non Medik',
  ],
  'Bidang Sarana Prasarana dan SDM': [
    'Seksi Sarana Prasarana',
    'Seksi SDM',
  ],
  'Bagian Tata Usaha': [
    'Sub Bagian Umum dan Kepegawaian',
    'Sub Bagian Perencanaan',
    'Sub Bagian Keuangan',
  ],
};

export const BIDANG_LIST: string[] = Object.keys(ORG_STRUCTURE);

export const SEKSI_LIST: string[] = Object.values(ORG_STRUCTURE).flat();

export function getSeksiByBidang(bidang: string): string[] {
  if (ORG_STRUCTURE[bidang]) {
    return ORG_STRUCTURE[bidang];
  }
  return ORG_STRUCTURE[BIDANG_LIST[0]];
}

export function getBidangBySeksi(seksi: string): string {
  for (const [bidang, seksiArr] of Object.entries(ORG_STRUCTURE)) {
    if (seksiArr.includes(seksi)) {
      return bidang;
    }
  }
  return BIDANG_LIST[0];
}

export function getManagementStaffTitle(seksiScope?: string): string {
  const clean = (seksiScope || '').trim();
  if (!clean || clean === 'ALL') {
    return 'Staf Manajemen Lintas RSUD';
  }
  const stripped = clean
    .replace(/^Seksi\s+/i, '')
    .replace(/^Sub\s+Bagian\s+/i, '');
  return `Staf ${stripped}`;
}

export const DEFAULT_MASTER_UNITS: MasterUnit[] = [
  // 1. Bidang Pelayanan Kesehatan -> Seksi Pelayanan Medik dan Penunjang Medik
  {
    id: 'UNT-001',
    namaUnit: 'Instalasi Gawat Darurat (IGD)',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  },
  {
    id: 'UNT-002',
    namaUnit: 'Instalasi Bedah Sentral (IBS)',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  },
  {
    id: 'UNT-003',
    namaUnit: 'Instalasi Rawat Jalan',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  },
  {
    id: 'UNT-004',
    namaUnit: 'Instalasi Farmasi',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  },
  {
    id: 'UNT-005',
    namaUnit: 'Instalasi Laboratorium',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  },
  {
    id: 'UNT-006',
    namaUnit: 'Instalasi Radiologi',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  },
  {
    id: 'UNT-007',
    namaUnit: 'Rekam Medis & Pendaftaran',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  },

  // 1. Bidang Pelayanan Kesehatan -> Seksi Keperawatan dan Kebidanan
  {
    id: 'UNT-008',
    namaUnit: 'NICU & Perinatologi',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Keperawatan dan Kebidanan',
  },
  {
    id: 'UNT-009',
    namaUnit: 'PONEK & VK',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Keperawatan dan Kebidanan',
  },
  {
    id: 'UNT-010',
    namaUnit: 'Rawat Inap Zona Soekarno',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Keperawatan dan Kebidanan',
  },
  {
    id: 'UNT-011',
    namaUnit: 'Rawat Inap Moh. Hatta',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Keperawatan dan Kebidanan',
  },
  {
    id: 'UNT-012',
    namaUnit: 'Rawat Inap Sutan Syahrir & PICU',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Keperawatan dan Kebidanan',
  },
  {
    id: 'UNT-013',
    namaUnit: 'Rawat Inap Soekarni',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Keperawatan dan Kebidanan',
  },
  {
    id: 'UNT-014',
    namaUnit: 'Rawat Inap Fatmawati',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Keperawatan dan Kebidanan',
  },

  // 1. Bidang Pelayanan Kesehatan -> Seksi Pelayanan Non Medik
  {
    id: 'UNT-015',
    namaUnit: 'Instalasi Gizi',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Non Medik',
  },
  {
    id: 'UNT-016',
    namaUnit: 'Instalasi CSSD & Laundry',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Non Medik',
  },
  {
    id: 'UNT-017',
    namaUnit: 'Instalasi Sanitasi & Kesling',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Non Medik',
  },
  {
    id: 'UNT-018',
    namaUnit: 'Instalasi Pemulasaraan Jenazah',
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Non Medik',
  },

  // 2. Bidang Sarana Prasarana dan SDM -> Seksi Sarana Prasarana
  {
    id: 'UNT-019',
    namaUnit: 'Instalasi Pemeliharaan Sarana (IPSRS)',
    bidang: 'Bidang Sarana Prasarana dan SDM',
    seksi: 'Seksi Sarana Prasarana',
  },
  {
    id: 'UNT-020',
    namaUnit: 'Instalasi SIM RS',
    bidang: 'Bidang Sarana Prasarana dan SDM',
    seksi: 'Seksi Sarana Prasarana',
  },

  // 2. Bidang Sarana Prasarana dan SDM -> Seksi SDM
  {
    id: 'UNT-021',
    namaUnit: 'Unit Pengembangan SDM & Diklat',
    bidang: 'Bidang Sarana Prasarana dan SDM',
    seksi: 'Seksi SDM',
  },

  // 3. Bagian Tata Usaha -> Sub Bagian Umum dan Kepegawaian
  {
    id: 'UNT-022',
    namaUnit: 'Instalasi Humas & PKRS',
    bidang: 'Bagian Tata Usaha',
    seksi: 'Sub Bagian Umum dan Kepegawaian',
  },

  // 3. Bagian Tata Usaha -> Sub Bagian Perencanaan
  {
    id: 'UNT-023',
    namaUnit: 'Unit Perencanaan & Evaluasi RBA',
    bidang: 'Bagian Tata Usaha',
    seksi: 'Sub Bagian Perencanaan',
  },

  // 3. Bagian Tata Usaha -> Sub Bagian Keuangan
  {
    id: 'UNT-024',
    namaUnit: 'Kasir & Keuangan',
    bidang: 'Bagian Tata Usaha',
    seksi: 'Sub Bagian Keuangan',
  },
  {
    id: 'UNT-025',
    namaUnit: 'Instalasi Casemix',
    bidang: 'Bagian Tata Usaha',
    seksi: 'Sub Bagian Keuangan',
  },
];

export const INSTALASI_LIST: string[] = DEFAULT_MASTER_UNITS.map((u) => u.namaUnit);

/**
 * Resolves any unit/instalasi name to its official Bidang/Bagian and Seksi/Sub Bagian
 * using the provided dynamic masterUnits list (with fallback to DEFAULT_MASTER_UNITS).
 */
export function resolveUnitMapping(
  instalasi: string,
  masterUnits: MasterUnit[] = DEFAULT_MASTER_UNITS
): { bidang: string; seksi: string } {
  const clean = (instalasi || '').trim().toLowerCase();
  const exact =
    masterUnits.find((u) => u.namaUnit.toLowerCase() === clean) ||
    DEFAULT_MASTER_UNITS.find((u) => u.namaUnit.toLowerCase() === clean);
  if (exact) {
    return { bidang: exact.bidang, seksi: exact.seksi };
  }

  const partial =
    masterUnits.find(
      (u) =>
        u.namaUnit.toLowerCase().includes(clean) ||
        clean.includes(u.namaUnit.toLowerCase())
    ) ||
    DEFAULT_MASTER_UNITS.find(
      (u) =>
        u.namaUnit.toLowerCase().includes(clean) ||
        clean.includes(u.namaUnit.toLowerCase())
    );
  if (partial) {
    return { bidang: partial.bidang, seksi: partial.seksi };
  }

  // Keyword heuristics for custom unit names
  if (clean.includes('ipsrs') || clean.includes('sarana') || clean.includes('sim rs')) {
    return {
      bidang: 'Bidang Sarana Prasarana dan SDM',
      seksi: 'Seksi Sarana Prasarana',
    };
  }
  if (clean.includes('sdm') || clean.includes('diklat')) {
    return {
      bidang: 'Bidang Sarana Prasarana dan SDM',
      seksi: 'Seksi SDM',
    };
  }
  if (clean.includes('kasir') || clean.includes('keuangan') || clean.includes('casemix')) {
    return {
      bidang: 'Bagian Tata Usaha',
      seksi: 'Sub Bagian Keuangan',
    };
  }
  if (clean.includes('perencanaan') || clean.includes('rba')) {
    return {
      bidang: 'Bagian Tata Usaha',
      seksi: 'Sub Bagian Perencanaan',
    };
  }
  if (clean.includes('humas') || clean.includes('umum') || clean.includes('kepegawaian')) {
    return {
      bidang: 'Bagian Tata Usaha',
      seksi: 'Sub Bagian Umum dan Kepegawaian',
    };
  }
  if (
    clean.includes('gizi') ||
    clean.includes('cssd') ||
    clean.includes('laundry') ||
    clean.includes('sanitasi') ||
    clean.includes('jenazah')
  ) {
    return {
      bidang: 'Bidang Pelayanan Kesehatan',
      seksi: 'Seksi Pelayanan Non Medik',
    };
  }
  if (
    clean.includes('rawat inap') ||
    clean.includes('nicu') ||
    clean.includes('picu') ||
    clean.includes('ponek') ||
    clean.includes('vk') ||
    clean.includes('keperawatan')
  ) {
    return {
      bidang: 'Bidang Pelayanan Kesehatan',
      seksi: 'Seksi Keperawatan dan Kebidanan',
    };
  }

  return {
    bidang: 'Bidang Pelayanan Kesehatan',
    seksi: 'Seksi Pelayanan Medik dan Penunjang Medik',
  };
}

/**
 * Normalizes legacy Bidang names stored in localStorage into one of the 3 official Bidang/Bagian.
 */
export function normalizeOfficialBidang(rawBidang: string, fallbackUnit?: string): string {
  if (!rawBidang || rawBidang === 'ALL') return 'ALL';
  if (BIDANG_LIST.includes(rawBidang)) return rawBidang;
  if (fallbackUnit && fallbackUnit !== 'ALL') {
    return resolveUnitMapping(fallbackUnit).bidang;
  }
  const s = rawBidang.toLowerCase();
  if (s.includes('tata usaha') || s.includes('keuangan') || s.includes('umum')) {
    return 'Bagian Tata Usaha';
  }
  if (s.includes('sarana') || s.includes('sdm') || s.includes('prasarana')) {
    return 'Bidang Sarana Prasarana dan SDM';
  }
  return 'Bidang Pelayanan Kesehatan';
}

export const ROLES: RoleDefinition[] = [
  {
    id: 'SUPER_ADMIN',
    label: 'Super Administrator',
    shortLabel: 'Super Admin',
    officerName: 'Chandra (Super Admin RSUD)',
    title: 'Otoritas Tertinggi Sistem, Struktur Organisasi & Hak Akses',
    scopeDescription:
      'Hak akses tertinggi di atas seluruh peran: kelola struktur Bidang/Seksi & tambah/edit Master Unit, pembuatan & pengeditan seluruh akun, intervensi seluruh tahap validasi, arsip, dan backup.',
  },
  {
    id: 'SEKRETARIS',
    label: 'Sekretaris Direktur',
    shortLabel: 'Sekretaris',
    officerName: 'Sekretaris Direktur RSUD',
    title: 'Koordinator Eksekutif & Administrator Sistem',
    scopeDescription:
      'Akses penuh seluruh Bidang/Bagian & Unit: verifikasi lintas bidang, kelola akun & hak akses, arsip digital, notifikasi, backup, serta eskalasi ke Direktur.',
  },
  {
    id: 'DIREKTUR',
    label: 'Direktur RSUD',
    shortLabel: 'Direktur',
    officerName: 'Direktur RSUD',
    title: 'Pengambil Kebijakan Strategis',
    scopeDescription:
      'Akses penuh seluruh instalasi: menetapkan disposisi & keputusan akhir, menyetujui RBA, serta mengesahkan Kepdir/SOP dan arsip Terbatas Direksi.',
  },
  {
    id: 'KABID',
    label: 'Kepala Bidang / Bagian',
    shortLabel: 'Kabid / Kabag',
    officerName: 'Kepala Bidang / Bagian',
    title: 'Validator Tingkat Bidang / Bagian',
    scopeDescription:
      'Dibatasi per Bidang / Bagian (Pelayanan Kesehatan, Sarpras & SDM, atau Bagian Tata Usaha): melihat & memvalidasi seluruh pengajuan dari semua Seksi/Subbag dan Unit di bawah bidangnya.',
  },
  {
    id: 'KASI',
    label: 'Kepala Seksi / Kasubbag',
    shortLabel: 'Kasi / Kasubbag',
    officerName: 'Kepala Seksi / Kasubbag',
    title: 'Analis Teknis Tingkat Seksi / Sub Bagian',
    scopeDescription:
      'Dibatasi per Seksi / Sub Bagian: hanya melihat dan menyusun analisis teknis operasional untuk Unit-unit yang berada di bawah Seksi / Sub Bagian binaannya.',
  },
  {
    id: 'UNIT',
    label: 'Kepala Unit / Instalasi',
    shortLabel: 'Kepala Unit',
    officerName: 'Kepala Instalasi / Kepala Ruangan',
    title: 'Pelapor Kebutuhan Lapangan',
    scopeDescription:
      'Mengajukan kendala dan kebutuhan instalasinya sendiri (otomatis terpetakan ke Seksi/Subbag & Bidang/Bagian induknya) serta memantau progres validasi.',
  },
  {
    id: 'STAF_MANAJEMEN',
    label: 'Staf Manajemen (Seksi / Subbag)',
    shortLabel: 'Staf Manajemen',
    officerName: 'Staf Seksi / Sub Bagian RSUD',
    title: 'Staf Manajemen Seksi/Subbag & Ekspedisi Surat',
    scopeDescription:
      'Dibatasi per Seksi/Sub Bagian penempatan (Pelayanan Medik, Pelayanan Non Medik, Keperawatan, Sarpras, SDM, Umum, Perencanaan, Keuangan) atau Lintas RSUD: mode baca saja pengajuan & analitik, Arsip Umum RS & Internal Bidang, serta Ekspedisi Surat.',
  },
  {
    id: 'STAF_UNIT',
    label: 'Staf Unit / Instalasi',
    shortLabel: 'Staf Unit',
    officerName: 'Staf Pelaksana Unit / Instalasi',
    title: 'Pemantau Data Unit & Ekspedisi Surat',
    scopeDescription:
      'Dibatasi pada 1 Unit/Instalasi: hanya memantau progres pengajuan unitnya sendiri (baca saja) serta mencatat dan memantau Ekspedisi Arsip Surat unit terkait.',
  },
];

export const STAGE_META: Record<
  ValidationStage,
  { label: string; step: number; short: string; tone: 'slate' | 'amber' | 'teal' | 'crimson' | 'emerald' }
> = {
  DIAJUKAN_UNIT: {
    label: 'Menunggu Analisis Kasi',
    step: 1,
    short: 'Diajukan Unit',
    tone: 'crimson',
  },
  ANALISIS_KASI: {
    label: 'Menunggu Validasi Kabid',
    step: 2,
    short: 'Analisis Kasi',
    tone: 'amber',
  },
  VALIDASI_KABID: {
    label: 'Menunggu Verifikasi Sekretaris',
    step: 3,
    short: 'Validasi Kabid',
    tone: 'teal',
  },
  VERIFIKASI_SEKRETARIS: {
    label: 'Eskalasi Meja Direktur',
    step: 4,
    short: 'Eskalasi Direktur',
    tone: 'crimson',
  },
  DISPOSISI_DIREKTUR: {
    label: 'Implementasi / Tindak Lanjut',
    step: 5,
    short: 'Disposisi Direktur',
    tone: 'teal',
  },
  SELESAI: {
    label: 'Selesai / Teratasi',
    step: 6,
    short: 'Selesai',
    tone: 'emerald',
  },
};

// ============================================================================
// BOOKING RUANGAN RSUD (MASTER RUANGAN & JADWAL ANTI-BENTROK)
// ============================================================================
export interface MeetingRoom {
  id: string;
  namaRuangan: string;
  lokasi: string;
  kapasitas: number;
  deskripsi: string;
  colorAccent: string;
  active: boolean;
  sortOrder: number;
}

export type RoomBookingStatus = 'TERJADWAL' | 'DIBATALKAN';

export interface RoomBooking {
  id: string;
  roomId: string;
  roomName: string;
  tanggal: string; // YYYY-MM-DD
  jamMulai: string; // HH:mm
  jamSelesai: string; // HH:mm
  startMinutes: number;
  endMinutes: number;
  judulKegiatan: string;
  penyelenggara: string;
  picNama: string;
  jumlahPeserta: number;
  catatan: string;
  status: RoomBookingStatus;
  alasanBatal: string;
  createdByUid: string;
  createdByName: string;
  createdByRole: UserRole;
  createdAtLabel: string;
}

export const ROOM_ACCENT_PRESETS: { hex: string; label: string }[] = [
  { hex: '#3D5552', label: 'Forest Direksi' },
  { hex: '#CA9A24', label: 'Gold Aula' },
  { hex: '#1985A1', label: 'Teal Komite' },
  { hex: '#2E6F5E', label: 'Emerald Medik' },
  { hex: '#64748B', label: 'Slate Manajemen' },
  { hex: '#9A5B25', label: 'Amber Pertemuan' },
];

export const DEFAULT_MEETING_ROOMS: MeetingRoom[] = [
  {
    id: 'ROOM-DIREKSI',
    namaRuangan: 'Ruang Rapat Direksi',
    lokasi: 'Lantai 2 · Gedung Manajemen RSUD',
    kapasitas: 15,
    deskripsi: 'Ruang rapat pimpinan, koordinasi Direksi, dan telekonferensi eksekutif.',
    colorAccent: '#3D5552',
    active: true,
    sortOrder: 1,
  },
  {
    id: 'ROOM-AULA',
    namaRuangan: 'Ruang Aula',
    lokasi: 'Gedung Pertemuan Utama RSUD',
    kapasitas: 100,
    deskripsi: 'Aula besar untuk rapat pleno lintas unit, sosialisasi akreditasi, dan diklat.',
    colorAccent: '#CA9A24',
    active: true,
    sortOrder: 2,
  },
  {
    id: 'ROOM-KOMITE',
    namaRuangan: 'Ruang Rapat Komite',
    lokasi: 'Lantai 2 · Area Komite Medik & Mutu',
    kapasitas: 25,
    deskripsi: 'Ruang rapat Komite Medik, Komite Keperawatan, dan Komite Mutu RSUD.',
    colorAccent: '#1985A1',
    active: true,
    sortOrder: 3,
  },
];

export function parseTimeToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return -1;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return -1;
  return hh * 60 + mm;
}

export function minutesToTimeStr(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function hasTimeOverlap(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

