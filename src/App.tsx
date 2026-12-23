/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  Archive,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  ClipboardCheck,
  ClipboardPlus,
  Database,
  DatabaseBackup,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  QrCode,
  Users,
  X,
} from 'lucide-react';
import {
  ArchiveDocument,
  AuditEntry,
  BackupConfig,
  BackupSnapshot,
  BudgetTarget,
  DEFAULT_MASTER_UNITS,
  DEFAULT_MEETING_ROOMS,
  DirectorRoutingStatus,
  hasTimeOverlap,
  IssueCategory,
  LetterLog,
  LetterUrgency,
  MasterUnit,
  MeetingRoom,
  NavSection,
  parseTimeToMinutes,
  PriorityLevel,
  resolveUnitMapping,
  ROLES,
  RoomBooking,
  SystemNotification,
  UnitRequest,
  UserAccount,
  UserRole,
  ValidationStage,
} from './types';
import {
  computeIntegrityChecksum,
  normalizeRequestsFromCSV,
} from './utils/csvParser';
import {
  canAccessNav,
  canManageRooms,
  canManageUsers,
  canModifyBackups,
  canSubmitRequest,
  canValidateRequest,
  filterArchivesByUser,
  filterLetterLogsByUser,
  filterNotificationsByUser,
  filterRequestsByUser,
  getScopeBadgeLabel,
} from './utils/rbac';
import { INITIAL_ARCHIVES } from './data/initialArchives';
import {
  auth,
  createStaffAuthAccount,
  deleteStaffAuthAccountWithPassword,
  formatFirebaseAuthError,
  googleProvider,
  isFirebaseRateLimitError,
  isInternalStaffEmail,
  signInStaffWithPassword,
  toStaffEmail,
  updateStaffPasswordWithOldPassword,
  verifyStaffPassword,
} from './firebase';
import {
  AccountCredentialRecord,
  batchSyncAccountCredentialsInFirestore,
  cancelRoomBookingInFirestore,
  checkFirestoreSeedState,
  completeLetterHandoverInFirestore,
  createArchiveInFirestore,
  createLetterLogInFirestore,
  createNotificationInFirestore,
  createRequestInFirestore,
  createRoomBookingInFirestore,
  createUserProfileInFirestore,
  deleteAccountCredentialInFirestore,
  deleteArchiveInFirestore,
  deleteLetterLogInFirestore,
  deleteMasterUnitInFirestore,
  deleteMeetingRoomInFirestore,
  deleteRoomBookingInFirestore,
  deleteUserProfileInFirestore,
  fetchOrBootstrapUserProfile,
  markNotificationsReadInFirestore,
  saveAccountCredentialInFirestore,
  seedDefaultMeetingRoomsInFirestore,
  seedInitialRSUDDataToFirestore,
  subscribeAccountCredentials,
  subscribeArchives,
  subscribeLetterLogs,
  subscribeMasterUnits,
  subscribeMeetingRooms,
  subscribeNotifications,
  subscribeRequests,
  subscribeRoomBookings,
  subscribeUsers,
  toggleUserActiveInFirestore,
  updateArchiveStatusInFirestore,
  updateRequestValidationInFirestore,
  updateRoomBookingInFirestore,
  updateUserProfileInFirestore,
  upsertMasterUnitInFirestore,
  upsertMeetingRoomInFirestore,
} from './services/firestoreService';
import { OverviewTracker } from './components/OverviewTracker';
import { RequestDetailDrawer } from './components/RequestDetailDrawer';
import { NewRequestModal } from './components/NewRequestModal';
import { InputRequestView } from './components/InputRequestView';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { DigitalArchiveModule } from './components/DigitalArchiveModule';
import { LetterExpeditionModule } from './components/LetterExpeditionModule';
import { LetterQrKioskView, QrKioskMode } from './components/LetterQrKioskView';
import {
  RoomBookingFormPayload,
  RoomBookingModule,
} from './components/RoomBookingModule';
import { RoomBookingQrKioskView } from './components/RoomBookingQrKioskView';
import { RoomMonitorTvView } from './components/RoomMonitorTvView';
import { BackupSecurityModule } from './components/BackupSecurityModule';
import { SystemBlueprintView } from './components/SystemBlueprintView';
import { NotificationDrawer } from './components/NotificationDrawer';
import { LoginResult, LoginScreen } from './components/LoginScreen';
import {
  CreateAccountResult,
  SyncUniformPasswordResult,
  UpdateAccountPayload,
  UpdateAccountResult,
  UserManagementModule,
} from './components/UserManagementModule';
import { ChangeOwnPasswordModal } from './components/ChangeOwnPasswordModal';
import {
  SecretaryReviewModule,
  SecretaryTriagePayload,
} from './components/SecretaryReviewModule';
import { HospitalNetworkDottedGraphic } from './components/MedicalIllustrations';

const CSV_ASSET_PATH = `${import.meta.env.BASE_URL}assets/aistudio/Permintaan_Kerja__Jawaban__-_Form_Responses_1_932c3d51.csv`;

const STORAGE_KEYS = {
  SNAPSHOTS: 'sim_setdir_v3_snapshots',
  BACKUP_CFG: 'sim_setdir_v3_backup_config',
  ACTIVE_NAV: 'sim_setdir_v3_active_nav',
};

const ALL_NAV_ITEMS: {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'ikhtisar', label: 'Ikhtisar & Unit', icon: LayoutDashboard },
  { id: 'rekap_sekretaris', label: 'Rekap & Tinjauan', icon: ClipboardCheck },
  { id: 'input_pengajuan', label: 'Input Pengajuan', icon: ClipboardPlus },
  { id: 'analitik', label: 'Analitik Kebijakan', icon: BarChart3 },
  { id: 'arsip', label: 'Arsip Digital', icon: Archive },
  { id: 'ekspedisi_surat', label: 'Ekspedisi Arsip Surat', icon: QrCode },
  { id: 'booking_ruangan', label: 'Booking Ruangan', icon: Building2 },
  { id: 'kelola_akun', label: 'Kelola Akun', icon: Users },
  { id: 'backup', label: 'Backup & Ekspor', icon: DatabaseBackup },
  { id: 'blueprint', label: 'Perancangan Sistem', icon: BookOpen },
];

type AppQrKioskMode = QrKioskMode | 'booking-ruangan';

function parseQrKioskUrlParams(): { mode: AppQrKioskMode; kode: string } | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    if (
      mode === 'surat-masuk' ||
      mode === 'surat-terima' ||
      mode === 'surat-serah' ||
      mode === 'booking-ruangan'
    ) {
      return {
        mode,
        kode: (params.get('kode') || '').trim().toUpperCase(),
      };
    }
  } catch {
    // ignore URL parse error
  }
  return null;
}

const ACTIVE_UNIT_CHIPS = [
  { code: 'IGD', bg: 'bg-[#2C403D]' },
  { code: 'LAB', bg: 'bg-[#4E6965]' },
  { code: 'FRM', bg: 'bg-[#1985A1]' },
  { code: 'SIM', bg: 'bg-[#14A89A]' },
];

function nowTimestamp(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

function getInitials(name: string): string {
  const clean = name
    .replace(/^(dr\.|apt\.|Hj\.|H\.)\s*/i, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'RS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function buildInitialNotifications(requests: UnitRequest[]): SystemNotification[] {
  const unvalidated = requests.find((r) => r.stage === 'DIAJUKAN_UNIT');
  const nuhaCount = requests.filter((r) =>
    `${r.kendala} ${r.kebutuhan}`.toLowerCase().includes('nuha')
  ).length;
  const directorItems = requests.filter((r) => r.butuhKebijakanDirektur);
  const firstDirector = directorItems[0];

  const list: SystemNotification[] = [];
  if (unvalidated) {
    list.push({
      id: 'NTF-INIT-1',
      timestamp: '03/12/2026 08:00',
      title: `SLA Validasi: ${unvalidated.instalasi} Belum Dianalisis Kasi/Kabid`,
      message: `Tiket ${unvalidated.id} (${unvalidated.pelapor}) terkait perbaikan ventilator ICU dan UPS per lantai belum memiliki masukan Kasi maupun Kabid.`,
      requestId: unvalidated.id,
      targetRoles: ['KASI', 'KABID', 'SEKRETARIS'],
      severity: 'urgent',
      read: false,
    });
  }
  if (firstDirector) {
    list.push({
      id: 'NTF-INIT-2',
      timestamp: '03/12/2026 08:15',
      title: `${directorItems.length} Agenda Memerlukan Keputusan / Kebijakan Direktur`,
      message: `Termasuk kebijakan jadwal/fee DPJP onsite PONEK VK, regulasi pemusnahan limbah Farmasi, SOP kunci Depo IGD, dan pedoman tarif obat direksi.`,
      requestId: firstDirector.id,
      targetRoles: ['SEKRETARIS', 'DIREKTUR'],
      severity: 'warning',
      read: false,
    });
  }
  list.push({
    id: 'NTF-INIT-3',
    timestamp: '02/12/2026 16:40',
    title: `Deteksi Klaster Sistemik: Gangguan Server SIM RS NUHA (${nuhaCount} Unit)`,
    message: `Laporan gangguan NUHA masuk dari Laboratorium, Radiologi, Rekam Medis, Casemix, Rawat Jalan, dan SIM RS. Disarankan eskalasi pengadaan server & UPS.`,
    requestId: requests.find((r) => r.instalasi.includes('SIM RS'))?.id,
    targetRoles: ['SEKRETARIS', 'DIREKTUR', 'KABID'],
    severity: 'warning',
    read: false,
  });
  list.push({
    id: 'NTF-INIT-4',
    timestamp: '30/11/2026 23:00',
    title: 'Sinkronisasi Data Awal RSUD ke Firestore Berhasil',
    message: `${requests.length} pengajuan unit rumah sakit berhasil dinormalisasi dan disimpan ke basis data Firebase Firestore.`,
    targetRoles: ['SEKRETARIS'],
    severity: 'success',
    read: true,
  });

  return list;
}

function createSnapshotRecord(
  requests: UnitRequest[],
  archives: ArchiveDocument[],
  trigger: 'Otomatis Terjadwal' | 'Manual'
): BackupSnapshot {
  const payload = { requests, archives };
  const serialized = JSON.stringify(payload);
  const stamp = new Date();
  const id = `BKP-${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(
    stamp.getDate()
  ).padStart(2, '0')}-${String(stamp.getHours()).padStart(2, '0')}${String(
    stamp.getMinutes()
  ).padStart(2, '0')}${String(stamp.getSeconds()).padStart(2, '0')}`;

  return {
    id,
    createdAt: nowTimestamp(),
    trigger,
    requestCount: requests.length,
    archiveCount: archives.length,
    checksum: computeIntegrityChecksum(serialized),
    sizeKb: Math.max(1, Math.round(serialized.length / 1024)),
    payload,
  };
}

export default function App() {
  // Zero-Login QR Kiosk Mode Detection (?mode=surat-masuk|surat-terima|surat-serah)
  const [qrKioskParams, setQrKioskParams] = useState<{
    mode: AppQrKioskMode;
    kode: string;
  } | null>(() => parseQrKioskUrlParams());

  // Firebase Authentication & RBAC Profile Gate
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [unregisteredUser, setUnregisteredUser] = useState<{
    email: string;
    uid: string;
  } | null>(null);
  const [inactiveMessage, setInactiveMessage] = useState<string | null>(null);
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  // Operational state synchronized in real time with Firestore
  const [masterUnits, setMasterUnits] = useState<MasterUnit[]>(DEFAULT_MASTER_UNITS);
  const [meetingRooms, setMeetingRooms] = useState<MeetingRoom[]>(DEFAULT_MEETING_ROOMS);
  const [roomsNeedSeed, setRoomsNeedSeed] = useState(false);
  const [roomBookings, setRoomBookings] = useState<RoomBooking[]>([]);
  const [roomMonitorMode, setRoomMonitorMode] = useState(false);
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [credentialsByUid, setCredentialsByUid] = useState<
    Record<string, AccountCredentialRecord>
  >({});
  const [requests, setRequests] = useState<UnitRequest[]>([]);
  const [archives, setArchives] = useState<ArchiveDocument[]>([]);
  const [letterLogs, setLetterLogs] = useState<LetterLog[]>([]);
  const [notifications, setNotifications] = useState<SystemNotification[]>([]);
  const [dataReady, setDataReady] = useState(false);
  const [seedState, setSeedState] = useState<{
    checked: boolean;
    seeded: boolean;
  }>({ checked: false, seeded: false });
  const [seedingNow, setSeedingNow] = useState(false);

  // Local UI preferences & offline snapshot history
  const [activeNav, setActiveNav] = useState<NavSection>(() => {
    try {
      const savedNav = localStorage.getItem(STORAGE_KEYS.ACTIVE_NAV) as NavSection | null;
      if (savedNav && ALL_NAV_ITEMS.some((item) => item.id === savedNav)) {
        return savedNav;
      }
    } catch {
      // ignore
    }
    return 'ikhtisar';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<BackupSnapshot[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.SNAPSHOTS);
      if (saved) return JSON.parse(saved) as BackupSnapshot[];
    } catch {
      // ignore
    }
    return [];
  });
  const [backupConfig, setBackupConfig] = useState<BackupConfig>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.BACKUP_CFG);
      if (saved) return JSON.parse(saved) as BackupConfig;
    } catch {
      // ignore
    }
    return {
      enabled: true,
      intervalMinutes: 15,
      maxSnapshots: 12,
      lastRunAt: null,
    };
  });

  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [newRequestModalOpen, setNewRequestModalOpen] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [changePasswordModalOpen, setChangePasswordModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 3800);
    return () => clearTimeout(t);
  }, [toastMessage]);

  // Rethrow fatal Firestore permission errors so ErrorBoundary catches them
  if (asyncError) {
    throw asyncError;
  }

  // 1. Auth Readiness Gate (onAuthStateChanged)
  useEffect(() => {
    let active = true;
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser || fbUser.isAnonymous) {
        setFirebaseUser(null);
        setCurrentUser(null);
        setUnregisteredUser(null);
        setRequests([]);
        setArchives([]);
        setLetterLogs([]);
        setMeetingRooms(DEFAULT_MEETING_ROOMS);
        setRoomsNeedSeed(false);
        setRoomBookings([]);
        setRoomMonitorMode(false);
        setNotifications([]);
        setAccounts([]);
        setCredentialsByUid({});
        setDataReady(false);
        setSeedState({ checked: false, seeded: false });
        setAuthReady(true);
        return;
      }

      setAuthReady(false);
      setInactiveMessage(null);
      try {
        const profile = await fetchOrBootstrapUserProfile(fbUser);
        if (!active) return;
        if (!profile) {
          setFirebaseUser(fbUser);
          setCurrentUser(null);
          setUnregisteredUser({
            email: fbUser.email || fbUser.uid,
            uid: fbUser.uid,
          });
          setAuthReady(true);
          return;
        }
        if (!profile.active) {
          await signOut(auth);
          if (!active) return;
          setFirebaseUser(null);
          setCurrentUser(null);
          setInactiveMessage(
            'Akun Anda sedang dinonaktifkan. Hubungi Super Admin atau Sekretaris Direktur RSUD.'
          );
          setAuthReady(true);
          return;
        }
        setFirebaseUser(fbUser);
        setCurrentUser(profile);
        setUnregisteredUser(null);
        setAuthReady(true);
      } catch (err) {
        if (!active) return;
        setAsyncError(err instanceof Error ? err : new Error(String(err)));
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, []);

  // 2. Real-Time RBAC-Scoped Firestore Listeners (ONLY after auth + active profile ready)
  useEffect(() => {
    if (!authReady || !firebaseUser || !currentUser || !currentUser.active) {
      return;
    }

    setDataReady(false);
    let requestsLoaded = false;

    const handleListenerError = (err: unknown) => {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    };

    const unsubMasterUnits = subscribeMasterUnits((units) => {
      if (units.length > 0) {
        setMasterUnits(units);
      } else {
        setMasterUnits(DEFAULT_MASTER_UNITS);
      }
    }, handleListenerError);

    const unsubRequests = subscribeRequests(
      currentUser,
      (list) => {
        setRequests(list);
        if (!requestsLoaded) {
          requestsLoaded = true;
          setDataReady(true);
        }
      },
      handleListenerError
    );

    const unsubArchives =
      currentUser.role === 'STAF_UNIT'
        ? (() => {
            setArchives([]);
            return () => {};
          })()
        : subscribeArchives(
            currentUser,
            (list) => setArchives(list),
            handleListenerError
          );

    const unsubLetterLogs = subscribeLetterLogs(
      currentUser,
      (list) => setLetterLogs(list),
      handleListenerError
    );

    const unsubMeetingRooms = subscribeMeetingRooms((list, rawEmpty) => {
      setMeetingRooms(list);
      setRoomsNeedSeed(rawEmpty);
    }, handleListenerError);

    const unsubRoomBookings = subscribeRoomBookings(
      (list) => setRoomBookings(list),
      handleListenerError
    );

    const unsubNotifications = subscribeNotifications(
      currentUser,
      (list) => setNotifications(list),
      handleListenerError
    );

    let unsubUsers: (() => void) | null = null;
    if (canManageUsers(currentUser.role)) {
      unsubUsers = subscribeUsers((list) => {
        setAccounts(list);
        const latestSelf = list.find((u) => u.id === currentUser.id);
        if (latestSelf && latestSelf.active) {
          setCurrentUser((prev) =>
            prev &&
            (prev.namaLengkap !== latestSelf.namaLengkap ||
              prev.role !== latestSelf.role ||
              prev.unitScope !== latestSelf.unitScope ||
              prev.bidangScope !== latestSelf.bidangScope ||
              prev.seksiScope !== latestSelf.seksiScope)
              ? latestSelf
              : prev
          );
        }
      }, handleListenerError);

      void checkFirestoreSeedState().then((st) => {
        setSeedState({ checked: true, seeded: st.seeded });
      });
    }

    let unsubAccountCredentials: (() => void) | null = null;
    if (currentUser.role === 'SUPER_ADMIN') {
      unsubAccountCredentials = subscribeAccountCredentials(
        (map) => setCredentialsByUid(map),
        (err) => {
          console.error('Brankas kredensial Super Admin gagal dimuat:', err);
          setCredentialsByUid({});
        }
      );
    } else {
      setCredentialsByUid({});
    }

    return () => {
      unsubMasterUnits();
      unsubRequests();
      unsubArchives();
      unsubLetterLogs();
      unsubMeetingRooms();
      unsubRoomBookings();
      unsubNotifications();
      if (unsubUsers) unsubUsers();
      if (unsubAccountCredentials) unsubAccountCredentials();
    };
  }, [authReady, firebaseUser?.uid, currentUser?.id, currentUser?.role, currentUser?.unitScope, currentUser?.bidangScope, currentUser?.seksiScope, currentUser?.active]);

  // Persist local UI preferences & offline backup snapshots
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_NAV, activeNav);
    } catch {
      // ignore
    }
  }, [activeNav]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.SNAPSHOTS, JSON.stringify(snapshots));
      localStorage.setItem(STORAGE_KEYS.BACKUP_CFG, JSON.stringify(backupConfig));
    } catch {
      // ignore quota error
    }
  }, [snapshots, backupConfig]);

  // Scheduled local backup snapshot timer (client-only cache, zero Firestore writes)
  useEffect(() => {
    if (!currentUser || !backupConfig.enabled || !dataReady || requests.length === 0) return;
    const ms = Math.max(1, backupConfig.intervalMinutes) * 60 * 1000;
    const timer = setInterval(() => {
      const snap = createSnapshotRecord(requests, archives, 'Otomatis Terjadwal');
      setSnapshots((prev) => [snap, ...prev].slice(0, backupConfig.maxSnapshots));
      setBackupConfig((prev) => ({ ...prev, lastRunAt: snap.createdAt }));
    }, ms);
    return () => clearInterval(timer);
  }, [
    currentUser,
    backupConfig.enabled,
    backupConfig.intervalMinutes,
    backupConfig.maxSnapshots,
    dataReady,
    requests,
    archives,
  ]);

  // Explicit 1-click initial data loader from bundled CSV into Firestore (guarded by /meta/seedState)
  const handleSeedInitialCSVToFirestore = useCallback(
    async (forceOverwrite = false) => {
      if (!firebaseUser || !currentUser || !canManageUsers(currentUser.role)) {
        showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat memuat data awal.');
        return;
      }
      setSeedingNow(true);
      try {
        if (!forceOverwrite) {
          const st = await checkFirestoreSeedState();
          if (st.seeded && requests.length > 0) {
            setSeedState({ checked: true, seeded: true });
            showToast('Data awal RSUD sudah termuat di Firestore.');
            return;
          }
        }
        const res = await fetch(CSV_ASSET_PATH);
        if (!res.ok) {
          throw new Error(`Gagal membaca berkas CSV awal (${res.status})`);
        }
        const csvText = await res.text();
        const parsed = normalizeRequestsFromCSV(csvText, DEFAULT_MASTER_UNITS);
        const initialNotifs = buildInitialNotifications(parsed);

        await seedInitialRSUDDataToFirestore(
          parsed,
          INITIAL_ARCHIVES,
          initialNotifs,
          DEFAULT_MASTER_UNITS,
          firebaseUser.uid
        );

        const initialSnap = createSnapshotRecord(
          parsed,
          INITIAL_ARCHIVES,
          'Manual'
        );
        setSnapshots((prev) => [initialSnap, ...prev].slice(0, backupConfig.maxSnapshots));
        setBackupConfig((prev) => ({ ...prev, lastRunAt: initialSnap.createdAt }));
        setSeedState({ checked: true, seeded: true });
        showToast(
          `${parsed.length} pengajuan unit, ${INITIAL_ARCHIVES.length} arsip, dan ${DEFAULT_MASTER_UNITS.length} master unit berhasil dimuat ke Firestore!`
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? `Gagal memuat data awal: ${err.message}`
            : 'Gagal memuat data awal ke Firestore.'
        );
      } finally {
        setSeedingNow(false);
      }
    },
    [firebaseUser, currentUser, requests.length, backupConfig.maxSnapshots, showToast]
  );

  // Auth Handlers (Firebase Auth: Multi-domain Username/Password + Google)
  const handleLoginWithPassword = async (
    usernameOrEmail: string,
    password: string
  ): Promise<LoginResult> => {
    try {
      await signInStaffWithPassword(usernameOrEmail, password);
      setActiveNav('ikhtisar');
      setSelectedRequestId(null);
      return {};
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      return {
        error: formatted.message,
        needsEmailPasswordEnable: formatted.needsEmailPasswordEnable,
        needsAuthorizedDomain: formatted.needsAuthorizedDomain,
      };
    }
  };

  const handleLoginWithGoogle = async (): Promise<LoginResult> => {
    try {
      await signInWithPopup(auth, googleProvider);
      setActiveNav('ikhtisar');
      setSelectedRequestId(null);
      return {};
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      return {
        error: formatted.message,
        needsEmailPasswordEnable: formatted.needsEmailPasswordEnable,
        needsAuthorizedDomain: formatted.needsAuthorizedDomain,
      };
    }
  };

  const handleLogout = async () => {
    try {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_NAV);
      await signOut(auth);
    } catch {
      // ignore
    }
    setSelectedRequestId(null);
    setNewRequestModalOpen(false);
    setNotifDrawerOpen(false);
    setChangePasswordModalOpen(false);
    setMobileMenuOpen(false);
  };

  // Strictly scoped client views (on top of server-enforced Firestore rules)
  const visibleRequests = useMemo(() => {
    if (!currentUser) return [];
    return filterRequestsByUser(requests, currentUser, masterUnits);
  }, [requests, currentUser, masterUnits]);

  const visibleArchives = useMemo(() => {
    if (!currentUser) return [];
    return filterArchivesByUser(archives, currentUser);
  }, [archives, currentUser]);

  const visibleLetterLogs = useMemo(() => {
    if (!currentUser) return [];
    return filterLetterLogsByUser(letterLogs, currentUser);
  }, [letterLogs, currentUser]);

  const visibleNotifications = useMemo(() => {
    if (!currentUser) return [];
    return filterNotificationsByUser(notifications, currentUser);
  }, [notifications, currentUser]);

  const visibleNavItems = useMemo(() => {
    if (!currentUser) return [];
    return ALL_NAV_ITEMS.filter((item) => canAccessNav(currentUser.role, item.id));
  }, [currentUser]);

  const selectedRequest = useMemo(
    () => visibleRequests.find((r) => r.id === selectedRequestId) ?? null,
    [visibleRequests, selectedRequestId]
  );

  const unreadNotifCount = useMemo(
    () => visibleNotifications.filter((n) => !n.read).length,
    [visibleNotifications]
  );

  const uniqueUnitCount = useMemo(
    () => new Set(visibleRequests.map((r) => r.instalasi)).size,
    [visibleRequests]
  );

  const pushNotification = useCallback(
    async (notif: Omit<SystemNotification, 'id' | 'timestamp' | 'read'>) => {
      if (!firebaseUser) return;
      const newNotif: SystemNotification = {
        ...notif,
        id: `NTF-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        timestamp: nowTimestamp(),
        read: false,
      };
      try {
        await createNotificationInFirestore(newNotif, firebaseUser.uid);
      } catch (err) {
        console.error('Failed to push notification:', err);
      }
    },
    [firebaseUser]
  );

  const handleCreateRequest = async (data: {
    pelapor: string;
    jabatan: string;
    instalasi: string;
    bidang: string;
    seksi?: string;
    kategori: IssueCategory;
    prioritas: PriorityLevel;
    targetAnggaran: BudgetTarget;
    kendala: string;
    kebutuhan: string;
    namaKasi: string;
    butuhKebijakanDirektur: boolean;
  }) => {
    if (!firebaseUser || !currentUser || !canSubmitRequest(currentUser.role)) {
      showToast('Akun Anda tidak memiliki izin untuk membuat pengajuan unit baru.');
      return;
    }

    const enforcedInstalasi =
      currentUser.role === 'UNIT' && currentUser.unitScope !== 'ALL'
        ? currentUser.unitScope
        : data.instalasi;
    const mapped = resolveUnitMapping(enforcedInstalasi, masterUnits);
    const enforcedBidang = mapped.bidang || data.bidang;
    const enforcedSeksi = data.seksi || mapped.seksi;

    const maxRow = requests.reduce((m, r) => Math.max(m, r.rowNumber || 0), 0);
    const nextNum = Math.max(requests.length, maxRow) + 1;
    const uniqueSuffix = String(Date.now()).slice(-3);
    const candidateId = `RSUD-26-${String(nextNum).padStart(3, '0')}`;
    const id = requests.some((r) => r.id === candidateId)
      ? `RSUD-26-${String(nextNum).padStart(3, '0')}-${uniqueSuffix}`
      : candidateId;
    const ts = nowTimestamp();
    const tgl = ts.split(' ')[0];

    const newReq: UnitRequest = {
      id,
      rowNumber: nextNum,
      timestamp: ts,
      tanggal: tgl,
      pelapor: data.pelapor,
      jabatan: data.jabatan,
      asalInstalasiRaw: enforcedInstalasi,
      instalasi: enforcedInstalasi,
      bidang: enforcedBidang,
      seksi: enforcedSeksi,
      kendala: data.kendala,
      kebutuhan: data.kebutuhan,
      namaKasi: data.namaKasi,
      masukanKasi: '',
      namaKabid: '',
      masukanKabid: '',
      catatanSekretaris: '',
      disposisiDirektur: '',
      keputusanDirektur: '',
      kategori: data.kategori,
      targetAnggaran: data.targetAnggaran,
      prioritas: data.prioritas,
      butuhKebijakanDirektur: data.butuhKebijakanDirektur,
      arahDirektur: 'BELUM_DITENTUKAN',
      stage: 'DIAJUKAN_UNIT',
      auditTrail: [
        {
          id: `${id}-a1`,
          timestamp: ts,
          actor: data.pelapor,
          role: currentUser.role,
          action: 'Pengajuan Kendala & Kebutuhan Unit',
          note: `Diajukan dari ${enforcedInstalasi} (${enforcedSeksi} · ${enforcedBidang}) oleh akun @${currentUser.username}.`,
        },
      ],
    };

    try {
      await createRequestInFirestore(newReq, firebaseUser.uid, masterUnits);
      await pushNotification({
        title: `Pengajuan Baru ${id} — ${enforcedInstalasi}`,
        message: `${data.pelapor} melaporkan kendala baru (${data.kategori}, prioritas ${data.prioritas}). Diteruskan ke ${enforcedSeksi} dan Sekretaris Direktur.`,
        requestId: id,
        targetRoles: ['KASI', 'SEKRETARIS'],
        severity: data.prioritas === 'Kritis' ? 'urgent' : 'info',
      });
      showToast(`Pengajuan ${id} tersimpan ke Firebase Firestore & notifikasi terkirim.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleSaveValidation = async (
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
  ) => {
    if (
      !firebaseUser ||
      !currentUser ||
      !canValidateRequest(currentUser.role) ||
      (currentUser.role !== 'SUPER_ADMIN' && payload.role !== currentUser.role)
    ) {
      showToast('Aksi ditolak: hak akses tidak sesuai dengan peran akun Anda.');
      return;
    }

    const targetReq = requests.find((r) => r.id === requestId);
    if (!targetReq) return;

    const ts = nowTimestamp();
    const updatedInstalasi = targetReq.instalasi;

    const next: UnitRequest = {
      ...targetReq,
      stage: payload.nextStage,
      targetAnggaran: payload.targetAnggaran ?? targetReq.targetAnggaran,
      prioritas: payload.prioritas ?? targetReq.prioritas,
      arahDirektur: payload.arahDirektur ?? targetReq.arahDirektur,
    };

    let actionLabel = 'Pembaruan Validasi';
    if (payload.role === 'KASI') {
      next.namaKasi = payload.actorName;
      next.masukanKasi = payload.note;
      actionLabel = 'Analisis Teknis Kasi / Kasubbag';
    } else if (payload.role === 'KABID') {
      next.namaKabid = payload.actorName;
      next.masukanKabid = payload.note;
      actionLabel = 'Validasi Kepala Bidang / Bagian';
    } else if (payload.role === 'SEKRETARIS') {
      next.catatanSekretaris = payload.note;
      if (payload.nextStage === 'SELESAI') {
        next.arahDirektur = 'CUKUP_DIKETAHUI';
        next.butuhKebijakanDirektur = false;
        actionLabel = 'Selesai & Arsip Digital (Cukup Diketahui Direktur)';
      } else if (payload.nextStage === 'VERIFIKASI_SEKRETARIS') {
        next.arahDirektur = 'PERLU_KEPUTUSAN';
        next.butuhKebijakanDirektur = true;
        actionLabel = 'Verifikasi & Eskalasi (Butuh Keputusan Direktur)';
      } else {
        next.arahDirektur = 'BELUM_DITENTUKAN';
        actionLabel = 'Dikembalikan Sekretaris ke Bidang / Kasi';
      }
    } else if (payload.role === 'DIREKTUR') {
      next.keputusanDirektur = payload.keputusanDirektur ?? 'Disetujui';
      next.disposisiDirektur = payload.note;
      if (payload.nextStage === 'SELESAI') {
        next.arahDirektur = 'CUKUP_DIKETAHUI';
      }
      actionLabel = `Disposisi Direktur (${next.keputusanDirektur})`;
    }

    const newAuditEntry: AuditEntry = {
      id: `${targetReq.id}-a${targetReq.auditTrail.length + 1}`,
      timestamp: ts,
      actor: payload.actorName,
      role: payload.role,
      action: actionLabel,
      note: payload.note,
    };
    next.auditTrail = [...targetReq.auditTrail, newAuditEntry];

    try {
      await updateRequestValidationInFirestore(
        requestId,
        currentUser.role,
        firebaseUser.uid,
        next,
        newAuditEntry
      );

      // Otomatis catat ke Arsip Digital saat Sekretaris memutuskan "Selesai & Arsipkan"
      let createdArchiveNo = '';
      if (
        payload.role === 'SEKRETARIS' &&
        (payload.autoArchive || payload.nextStage === 'SELESAI')
      ) {
        const alreadyLinked = archives.some((a) =>
          a.linkedRequestIds.includes(requestId)
        );
        if (!alreadyLinked) {
          const nextSeq = String(archives.length + 1).padStart(3, '0');
          const newArchiveId = `ARS-2026-${nextSeq}-${String(Date.now()).slice(-3)}`;
          createdArchiveNo = `BA-SETDIR/2026/${nextSeq}`;
          const autoDoc: ArchiveDocument = {
            id: newArchiveId,
            nomorDokumen: createdArchiveNo,
            judul:
              payload.judulArsip?.trim() ||
              `Arsip Penyelesaian ${targetReq.instalasi} (${requestId}) — ${targetReq.kategori}`,
            kategori: 'Berita Acara',
            unitTerkait: targetReq.instalasi,
            tingkatAkses: 'Internal Bidang',
            tanggalTerbit: ts.split(' ')[0],
            penanggungJawab: payload.actorName,
            linkedRequestIds: [requestId],
            ukuranFile: 'Auto-Arsip',
            ringkasan: `Validasi ${targetReq.namaKabid || 'Kabid/Kabag'}: ${
              targetReq.masukanKabid || '-'
            }. Telaah Sekretaris: ${payload.note}`,
            statusDokumen: 'Disahkan Direktur',
          };
          await createArchiveInFirestore(autoDoc, firebaseUser.uid);
        }
      }

      const isSecretaryArchive =
        payload.role === 'SEKRETARIS' && payload.nextStage === 'SELESAI';
      const isSecretaryEscalation =
        payload.role === 'SEKRETARIS' &&
        payload.nextStage === 'VERIFIKASI_SEKRETARIS';

      const targetRoles: UserRole[] =
        payload.role === 'KASI'
          ? ['KABID', 'SEKRETARIS']
          : payload.role === 'KABID'
          ? ['SEKRETARIS']
          : payload.role === 'SEKRETARIS'
          ? isSecretaryEscalation
            ? ['DIREKTUR', 'KABID']
            : ['DIREKTUR', 'KABID', 'UNIT']
          : ['SEKRETARIS', 'KABID', 'UNIT'];

      await pushNotification({
        title: isSecretaryArchive
          ? `Selesai & Diarsipkan (Cukup Diketahui) — ${requestId}`
          : isSecretaryEscalation
          ? `Perlu Keputusan Direktur — ${requestId}`
          : `Validasi ${payload.role} Tersimpan — ${requestId}`,
        message: `${payload.actorName} memperbarui ${updatedInstalasi || requestId}: "${payload.note.slice(0, 110)}${payload.note.length > 110 ? '…' : ''}"${createdArchiveNo ? ` · No. Arsip: ${createdArchiveNo}` : ''}`,
        requestId,
        targetRoles,
        severity: isSecretaryEscalation
          ? 'warning'
          : isSecretaryArchive || payload.role === 'DIREKTUR'
          ? 'success'
          : 'info',
      });

      if (isSecretaryArchive) {
        showToast(
          createdArchiveNo
            ? `${requestId} ditandai Selesai (Cukup Diketahui Direktur) & tercatat di Arsip Digital (${createdArchiveNo}).`
            : `${requestId} ditandai Selesai & Cukup Diketahui Direktur.`
        );
      } else if (isSecretaryEscalation) {
        showToast(
          `${requestId} diteruskan ke tab Perlu Keputusan Direktur & tersinkron ke Firestore.`
        );
      } else {
        showToast(
          `Catatan ${payload.role} untuk ${requestId} tersimpan ke Firestore.`
        );
      }
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleSecretaryTriage = (
    requestId: string,
    payload: SecretaryTriagePayload
  ) => {
    if (!currentUser) return;
    const isArchive = payload.mode === 'ARSIP_SELESAI';
    const isEscalate = payload.mode === 'PERLU_KEPUTUSAN';
    void handleSaveValidation(requestId, {
      role: 'SEKRETARIS',
      actorName: currentUser.namaLengkap,
      note: payload.note,
      nextStage: isArchive
        ? 'SELESAI'
        : isEscalate
        ? 'VERIFIKASI_SEKRETARIS'
        : 'ANALISIS_KASI',
      targetAnggaran: payload.targetAnggaran,
      prioritas: payload.prioritas,
      arahDirektur: isArchive
        ? 'CUKUP_DIKETAHUI'
        : isEscalate
        ? 'PERLU_KEPUTUSAN'
        : 'BELUM_DITENTUKAN',
      autoArchive: isArchive,
      judulArsip: payload.judulArsip,
    });
  };

  // Account management handlers (Firebase Auth + Firestore /users/{uid} + Super Admin Vault)
  const handleAddAccount = async (
    data: Omit<UserAccount, 'id' | 'createdAt'>,
    options?: { suppressToast?: boolean }
  ): Promise<CreateAccountResult> => {
    if (!firebaseUser || !currentUser || !canManageUsers(currentUser.role)) {
      return { error: 'Hanya Super Admin atau Sekretaris yang dapat membuat akun.' };
    }
    if (
      data.role === 'SUPER_ADMIN' &&
      accounts.some((a) => a.role === 'SUPER_ADMIN')
    ) {
      return { error: 'Sistem dikunci hanya untuk 1 akun Super Admin.' };
    }

    try {
      const { uid, email } = await createStaffAuthAccount(
        data.username,
        data.password
      );
      await createUserProfileInFirestore(uid, {
        username: data.username,
        email,
        namaLengkap: data.namaLengkap,
        jabatan: data.jabatan,
        role: data.role,
        unitScope: data.unitScope,
        bidangScope: data.bidangScope,
        seksiScope: data.seksiScope || 'ALL',
        active: data.active,
      });
      try {
        await saveAccountCredentialInFirestore(
          uid,
          {
            username: data.username,
            email,
            passwordValue: data.password,
            updatedByUid: firebaseUser.uid,
          },
          { forceCreate: true }
        );
      } catch (vaultErr) {
        console.error('Gagal menyimpan kredensial awal ke Brankas:', vaultErr);
      }
      if (!options?.suppressToast) {
        showToast(
          `Akun @${data.username} (${data.role}) terdaftar di Firebase Auth & Firestore.`
        );
      }
      return {};
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      return {
        error: formatted.message,
        needsEmailPasswordEnable: formatted.needsEmailPasswordEnable,
      };
    }
  };

  const handleSyncUniformPassword = async (
    uniformPassword: string,
    targetUids: string[],
    sampleUid: string
  ): Promise<SyncUniformPasswordResult> => {
    if (!firebaseUser || !currentUser || currentUser.role !== 'SUPER_ADMIN') {
      return { error: 'Sinkronisasi Brankas kredensial khusus wewenang Super Admin.' };
    }
    const sampleAccount = accounts.find((a) => a.id === sampleUid);
    if (!sampleAccount) {
      return { error: 'Akun sampel verifikasi tidak ditemukan.' };
    }
    const sampleEmail = sampleAccount.email || toStaffEmail(sampleAccount.username);

    try {
      const verified = await verifyStaffPassword(sampleEmail, uniformPassword);
      if (!verified) {
        return {
          error: `Kata sandi tidak cocok untuk akun sampel @${sampleAccount.username}. Periksa kembali kata sandi atau pilih akun sampel lain.`,
        };
      }

      const items = targetUids
        .map((uid) => accounts.find((a) => a.id === uid))
        .filter((a): a is UserAccount => Boolean(a))
        .map((a) => ({
          uid: a.id,
          username: a.username,
          email: a.email || toStaffEmail(a.username),
        }));

      const existingVaultUids = new Set(Object.keys(credentialsByUid));
      const syncedCount = await batchSyncAccountCredentialsInFirestore(
        items,
        uniformPassword,
        firebaseUser.uid,
        existingVaultUids
      );

      showToast(
        `${syncedCount} akun lama berhasil disinkronkan ke Brankas Super Admin.`
      );
      return { syncedCount };
    } catch (err) {
      return { error: formatFirebaseAuthError(err).message };
    }
  };

  const handleUpdateAccount = async (
    userId: string,
    updates: UpdateAccountPayload
  ): Promise<UpdateAccountResult> => {
    if (!firebaseUser || !currentUser || !canManageUsers(currentUser.role)) {
      return { error: 'Anda tidak memiliki izin mengubah akun.' };
    }
    const target = accounts.find((a) => a.id === userId);
    if (!target) {
      return { error: 'Data akun tidak ditemukan.' };
    }
    const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';

    if (
      updates.role === 'SUPER_ADMIN' &&
      accounts.some((a) => a.role === 'SUPER_ADMIN' && a.id !== userId)
    ) {
      return { error: 'Sistem dikunci hanya untuk 1 akun Super Admin.' };
    }
    if (!isSuperAdmin && (target.role === 'SUPER_ADMIN' || updates.role === 'SUPER_ADMIN')) {
      return { error: 'Hanya Super Admin yang dapat mengelola akun Super Admin.' };
    }

    // Sekretaris: profile/role/scope/active update only (credentials locked to Super Admin)
    if (!isSuperAdmin) {
      try {
        await updateUserProfileInFirestore(
          userId,
          {
            namaLengkap: updates.namaLengkap,
            jabatan: updates.jabatan,
            role: updates.role,
            unitScope: updates.unitScope,
            bidangScope: updates.bidangScope,
            seksiScope: updates.seksiScope || 'ALL',
            active: updates.active,
          },
          false
        );
        showToast(`Profil akun @${target.username} (${updates.role}) diperbarui.`);
        return {};
      } catch (err) {
        return {
          error:
            err instanceof Error
              ? err.message
              : 'Gagal memperbarui profil akun.',
        };
      }
    }

    // Super Admin full edit (supports profile, password change, username change + Auth migration, and single-account vault sync)
    const oldAuthEmail = (target.email || toStaffEmail(target.username)).toLowerCase();
    const canManageAuthCreds =
      target.id !== currentUser.id &&
      target.role !== 'SUPER_ADMIN' &&
      isInternalStaffEmail(oldAuthEmail);

    const nextUsername = updates.username.trim().toLowerCase();
    const usernameChanged =
      canManageAuthCreds && nextUsername !== target.username.toLowerCase();
    const newPassword = (updates.newPassword || '').trim();
    const passwordChanged = canManageAuthCreds && newPassword.length >= 6;
    const oldPassword = (
      updates.currentPasswordInput ||
      credentialsByUid[userId]?.passwordValue ||
      ''
    ).trim();
    const syncOnly =
      canManageAuthCreds &&
      !usernameChanged &&
      !passwordChanged &&
      Boolean(updates.syncCurrentPasswordToVault && oldPassword.length >= 6);

    try {
      // Case A: Username changed (with or without password change) -> migrate Auth + Firestore + Vault
      if (usernameChanged) {
        if (!oldPassword) {
          return {
            error:
              'Kata sandi saat ini diperlukan untuk memverifikasi akun lama sebelum memindahkan username.',
          };
        }
        const verifiedOld = await verifyStaffPassword(oldAuthEmail, oldPassword);
        if (!verifiedOld) {
          return {
            error: `Kata sandi saat ini untuk @${target.username} tidak cocok di Firebase Auth. Periksa kembali sandi saat ini.`,
          };
        }

        const targetPassword = passwordChanged ? newPassword : oldPassword;
        const { uid: newUid, email: newEmail } = await createStaffAuthAccount(
          nextUsername,
          targetPassword
        );

        await createUserProfileInFirestore(newUid, {
          username: nextUsername,
          email: newEmail,
          namaLengkap: updates.namaLengkap,
          jabatan: updates.jabatan,
          role: updates.role,
          unitScope: updates.unitScope,
          bidangScope: updates.bidangScope,
          seksiScope: updates.seksiScope || 'ALL',
          active: updates.active,
        });

        await saveAccountCredentialInFirestore(
          newUid,
          {
            username: nextUsername,
            email: newEmail,
            passwordValue: targetPassword,
            updatedByUid: firebaseUser.uid,
          },
          { forceCreate: true }
        );

        if (newUid !== userId) {
          await deleteUserProfileInFirestore(userId);
          await deleteAccountCredentialInFirestore(userId);
        }

        let authCleanupWarning: string | undefined;
        try {
          await deleteStaffAuthAccountWithPassword(oldAuthEmail, oldPassword);
        } catch (cleanupErr) {
          authCleanupWarning = isFirebaseRateLimitError(cleanupErr)
            ? `Akun baru @${nextUsername} sudah aktif, namun penghapusan otomatis email lama (${oldAuthEmail}) terkena batas sementara Firebase.`
            : `Akun baru @${nextUsername} sudah aktif, namun email lama (${oldAuthEmail}) perlu dihapus manual di Firebase Console.`;
        }

        showToast(
          authCleanupWarning ||
            `Username @${target.username} berhasil diubah menjadi @${nextUsername}${passwordChanged ? ' beserta kata sandi baru' : ''}.`
        );
        return authCleanupWarning ? { warning: authCleanupWarning } : {};
      }

      // Case B: Password changed only (same username)
      if (passwordChanged) {
        if (!oldPassword) {
          return {
            error:
              'Kata sandi saat ini diperlukan untuk mengubah kata sandi di Firebase Auth.',
          };
        }
        try {
          await updateStaffPasswordWithOldPassword(
            oldAuthEmail,
            oldPassword,
            newPassword
          );
        } catch (authErr) {
          const code =
            typeof authErr === 'object' && authErr !== null && 'code' in authErr
              ? String((authErr as { code?: unknown }).code)
              : '';
          if (
            code === 'auth/invalid-credential' ||
            code === 'auth/wrong-password' ||
            code === 'auth/user-not-found'
          ) {
            return {
              error: `Kata sandi saat ini untuk @${target.username} tidak cocok di Firebase Auth.`,
            };
          }
          return { error: formatFirebaseAuthError(authErr).message };
        }

        await updateUserProfileInFirestore(
          userId,
          {
            username: nextUsername,
            email: oldAuthEmail,
            namaLengkap: updates.namaLengkap,
            jabatan: updates.jabatan,
            role: updates.role,
            unitScope: updates.unitScope,
            bidangScope: updates.bidangScope,
            seksiScope: updates.seksiScope || 'ALL',
            active: updates.active,
          },
          true
        );

        await saveAccountCredentialInFirestore(userId, {
          username: nextUsername,
          email: oldAuthEmail,
          passwordValue: newPassword,
          updatedByUid: firebaseUser.uid,
        });

        showToast(
          `Profil & kata sandi baru untuk @${nextUsername} berhasil diperbarui.`
        );
        return {};
      }

      // Case C: Verify & sync single unsynced account password into Vault
      if (syncOnly) {
        const verified = await verifyStaffPassword(oldAuthEmail, oldPassword);
        if (!verified) {
          return {
            error: `Kata sandi saat ini untuk @${target.username} tidak cocok di Firebase Auth.`,
          };
        }

        await updateUserProfileInFirestore(
          userId,
          {
            username: nextUsername,
            email: oldAuthEmail,
            namaLengkap: updates.namaLengkap,
            jabatan: updates.jabatan,
            role: updates.role,
            unitScope: updates.unitScope,
            bidangScope: updates.bidangScope,
            seksiScope: updates.seksiScope || 'ALL',
            active: updates.active,
          },
          true
        );

        await saveAccountCredentialInFirestore(userId, {
          username: nextUsername,
          email: oldAuthEmail,
          passwordValue: oldPassword,
          updatedByUid: firebaseUser.uid,
        });

        showToast(
          `Profil @${nextUsername} diperbarui & kata sandi tersinkron ke Brankas Super Admin.`
        );
        return {};
      }

      // Case D: Profile-only update
      await updateUserProfileInFirestore(
        userId,
        {
          username: nextUsername,
          email: target.email,
          namaLengkap: updates.namaLengkap,
          jabatan: updates.jabatan,
          role: updates.role,
          unitScope: updates.unitScope,
          bidangScope: updates.bidangScope,
          seksiScope: updates.seksiScope || 'ALL',
          active: updates.active,
        },
        true
      );
      showToast(`Profil akun @${nextUsername} (${updates.role}) diperbarui.`);
      return {};
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        return {
          error: `Username "${nextUsername}" (${toStaffEmail(nextUsername)}) sudah terdaftar di Firebase Authentication. Gunakan username lain atau hapus akun lama di Firebase Console.`,
        };
      }
      return { error: formatFirebaseAuthError(err).message };
    }
  };

  const handleDeleteAccount = async (userId: string) => {
    if (!currentUser || !canManageUsers(currentUser.role) || userId === currentUser.id) return;
    const target = accounts.find((a) => a.id === userId);
    if (!target) return;
    if (currentUser.role !== 'SUPER_ADMIN' && target.role === 'SUPER_ADMIN') {
      showToast('Akun Super Admin tidak dapat dihapus oleh Sekretaris.');
      return;
    }
    try {
      await deleteUserProfileInFirestore(userId);
      if (currentUser.role === 'SUPER_ADMIN') {
        try {
          await deleteAccountCredentialInFirestore(userId);
        } catch {
          // ignore vault cleanup error if record did not exist
        }
      }
      showToast(`Profil akses @${target.username} telah dihapus dari Firestore.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleToggleAccountActive = async (userId: string) => {
    if (!currentUser || !canManageUsers(currentUser.role) || userId === currentUser.id) return;
    const target = accounts.find((a) => a.id === userId);
    if (!target) return;
    try {
      await toggleUserActiveInFirestore(userId, !target.active);
      showToast(
        `Akun @${target.username} sekarang ${!target.active ? 'Aktif' : 'Nonaktif'}.`
      );
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  // Master Unit handlers (Firestore /masterUnits/{unitId})
  const handleAddMasterUnit = async (unit: Omit<MasterUnit, 'id'>) => {
    if (!currentUser || !canManageUsers(currentUser.role)) return;
    const maxUnitNum = masterUnits.reduce((max, u) => {
      const m = /^UNT-(\d+)$/i.exec(u.id);
      return m ? Math.max(max, parseInt(m[1], 10)) : max;
    }, 0);
    const newUnit: MasterUnit = {
      ...unit,
      id: `UNT-${String(maxUnitNum + 1).padStart(3, '0')}`,
    };
    try {
      await upsertMasterUnitInFirestore(newUnit, true);
      showToast(
        `Unit "${newUnit.namaUnit}" ditambahkan ke ${newUnit.seksi} (${newUnit.bidang}).`
      );
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleUpdateMasterUnit = async (
    unitId: string,
    updates: Omit<MasterUnit, 'id'>
  ) => {
    if (!currentUser || !canManageUsers(currentUser.role)) return;
    try {
      await upsertMasterUnitInFirestore({ id: unitId, ...updates }, false);
      showToast(
        `Pemetaan unit "${updates.namaUnit}" diperbarui ke ${updates.seksi} (${updates.bidang}).`
      );
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleDeleteMasterUnit = async (unitId: string) => {
    if (!currentUser || !canManageUsers(currentUser.role)) return;
    const target = masterUnits.find((u) => u.id === unitId);
    try {
      await deleteMasterUnitInFirestore(unitId);
      showToast(`Unit "${target?.namaUnit ?? unitId}" dihapus dari Master Unit.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleAddArchive = async (docData: Omit<ArchiveDocument, 'id'>) => {
    if (
      !firebaseUser ||
      !currentUser ||
      !['SUPER_ADMIN', 'SEKRETARIS', 'DIREKTUR', 'KABID'].includes(currentUser.role)
    ) {
      return;
    }
    const newId = `ARS-2026-${String(archives.length + 1).padStart(3, '0')}-${String(
      Date.now()
    ).slice(-3)}`;
    const created: ArchiveDocument = { ...docData, id: newId };
    try {
      await createArchiveInFirestore(created, firebaseUser.uid);
      await pushNotification({
        title: `Arsip Digital Baru: ${docData.nomorDokumen}`,
        message: `${docData.judul} (${docData.kategori} · ${docData.tingkatAkses}) telah didaftarkan ke repositori digital.`,
        requestId: docData.linkedRequestIds[0],
        targetRoles: ['SEKRETARIS', 'DIREKTUR'],
        severity: 'info',
      });
      showToast(`Dokumen ${newId} berhasil disimpan ke Arsip Digital Firestore.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleUpdateArchiveStatus = async (
    id: string,
    status: ArchiveDocument['statusDokumen']
  ) => {
    if (
      !currentUser ||
      (currentUser.role !== 'SUPER_ADMIN' &&
        currentUser.role !== 'SEKRETARIS' &&
        currentUser.role !== 'DIREKTUR')
    ) {
      return;
    }
    try {
      await updateArchiveStatusInFirestore(id, status);
      showToast(`Status arsip ${id} diperbarui menjadi ${status}.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleDeleteArchive = async (id: string) => {
    if (
      !currentUser ||
      (currentUser.role !== 'SUPER_ADMIN' && currentUser.role !== 'SEKRETARIS')
    ) {
      showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat menghapus arsip.');
      return;
    }
    const target = archives.find((a) => a.id === id);
    try {
      await deleteArchiveInFirestore(id);
      showToast(
        `Dokumen arsip ${target?.nomorDokumen ?? id} berhasil dihapus permanen dari Firestore.`
      );
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleManualBackup = () => {
    if (!currentUser || !canModifyBackups(currentUser.role)) {
      showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat menjalankan backup.');
      return;
    }
    const snap = createSnapshotRecord(requests, archives, 'Manual');
    setSnapshots((prev) => [snap, ...prev].slice(0, backupConfig.maxSnapshots));
    setBackupConfig((prev) => ({ ...prev, lastRunAt: snap.createdAt }));
    showToast(`Snapshot lokal ${snap.id} berhasil dibuat (${snap.checksum}).`);
  };

  const handleRestoreSnapshot = async (snapshot: BackupSnapshot) => {
    if (!firebaseUser || !currentUser || !canModifyBackups(currentUser.role)) return;
    try {
      await seedInitialRSUDDataToFirestore(
        snapshot.payload.requests,
        snapshot.payload.archives,
        notifications,
        masterUnits,
        firebaseUser.uid
      );
      showToast(`Data Firestore berhasil dipulihkan dari snapshot ${snapshot.id}.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleDeleteSnapshot = (id: string) => {
    if (!currentUser || !canModifyBackups(currentUser.role)) return;
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
    showToast(`Snapshot ${id} dihapus dari riwayat lokal.`);
  };

  const handleImportCSV = async (csvText: string, filename: string) => {
    if (!firebaseUser || !currentUser || !canModifyBackups(currentUser.role)) return;
    const imported = normalizeRequestsFromCSV(csvText, masterUnits);
    if (imported.length === 0) {
      showToast('Berkas CSV kosong atau format kolom tidak sesuai.');
      return;
    }
    try {
      await seedInitialRSUDDataToFirestore(
        imported,
        archives.length > 0 ? archives : INITIAL_ARCHIVES,
        notifications,
        masterUnits,
        firebaseUser.uid
      );
      const snap = createSnapshotRecord(imported, archives, 'Manual');
      setSnapshots((prev) => [snap, ...prev].slice(0, backupConfig.maxSnapshots));
      showToast(`${imported.length} baris dari ${filename} berhasil diimpor ke Firestore.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleCreateLetterLog = async (input: {
    tglMasukSurat: string;
    namaPengaju: string;
    unitPengaju: string;
    urgensi: LetterUrgency;
    perihal?: string;
    ttdPengajuDataUrl: string;
  }): Promise<LetterLog | null> => {
    if (!firebaseUser || !currentUser) return null;
    try {
      const created = await createLetterLogInFirestore(
        input,
        firebaseUser.uid,
        masterUnits
      );
      await pushNotification({
        title: `Surat Masuk [${created.urgensi}]: ${created.kodeAntrian}`,
        message: `${created.namaPengaju} (${created.unitPengaju}) mengajukan surat ke Sekretaris${created.perihal ? ` — ${created.perihal}` : ''}.`,
        targetRoles: ['SUPER_ADMIN', 'SEKRETARIS'],
        severity:
          created.urgensi === 'Sangat Segera'
            ? 'urgent'
            : created.urgensi === 'Segera'
            ? 'warning'
            : 'info',
      });
      showToast(
        `Pengajuan surat ${created.kodeAntrian} (${created.urgensi}) tercatat & QR unik siap digunakan.`
      );
      return created;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return null;
    }
  };

  const handleCompleteLetterHandover = async (
    existingLog: LetterLog,
    input: {
      tglDiberikanSurat: string;
      namaPenerima: string;
      unitPenerima: string;
      catatanPenyerahan?: string;
      ttdPenerimaDataUrl: string;
    }
  ): Promise<LetterLog | null> => {
    if (!firebaseUser || !currentUser) return null;
    try {
      const updated = await completeLetterHandoverInFirestore(
        existingLog,
        input,
        firebaseUser.uid,
        masterUnits
      );
      showToast(
        `Surat ${updated.kodeAntrian} diserahkan ke ${updated.namaPenerima} (${updated.unitPenerima}) & TTD tersimpan.`
      );
      return updated;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return null;
    }
  };

  const handleDeleteLetterLog = async (letterId: string) => {
    if (
      !currentUser ||
      (currentUser.role !== 'SUPER_ADMIN' && currentUser.role !== 'SEKRETARIS')
    ) {
      showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat menghapus catatan surat.');
      return;
    }
    try {
      await deleteLetterLogInFirestore(letterId);
      showToast(`Catatan ekspedisi surat ${letterId} berhasil dihapus permanen.`);
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  // Room Booking & Master Room Handlers
  const handleCreateRoomBooking = async (
    payload: RoomBookingFormPayload
  ): Promise<boolean> => {
    if (!firebaseUser || !currentUser) return false;
    const startMin = parseTimeToMinutes(payload.jamMulai);
    const endMin = parseTimeToMinutes(payload.jamSelesai);
    const conflict = roomBookings.find(
      (b) =>
        b.status === 'TERJADWAL' &&
        b.roomId === payload.roomId &&
        b.tanggal === payload.tanggal &&
        hasTimeOverlap(startMin, endMin, b.startMinutes, b.endMinutes)
    );
    if (conflict) {
      showToast(
        `Jadwal bentrok dengan "${conflict.judulKegiatan}" (${conflict.jamMulai}–${conflict.jamSelesai}).`
      );
      return false;
    }
    try {
      const created = await createRoomBookingInFirestore(
        payload,
        currentUser,
        firebaseUser.uid
      );
      showToast(
        `Booking ${created.roomName} (${created.jamMulai}–${created.jamSelesai}) langsung terjadwal.`
      );
      return true;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  };

  const handleUpdateRoomBooking = async (
    bookingId: string,
    payload: RoomBookingFormPayload
  ): Promise<boolean> => {
    if (!firebaseUser || !currentUser) return false;
    const startMin = parseTimeToMinutes(payload.jamMulai);
    const endMin = parseTimeToMinutes(payload.jamSelesai);
    const conflict = roomBookings.find(
      (b) =>
        b.id !== bookingId &&
        b.status === 'TERJADWAL' &&
        b.roomId === payload.roomId &&
        b.tanggal === payload.tanggal &&
        hasTimeOverlap(startMin, endMin, b.startMinutes, b.endMinutes)
    );
    if (conflict) {
      showToast(
        `Jadwal baru bentrok dengan "${conflict.judulKegiatan}" (${conflict.jamMulai}–${conflict.jamSelesai}).`
      );
      return false;
    }
    try {
      await updateRoomBookingInFirestore(bookingId, payload);
      showToast(
        `Jadwal ${payload.roomName} (${payload.jamMulai}–${payload.jamSelesai}) berhasil diperbarui.`
      );
      return true;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  };

  const handleCancelRoomBooking = async (
    bookingId: string,
    alasanBatal: string
  ): Promise<boolean> => {
    if (!firebaseUser || !currentUser) return false;
    try {
      await cancelRoomBookingInFirestore(bookingId, alasanBatal);
      showToast('Jadwal booking ruangan berhasil dibatalkan dan slot kembali terbuka.');
      return true;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  };

  const handleDeleteRoomBooking = async (bookingId: string): Promise<boolean> => {
    if (!currentUser || !canManageRooms(currentUser.role)) {
      showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat menghapus riwayat booking.');
      return false;
    }
    try {
      await deleteRoomBookingInFirestore(bookingId);
      showToast('Riwayat booking berhasil dihapus.');
      return true;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  };

  const handleSeedDefaultMeetingRooms = async (): Promise<void> => {
    if (!currentUser || !canManageRooms(currentUser.role)) {
      showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat menyimpan master ruangan.');
      return;
    }
    try {
      await seedDefaultMeetingRoomsInFirestore(DEFAULT_MEETING_ROOMS);
      showToast('3 ruangan awal RSUD (Direksi, Aula, Komite) berhasil disimpan ke Firestore.');
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const handleSaveMeetingRoom = async (
    room: MeetingRoom,
    isNew: boolean
  ): Promise<boolean> => {
    if (!currentUser || !canManageRooms(currentUser.role)) {
      showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat mengelola master ruangan.');
      return false;
    }
    try {
      if (roomsNeedSeed) {
        const mergedDefaults = isNew
          ? [...DEFAULT_MEETING_ROOMS, room]
          : DEFAULT_MEETING_ROOMS.map((r) => (r.id === room.id ? room : r));
        await seedDefaultMeetingRoomsInFirestore(mergedDefaults);
      } else {
        await upsertMeetingRoomInFirestore(room, isNew);
      }
      showToast(
        isNew
          ? `Ruangan "${room.namaRuangan}" berhasil ditambahkan.`
          : `Data "${room.namaRuangan}" berhasil diperbarui.`
      );
      return true;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  };

  const handleDeleteMeetingRoom = async (roomId: string): Promise<boolean> => {
    if (!currentUser || !canManageRooms(currentUser.role)) {
      showToast('Hanya Super Admin atau Sekretaris Direktur yang dapat menghapus ruangan.');
      return false;
    }
    try {
      if (roomsNeedSeed) {
        const remaining = DEFAULT_MEETING_ROOMS.filter((r) => r.id !== roomId);
        if (remaining.length > 0) {
          await seedDefaultMeetingRoomsInFirestore(remaining);
        }
      } else {
        await deleteMeetingRoomInFirestore(roomId);
      }
      showToast('Ruangan berhasil dihapus dari daftar master.');
      return true;
    } catch (err) {
      setAsyncError(err instanceof Error ? err : new Error(String(err)));
      return false;
    }
  };

  const handleExitQrKiosk = () => {
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // ignore history errors
    }
    setQrKioskParams(null);
  };

  const handleOpenRoomBookingQrKiosk = () => {
    try {
      window.history.replaceState({}, '', `${window.location.pathname}?mode=booking-ruangan`);
    } catch {
      // ignore history errors
    }
    setQrKioskParams({ mode: 'booking-ruangan', kode: '' });
  };

  // Zero-Login QR Kiosk Route (?mode=booking-ruangan | surat-masuk | surat-terima | surat-serah)
  if (qrKioskParams) {
    if (qrKioskParams.mode === 'booking-ruangan') {
      return <RoomBookingQrKioskView onExitToDashboard={handleExitQrKiosk} />;
    }
    return (
      <LetterQrKioskView
        initialMode={qrKioskParams.mode}
        initialKode={qrKioskParams.kode}
        masterUnits={masterUnits}
        onExitToDashboard={handleExitQrKiosk}
      />
    );
  }

  // Gate entire workspace behind Firebase Authentication + active RBAC profile
  if (!authReady || !currentUser) {
    return (
      <LoginScreen
        authLoading={!authReady}
        unregisteredEmail={unregisteredUser?.email ?? null}
        unregisteredUid={unregisteredUser?.uid ?? null}
        inactiveMessage={inactiveMessage}
        onLoginWithPassword={handleLoginWithPassword}
        onLoginWithGoogle={handleLoginWithGoogle}
        onSignOutUnregistered={handleLogout}
      />
    );
  }

  // Full-Screen Live TV Room Schedule Monitor Mode
  if (roomMonitorMode) {
    return (
      <RoomMonitorTvView
        rooms={meetingRooms}
        bookings={roomBookings}
        onExit={() => setRoomMonitorMode(false)}
      />
    );
  }

  const activeRoleObj = ROLES.find((r) => r.id === currentUser.role)!;
  const resolveNavLabel = (id: NavSection, fallback: string) =>
    id === 'rekap_sekretaris' && currentUser.role === 'DIREKTUR'
      ? 'Agenda Direktur'
      : fallback;
  const rawNavItem = ALL_NAV_ITEMS.find((n) => n.id === activeNav);
  const currentNavLabel = rawNavItem
    ? resolveNavLabel(rawNavItem.id, rawNavItem.label)
    : 'Ikhtisar & Unit';
  const safeActiveNav: NavSection = canAccessNav(currentUser.role, activeNav)
    ? activeNav
    : 'ikhtisar';

  const showEmptySeedPrompt =
    dataReady &&
    requests.length === 0 &&
    canManageUsers(currentUser.role) &&
    seedState.checked &&
    !seedState.seeded;

  return (
    <div className="min-h-screen bg-[#DCE7E6] relative overflow-x-clip lg:p-5">
      <div
        aria-hidden="true"
        className="hidden lg:block fixed -top-24 -left-24 w-72 h-72 rounded-full bg-[#CA9A24] opacity-90 pointer-events-none no-print"
      />
      <div
        aria-hidden="true"
        className="hidden lg:block fixed -bottom-32 -right-24 w-96 h-96 rounded-full bg-[#CEE0DE] pointer-events-none no-print"
      />

      {/* Rounded Main Application Shell (#EDF2F1) */}
      <div className="relative z-10 max-w-[1440px] mx-auto min-h-[calc(100vh-2.5rem)] bg-[#EDF2F1] lg:rounded-[28px] lg:shadow-[0_24px_60px_-24px_rgba(30,47,45,0.28)] flex overflow-hidden">
        {/* Desktop Forest Green Sidebar (#3D5552) */}
        <aside className="hidden lg:flex w-[252px] bg-[#3D5552] text-white flex-col justify-between shrink-0 no-print">
          <div>
            {/* Deep Forest Authenticated Profile Header */}
            <div className="bg-[#344946] px-6 pt-7 pb-5 text-center rounded-tl-[28px]">
              <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                <svg
                  viewBox="0 0 72 72"
                  className="absolute inset-0 w-full h-full -rotate-45"
                  aria-hidden="true"
                >
                  <circle
                    cx="36"
                    cy="36"
                    r="33"
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="36"
                    cy="36"
                    r="33"
                    fill="none"
                    stroke="#CA9A24"
                    strokeWidth="2.8"
                    strokeDasharray="125 90"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="w-12 h-12 rounded-full bg-[#293B39] border border-white/15 flex items-center justify-center font-display font-bold text-base text-[#F4C74E] tracking-tight">
                  {getInitials(currentUser.namaLengkap)}
                </div>
              </div>

              <div className="mt-3 font-display font-semibold text-sm tracking-wide text-white truncate">
                {currentUser.namaLengkap}
              </div>
              <div className="text-[11px] text-[#E6B83C] font-semibold mt-0.5 truncate">
                {activeRoleObj.label}
              </div>
              <div className="text-[11px] text-[#B8CBC8] font-mono truncate mt-0.5">
                @{currentUser.username}
              </div>
              <div className="mt-3 space-y-1.5">
                {canManageUsers(currentUser.role) && (
                  <button
                    type="button"
                    onClick={() => setActiveNav('kelola_akun')}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#CA9A24] hover:bg-[#B5871B] text-[11px] font-bold text-white shadow-xs transition-colors cursor-pointer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Kelola &amp; Edit Akun</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setChangePasswordModalOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/16 border border-white/15 text-[11px] font-semibold text-[#DCE7E6] hover:text-white transition-colors cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Ganti Kata Sandi</span>
                </button>
              </div>
            </div>

            {/* Curved Cutout Navigation (Strictly filtered by RBAC) */}
            <nav className="mt-4 pl-4 space-y-1" aria-label="Menu Utama">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = safeActiveNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveNav(item.id)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-xs font-semibold tracking-wide transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'sidebar-nav-active'
                        : 'text-[#DCE7E6] hover:text-white hover:bg-white/6 rounded-l-full'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#CA9A24]' : 'text-[#D4A531]'
                      }`}
                    />
                    <span className="truncate">
                      {resolveNavLabel(item.id, item.label)}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom Scope Info, Logout & Hospital Network Graphic */}
          <div className="px-6 pb-6 pt-4 space-y-4">
            <div>
              <div className="text-[11px] font-semibold tracking-wide text-[#E6B83C]">
                Ruang Lingkup Akses
              </div>
              <div className="text-[11px] text-[#DCE7E6] mt-0.5 truncate">
                {getScopeBadgeLabel(currentUser)}
              </div>
              <div className="mt-2.5 flex items-center">
                {ACTIVE_UNIT_CHIPS.map((u, idx) => (
                  <div
                    key={u.code}
                    className={`w-7 h-7 rounded-full ${u.bg} border-2 border-[#3D5552] flex items-center justify-center text-[9px] font-mono font-semibold text-white ${
                      idx > 0 ? '-ml-2' : ''
                    }`}
                  >
                    {u.code}
                  </div>
                ))}
                <div className="-ml-2 w-7 h-7 rounded-full bg-[#CA9A24] border-2 border-[#3D5552] flex items-center justify-center text-[9px] font-mono font-bold text-white tabular-nums">
                  {uniqueUnitCount}
                </div>
              </div>
            </div>

            <HospitalNetworkDottedGraphic className="w-full h-16" />

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#344946] hover:bg-[#293B39] text-xs font-semibold text-[#DCE7E6] hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-[#F4C74E]" />
              <span>Keluar / Ganti Akun</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer Navigation */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex bg-[#1E2F2D]/50">
            <div className="w-64 bg-[#3D5552] text-white h-full flex flex-col justify-between shadow-xl">
              <div>
                <div className="px-5 py-4 bg-[#344946] flex items-center justify-between">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-white truncate">
                      {currentUser.namaLengkap}
                    </div>
                    <div className="text-[11px] text-[#E6B83C]">{activeRoleObj.label}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    className="p-1.5 text-[#DCE7E6] hover:text-white"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <nav className="p-3 space-y-1">
                  {visibleNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = safeActiveNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveNav(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm rounded-xl ${
                          isActive
                            ? 'bg-[#EDF2F1] text-[#3D5552] font-semibold'
                            : 'text-[#DCE7E6] font-medium'
                        }`}
                      >
                        <Icon className="w-4 h-4 text-[#CA9A24] shrink-0" />
                        <span>{resolveNavLabel(item.id, item.label)}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              <div className="p-4 border-t border-white/10 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setChangePasswordModalOpen(true);
                  }}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-white"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Ganti Kata Sandi</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl bg-[#344946] text-xs font-semibold text-white"
                >
                  <LogOut className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Keluar / Ganti Akun</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Right Main Content Viewport */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="px-5 lg:px-8 py-4 flex items-center justify-between gap-4 no-print">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka navigasi"
                className="lg:hidden p-2 bg-white text-[#3D5552] rounded-xl shadow-xs"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-[#516663] hidden sm:inline whitespace-nowrap">
                  {activeRoleObj.shortLabel}
                </span>
                <span className="text-[#9FB2AF] hidden sm:inline" aria-hidden="true">
                  /
                </span>
                <span className="font-display font-bold text-[#1E2F2D] truncate">
                  {currentNavLabel}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <div className="hidden md:flex items-center gap-2 text-xs text-[#516663] pr-1 whitespace-nowrap">
                <span className="font-semibold text-[#1E2F2D]">
                  {getScopeBadgeLabel(currentUser)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setNotifDrawerOpen(true)}
                aria-label="Buka notifikasi otomatis"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#3D5552] bg-white border border-[#DCE6E4] rounded-xl hover:border-[#CA9A24] transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Bell className="w-4 h-4 text-[#CA9A24]" />
                <span className="font-mono tabular-nums font-bold text-[#1E2F2D]">
                  {unreadNotifCount}
                </span>
              </button>

              {canManageUsers(currentUser.role) && (
                <button
                  type="button"
                  onClick={() => setActiveNav('kelola_akun')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#CA9A24] rounded-xl hover:bg-[#B5871B] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Kelola &amp; Edit Akun</span>
                </button>
              )}

              {canSubmitRequest(currentUser.role) && (
                <button
                  type="button"
                  onClick={() => setNewRequestModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4 text-[#F4C74E]" />
                  <span className="hidden sm:inline">Input Kendala &amp; Kebutuhan</span>
                  <span className="sm:hidden">Input</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleLogout()}
                title="Keluar dari akun"
                className="lg:hidden inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#3D5552] bg-white border border-[#DCE6E4] rounded-xl cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 text-[#CA9A24]" />
              </button>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 px-5 lg:px-8 pb-8 space-y-5">
            {/* Explicit 1-Click Initial Seed Banner when Firestore is freshly provisioned */}
            {showEmptySeedPrompt && (
              <div className="bg-white border border-[#CA9A24]/40 rounded-[22px] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs no-print">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#FBF5E6] text-[#B5871B] flex items-center justify-center shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-[#1E2F2D]">
                      Basis Data Firebase Firestore Siap Digunakan (Masih Kosong)
                    </h2>
                    <p className="text-xs text-[#516663] mt-0.5 leading-relaxed">
                      Anda dapat langsung mulai menginput pengajuan baru, atau memuat 26 data awal pengajuan RSUD, 7 arsip digital, dan 25 Master Unit resmi ke Firestore dalam 1 klik.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={seedingNow}
                  onClick={() => void handleSeedInitialCSVToFirestore(false)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Database className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>
                    {seedingNow
                      ? 'Menyimpan ke Firestore...'
                      : 'Muat 26 Data Awal RSUD ke Firestore'}
                  </span>
                </button>
              </div>
            )}

            {!dataReady ? (
              <div className="space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="h-28 bg-white/80 rounded-2xl animate-pulse" />
                  ))}
                </div>
                <div className="h-80 bg-white/80 rounded-2xl animate-pulse" />
              </div>
            ) : (
              <>
                {safeActiveNav === 'ikhtisar' && (
                  <OverviewTracker
                    requests={visibleRequests}
                    activeRole={currentUser.role}
                    onSelectRequest={(req) => setSelectedRequestId(req.id)}
                    onOpenNewModal={() =>
                      canSubmitRequest(currentUser.role) && setNewRequestModalOpen(true)
                    }
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'rekap_sekretaris' && (
                  <SecretaryReviewModule
                    requests={visibleRequests}
                    archives={visibleArchives}
                    activeRole={currentUser.role}
                    currentUserName={currentUser.namaLengkap}
                    onSelectRequest={(req) => setSelectedRequestId(req.id)}
                    onSecretaryTriage={handleSecretaryTriage}
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'input_pengajuan' && canSubmitRequest(currentUser.role) && (
                  <InputRequestView
                    currentUser={currentUser}
                    masterUnits={masterUnits}
                    onSubmit={(payload) => {
                      void handleCreateRequest(payload);
                    }}
                  />
                )}

                {safeActiveNav === 'analitik' && (
                  <AnalyticsDashboard
                    requests={visibleRequests}
                    onSelectRequest={(req) => setSelectedRequestId(req.id)}
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'arsip' && (
                  <DigitalArchiveModule
                    archives={visibleArchives}
                    requests={visibleRequests}
                    activeRole={currentUser.role}
                    onAddArchive={(docData) => void handleAddArchive(docData)}
                    onUpdateArchiveStatus={(id, status) =>
                      void handleUpdateArchiveStatus(id, status)
                    }
                    onDeleteArchive={handleDeleteArchive}
                    onSelectRequest={(req) => setSelectedRequestId(req.id)}
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'ekspedisi_surat' && (
                  <LetterExpeditionModule
                    letterLogs={visibleLetterLogs}
                    currentUser={currentUser}
                    masterUnits={masterUnits}
                    onCreateLetter={handleCreateLetterLog}
                    onCompleteHandover={handleCompleteLetterHandover}
                    onDeleteLetter={handleDeleteLetterLog}
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'booking_ruangan' && (
                  <RoomBookingModule
                    rooms={meetingRooms}
                    roomsNeedSeed={roomsNeedSeed}
                    bookings={roomBookings}
                    currentUser={currentUser}
                    masterUnits={masterUnits}
                    onCreateBooking={handleCreateRoomBooking}
                    onUpdateBooking={handleUpdateRoomBooking}
                    onCancelBooking={handleCancelRoomBooking}
                    onDeleteBooking={handleDeleteRoomBooking}
                    onSaveRoom={handleSaveMeetingRoom}
                    onDeleteRoom={handleDeleteMeetingRoom}
                    onSeedDefaultRooms={handleSeedDefaultMeetingRooms}
                    onOpenTvMonitor={() => setRoomMonitorMode(true)}
                    onOpenQrBooking={handleOpenRoomBookingQrKiosk}
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'kelola_akun' && canManageUsers(currentUser.role) && (
                  <UserManagementModule
                    accounts={accounts}
                    masterUnits={masterUnits}
                    currentUserId={currentUser.id}
                    currentUserRole={currentUser.role}
                    credentialsByUid={
                      currentUser.role === 'SUPER_ADMIN'
                        ? credentialsByUid
                        : undefined
                    }
                    onAddAccount={handleAddAccount}
                    onBulkAccountFinish={(createdCount, failedCount) => {
                      if (createdCount > 0) {
                        showToast(
                          failedCount > 0
                            ? `${createdCount} akun baru berhasil dibuat di Firebase (${failedCount} akun gagal/dilewati).`
                            : `${createdCount} akun Kasi & Unit berhasil dibuat di Firebase Auth & Firestore.`
                        );
                      }
                    }}
                    onUpdateAccount={handleUpdateAccount}
                    onSyncUniformPassword={
                      currentUser.role === 'SUPER_ADMIN'
                        ? handleSyncUniformPassword
                        : undefined
                    }
                    onDeleteAccount={handleDeleteAccount}
                    onOpenSelfPasswordModal={() => setChangePasswordModalOpen(true)}
                    onToggleActive={handleToggleAccountActive}
                    onAddMasterUnit={handleAddMasterUnit}
                    onUpdateMasterUnit={handleUpdateMasterUnit}
                    onDeleteMasterUnit={handleDeleteMasterUnit}
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'backup' && canAccessNav(currentUser.role, 'backup') && (
                  <BackupSecurityModule
                    requests={visibleRequests}
                    archives={visibleArchives}
                    letterLogs={visibleLetterLogs}
                    roomBookings={roomBookings}
                    meetingRooms={meetingRooms}
                    masterUnits={masterUnits}
                    accounts={canManageUsers(currentUser.role) ? accounts : undefined}
                    currentUser={currentUser}
                    snapshots={snapshots}
                    config={backupConfig}
                    onUpdateConfig={(cfg) =>
                      canModifyBackups(currentUser.role) && setBackupConfig(cfg)
                    }
                    onRunManualBackup={handleManualBackup}
                    onRestoreSnapshot={(snap) => void handleRestoreSnapshot(snap)}
                    onDeleteSnapshot={handleDeleteSnapshot}
                    onImportCSV={(csvText, filename) => void handleImportCSV(csvText, filename)}
                    onResetDefaultCSV={() =>
                      canModifyBackups(currentUser.role) &&
                      void handleSeedInitialCSVToFirestore(true)
                    }
                    onExportSuccess={showToast}
                  />
                )}

                {safeActiveNav === 'blueprint' && canAccessNav(currentUser.role, 'blueprint') && (
                  <SystemBlueprintView requests={visibleRequests} />
                )}
              </>
            )}
          </main>
        </div>
      </div>

      {/* Slide-Over Detail & Role-Locked Validation Drawer */}
      <RequestDetailDrawer
        request={selectedRequest}
        activeRole={currentUser.role}
        currentUserName={currentUser.namaLengkap}
        archives={visibleArchives}
        onClose={() => setSelectedRequestId(null)}
        onSaveValidation={(reqId, payload) => void handleSaveValidation(reqId, payload)}
      />

      {/* New Unit Request Modal */}
      {canSubmitRequest(currentUser.role) && (
        <NewRequestModal
          open={newRequestModalOpen}
          currentUser={currentUser}
          masterUnits={masterUnits}
          onClose={() => setNewRequestModalOpen(false)}
          onSubmit={(payload) => {
            void handleCreateRequest(payload);
            setActiveNav('ikhtisar');
          }}
        />
      )}

      {/* Automated Notifications Drawer */}
      <NotificationDrawer
        open={notifDrawerOpen}
        notifications={visibleNotifications}
        requests={visibleRequests}
        onClose={() => setNotifDrawerOpen(false)}
        onMarkAllRead={() => {
          const unreadIds = visibleNotifications
            .filter((n) => !n.read)
            .map((n) => n.id);
          void markNotificationsReadInFirestore(unreadIds);
        }}
        onSelectNotification={(notif, linkedReq) => {
          if (!notif.read) {
            void markNotificationsReadInFirestore([notif.id]);
          }
          setNotifDrawerOpen(false);
          if (linkedReq) {
            setSelectedRequestId(linkedReq.id);
          }
        }}
      />

      {/* Self-Service Password Change Modal (All Logged-in Staff) */}
      <ChangeOwnPasswordModal
        open={changePasswordModalOpen}
        currentUser={currentUser}
        onClose={() => setChangePasswordModalOpen(false)}
        onSuccess={async (newPassword) => {
          if (firebaseUser) {
            try {
              await saveAccountCredentialInFirestore(
                currentUser.id,
                {
                  username: currentUser.username,
                  email: currentUser.email || toStaffEmail(currentUser.username),
                  passwordValue: newPassword,
                  updatedByUid: firebaseUser.uid,
                },
                { isSelfUpdate: true }
              );
            } catch (vaultErr) {
              console.error('Gagal menyinkronkan sandi mandiri ke Brankas:', vaultErr);
            }
          }
          showToast(
            `Kata sandi akun @${currentUser.username} berhasil diperbarui.`
          );
        }}
      />

      {/* Transient Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-[#3D5552] text-white text-xs font-medium px-4 py-3 rounded-xl shadow-lg border border-[#CA9A24]/40 max-w-sm no-print"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
