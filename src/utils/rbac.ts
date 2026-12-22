import {
  ArchiveDocument,
  BIDANG_LIST,
  DEFAULT_MASTER_UNITS,
  getBidangBySeksi,
  getManagementStaffTitle,
  getSeksiByBidang,
  LetterLog,
  MasterUnit,
  NavSection,
  normalizeOfficialBidang,
  resolveUnitMapping,
  SEKSI_LIST,
  SystemNotification,
  UnitRequest,
  UserAccount,
  UserRole,
} from '../types';

export const ALLOWED_NAVS_BY_ROLE: Record<UserRole, NavSection[]> = {
  SUPER_ADMIN: [
    'ikhtisar',
    'rekap_sekretaris',
    'input_pengajuan',
    'analitik',
    'arsip',
    'ekspedisi_surat',
    'booking_ruangan',
    'kelola_akun',
    'backup',
    'blueprint',
  ],
  UNIT: ['ikhtisar', 'input_pengajuan', 'arsip', 'ekspedisi_surat', 'booking_ruangan'],
  STAF_UNIT: ['ikhtisar', 'ekspedisi_surat', 'booking_ruangan'],
  STAF_MANAJEMEN: ['ikhtisar', 'analitik', 'arsip', 'ekspedisi_surat', 'booking_ruangan'],
  KASI: ['ikhtisar', 'input_pengajuan', 'analitik', 'arsip', 'ekspedisi_surat', 'booking_ruangan'],
  KABID: ['ikhtisar', 'input_pengajuan', 'analitik', 'arsip', 'ekspedisi_surat', 'booking_ruangan'],
  DIREKTUR: [
    'ikhtisar',
    'rekap_sekretaris',
    'analitik',
    'arsip',
    'ekspedisi_surat',
    'booking_ruangan',
    'backup',
    'blueprint',
  ],
  SEKRETARIS: [
    'ikhtisar',
    'rekap_sekretaris',
    'input_pengajuan',
    'analitik',
    'arsip',
    'ekspedisi_surat',
    'booking_ruangan',
    'kelola_akun',
  ],
};

const FULL_ADMIN_NAVS: NavSection[] = [
  'ikhtisar',
  'rekap_sekretaris',
  'input_pengajuan',
  'analitik',
  'arsip',
  'ekspedisi_surat',
  'booking_ruangan',
  'kelola_akun',
  'backup',
  'blueprint',
];

export function normalizeRoleKey(role: UserRole | string): UserRole {
  const clean = String(role || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (clean.includes('SUPER') || clean.includes('ADMIN')) return 'SUPER_ADMIN';
  if (clean.includes('SEKRETARIS') || clean.includes('SEKDIR')) return 'SEKRETARIS';
  if (clean.includes('DIREKTUR')) return 'DIREKTUR';
  if (clean.includes('KABID') || clean.includes('KABAG')) return 'KABID';
  if (clean.includes('KASI') || clean.includes('KASUBBAG')) return 'KASI';
  if (clean === 'STAF_UNIT' || (clean.includes('STAF') && clean.includes('UNIT'))) {
    return 'STAF_UNIT';
  }
  if (clean === 'STAF_MANAJEMEN' || clean.includes('STAF')) {
    return 'STAF_MANAJEMEN';
  }
  if (clean === 'UNIT') return 'UNIT';
  return 'SUPER_ADMIN';
}

export function canAccessNav(role: UserRole, nav: NavSection): boolean {
  const norm = normalizeRoleKey(role);
  const allowed = ALLOWED_NAVS_BY_ROLE[norm] ?? FULL_ADMIN_NAVS;
  return allowed.includes(nav);
}

export function canSubmitRequest(role: UserRole): boolean {
  const norm = normalizeRoleKey(role);
  return (
    norm === 'SUPER_ADMIN' ||
    norm === 'UNIT' ||
    norm === 'KASI' ||
    norm === 'KABID' ||
    norm === 'SEKRETARIS'
  );
}

export function canValidateRequest(role: UserRole): boolean {
  const norm = normalizeRoleKey(role);
  return (
    norm === 'SUPER_ADMIN' ||
    norm === 'KASI' ||
    norm === 'KABID' ||
    norm === 'SEKRETARIS' ||
    norm === 'DIREKTUR'
  );
}

export function canManageUsers(role: UserRole): boolean {
  const norm = normalizeRoleKey(role);
  return norm === 'SUPER_ADMIN' || norm === 'SEKRETARIS';
}

export function canManageRooms(role: UserRole): boolean {
  const norm = normalizeRoleKey(role);
  return norm === 'SUPER_ADMIN' || norm === 'SEKRETARIS';
}

export function canModifyBackups(role: UserRole): boolean {
  const norm = normalizeRoleKey(role);
  return norm === 'SUPER_ADMIN';
}

export function filterRequestsByUser(
  requests: UnitRequest[],
  user: UserAccount,
  masterUnits: MasterUnit[] = DEFAULT_MASTER_UNITS
): UnitRequest[] {
  const role = normalizeRoleKey(user.role);
  if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS' || role === 'DIREKTUR') {
    return requests;
  }
  if (role === 'UNIT' || role === 'STAF_UNIT') {
    if (user.unitScope === 'ALL') return requests;
    const scope = user.unitScope.toLowerCase();
    return requests.filter(
      (r) =>
        r.instalasi.toLowerCase() === scope ||
        r.asalInstalasiRaw.toLowerCase().includes(scope) ||
        scope.includes(r.instalasi.toLowerCase())
    );
  }
  if (role === 'KASI' || role === 'STAF_MANAJEMEN') {
    // Kasi / Kasubbag & Staf Manajemen are scoped per Seksi / Sub Bagian (or ALL for Lintas RSUD)
    if (user.seksiScope && user.seksiScope !== 'ALL') {
      const targetSeksi = user.seksiScope.toLowerCase();
      return requests.filter((r) => {
        const reqSeksi = (
          r.seksi || resolveUnitMapping(r.instalasi, masterUnits).seksi
        ).toLowerCase();
        return reqSeksi === targetSeksi;
      });
    }
    if (user.bidangScope === 'ALL') return requests;
    const targetBidang = normalizeOfficialBidang(user.bidangScope).toLowerCase();
    return requests.filter((r) => {
      const reqBidang = (
        BIDANG_LIST.includes(r.bidang)
          ? r.bidang
          : resolveUnitMapping(r.instalasi, masterUnits).bidang
      ).toLowerCase();
      return reqBidang === targetBidang;
    });
  }
  // KABID (Kabid / Kabag): scoped per Bidang / Bagian
  if (user.bidangScope === 'ALL') return requests;
  const targetBidang = normalizeOfficialBidang(user.bidangScope).toLowerCase();
  return requests.filter((r) => {
    const reqBidang = (
      BIDANG_LIST.includes(r.bidang)
        ? r.bidang
        : resolveUnitMapping(r.instalasi, masterUnits).bidang
    ).toLowerCase();
    return reqBidang === targetBidang;
  });
}

export function filterArchivesByUser(
  archives: ArchiveDocument[],
  user: UserAccount
): ArchiveDocument[] {
  const role = normalizeRoleKey(user.role);
  if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS' || role === 'DIREKTUR') {
    return archives;
  }
  if (role === 'STAF_UNIT') {
    return [];
  }
  if (role === 'UNIT') {
    return archives.filter((a) => a.tingkatAkses === 'Umum RS');
  }
  // KASI, KABID, & STAF_MANAJEMEN: Umum RS and Internal Bidang
  return archives.filter((a) => a.tingkatAkses !== 'Terbatas Direksi');
}

export function filterLetterLogsByUser(
  logs: LetterLog[],
  user: UserAccount
): LetterLog[] {
  const role = normalizeRoleKey(user.role);
  if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS' || role === 'DIREKTUR') {
    return logs;
  }
  if (role === 'UNIT' || role === 'STAF_UNIT') {
    if (user.unitScope === 'ALL') return logs;
    const scope = user.unitScope.toLowerCase();
    return logs.filter((l) =>
      l.involvedUnits.some((u) => u.toLowerCase() === scope)
    );
  }
  if (role === 'KASI' || role === 'STAF_MANAJEMEN') {
    if (user.seksiScope && user.seksiScope !== 'ALL') {
      const targetSeksi = user.seksiScope.toLowerCase();
      return logs.filter((l) =>
        l.involvedSeksis.some((s) => s.toLowerCase() === targetSeksi)
      );
    }
    if (user.bidangScope === 'ALL') return logs;
    const targetBidang = normalizeOfficialBidang(user.bidangScope).toLowerCase();
    return logs.filter((l) =>
      l.involvedBidangs.some((b) => b.toLowerCase() === targetBidang)
    );
  }
  if (user.bidangScope === 'ALL') return logs;
  const targetBidang = normalizeOfficialBidang(user.bidangScope).toLowerCase();
  return logs.filter((l) =>
    l.involvedBidangs.some((b) => b.toLowerCase() === targetBidang)
  );
}

export function filterNotificationsByUser(
  notifications: SystemNotification[],
  user: UserAccount
): SystemNotification[] {
  const role = normalizeRoleKey(user.role);
  if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS') {
    return notifications;
  }
  return notifications.filter((n) => n.targetRoles.includes(role));
}

export function getScopeBadgeLabel(user: UserAccount): string {
  const role = normalizeRoleKey(user.role);
  if (role === 'SUPER_ADMIN') {
    return 'Super Admin · Akses Penuh Seluruh RSUD';
  }
  if (role === 'SEKRETARIS' || role === 'DIREKTUR') {
    return 'Seluruh RSUD (3 Bidang/Bagian & 8 Seksi/Subbag)';
  }
  if (role === 'STAF_MANAJEMEN') {
    if (user.seksiScope && user.seksiScope !== 'ALL') {
      return `${getManagementStaffTitle(user.seksiScope)} · Mode Pantau`;
    }
    return 'Lintas RSUD · Mode Pantau & Ekspedisi Surat';
  }
  if (role === 'STAF_UNIT') {
    const unitLabel = user.unitScope === 'ALL' ? 'Semua Unit' : user.unitScope;
    return `${unitLabel} · Mode Pantau`;
  }
  if (role === 'UNIT') {
    return user.unitScope === 'ALL' ? 'Semua Unit' : user.unitScope;
  }
  if (role === 'KASI') {
    if (user.seksiScope && user.seksiScope !== 'ALL') {
      return user.seksiScope;
    }
    return user.bidangScope === 'ALL' ? 'Semua Seksi' : user.bidangScope;
  }
  return user.bidangScope === 'ALL' ? 'Semua Bidang/Bagian' : user.bidangScope;
}

export function migrateAccountsToOfficialStructure(
  accounts: UserAccount[],
  masterUnits: MasterUnit[] = DEFAULT_MASTER_UNITS
): UserAccount[] {
  return accounts.map((acc) => {
    const role = normalizeRoleKey(acc.role);
    if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS' || role === 'DIREKTUR') {
      return {
        ...acc,
        role,
        unitScope: 'ALL',
        bidangScope: 'ALL',
        seksiScope: 'ALL',
      };
    }
    if (role === 'STAF_MANAJEMEN') {
      const currentSeksi = acc.seksiScope || 'ALL';
      if (currentSeksi !== 'ALL' && SEKSI_LIST.includes(currentSeksi)) {
        return {
          ...acc,
          role,
          unitScope: 'ALL',
          bidangScope: getBidangBySeksi(currentSeksi),
          seksiScope: currentSeksi,
        };
      }
      return {
        ...acc,
        role,
        unitScope: 'ALL',
        bidangScope: 'ALL',
        seksiScope: 'ALL',
      };
    }
    if (role === 'UNIT' || role === 'STAF_UNIT') {
      const mapping = resolveUnitMapping(acc.unitScope, masterUnits);
      return {
        ...acc,
        role,
        bidangScope: mapping.bidang,
        seksiScope: mapping.seksi,
      };
    }
    const officialBidang = normalizeOfficialBidang(acc.bidangScope, acc.unitScope);
    if (role === 'KABID') {
      return {
        ...acc,
        role,
        unitScope: 'ALL',
        bidangScope: officialBidang,
        seksiScope: 'ALL',
      };
    }
    // KASI
    const validSeksiList = getSeksiByBidang(officialBidang);
    const currentSeksi = acc.seksiScope || '';
    const resolvedSeksi = SEKSI_LIST.includes(currentSeksi)
      ? currentSeksi
      : validSeksiList[0];
    return {
      ...acc,
      role,
      unitScope: 'ALL',
      bidangScope: officialBidang,
      seksiScope: resolvedSeksi,
    };
  });
}

export function enforceSingleSuperAdmin(accounts: UserAccount[]): UserAccount[] {
  if (!accounts.length) return accounts;

  const superAdmins = accounts.filter(
    (a) => normalizeRoleKey(a.role) === 'SUPER_ADMIN'
  );
  let result = [...accounts];

  if (superAdmins.length > 1) {
    // Prioritaskan akun 'admin', lalu akun Super Admin non-'chandra', lalu baris pertama
    const keeper =
      superAdmins.find(
        (a) => a.username.toLowerCase() === 'admin' && a.active
      ) ||
      superAdmins.find((a) => a.username.toLowerCase() === 'admin') ||
      superAdmins.find((a) => a.username.toLowerCase() !== 'chandra') ||
      superAdmins[0];

    let keptOnce = false;
    result = result.filter((a) => {
      if (normalizeRoleKey(a.role) !== 'SUPER_ADMIN') return true;
      if (
        !keptOnce &&
        a.username.toLowerCase() === keeper.username.toLowerCase() &&
        a.id === keeper.id
      ) {
        keptOnce = true;
        return true;
      }
      return false;
    });
  }

  // Pastikan setiap akun memiliki ID unik agar tidak pernah bentrok
  const seenIds = new Set<string>();
  let maxNum = result.reduce((max, acc) => {
    const m = /^USR-(\d+)$/i.exec(acc.id);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);

  return result.map((acc) => {
    const idKey = acc.id || '';
    if (!idKey || seenIds.has(idKey)) {
      maxNum += 1;
      const nextId = `USR-${String(maxNum).padStart(3, '0')}`;
      seenIds.add(nextId);
      return { ...acc, id: nextId };
    }
    seenIds.add(idKey);
    return acc;
  });
}

export function buildSeededAccountsWithPassword(
  adminUsername: string,
  adminName: string,
  initialPassword: string,
  includeDemoRoles: boolean
): UserAccount[] {
  const now = new Date();
  const createdAt = `${String(now.getDate()).padStart(2, '0')}/${String(
    now.getMonth() + 1
  ).padStart(2, '0')}/${now.getFullYear()}`;

  const cleanAdminUser = adminUsername.trim().toLowerCase() || 'admin';
  const accounts: UserAccount[] = [
    {
      id: 'USR-000',
      username: cleanAdminUser,
      password: initialPassword,
      namaLengkap: adminName.trim() || 'Chandra (Super Admin RSUD)',
      jabatan: 'Super Administrator & Koordinator Sistem',
      role: 'SUPER_ADMIN',
      unitScope: 'ALL',
      bidangScope: 'ALL',
      seksiScope: 'ALL',
      active: true,
      createdAt,
    },
  ];

  if (includeDemoRoles) {
    const baseIdx = 0;
    accounts.push(
      {
        id: `USR-${String(baseIdx + 1).padStart(3, '0')}`,
        username: 'sekretaris',
        password: initialPassword,
        namaLengkap: 'Sekretaris Direktur RSUD',
        jabatan: 'Sekretaris Direktur',
        role: 'SEKRETARIS',
        unitScope: 'ALL',
        bidangScope: 'ALL',
        seksiScope: 'ALL',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 2).padStart(3, '0')}`,
        username: 'direktur',
        password: initialPassword,
        namaLengkap: 'Direktur RSUD',
        jabatan: 'Direktur Rumah Sakit',
        role: 'DIREKTUR',
        unitScope: 'ALL',
        bidangScope: 'ALL',
        seksiScope: 'ALL',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 3).padStart(3, '0')}`,
        username: 'kabid.yankes',
        password: initialPassword,
        namaLengkap: 'dr. Iin Indriati',
        jabatan: 'Kepala Bidang Pelayanan Kesehatan',
        role: 'KABID',
        unitScope: 'ALL',
        bidangScope: 'Bidang Pelayanan Kesehatan',
        seksiScope: 'ALL',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 4).padStart(3, '0')}`,
        username: 'kabid.sarpras',
        password: initialPassword,
        namaLengkap: 'Kabid Sarpras & SDM',
        jabatan: 'Kepala Bidang Sarana Prasarana dan SDM',
        role: 'KABID',
        unitScope: 'ALL',
        bidangScope: 'Bidang Sarana Prasarana dan SDM',
        seksiScope: 'ALL',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 5).padStart(3, '0')}`,
        username: 'kabag.tu',
        password: initialPassword,
        namaLengkap: 'Hj. Maesaroh, M.M',
        jabatan: 'Kepala Bagian Tata Usaha',
        role: 'KABID',
        unitScope: 'ALL',
        bidangScope: 'Bagian Tata Usaha',
        seksiScope: 'ALL',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 6).padStart(3, '0')}`,
        username: 'kasi.yanmed',
        password: initialPassword,
        namaLengkap: 'dr. Dina Sekar',
        jabatan: 'Kasi Pelayanan Medik dan Penunjang Medik',
        role: 'KASI',
        unitScope: 'ALL',
        bidangScope: 'Bidang Pelayanan Kesehatan',
        seksiScope: 'Seksi Pelayanan Medik dan Penunjang Medik',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 7).padStart(3, '0')}`,
        username: 'kasi.keperawatan',
        password: initialPassword,
        namaLengkap: 'dr. Hatim Alwan, M.K.M',
        jabatan: 'Kasi Keperawatan dan Kebidanan',
        role: 'KASI',
        unitScope: 'ALL',
        bidangScope: 'Bidang Pelayanan Kesehatan',
        seksiScope: 'Seksi Keperawatan dan Kebidanan',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 8).padStart(3, '0')}`,
        username: 'kasi.nonmedik',
        password: initialPassword,
        namaLengkap: 'dr. Tuti Susilawati, M.K.M',
        jabatan: 'Kasi Pelayanan Non Medik',
        role: 'KASI',
        unitScope: 'ALL',
        bidangScope: 'Bidang Pelayanan Kesehatan',
        seksiScope: 'Seksi Pelayanan Non Medik',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 9).padStart(3, '0')}`,
        username: 'unit.igd',
        password: initialPassword,
        namaLengkap: 'dr. Thariq Muslim, M.H',
        jabatan: 'Kepala Instalasi Gawat Darurat',
        role: 'UNIT',
        unitScope: 'Instalasi Gawat Darurat (IGD)',
        bidangScope: 'Bidang Pelayanan Kesehatan',
        seksiScope: 'Seksi Pelayanan Medik dan Penunjang Medik',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 10).padStart(3, '0')}`,
        username: 'unit.farmasi',
        password: initialPassword,
        namaLengkap: 'apt. Wiwin Wiarsih, S.Far',
        jabatan: 'Apoteker Penanggung Jawab Farmasi',
        role: 'UNIT',
        unitScope: 'Instalasi Farmasi',
        bidangScope: 'Bidang Pelayanan Kesehatan',
        seksiScope: 'Seksi Pelayanan Medik dan Penunjang Medik',
        active: true,
        createdAt,
      },
      {
        id: `USR-${String(baseIdx + 11).padStart(3, '0')}`,
        username: 'unit.ipsrs',
        password: initialPassword,
        namaLengkap: 'Waris',
        jabatan: 'Kepala Instalasi IPSRS',
        role: 'UNIT',
        unitScope: 'Instalasi Pemeliharaan Sarana (IPSRS)',
        bidangScope: 'Bidang Sarana Prasarana dan SDM',
        seksiScope: 'Seksi Sarana Prasarana',
        active: true,
        createdAt,
      }
    );
  }

  return accounts;
}
