import { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  buildFirestoreError,
  db,
  extractUsernameFromEmail,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  ArchiveDocument,
  AuditEntry,
  BIDANG_LIST,
  DEFAULT_MASTER_UNITS,
  DEFAULT_MEETING_ROOMS,
  LetterLog,
  LetterStatus,
  LetterUrgency,
  MasterUnit,
  MeetingRoom,
  minutesToTimeStr,
  normalizeOfficialBidang,
  parseTimeToMinutes,
  resolveDirectorRouting,
  resolveUnitMapping,
  RoomBooking,
  RoomBookingStatus,
  SystemNotification,
  UnitRequest,
  UserAccount,
  UserRole,
} from '../types';
import { normalizeRoleKey } from '../utils/rbac';

function todayLabel(): string {
  const now = new Date();
  return `${String(now.getDate()).padStart(2, '0')}/${String(
    now.getMonth() + 1
  ).padStart(2, '0')}/${now.getFullYear()}`;
}

function clampStr(value: string | undefined | null, max: number, fallback = ''): string {
  const s = String(value ?? '').trim();
  const resolved = s.length > 0 ? s : fallback;
  return resolved.slice(0, max);
}

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || `ID_${Date.now()}`).slice(0, 120);
}

function mapDocToUserAccount(uid: string, data: Record<string, unknown>): UserAccount {
  return {
    id: uid,
    username: String(data.username || 'pegawai'),
    email: typeof data.email === 'string' ? data.email : undefined,
    password: '', // Passwords are NEVER stored in Firestore
    namaLengkap: String(data.namaLengkap || 'Pegawai RSUD'),
    jabatan: String(data.jabatan || 'Staf RSUD'),
    role: normalizeRoleKey(String(data.role || 'UNIT')),
    unitScope: String(data.unitScope || 'ALL'),
    bidangScope: String(data.bidangScope || 'ALL'),
    seksiScope: String(data.seksiScope || 'ALL'),
    active: data.active !== false,
    createdAt: String(data.createdAtLabel || todayLabel()),
  };
}

function mapDocToUnitRequest(docId: string, data: Record<string, unknown>): UnitRequest {
  const rawAudit = Array.isArray(data.auditTrail) ? (data.auditTrail as AuditEntry[]) : [];
  return {
    id: String(data.id || docId),
    rowNumber: typeof data.rowNumber === 'number' ? data.rowNumber : 0,
    timestamp: String(data.timestamp || ''),
    tanggal: String(data.tanggal || ''),
    pelapor: String(data.pelapor || '-'),
    jabatan: String(data.jabatan || ''),
    asalInstalasiRaw: String(data.asalInstalasiRaw || data.instalasi || ''),
    instalasi: String(data.instalasi || '-'),
    bidang: String(data.bidang || BIDANG_LIST[0]),
    seksi: String(data.seksi || ''),
    kendala: String(data.kendala || ''),
    kebutuhan: String(data.kebutuhan || ''),
    namaKasi: String(data.namaKasi || ''),
    masukanKasi: String(data.masukanKasi || ''),
    namaKabid: String(data.namaKabid || ''),
    masukanKabid: String(data.masukanKabid || ''),
    catatanSekretaris: String(data.catatanSekretaris || ''),
    disposisiDirektur: String(data.disposisiDirektur || ''),
    keputusanDirektur: String(data.keputusanDirektur || ''),
    kategori: (data.kategori as UnitRequest['kategori']) || 'SOP & Kebijakan',
    targetAnggaran: (data.targetAnggaran as UnitRequest['targetAnggaran']) || 'Evaluasi Anggaran',
    prioritas: (data.prioritas as UnitRequest['prioritas']) || 'Sedang',
    butuhKebijakanDirektur: Boolean(data.butuhKebijakanDirektur),
    arahDirektur: (data.arahDirektur as UnitRequest['arahDirektur']) || 'BELUM_DITENTUKAN',
    stage: (data.stage as UnitRequest['stage']) || 'DIAJUKAN_UNIT',
    auditTrail: rawAudit,
  };
}

function buildRequestWritePayload(
  req: UnitRequest,
  ownerUid: string,
  masterUnits?: MasterUnit[]
) {
  const mapped = resolveUnitMapping(req.instalasi, masterUnits);
  const officialBidang = BIDANG_LIST.includes(req.bidang)
    ? req.bidang
    : normalizeOfficialBidang(req.bidang, req.instalasi);
  const finalBidang = BIDANG_LIST.includes(officialBidang)
    ? officialBidang
    : mapped.bidang;
  const finalSeksi = clampStr(req.seksi || mapped.seksi, 120, mapped.seksi);
  const trimmedAudit = (req.auditTrail || []).slice(-30).map((entry) => ({
    id: sanitizeId(entry.id),
    timestamp: clampStr(entry.timestamp, 40, req.timestamp),
    actor: clampStr(entry.actor, 120, req.pelapor || 'Petugas RSUD'),
    role: normalizeRoleKey(entry.role),
    action: clampStr(entry.action, 200, 'Pembaruan'),
    note: clampStr(entry.note, 3000, '-'),
  }));

  return {
    id: sanitizeId(req.id),
    rowNumber: Number.isFinite(req.rowNumber) ? Math.max(0, Math.min(100000, req.rowNumber)) : 0,
    ownerId: sanitizeId(ownerUid),
    timestamp: clampStr(req.timestamp, 40),
    tanggal: clampStr(req.tanggal, 32),
    pelapor: clampStr(req.pelapor, 120, 'Pelapor Unit RSUD'),
    jabatan: clampStr(req.jabatan, 160),
    asalInstalasiRaw: clampStr(req.asalInstalasiRaw || req.instalasi, 160),
    instalasi: clampStr(req.instalasi, 120, 'Unit RSUD'),
    bidang: finalBidang,
    seksi: finalSeksi,
    kendala: clampStr(req.kendala, 4000, '-'),
    kebutuhan: clampStr(req.kebutuhan, 4000, '-'),
    namaKasi: clampStr(req.namaKasi, 160),
    masukanKasi: clampStr(req.masukanKasi, 3000),
    namaKabid: clampStr(req.namaKabid, 160),
    masukanKabid: clampStr(req.masukanKabid, 3000),
    catatanSekretaris: clampStr(req.catatanSekretaris, 3000),
    disposisiDirektur: clampStr(req.disposisiDirektur, 3000),
    keputusanDirektur: clampStr(req.keputusanDirektur, 120),
    kategori: req.kategori,
    targetAnggaran: req.targetAnggaran,
    prioritas: req.prioritas,
    butuhKebijakanDirektur: Boolean(req.butuhKebijakanDirektur),
    arahDirektur: resolveDirectorRouting(req),
    stage: req.stage,
    auditTrail: trimmedAudit,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildArchiveWritePayload(archive: ArchiveDocument, ownerUid: string) {
  return {
    id: sanitizeId(archive.id),
    ownerId: sanitizeId(ownerUid),
    nomorDokumen: clampStr(archive.nomorDokumen, 120, archive.id),
    judul: clampStr(archive.judul, 300, 'Dokumen Arsip RSUD'),
    kategori: archive.kategori,
    unitTerkait: clampStr(archive.unitTerkait, 160, 'Seluruh RSUD'),
    tingkatAkses: archive.tingkatAkses,
    tanggalTerbit: clampStr(archive.tanggalTerbit, 32, todayLabel()),
    penanggungJawab: clampStr(archive.penanggungJawab, 120, 'Sekretaris Direktur'),
    linkedRequestIds: (archive.linkedRequestIds || [])
      .slice(0, 20)
      .map((id) => clampStr(id, 64))
      .filter(Boolean),
    ukuranFile: clampStr(archive.ukuranFile, 40, 'Arsip Digital'),
    ringkasan: clampStr(archive.ringkasan, 3000),
    statusDokumen: archive.statusDokumen,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function buildNotificationWritePayload(notif: SystemNotification, createdByUid: string) {
  const validRoles: UserRole[] = Array.from(
    new Set(notif.targetRoles.map((r) => normalizeRoleKey(r)))
  ).slice(0, 8);
  const payload: Record<string, unknown> = {
    id: sanitizeId(notif.id),
    createdBy: sanitizeId(createdByUid),
    timestamp: clampStr(notif.timestamp, 40),
    title: clampStr(notif.title, 240, 'Notifikasi Sistem'),
    message: clampStr(notif.message, 1500, '-'),
    targetRoles: validRoles.length > 0 ? validRoles : ['SEKRETARIS'],
    severity: notif.severity,
    read: Boolean(notif.read),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (notif.requestId && notif.requestId.trim()) {
    payload.requestId = clampStr(notif.requestId, 64);
  }
  return payload;
}

// ============================================================================
// AUTH PROFILE RESOLUTION & BOOTSTRAP
// ============================================================================
export async function fetchOrBootstrapUserProfile(
  firebaseUser: FirebaseUser
): Promise<UserAccount | null> {
  const userPath = `users/${firebaseUser.uid}`;
  const ref = doc(db, 'users', firebaseUser.uid);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapDocToUserAccount(snap.id, snap.data() as Record<string, unknown>);
    }

    // Auto-bootstrap Super Admin for verified runtime owner email
    if (
      firebaseUser.email &&
      firebaseUser.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
      firebaseUser.emailVerified
    ) {
      const createdAtLabel = todayLabel();
      const bootstrapPayload = {
        uid: firebaseUser.uid,
        username: 'chandra',
        email: firebaseUser.email.toLowerCase(),
        namaLengkap: clampStr(
          firebaseUser.displayName || 'Chandra (Super Admin RSUD)',
          120,
          'Chandra (Super Admin RSUD)'
        ),
        jabatan: 'Super Administrator & Koordinator Sistem',
        role: 'SUPER_ADMIN' as UserRole,
        unitScope: 'ALL',
        bidangScope: 'ALL',
        seksiScope: 'ALL',
        active: true,
        createdAtLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, bootstrapPayload);
      return mapDocToUserAccount(firebaseUser.uid, bootstrapPayload);
    }

    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }
}

// ============================================================================
// REAL-TIME RBAC-SCOPED SUBSCRIPTIONS (ALL BOUNDED WITH limit())
// ============================================================================
export function subscribeUsers(
  onData: (users: UserAccount[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'users'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToUserAccount(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.username.localeCompare(b.username));
      onData(list);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'users');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export function subscribeRequests(
  user: UserAccount,
  onData: (requests: UnitRequest[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const role = normalizeRoleKey(user.role);
  const col = collection(db, 'requests');

  let q;
  if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS' || role === 'DIREKTUR') {
    q = query(col, limit(100));
  } else if (role === 'KABID' && user.bidangScope !== 'ALL') {
    q = query(col, where('bidang', '==', user.bidangScope), limit(100));
  } else if (
    (role === 'KASI' || role === 'STAF_MANAJEMEN') &&
    user.seksiScope &&
    user.seksiScope !== 'ALL'
  ) {
    q = query(col, where('seksi', '==', user.seksiScope), limit(100));
  } else if ((role === 'UNIT' || role === 'STAF_UNIT') && user.unitScope !== 'ALL') {
    q = query(col, where('instalasi', '==', user.unitScope), limit(100));
  } else {
    q = query(col, limit(100));
  }

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToUnitRequest(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.rowNumber - a.rowNumber);
      onData(list);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'requests');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export function subscribeArchives(
  user: UserAccount,
  onData: (archives: ArchiveDocument[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const role = normalizeRoleKey(user.role);
  if (role === 'STAF_UNIT') {
    onData([]);
    return () => {};
  }
  const col = collection(db, 'archives');

  let q;
  if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS' || role === 'DIREKTUR') {
    q = query(col, limit(100));
  } else if (role === 'UNIT') {
    q = query(col, where('tingkatAkses', '==', 'Umum RS'), limit(100));
  } else {
    // KABID, KASI, STAF_MANAJEMEN: Umum RS & Internal Bidang
    q = query(
      col,
      where('tingkatAkses', 'in', ['Umum RS', 'Internal Bidang']),
      limit(100)
    );
  }

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ArchiveDocument[] = snapshot.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id || d.id),
            nomorDokumen: String(data.nomorDokumen || d.id),
            judul: String(data.judul || ''),
            kategori: (data.kategori as ArchiveDocument['kategori']) || 'Nota Dinas',
            unitTerkait: String(data.unitTerkait || ''),
            tingkatAkses:
              (data.tingkatAkses as ArchiveDocument['tingkatAkses']) || 'Umum RS',
            tanggalTerbit: String(data.tanggalTerbit || ''),
            penanggungJawab: String(data.penanggungJawab || ''),
            linkedRequestIds: Array.isArray(data.linkedRequestIds)
              ? (data.linkedRequestIds as string[])
              : [],
            ukuranFile: String(data.ukuranFile || 'Arsip Digital'),
            ringkasan: String(data.ringkasan || ''),
            statusDokumen:
              (data.statusDokumen as ArchiveDocument['statusDokumen']) || 'Draft',
          };
        })
        .sort((a, b) => b.id.localeCompare(a.id));
      onData(list);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'archives');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export function subscribeNotifications(
  user: UserAccount,
  onData: (notifications: SystemNotification[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const role = normalizeRoleKey(user.role);
  const col = collection(db, 'notifications');

  const q =
    role === 'SUPER_ADMIN' || role === 'SEKRETARIS'
      ? query(col, limit(50))
      : query(col, where('targetRoles', 'array-contains', role), limit(50));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: SystemNotification[] = snapshot.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id || d.id),
            timestamp: String(data.timestamp || ''),
            title: String(data.title || ''),
            message: String(data.message || ''),
            requestId: typeof data.requestId === 'string' ? data.requestId : undefined,
            targetRoles: Array.isArray(data.targetRoles)
              ? (data.targetRoles as UserRole[])
              : [],
            severity:
              (data.severity as SystemNotification['severity']) || 'info',
            read: Boolean(data.read),
          };
        })
        .sort((a, b) => b.id.localeCompare(a.id));
      onData(list);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'notifications');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export function subscribeMasterUnits(
  onData: (units: MasterUnit[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'masterUnits'),
    where('bidang', 'in', BIDANG_LIST),
    limit(100)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: MasterUnit[] = snapshot.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id || d.id),
            namaUnit: String(data.namaUnit || ''),
            bidang: String(data.bidang || BIDANG_LIST[0]),
            seksi: String(data.seksi || ''),
          };
        })
        .sort((a, b) => a.id.localeCompare(b.id));
      onData(list);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'masterUnits');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

// ============================================================================
// QR LETTER EXPEDITION (/letterLogs/{letterId})
// ============================================================================
const QUEUE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomToken(len: number): string {
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += QUEUE_ALPHABET[Math.floor(Math.random() * QUEUE_ALPHABET.length)];
  }
  return out;
}

export function generateLetterQueueCode(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `SRT-${yy}${mm}${dd}-${randomToken(4)}`;
}

function nowDateTimeLabel(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function uniqueBoundedPair(first: string, second?: string): string[] {
  const cleanFirst = clampStr(first, 120, 'Unit RSUD');
  if (!second || !second.trim() || second.trim() === cleanFirst) {
    return [cleanFirst];
  }
  return [cleanFirst, clampStr(second, 120)];
}

function mapDocToLetterLog(docId: string, data: Record<string, unknown>): LetterLog {
  const rawUrgensi = String(data.urgensi || 'Biasa');
  const urgensi: LetterUrgency =
    rawUrgensi === 'Sangat Segera' || rawUrgensi === 'Segera' ? rawUrgensi : 'Biasa';
  const status: LetterStatus =
    data.status === 'DISERAHKAN_KE_UNIT'
      ? 'DISERAHKAN_KE_UNIT'
      : 'DIAJUKAN_KE_SEKRETARIS';

  return {
    id: String(data.id || docId),
    kodeAntrian: String(data.kodeAntrian || docId),
    handoverToken: String(data.handoverToken || ''),
    urgensi,
    status,
    createdByUid: String(data.createdByUid || ''),
    tglMasukSurat: String(data.tglMasukSurat || ''),
    namaPengaju: String(data.namaPengaju || '-'),
    unitPengaju: String(data.unitPengaju || '-'),
    bidangPengaju: String(data.bidangPengaju || BIDANG_LIST[0]),
    seksiPengaju: String(data.seksiPengaju || ''),
    perihal: String(data.perihal || ''),
    ttdPengajuDataUrl: String(data.ttdPengajuDataUrl || ''),
    submittedAtLabel: String(data.submittedAtLabel || ''),
    tglDiberikanSurat: String(data.tglDiberikanSurat || ''),
    namaPenerima: String(data.namaPenerima || ''),
    unitPenerima: String(data.unitPenerima || ''),
    bidangPenerima: String(data.bidangPenerima || ''),
    seksiPenerima: String(data.seksiPenerima || ''),
    catatanPenyerahan: String(data.catatanPenyerahan || ''),
    ttdPenerimaDataUrl: String(data.ttdPenerimaDataUrl || ''),
    handedOverAtLabel: String(data.handedOverAtLabel || ''),
    handedOverByUid: String(data.handedOverByUid || ''),
    involvedUnits: Array.isArray(data.involvedUnits)
      ? (data.involvedUnits as string[])
      : [String(data.unitPengaju || '')].filter(Boolean),
    involvedBidangs: Array.isArray(data.involvedBidangs)
      ? (data.involvedBidangs as string[])
      : [String(data.bidangPengaju || BIDANG_LIST[0])].filter(Boolean),
    involvedSeksis: Array.isArray(data.involvedSeksis)
      ? (data.involvedSeksis as string[])
      : [String(data.seksiPengaju || '')].filter(Boolean),
  };
}

export function subscribeLetterLogs(
  user: UserAccount,
  onData: (logs: LetterLog[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const role = normalizeRoleKey(user.role);
  const col = collection(db, 'letterLogs');

  let q;
  if (role === 'SUPER_ADMIN' || role === 'SEKRETARIS' || role === 'DIREKTUR') {
    q = query(col, limit(100));
  } else if (role === 'KABID' && user.bidangScope !== 'ALL') {
    q = query(col, where('involvedBidangs', 'array-contains', user.bidangScope), limit(100));
  } else if (
    (role === 'KASI' || role === 'STAF_MANAJEMEN') &&
    user.seksiScope &&
    user.seksiScope !== 'ALL'
  ) {
    q = query(col, where('involvedSeksis', 'array-contains', user.seksiScope), limit(100));
  } else if ((role === 'UNIT' || role === 'STAF_UNIT') && user.unitScope !== 'ALL') {
    q = query(col, where('involvedUnits', 'array-contains', user.unitScope), limit(100));
  } else {
    q = query(col, limit(100));
  }

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToLetterLog(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          const dateCmp = b.tglMasukSurat.localeCompare(a.tglMasukSurat);
          if (dateCmp !== 0) return dateCmp;
          return b.submittedAtLabel.localeCompare(a.submittedAtLabel) || b.id.localeCompare(a.id);
        });
      onData(list);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'letterLogs');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export async function getLetterLogById(letterId: string): Promise<LetterLog | null> {
  const docId = sanitizeId(letterId.toUpperCase());
  const path = `letterLogs/${docId}`;
  try {
    const snap = await getDoc(doc(db, 'letterLogs', docId));
    if (!snap.exists()) return null;
    return mapDocToLetterLog(snap.id, snap.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function createLetterLogInFirestore(
  input: {
    tglMasukSurat: string;
    namaPengaju: string;
    unitPengaju: string;
    urgensi: LetterUrgency;
    perihal?: string;
    ttdPengajuDataUrl: string;
  },
  actorUid: string,
  masterUnits: MasterUnit[] = DEFAULT_MASTER_UNITS
): Promise<LetterLog> {
  const docId = sanitizeId(generateLetterQueueCode());
  const handoverToken = randomToken(10);
  const path = `letterLogs/${docId}`;
  const cleanUnit = clampStr(input.unitPengaju, 120, 'Unit RSUD');
  const mapped = resolveUnitMapping(cleanUnit, masterUnits);
  const bidangPengaju = BIDANG_LIST.includes(mapped.bidang)
    ? mapped.bidang
    : BIDANG_LIST[0];
  const seksiPengaju = clampStr(mapped.seksi, 120, 'Seksi Pelayanan Medik dan Penunjang Medik');
  const submittedAtLabel = nowDateTimeLabel();

  const payload = {
    id: docId,
    kodeAntrian: docId,
    handoverToken,
    urgensi: input.urgensi,
    status: 'DIAJUKAN_KE_SEKRETARIS' as LetterStatus,
    createdByUid: sanitizeId(actorUid),
    tglMasukSurat: clampStr(input.tglMasukSurat, 20),
    namaPengaju: clampStr(input.namaPengaju, 120),
    unitPengaju: cleanUnit,
    bidangPengaju,
    seksiPengaju,
    perihal: clampStr(input.perihal || '', 300),
    ttdPengajuDataUrl: input.ttdPengajuDataUrl.slice(0, 45000),
    submittedAtLabel,
    tglDiberikanSurat: '',
    namaPenerima: '',
    unitPenerima: '',
    bidangPenerima: '',
    seksiPenerima: '',
    catatanPenyerahan: '',
    ttdPenerimaDataUrl: '',
    handedOverAtLabel: '',
    handedOverByUid: '',
    involvedUnits: [cleanUnit],
    involvedBidangs: [bidangPengaju],
    involvedSeksis: [seksiPengaju],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'letterLogs', docId), payload);
    return mapDocToLetterLog(docId, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function completeLetterHandoverInFirestore(
  existingLog: LetterLog,
  input: {
    tglDiberikanSurat: string;
    namaPenerima: string;
    unitPenerima: string;
    catatanPenyerahan?: string;
    ttdPenerimaDataUrl: string;
  },
  actorUid: string,
  masterUnits: MasterUnit[] = DEFAULT_MASTER_UNITS
): Promise<LetterLog> {
  const docId = sanitizeId(existingLog.id);
  const path = `letterLogs/${docId}`;
  const cleanUnitPenerima = clampStr(input.unitPenerima, 120, 'Unit RSUD');
  const mapped = resolveUnitMapping(cleanUnitPenerima, masterUnits);
  const bidangPenerima = BIDANG_LIST.includes(mapped.bidang)
    ? mapped.bidang
    : BIDANG_LIST[0];
  const seksiPenerima = clampStr(mapped.seksi, 120, 'Seksi Pelayanan Medik dan Penunjang Medik');
  const handedOverAtLabel = nowDateTimeLabel();

  const involvedUnits = uniqueBoundedPair(existingLog.unitPengaju, cleanUnitPenerima);
  const involvedBidangs = uniqueBoundedPair(existingLog.bidangPengaju, bidangPenerima);
  const involvedSeksis = uniqueBoundedPair(existingLog.seksiPengaju, seksiPenerima);

  const updatePatch = {
    status: 'DISERAHKAN_KE_UNIT' as LetterStatus,
    tglDiberikanSurat: clampStr(input.tglDiberikanSurat, 20),
    namaPenerima: clampStr(input.namaPenerima, 120),
    unitPenerima: cleanUnitPenerima,
    bidangPenerima,
    seksiPenerima,
    catatanPenyerahan: clampStr(input.catatanPenyerahan || '', 500),
    ttdPenerimaDataUrl: input.ttdPenerimaDataUrl.slice(0, 45000),
    handedOverAtLabel,
    handedOverByUid: sanitizeId(actorUid),
    involvedUnits,
    involvedBidangs,
    involvedSeksis,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'letterLogs', docId), updatePatch);
    return {
      ...existingLog,
      ...updatePatch,
      status: 'DISERAHKAN_KE_UNIT',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteLetterLogInFirestore(letterId: string): Promise<void> {
  const docId = sanitizeId(letterId);
  const path = `letterLogs/${docId}`;
  try {
    await deleteDoc(doc(db, 'letterLogs', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// CRUD MUTATIONS
// ============================================================================
export async function createRequestInFirestore(
  req: UnitRequest,
  ownerUid: string,
  masterUnits?: MasterUnit[]
): Promise<void> {
  const docId = sanitizeId(req.id);
  const path = `requests/${docId}`;
  try {
    const payload = buildRequestWritePayload(req, ownerUid, masterUnits);
    await setDoc(doc(db, 'requests', docId), payload);

    // Append immutable audit entry to subcollection /requests/{id}/auditLogs/{logId}
    const firstAudit = req.auditTrail[0];
    if (firstAudit) {
      const logId = sanitizeId(firstAudit.id);
      await setDoc(doc(db, 'requests', docId, 'auditLogs', logId), {
        id: logId,
        requestId: docId,
        actorUid: sanitizeId(ownerUid),
        actor: clampStr(firstAudit.actor, 120, req.pelapor),
        role: normalizeRoleKey(firstAudit.role),
        action: clampStr(firstAudit.action, 200, 'Pengajuan Kendala & Kebutuhan Unit'),
        note: clampStr(firstAudit.note, 3000, '-'),
        timestampLabel: clampStr(firstAudit.timestamp, 40, req.timestamp),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRequestValidationInFirestore(
  requestId: string,
  actorRole: UserRole,
  actorUid: string,
  updatedRequest: UnitRequest,
  newAuditEntry: AuditEntry
): Promise<void> {
  const docId = sanitizeId(requestId);
  const path = `requests/${docId}`;
  const trimmedAudit = (updatedRequest.auditTrail || []).slice(-30).map((entry) => ({
    id: sanitizeId(entry.id),
    timestamp: clampStr(entry.timestamp, 40),
    actor: clampStr(entry.actor, 120, 'Petugas RSUD'),
    role: normalizeRoleKey(entry.role),
    action: clampStr(entry.action, 200, 'Validasi'),
    note: clampStr(entry.note, 3000, '-'),
  }));

  // Strictly match affectedKeys().hasOnly(...) per role in firestore.rules
  let updatePatch: Record<string, unknown>;
  const normRole = normalizeRoleKey(actorRole);

  if (normRole === 'KASI') {
    updatePatch = {
      namaKasi: clampStr(updatedRequest.namaKasi, 160),
      masukanKasi: clampStr(updatedRequest.masukanKasi, 3000),
      targetAnggaran: updatedRequest.targetAnggaran,
      prioritas: updatedRequest.prioritas,
      stage: updatedRequest.stage,
      auditTrail: trimmedAudit,
      updatedAt: serverTimestamp(),
    };
  } else if (normRole === 'KABID') {
    updatePatch = {
      namaKabid: clampStr(updatedRequest.namaKabid, 160),
      masukanKabid: clampStr(updatedRequest.masukanKabid, 3000),
      targetAnggaran: updatedRequest.targetAnggaran,
      prioritas: updatedRequest.prioritas,
      stage: updatedRequest.stage,
      auditTrail: trimmedAudit,
      updatedAt: serverTimestamp(),
    };
  } else if (normRole === 'DIREKTUR') {
    updatePatch = {
      disposisiDirektur: clampStr(updatedRequest.disposisiDirektur, 3000),
      keputusanDirektur: clampStr(updatedRequest.keputusanDirektur, 120),
      targetAnggaran: updatedRequest.targetAnggaran,
      prioritas: updatedRequest.prioritas,
      arahDirektur: resolveDirectorRouting(updatedRequest),
      stage: updatedRequest.stage,
      auditTrail: trimmedAudit,
      updatedAt: serverTimestamp(),
    };
  } else {
    // SUPER_ADMIN / SEKRETARIS
    updatePatch = {
      namaKasi: clampStr(updatedRequest.namaKasi, 160),
      masukanKasi: clampStr(updatedRequest.masukanKasi, 3000),
      namaKabid: clampStr(updatedRequest.namaKabid, 160),
      masukanKabid: clampStr(updatedRequest.masukanKabid, 3000),
      catatanSekretaris: clampStr(updatedRequest.catatanSekretaris, 3000),
      disposisiDirektur: clampStr(updatedRequest.disposisiDirektur, 3000),
      keputusanDirektur: clampStr(updatedRequest.keputusanDirektur, 120),
      targetAnggaran: updatedRequest.targetAnggaran,
      prioritas: updatedRequest.prioritas,
      butuhKebijakanDirektur: Boolean(updatedRequest.butuhKebijakanDirektur),
      arahDirektur: resolveDirectorRouting(updatedRequest),
      stage: updatedRequest.stage,
      auditTrail: trimmedAudit,
      updatedAt: serverTimestamp(),
    };
  }

  try {
    await updateDoc(doc(db, 'requests', docId), updatePatch);

    const logId = sanitizeId(`${newAuditEntry.id}_${Date.now()}`);
    await setDoc(doc(db, 'requests', docId, 'auditLogs', logId), {
      id: logId,
      requestId: docId,
      actorUid: sanitizeId(actorUid),
      actor: clampStr(newAuditEntry.actor, 120, 'Pejabat RSUD'),
      role: normalizeRoleKey(newAuditEntry.role),
      action: clampStr(newAuditEntry.action, 200, 'Pembaruan Validasi'),
      note: clampStr(newAuditEntry.note, 3000, '-'),
      timestampLabel: clampStr(newAuditEntry.timestamp, 40),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createArchiveInFirestore(
  archive: ArchiveDocument,
  ownerUid: string
): Promise<void> {
  const docId = sanitizeId(archive.id);
  const path = `archives/${docId}`;
  try {
    await setDoc(doc(db, 'archives', docId), buildArchiveWritePayload(archive, ownerUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateArchiveStatusInFirestore(
  archiveId: string,
  statusDokumen: ArchiveDocument['statusDokumen']
): Promise<void> {
  const docId = sanitizeId(archiveId);
  const path = `archives/${docId}`;
  try {
    await updateDoc(doc(db, 'archives', docId), {
      statusDokumen,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteArchiveInFirestore(archiveId: string): Promise<void> {
  const docId = sanitizeId(archiveId);
  const path = `archives/${docId}`;
  try {
    await deleteDoc(doc(db, 'archives', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createNotificationInFirestore(
  notif: SystemNotification,
  createdByUid: string
): Promise<void> {
  const docId = sanitizeId(notif.id);
  const path = `notifications/${docId}`;
  try {
    await setDoc(
      doc(db, 'notifications', docId),
      buildNotificationWritePayload(notif, createdByUid)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markNotificationsReadInFirestore(
  notifIds: string[]
): Promise<void> {
  if (notifIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    notifIds.slice(0, 100).forEach((id) => {
      batch.update(doc(db, 'notifications', sanitizeId(id)), {
        read: true,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

export async function createUserProfileInFirestore(
  uid: string,
  data: {
    username: string;
    email: string;
    namaLengkap: string;
    jabatan: string;
    role: UserRole;
    unitScope: string;
    bidangScope: string;
    seksiScope: string;
    active: boolean;
  }
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const path = `users/${cleanUid}`;
  try {
    await setDoc(doc(db, 'users', cleanUid), {
      uid: cleanUid,
      username: clampStr(
        data.username || extractUsernameFromEmail(data.email),
        64,
        'pegawai'
      ).toLowerCase(),
      email: clampStr(data.email, 160).toLowerCase(),
      namaLengkap: clampStr(data.namaLengkap, 120, 'Pegawai RSUD'),
      jabatan: clampStr(data.jabatan, 160, 'Staf RSUD'),
      role: normalizeRoleKey(data.role),
      unitScope: clampStr(data.unitScope, 120, 'ALL'),
      bidangScope: clampStr(data.bidangScope, 120, 'ALL'),
      seksiScope: clampStr(data.seksiScope, 120, 'ALL'),
      active: Boolean(data.active),
      createdAtLabel: todayLabel(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateUserProfileInFirestore(
  uid: string,
  updates: {
    username?: string;
    email?: string;
    namaLengkap: string;
    jabatan: string;
    role: UserRole;
    unitScope: string;
    bidangScope: string;
    seksiScope: string;
    active: boolean;
  },
  allowCredentialFields = false
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const path = `users/${cleanUid}`;
  const patch: Record<string, unknown> = {
    namaLengkap: clampStr(updates.namaLengkap, 120, 'Pegawai RSUD'),
    jabatan: clampStr(updates.jabatan, 160, 'Staf RSUD'),
    role: normalizeRoleKey(updates.role),
    unitScope: clampStr(updates.unitScope, 120, 'ALL'),
    bidangScope: clampStr(updates.bidangScope, 120, 'ALL'),
    seksiScope: clampStr(updates.seksiScope, 120, 'ALL'),
    active: Boolean(updates.active),
    updatedAt: serverTimestamp(),
  };
  if (allowCredentialFields) {
    if (updates.username && updates.username.trim()) {
      patch.username = clampStr(updates.username, 64, 'pegawai').toLowerCase();
    }
    if (updates.email && updates.email.trim()) {
      patch.email = clampStr(updates.email, 160).toLowerCase();
    }
  }
  try {
    await updateDoc(doc(db, 'users', cleanUid), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleUserActiveInFirestore(
  uid: string,
  nextActive: boolean
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const path = `users/${cleanUid}`;
  try {
    await updateDoc(doc(db, 'users', cleanUid), {
      active: nextActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteUserProfileInFirestore(uid: string): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const path = `users/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertMasterUnitInFirestore(
  unit: MasterUnit,
  isNew: boolean
): Promise<void> {
  const docId = sanitizeId(unit.id);
  const path = `masterUnits/${docId}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'masterUnits', docId), {
        id: docId,
        namaUnit: clampStr(unit.namaUnit, 120),
        bidang: BIDANG_LIST.includes(unit.bidang) ? unit.bidang : BIDANG_LIST[0],
        seksi: clampStr(unit.seksi, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'masterUnits', docId), {
        namaUnit: clampStr(unit.namaUnit, 120),
        bidang: BIDANG_LIST.includes(unit.bidang) ? unit.bidang : BIDANG_LIST[0],
        seksi: clampStr(unit.seksi, 120),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteMasterUnitInFirestore(unitId: string): Promise<void> {
  const docId = sanitizeId(unitId);
  const path = `masterUnits/${docId}`;
  try {
    await deleteDoc(doc(db, 'masterUnits', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// EXPLICIT USER-TRIGGERED SEEDING GUARDED BY /meta/seedState
// ============================================================================
export async function checkFirestoreSeedState(): Promise<{
  seeded: boolean;
  requestCount: number;
  archiveCount: number;
}> {
  try {
    const snap = await getDoc(doc(db, 'meta', 'seedState'));
    if (!snap.exists()) {
      return { seeded: false, requestCount: 0, archiveCount: 0 };
    }
    const data = snap.data() as Record<string, unknown>;
    return {
      seeded: Boolean(data.seeded),
      requestCount: typeof data.requestCount === 'number' ? data.requestCount : 0,
      archiveCount: typeof data.archiveCount === 'number' ? data.archiveCount : 0,
    };
  } catch {
    return { seeded: false, requestCount: 0, archiveCount: 0 };
  }
}

export async function seedInitialRSUDDataToFirestore(
  requests: UnitRequest[],
  archives: ArchiveDocument[],
  notifications: SystemNotification[],
  masterUnits: MasterUnit[],
  actorUid: string
): Promise<void> {
  try {
    const batch = writeBatch(db);

    masterUnits.forEach((unit) => {
      const id = sanitizeId(unit.id);
      batch.set(doc(db, 'masterUnits', id), {
        id,
        namaUnit: clampStr(unit.namaUnit, 120),
        bidang: BIDANG_LIST.includes(unit.bidang) ? unit.bidang : BIDANG_LIST[0],
        seksi: clampStr(unit.seksi, 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    requests.forEach((req) => {
      const id = sanitizeId(req.id);
      batch.set(
        doc(db, 'requests', id),
        buildRequestWritePayload(req, actorUid, masterUnits)
      );
    });

    archives.forEach((arch) => {
      const id = sanitizeId(arch.id);
      batch.set(
        doc(db, 'archives', id),
        buildArchiveWritePayload(arch, actorUid)
      );
    });

    notifications.forEach((notif) => {
      const id = sanitizeId(notif.id);
      batch.set(
        doc(db, 'notifications', id),
        buildNotificationWritePayload(notif, actorUid)
      );
    });

    batch.set(doc(db, 'meta', 'seedState'), {
      seeded: true,
      seededBy: sanitizeId(actorUid),
      requestCount: requests.length,
      archiveCount: archives.length,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/seedState');
  }
}

// ============================================================================
// BOOKING RUANGAN RSUD (/meetingRooms & /roomBookings)
// ============================================================================
function sanitizeHexColor(hex?: string): string {
  const clean = String(hex || '').trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(clean)) return clean.toUpperCase();
  return '#3D5552';
}

function mapDocToMeetingRoom(docId: string, data: Record<string, unknown>): MeetingRoom {
  return {
    id: String(data.id || docId),
    namaRuangan: String(data.namaRuangan || 'Ruangan RSUD'),
    lokasi: String(data.lokasi || ''),
    kapasitas: typeof data.kapasitas === 'number' && data.kapasitas >= 1 ? data.kapasitas : 10,
    deskripsi: String(data.deskripsi || ''),
    colorAccent: sanitizeHexColor(typeof data.colorAccent === 'string' ? data.colorAccent : '#3D5552'),
    active: data.active !== false,
    sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 99,
  };
}

function mapDocToRoomBooking(docId: string, data: Record<string, unknown>): RoomBooking {
  const jamMulai = String(data.jamMulai || '08:00');
  const jamSelesai = String(data.jamSelesai || '09:00');
  const startMinutes =
    typeof data.startMinutes === 'number'
      ? data.startMinutes
      : Math.max(0, parseTimeToMinutes(jamMulai));
  const endMinutes =
    typeof data.endMinutes === 'number'
      ? data.endMinutes
      : Math.max(startMinutes + 30, parseTimeToMinutes(jamSelesai));
  const status: RoomBookingStatus =
    data.status === 'DIBATALKAN' ? 'DIBATALKAN' : 'TERJADWAL';

  return {
    id: String(data.id || docId),
    roomId: String(data.roomId || ''),
    roomName: String(data.roomName || 'Ruangan RSUD'),
    tanggal: String(data.tanggal || ''),
    jamMulai,
    jamSelesai,
    startMinutes,
    endMinutes,
    judulKegiatan: String(data.judulKegiatan || 'Rapat RSUD'),
    penyelenggara: String(data.penyelenggara || '-'),
    picNama: String(data.picNama || '-'),
    jumlahPeserta:
      typeof data.jumlahPeserta === 'number' && data.jumlahPeserta >= 1
        ? data.jumlahPeserta
        : 1,
    catatan: String(data.catatan || ''),
    status,
    alasanBatal: String(data.alasanBatal || ''),
    createdByUid: String(data.createdByUid || ''),
    createdByName: String(data.createdByName || 'Pegawai RSUD'),
    createdByRole: normalizeRoleKey(String(data.createdByRole || 'UNIT')),
    createdAtLabel: String(data.createdAtLabel || ''),
  };
}

export function subscribeMeetingRooms(
  onData: (rooms: MeetingRoom[], rawEmpty: boolean) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'meetingRooms'),
    where('kapasitas', '>=', 1),
    limit(50)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData(DEFAULT_MEETING_ROOMS, true);
        return;
      }
      const list = snapshot.docs
        .map((d) => mapDocToMeetingRoom(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.namaRuangan.localeCompare(b.namaRuangan));
      onData(list, false);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'meetingRooms');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export async function seedDefaultMeetingRoomsInFirestore(
  rooms: MeetingRoom[] = DEFAULT_MEETING_ROOMS
): Promise<void> {
  try {
    const batch = writeBatch(db);
    rooms.forEach((room, idx) => {
      const id = sanitizeId(room.id);
      batch.set(doc(db, 'meetingRooms', id), {
        id,
        namaRuangan: clampStr(room.namaRuangan, 120, 'Ruangan RSUD'),
        lokasi: clampStr(room.lokasi, 160),
        kapasitas: Math.max(1, Math.min(2000, Math.round(room.kapasitas || 10))),
        deskripsi: clampStr(room.deskripsi, 500),
        colorAccent: sanitizeHexColor(room.colorAccent),
        active: room.active !== false,
        sortOrder: Math.max(0, Math.min(1000, Math.round(room.sortOrder ?? idx + 1))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meetingRooms');
  }
}

export async function upsertMeetingRoomInFirestore(
  room: MeetingRoom,
  isNew: boolean
): Promise<void> {
  const docId = sanitizeId(room.id);
  const path = `meetingRooms/${docId}`;
  const cleanKapasitas = Math.max(1, Math.min(2000, Math.round(room.kapasitas || 10)));
  const cleanSort = Math.max(0, Math.min(1000, Math.round(room.sortOrder || 10)));
  try {
    if (isNew) {
      await setDoc(doc(db, 'meetingRooms', docId), {
        id: docId,
        namaRuangan: clampStr(room.namaRuangan, 120, 'Ruangan Baru'),
        lokasi: clampStr(room.lokasi, 160),
        kapasitas: cleanKapasitas,
        deskripsi: clampStr(room.deskripsi, 500),
        colorAccent: sanitizeHexColor(room.colorAccent),
        active: room.active !== false,
        sortOrder: cleanSort,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'meetingRooms', docId), {
        namaRuangan: clampStr(room.namaRuangan, 120, 'Ruangan RSUD'),
        lokasi: clampStr(room.lokasi, 160),
        kapasitas: cleanKapasitas,
        deskripsi: clampStr(room.deskripsi, 500),
        colorAccent: sanitizeHexColor(room.colorAccent),
        active: room.active !== false,
        sortOrder: cleanSort,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteMeetingRoomInFirestore(roomId: string): Promise<void> {
  const docId = sanitizeId(roomId);
  const path = `meetingRooms/${docId}`;
  try {
    await deleteDoc(doc(db, 'meetingRooms', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeRoomBookings(
  onData: (bookings: RoomBooking[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'roomBookings'),
    where('status', 'in', ['TERJADWAL', 'DIBATALKAN']),
    limit(300)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapDocToRoomBooking(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => {
          const dateCmp = a.tanggal.localeCompare(b.tanggal);
          if (dateCmp !== 0) return dateCmp;
          return a.startMinutes - b.startMinutes || a.id.localeCompare(b.id);
        });
      onData(list);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'roomBookings');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export function generateRoomBookingId(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `BKG-${yy}${mm}${dd}-${randomToken(4)}`;
}

export async function createRoomBookingInFirestore(
  input: {
    roomId: string;
    roomName: string;
    tanggal: string;
    jamMulai: string;
    jamSelesai: string;
    judulKegiatan: string;
    penyelenggara: string;
    picNama: string;
    jumlahPeserta: number;
    catatan: string;
  },
  actorUser: UserAccount,
  actorUid: string
): Promise<RoomBooking> {
  const docId = sanitizeId(generateRoomBookingId());
  const path = `roomBookings/${docId}`;
  const startMinutes = parseTimeToMinutes(input.jamMulai);
  const endMinutes = parseTimeToMinutes(input.jamSelesai);
  if (startMinutes < 0 || endMinutes <= startMinutes || endMinutes > 1440) {
    throw new Error('Rentang jam selesai harus lebih akhir dari jam mulai.');
  }

  const createdAtLabel = nowDateTimeLabel();
  const payload = {
    id: docId,
    roomId: sanitizeId(input.roomId),
    roomName: clampStr(input.roomName, 120, 'Ruangan RSUD'),
    tanggal: clampStr(input.tanggal, 10),
    jamMulai: minutesToTimeStr(startMinutes),
    jamSelesai: minutesToTimeStr(endMinutes),
    startMinutes,
    endMinutes,
    judulKegiatan: clampStr(input.judulKegiatan, 200, 'Rapat RSUD'),
    penyelenggara: clampStr(input.penyelenggara, 160, 'Unit RSUD'),
    picNama: clampStr(input.picNama, 120, actorUser.namaLengkap),
    jumlahPeserta: Math.max(1, Math.min(2000, Math.round(input.jumlahPeserta || 1))),
    catatan: clampStr(input.catatan, 1000),
    status: 'TERJADWAL' as RoomBookingStatus,
    alasanBatal: '',
    createdByUid: sanitizeId(actorUid),
    createdByName: clampStr(actorUser.namaLengkap, 120, 'Pegawai RSUD'),
    createdByRole: normalizeRoleKey(actorUser.role),
    createdAtLabel,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'roomBookings', docId), payload);
    return mapDocToRoomBooking(docId, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRoomBookingInFirestore(
  bookingId: string,
  input: {
    roomId: string;
    roomName: string;
    tanggal: string;
    jamMulai: string;
    jamSelesai: string;
    judulKegiatan: string;
    penyelenggara: string;
    picNama: string;
    jumlahPeserta: number;
    catatan: string;
  }
): Promise<void> {
  const docId = sanitizeId(bookingId);
  const path = `roomBookings/${docId}`;
  const startMinutes = parseTimeToMinutes(input.jamMulai);
  const endMinutes = parseTimeToMinutes(input.jamSelesai);
  if (startMinutes < 0 || endMinutes <= startMinutes || endMinutes > 1440) {
    throw new Error('Rentang jam selesai harus lebih akhir dari jam mulai.');
  }

  try {
    await updateDoc(doc(db, 'roomBookings', docId), {
      roomId: sanitizeId(input.roomId),
      roomName: clampStr(input.roomName, 120, 'Ruangan RSUD'),
      tanggal: clampStr(input.tanggal, 10),
      jamMulai: minutesToTimeStr(startMinutes),
      jamSelesai: minutesToTimeStr(endMinutes),
      startMinutes,
      endMinutes,
      judulKegiatan: clampStr(input.judulKegiatan, 200, 'Rapat RSUD'),
      penyelenggara: clampStr(input.penyelenggara, 160, 'Unit RSUD'),
      picNama: clampStr(input.picNama, 120, 'PIC Rapat'),
      jumlahPeserta: Math.max(1, Math.min(2000, Math.round(input.jumlahPeserta || 1))),
      catatan: clampStr(input.catatan, 1000),
      status: 'TERJADWAL',
      alasanBatal: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelRoomBookingInFirestore(
  bookingId: string,
  alasanBatal: string
): Promise<void> {
  const docId = sanitizeId(bookingId);
  const path = `roomBookings/${docId}`;
  try {
    await updateDoc(doc(db, 'roomBookings', docId), {
      status: 'DIBATALKAN',
      alasanBatal: clampStr(alasanBatal, 400, 'Dibatalkan oleh penyelenggara'),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteRoomBookingInFirestore(bookingId: string): Promise<void> {
  const docId = sanitizeId(bookingId);
  const path = `roomBookings/${docId}`;
  try {
    await deleteDoc(doc(db, 'roomBookings', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ============================================================================
// SUPER-ADMIN-ONLY CREDENTIAL VAULT (/accountCredentials/{userId})
// ============================================================================
export interface AccountCredentialRecord {
  uid: string;
  username: string;
  email: string;
  passwordValue: string;
  updatedAtLabel: string;
  updatedByUid: string;
}

function nowVaultLabel(): string {
  const now = new Date();
  return `${todayLabel()} ${String(now.getHours()).padStart(2, '0')}:${String(
    now.getMinutes()
  ).padStart(2, '0')}`;
}

export function subscribeAccountCredentials(
  onData: (recordsByUid: Record<string, AccountCredentialRecord>) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(collection(db, 'accountCredentials'), limit(250));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, AccountCredentialRecord> = {};
      snapshot.docs.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        map[d.id] = {
          uid: String(data.uid || d.id),
          username: String(data.username || ''),
          email: String(data.email || ''),
          passwordValue: String(data.passwordValue || ''),
          updatedAtLabel: String(data.updatedAtLabel || ''),
          updatedByUid: String(data.updatedByUid || ''),
        };
      });
      onData(map);
    },
    (err) => {
      const formatted = buildFirestoreError(err, OperationType.LIST, 'accountCredentials');
      if (onError) onError(formatted);
      else throw formatted;
    }
  );
}

export async function saveAccountCredentialInFirestore(
  uid: string,
  data: {
    username: string;
    email: string;
    passwordValue: string;
    updatedByUid: string;
  },
  options?: { isSelfUpdate?: boolean; forceCreate?: boolean }
): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const path = `accountCredentials/${cleanUid}`;
  const cleanUsername = clampStr(data.username, 64, 'pegawai').toLowerCase();
  const cleanEmail = clampStr(data.email, 160).toLowerCase();
  const cleanPassword = clampStr(data.passwordValue, 128);
  const cleanActor = sanitizeId(data.updatedByUid);
  const label = nowVaultLabel();

  if (cleanPassword.length < 6) {
    throw new Error('Kata sandi minimal 6 karakter untuk disimpan di Brankas.');
  }

  const ref = doc(db, 'accountCredentials', cleanUid);

  const createFullDoc = async () => {
    await setDoc(ref, {
      uid: cleanUid,
      username: cleanUsername,
      email: cleanEmail,
      passwordValue: cleanPassword,
      updatedAtLabel: label,
      updatedByUid: cleanActor,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  try {
    if (options?.forceCreate) {
      await createFullDoc();
      return;
    }

    const updatePayload = options?.isSelfUpdate
      ? {
          passwordValue: cleanPassword,
          updatedAtLabel: label,
          updatedByUid: cleanActor,
          updatedAt: serverTimestamp(),
        }
      : {
          username: cleanUsername,
          email: cleanEmail,
          passwordValue: cleanPassword,
          updatedAtLabel: label,
          updatedByUid: cleanActor,
          updatedAt: serverTimestamp(),
        };

    try {
      await updateDoc(ref, updatePayload);
    } catch (updateErr) {
      const code =
        typeof updateErr === 'object' && updateErr !== null && 'code' in updateErr
          ? String((updateErr as { code?: unknown }).code)
          : '';
      if (code === 'not-found') {
        await createFullDoc();
      } else {
        throw updateErr;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function batchSyncAccountCredentialsInFirestore(
  items: Array<{ uid: string; username: string; email: string }>,
  passwordValue: string,
  updatedByUid: string,
  existingUids: Set<string>
): Promise<number> {
  if (items.length === 0) return 0;
  const cleanPassword = clampStr(passwordValue, 128);
  if (cleanPassword.length < 6) {
    throw new Error('Kata sandi minimal 6 karakter.');
  }
  const cleanActor = sanitizeId(updatedByUid);
  const label = nowVaultLabel();

  try {
    const chunkSize = 400;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((item) => {
        const cleanUid = sanitizeId(item.uid);
        const cleanUsername = clampStr(item.username, 64, 'pegawai').toLowerCase();
        const cleanEmail = clampStr(item.email, 160).toLowerCase();
        const ref = doc(db, 'accountCredentials', cleanUid);
        if (existingUids.has(cleanUid)) {
          batch.update(ref, {
            username: cleanUsername,
            email: cleanEmail,
            passwordValue: cleanPassword,
            updatedAtLabel: label,
            updatedByUid: cleanActor,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            uid: cleanUid,
            username: cleanUsername,
            email: cleanEmail,
            passwordValue: cleanPassword,
            updatedAtLabel: label,
            updatedByUid: cleanActor,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      });
      await batch.commit();
    }
    return items.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'accountCredentials');
  }
}

export async function deleteAccountCredentialInFirestore(uid: string): Promise<void> {
  const cleanUid = sanitizeId(uid);
  const path = `accountCredentials/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'accountCredentials', cleanUid));
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'not-found') return;
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}


