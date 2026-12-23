import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  LogIn,
  MapPin,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  BIDANG_LIST,
  DEFAULT_MASTER_UNITS,
  DEFAULT_MEETING_ROOMS,
  getTodayIsoDate,
  hasTimeOverlap,
  MasterUnit,
  MeetingRoom,
  minutesToTimeStr,
  parseTimeToMinutes,
  RoomBooking,
  UserAccount,
} from '../types';
import {
  auth,
  ensureQrKioskAuth,
  FIREBASE_PROJECT_ID,
  formatFirebaseAuthError,
  googleProvider,
  toStaffEmail,
} from '../firebase';
import {
  createRoomBookingInFirestore,
  subscribeMasterUnits,
  subscribeMeetingRooms,
  subscribeRoomBookings,
} from '../services/firestoreService';

interface RoomBookingQrKioskViewProps {
  onExitToDashboard: () => void;
}

const OTHER_UNIT_VALUE = '__CUSTOM_UNIT__';

const HARI_PENUH = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN_SINGKAT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const QUICK_SLOT_PRESETS: { label: string; start: string; end: string }[] = [
  { label: 'Pagi (08:00–10:00)', start: '08:00', end: '10:00' },
  { label: 'Siang Awal (10:00–12:00)', start: '10:00', end: '12:00' },
  { label: 'Siang (13:00–15:00)', start: '13:00', end: '15:00' },
  { label: 'Sore (15:00–17:00)', start: '15:00', end: '17:00' },
];

function parseIsoDateLocal(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function toIsoDateLocal(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function addDaysIso(iso: string, delta: number): string {
  const d = parseIsoDateLocal(iso);
  d.setDate(d.getDate() + delta);
  return toIsoDateLocal(d);
}

function formatReadableDate(iso: string): string {
  const d = parseIsoDateLocal(iso);
  return `${HARI_PENUH[d.getDay()]}, ${d.getDate()} ${BULAN_SINGKAT[d.getMonth()]} ${d.getFullYear()}`;
}

function formatDuration(startMin: number, endMin: number): string {
  const diff = Math.max(0, endMin - startMin);
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h > 0 && m > 0) return `${h} jam ${m} menit`;
  if (h > 0) return `${h} jam`;
  return `${m} menit`;
}

function findNextAvailableSlot(
  bookingsForRoomDate: RoomBooking[],
  desiredStartMin: number,
  desiredDurationMin: number
): { start: string; end: string } | null {
  const duration = Math.max(30, Math.min(480, desiredDurationMin));
  const sorted = [...bookingsForRoomDate]
    .filter((b) => b.status === 'TERJADWAL')
    .sort((a, b) => a.startMinutes - b.startMinutes);

  const candidates = [
    Math.max(7 * 60, desiredStartMin),
    7 * 60,
    ...sorted.map((b) => b.endMinutes),
  ];

  const uniqueCandidates = Array.from(new Set(candidates)).sort((a, b) => a - b);

  for (const startCandidate of uniqueCandidates) {
    const endCandidate = startCandidate + duration;
    if (startCandidate < 7 * 60 || endCandidate > 21 * 60) continue;
    const conflict = sorted.some((b) =>
      hasTimeOverlap(startCandidate, endCandidate, b.startMinutes, b.endMinutes)
    );
    if (!conflict) {
      return {
        start: minutesToTimeStr(startCandidate),
        end: minutesToTimeStr(endCandidate),
      };
    }
  }
  return null;
}

export const RoomBookingQrKioskView: React.FC<RoomBookingQrKioskViewProps> = ({
  onExitToDashboard,
}) => {
  // Kiosk Auth State
  const [authStatus, setAuthStatus] = useState<'checking' | 'ready' | 'needs_login'>('checking');
  const [actorUid, setActorUid] = useState<string>('');
  const [actorEmail, setActorEmail] = useState<string>('');
  const [isAnonymousSession, setIsAnonymousSession] = useState<boolean>(true);
  const [authHint, setAuthHint] = useState<string>('');
  const [anonDisabledWarning, setAnonDisabledWarning] = useState<boolean>(false);

  // Fallback Staff Login State (if Anonymous Auth is not enabled yet)
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState<string | null>(null);

  // Live Firestore Data
  const [rooms, setRooms] = useState<MeetingRoom[]>(DEFAULT_MEETING_ROOMS);
  const [bookings, setBookings] = useState<RoomBooking[]>([]);
  const [masterUnits, setMasterUnits] = useState<MasterUnit[]>(DEFAULT_MASTER_UNITS);
  const [loadingSchedules, setLoadingSchedules] = useState<boolean>(true);
  const [dataLoadError, setDataLoadError] = useState<string | null>(null);

  // Live clock for "Sedang Berlangsung" indicator
  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  useEffect(() => {
    const t = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  const todayIso = useMemo(() => getTodayIsoDate(), []);

  // Booking Form State
  const [selectedRoomId, setSelectedRoomId] = useState<string>(DEFAULT_MEETING_ROOMS[0].id);
  const [tanggal, setTanggal] = useState<string>(todayIso);
  const [jamMulai, setJamMulai] = useState<string>('09:00');
  const [jamSelesai, setJamSelesai] = useState<string>('10:30');
  const [judulKegiatan, setJudulKegiatan] = useState<string>('');
  const [penyelenggaraSelect, setPenyelenggaraSelect] = useState<string>(
    DEFAULT_MASTER_UNITS[0].namaUnit
  );
  const [penyelenggaraCustom, setPenyelenggaraCustom] = useState<string>('');
  const [picNama, setPicNama] = useState<string>('');
  const [jumlahPeserta, setJumlahPeserta] = useState<number>(10);
  const [catatan, setCatatan] = useState<string>('');

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] = useState<RoomBooking | null>(null);
  const [copiedId, setCopiedId] = useState<boolean>(false);

  const initAuth = useCallback(async () => {
    setAuthStatus('checking');
    setLoginErr(null);
    try {
      const res = await ensureQrKioskAuth();
      setActorUid(res.uid);
      setActorEmail(res.email || '');
      setIsAnonymousSession(res.isAnonymous);
      setAuthHint(
        res.isAnonymous
          ? 'Sesi QR cepat aktif tanpa login'
          : `Terhubung sebagai ${res.email || 'Akun Staf RSUD'}`
      );
      setAnonDisabledWarning(false);
      setAuthStatus('ready');
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setAnonDisabledWarning(Boolean(formatted.needsAnonymousAuthEnable));
      setLoginErr(formatted.message);
      setAuthStatus('needs_login');
    }
  }, []);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  // Real-time Firestore subscriptions once QR session is authenticated
  useEffect(() => {
    if (authStatus !== 'ready' || !actorUid) return;
    setLoadingSchedules(true);
    setDataLoadError(null);

    let roomsLoaded = false;
    let bookingsLoaded = false;
    const markReady = () => {
      if (roomsLoaded && bookingsLoaded) {
        setLoadingSchedules(false);
      }
    };

    const unsubRooms = subscribeMeetingRooms(
      (list) => {
        setRooms(list);
        roomsLoaded = true;
        markReady();
      },
      (err) => {
        console.error('[QR Booking] Gagal memuat daftar ruangan:', err);
        setRooms(DEFAULT_MEETING_ROOMS);
        roomsLoaded = true;
        markReady();
      }
    );

    const unsubBookings = subscribeRoomBookings(
      (list) => {
        setBookings(list);
        bookingsLoaded = true;
        markReady();
      },
      (err) => {
        console.error('[QR Booking] Gagal memuat jadwal booking:', err);
        setDataLoadError(
          'Tidak dapat memuat jadwal ruangan terbaru dari server. Periksa koneksi internet Anda lalu muat ulang.'
        );
        bookingsLoaded = true;
        markReady();
      }
    );

    const unsubUnits = subscribeMasterUnits(
      (list) => {
        if (list.length > 0) {
          setMasterUnits(list);
        }
      },
      () => {
        // Fallback silently to DEFAULT_MASTER_UNITS
        setMasterUnits(DEFAULT_MASTER_UNITS);
      }
    );

    return () => {
      unsubRooms();
      unsubBookings();
      unsubUnits();
    };
  }, [authStatus, actorUid]);

  const activeRooms = useMemo(() => {
    const filtered = rooms.filter((r) => r.active);
    return filtered.length > 0 ? filtered : rooms;
  }, [rooms]);

  // Ensure selectedRoomId stays valid if admin updates rooms
  useEffect(() => {
    if (activeRooms.length === 0) return;
    if (!activeRooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(activeRooms[0].id);
    }
  }, [activeRooms, selectedRoomId]);

  const selectedRoom = useMemo(
    () => activeRooms.find((r) => r.id === selectedRoomId) || activeRooms[0] || null,
    [activeRooms, selectedRoomId]
  );

  const groupedUnits = useMemo(() => {
    const source = masterUnits.length > 0 ? masterUnits : DEFAULT_MASTER_UNITS;
    return BIDANG_LIST.map((bidang) => ({
      bidang,
      units: source.filter((u) => u.bidang === bidang),
    })).filter((g) => g.units.length > 0);
  }, [masterUnits]);

  const scheduledBookings = useMemo(
    () => bookings.filter((b) => b.status === 'TERJADWAL'),
    [bookings]
  );

  // Bookings for selected room on selected date
  const roomBookingsForDate = useMemo(
    () =>
      scheduledBookings
        .filter((b) => b.roomId === selectedRoomId && b.tanggal === tanggal)
        .sort((a, b) => a.startMinutes - b.startMinutes),
    [scheduledBookings, selectedRoomId, tanggal]
  );

  // Live availability summary per room for selected date
  const roomStatusById = useMemo(() => {
    const map: Record<
      string,
      { count: number; ongoing: RoomBooking | null; nextBooking: RoomBooking | null }
    > = {};
    const isToday = tanggal === todayIso;
    activeRooms.forEach((room) => {
      const list = scheduledBookings
        .filter((b) => b.roomId === room.id && b.tanggal === tanggal)
        .sort((a, b) => a.startMinutes - b.startMinutes);
      const ongoing = isToday
        ? list.find((b) => nowMinutes >= b.startMinutes && nowMinutes < b.endMinutes) || null
        : null;
      const nextBooking = isToday
        ? list.find((b) => b.startMinutes > nowMinutes) || null
        : list[0] || null;
      map[room.id] = { count: list.length, ongoing, nextBooking };
    });
    return map;
  }, [activeRooms, scheduledBookings, tanggal, todayIso, nowMinutes]);

  // Real-time conflict detection & slot suggestion
  const timeValidation = useMemo(() => {
    const startMin = parseTimeToMinutes(jamMulai);
    const endMin = parseTimeToMinutes(jamSelesai);
    if (startMin < 0 || endMin < 0) {
      return {
        validTime: false,
        reason: 'Format jam mulai atau jam selesai belum valid.',
        conflicts: [] as RoomBooking[],
        suggestion: null as { start: string; end: string } | null,
      };
    }
    if (endMin <= startMin) {
      return {
        validTime: false,
        reason: 'Jam selesai harus lebih akhir daripada jam mulai.',
        conflicts: [] as RoomBooking[],
        suggestion: null as { start: string; end: string } | null,
      };
    }
    if (endMin - startMin < 15) {
      return {
        validTime: false,
        reason: 'Durasi pemesanan minimal 15 menit.',
        conflicts: [] as RoomBooking[],
        suggestion: null as { start: string; end: string } | null,
      };
    }

    const conflicts = roomBookingsForDate.filter((b) =>
      hasTimeOverlap(startMin, endMin, b.startMinutes, b.endMinutes)
    );

    const suggestion =
      conflicts.length > 0
        ? findNextAvailableSlot(roomBookingsForDate, startMin, endMin - startMin)
        : null;

    return {
      validTime: true,
      reason: null,
      conflicts,
      suggestion,
    };
  }, [jamMulai, jamSelesai, roomBookingsForDate]);

  const conflictingIds = useMemo(
    () => new Set(timeValidation.conflicts.map((c) => c.id)),
    [timeValidation.conflicts]
  );

  const handleFallbackPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginUser.trim() || !loginPass.trim()) {
      setLoginErr('Masukkan username dan kata sandi akun RSUD.');
      return;
    }
    setLoginBusy(true);
    setLoginErr(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, toStaffEmail(loginUser), loginPass);
      setActorUid(cred.user.uid);
      setActorEmail(cred.user.email || '');
      setIsAnonymousSession(false);
      setAuthHint(`Terhubung sebagai ${cred.user.email || loginUser}`);
      setAuthStatus('ready');
    } catch (err) {
      setLoginErr(formatFirebaseAuthError(err).message);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleFallbackGoogleLogin = async () => {
    setLoginBusy(true);
    setLoginErr(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setActorUid(cred.user.uid);
      setActorEmail(cred.user.email || '');
      setIsAnonymousSession(false);
      setAuthHint(`Terhubung sebagai ${cred.user.email || 'Akun Google RSUD'}`);
      setAuthStatus('ready');
    } catch (err) {
      setLoginErr(formatFirebaseAuthError(err).message);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleSubmitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedRoom) {
      setFormError('Pilih ruangan rapat terlebih dahulu.');
      return;
    }
    if (!tanggal) {
      setFormError('Tanggal kegiatan wajib diisi.');
      return;
    }
    if (!timeValidation.validTime) {
      setFormError(timeValidation.reason || 'Periksa kembali jam mulai dan jam selesai.');
      return;
    }
    if (timeValidation.conflicts.length > 0) {
      const c = timeValidation.conflicts[0];
      setFormError(
        `Jadwal bentrok dengan "${c.judulKegiatan}" (${c.jamMulai}–${c.jamSelesai}). Pilih jam kosong lain atau klik tombol saran slot kosong.`
      );
      return;
    }

    const cleanJudul = judulKegiatan.trim();
    if (cleanJudul.length < 2) {
      setFormError('Judul kegiatan / rapat wajib diisi (minimal 2 karakter).');
      return;
    }

    const resolvedPenyelenggara =
      penyelenggaraSelect === OTHER_UNIT_VALUE
        ? penyelenggaraCustom.trim()
        : penyelenggaraSelect.trim();
    if (resolvedPenyelenggara.length < 2) {
      setFormError('Unit atau Bidang penyelenggara wajib dipilih atau diisi.');
      return;
    }

    const cleanPic = picNama.trim();
    if (cleanPic.length < 2) {
      setFormError('Nama penanggung jawab (PIC) wajib diisi (minimal 2 karakter).');
      return;
    }

    if (!actorUid) {
      setFormError('Sesi QR belum siap. Muat ulang halaman lalu coba lagi.');
      return;
    }

    // Final double-check against latest bookings snapshot right before write
    const startMin = parseTimeToMinutes(jamMulai);
    const endMin = parseTimeToMinutes(jamSelesai);
    const liveConflict = scheduledBookings.find(
      (b) =>
        b.roomId === selectedRoom.id &&
        b.tanggal === tanggal &&
        hasTimeOverlap(startMin, endMin, b.startMinutes, b.endMinutes)
    );
    if (liveConflict) {
      setFormError(
        `Slot baru saja terisi oleh "${liveConflict.judulKegiatan}" (${liveConflict.jamMulai}–${liveConflict.jamSelesai}). Silakan pilih jam kosong lain.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const qrActor: UserAccount = {
        id: actorUid,
        username: isAnonymousSession ? 'qr-kiosk' : actorEmail.split('@')[0] || 'staf-rsud',
        password: '',
        namaLengkap: isAnonymousSession ? `${cleanPic} (Scan QR)` : cleanPic,
        jabatan: resolvedPenyelenggara,
        role: 'UNIT',
        bidangScope: 'ALL',
        seksiScope: 'ALL',
        unitScope: resolvedPenyelenggara,
        active: true,
        createdAt: todayIso,
        email: actorEmail,
      };

      const created = await createRoomBookingInFirestore(
        {
          roomId: selectedRoom.id,
          roomName: selectedRoom.namaRuangan,
          tanggal,
          jamMulai,
          jamSelesai,
          judulKegiatan: cleanJudul,
          penyelenggara: resolvedPenyelenggara,
          picNama: cleanPic,
          jumlahPeserta: Math.max(1, Math.min(2000, Math.round(Number(jumlahPeserta) || 1))),
          catatan: catatan.trim(),
        },
        qrActor,
        actorUid
      );

      setConfirmedBooking(created);
      setCopiedId(false);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? `Gagal menyimpan booking ruangan: ${err.message.slice(0, 180)}`
          : 'Gagal menyimpan booking ruangan ke basis data.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBookAnother = () => {
    setConfirmedBooking(null);
    setJudulKegiatan('');
    setCatatan('');
    setFormError(null);
    setCopiedId(false);
    const nextSlot = findNextAvailableSlot(roomBookingsForDate, parseTimeToMinutes(jamSelesai), 90);
    if (nextSlot) {
      setJamMulai(nextSlot.start);
      setJamSelesai(nextSlot.end);
    }
  };

  const handleCopyBookingId = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const isViewingToday = tanggal === todayIso;
  const capacityExceeded =
    selectedRoom !== null && Number(jumlahPeserta) > selectedRoom.kapasitas;

  return (
    <div className="min-h-screen bg-[#DCE7E6] py-4 sm:py-6 px-3 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Top Compact Brand Header */}
        <header className="bg-[#3D5552] text-white rounded-2xl px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#2E423F] border border-white/10 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5 text-[#F4C74E]" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-sm sm:text-base tracking-tight text-white truncate">
                Booking Ruangan QR · RSUD
              </h1>
              <p className="text-[11px] text-[#C8DAD7] truncate">
                Cek jadwal ruangan hari ini &amp; pesan cepat anti-bentrok tanpa login
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitToDashboard}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-semibold text-white bg-[#2E423F] hover:bg-[#243432] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#F4C74E]" />
            <span className="hidden sm:inline">Dasbor Utama</span>
            <span className="sm:hidden">Dasbor</span>
          </button>
        </header>

        {/* Auth Loading State */}
        {authStatus === 'checking' && (
          <div className="bg-white border border-[#DCE6E4] rounded-2xl p-8 text-center space-y-3">
            <div className="w-9 h-9 mx-auto rounded-full border-2 border-[#3D5552] border-t-transparent animate-spin" />
            <p className="text-sm font-semibold text-[#1E2F2D]">
              Menyiapkan jadwal &amp; formulir QR Booking Ruangan...
            </p>
            <p className="text-xs text-[#667B78]">
              Menghubungkan sesi aman ke basis data jadwal RSUD.
            </p>
          </div>
        )}

        {/* Fallback Auth Card if Anonymous Auth is disabled in Firebase Console */}
        {authStatus === 'needs_login' && (
          <div className="bg-white border border-[#EED38A] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#FBF5E6] text-[#B5871B] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-[#1E2F2D]">
                  Aktifkan Scan Tanpa Login atau Masuk dengan Akun RSUD
                </h2>
                <p className="text-xs text-[#516663] leading-relaxed">
                  {loginErr ||
                    'Akses QR tanpa login (Anonymous Auth) belum diaktifkan di Firebase Console.'}
                </p>
                {anonDisabledWarning && (
                  <p className="text-[11px] text-[#667B78] pt-1">
                    <strong>Info Admin:</strong> Buka Firebase Console proyek{' '}
                    <span className="font-mono text-[#1E2F2D]">{FIREBASE_PROJECT_ID}</span> →{' '}
                    <strong>Authentication → Sign-in method → Anonymous → Enable</strong> agar
                    pegawai dapat scan QR Booking Ruangan tanpa login.
                  </p>
                )}
              </div>
            </div>

            <form
              onSubmit={handleFallbackPasswordLogin}
              className="space-y-3 pt-3 border-t border-[#EDF2F1]"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    Username Pegawai
                  </label>
                  <input
                    type="text"
                    value={loginUser}
                    onChange={(e) => setLoginUser(e.target.value)}
                    placeholder="mis. unit.igd atau sekretaris"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1">
                    Kata Sandi
                  </label>
                  <input
                    type="password"
                    value={loginPass}
                    onChange={(e) => setLoginPass(e.target.value)}
                    placeholder="Kata sandi akun RSUD"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4 text-[#F4C74E]" />
                  <span>{loginBusy ? 'Memverifikasi...' : 'Masuk & Lanjutkan Booking QR'}</span>
                </button>
                <button
                  type="button"
                  disabled={loginBusy}
                  onClick={() => void handleFallbackGoogleLogin()}
                  className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] border border-[#D5E1DF] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <span>Masuk dengan Google</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* MAIN KIOSK BODY WHEN AUTH READY */}
        {authStatus === 'ready' && (
          <>
            {dataLoadError && (
              <div className="bg-[#FEF3F2] border border-[#FECDCA] rounded-2xl p-4 text-xs text-[#B42318] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{dataLoadError}</span>
              </div>
            )}

            {/* Room Selector Strip (Thumb-friendly touch buttons) */}
            <section className="bg-white border border-[#DCE6E4] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div>
                  <h2 className="font-display font-bold text-sm sm:text-base text-[#1E2F2D]">
                    1. Pilih Ruangan &amp; Cek Jadwal
                  </h2>
                  <p className="text-xs text-[#667B78] mt-0.5">
                    Pilih ruangan untuk melihat jadwal terpakai dan memesan jam yang kosong.
                  </p>
                </div>

                {/* Date Switcher */}
                <div className="flex items-center gap-1.5 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setTanggal((d) => addDaysIso(d, -1))}
                    aria-label="Tanggal sebelumnya"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#DCE6E4] bg-[#F7FAF9] hover:bg-[#EDF3F2] text-[#3D5552] cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTanggal(todayIso)}
                    className={`min-h-[44px] px-3.5 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                      isViewingToday
                        ? 'bg-[#3D5552] text-white border-[#3D5552]'
                        : 'bg-[#F7FAF9] text-[#3D5552] border-[#DCE6E4] hover:bg-[#EDF3F2]'
                    }`}
                  >
                    Hari Ini
                  </button>
                  <button
                    type="button"
                    onClick={() => setTanggal((d) => addDaysIso(d, 1))}
                    aria-label="Tanggal berikutnya"
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-[#DCE6E4] bg-[#F7FAF9] hover:bg-[#EDF3F2] text-[#3D5552] cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {activeRooms.map((room) => {
                  const isSelected = room.id === selectedRoomId;
                  const st = roomStatusById[room.id];
                  const isBusyNow = Boolean(st?.ongoing);
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => {
                        setSelectedRoomId(room.id);
                        setFormError(null);
                      }}
                      className={`text-left min-h-[68px] p-3.5 rounded-xl border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                        isSelected
                          ? 'bg-[#3D5552] text-white border-[#3D5552]'
                          : 'bg-[#F7FAF9] text-[#1E2F2D] border-[#DCE6E4] hover:border-[#3D5552]/50 hover:bg-[#EFF5F4]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-display font-bold text-sm leading-snug">
                          {room.namaRuangan}
                        </div>
                        <span
                          className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                            isSelected ? 'text-[#F4C74E]' : 'text-[#516663]'
                          }`}
                        >
                          {st?.count || 0} agenda
                        </span>
                      </div>

                      <div
                        className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] ${
                          isSelected ? 'text-[#DCE7E6]' : 'text-[#516663]'
                        }`}
                      >
                        <span className="font-mono tabular-nums">
                          Kap. {room.kapasitas} org
                        </span>
                        <span aria-hidden="true">·</span>
                        {isViewingToday ? (
                          <span
                            className={`font-semibold ${
                              isBusyNow
                                ? isSelected
                                  ? 'text-[#FCD34D]'
                                  : 'text-[#B42318]'
                                : isSelected
                                ? 'text-[#86EFAC]'
                                : 'text-[#217A5A]'
                            }`}
                          >
                            {isBusyNow ? 'Sedang dipakai' : 'Tersedia sekarang'}
                          </span>
                        ) : (
                          <span>
                            {(st?.count || 0) === 0 ? 'Kosong seharian' : 'Terjadwal sebagian'}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 2-Column Workspace on Desktop, Stacked Ergonomically on Mobile */}
            <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-4 items-start">
              {/* LEFT COLUMN: LIVE SCHEDULE PANEL FOR SELECTED ROOM & DATE */}
              <section className="bg-white border border-[#DCE6E4] rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-[#EDF2F1] pb-3.5">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#516663] flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#CA9A24]" />
                      <span>
                        Jadwal {isViewingToday ? 'Hari Ini' : 'Tanggal Pilihan'} ·{' '}
                        {formatReadableDate(tanggal)}
                      </span>
                    </div>
                    <h2 className="font-display font-bold text-base sm:text-lg text-[#1E2F2D] mt-1 truncate">
                      {selectedRoom?.namaRuangan || 'Ruangan RSUD'}
                    </h2>
                    {selectedRoom && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#667B78] mt-1">
                        {selectedRoom.lokasi && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{selectedRoom.lokasi}</span>
                          </span>
                        )}
                        {selectedRoom.lokasi && <span aria-hidden="true">·</span>}
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <Users className="w-3 h-3 shrink-0" />
                          <span>Kapasitas {selectedRoom.kapasitas} peserta</span>
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {loadingSchedules ? (
                  <div className="py-8 text-center space-y-2">
                    <div className="w-6 h-6 mx-auto rounded-full border-2 border-[#3D5552] border-t-transparent animate-spin" />
                    <p className="text-xs text-[#667B78]">Memuat jadwal ruangan...</p>
                  </div>
                ) : roomBookingsForDate.length === 0 ? (
                  <div className="rounded-xl bg-[#F4FAF7] border border-[#CBE7DA] p-4 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#217A5A]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Belum Ada Jadwal pada Tanggal Ini</span>
                    </div>
                    <p className="text-xs text-[#3D5552] leading-relaxed">
                      Seluruh jam operasional (07:00–21:00) di{' '}
                      <strong>{selectedRoom?.namaRuangan}</strong> masih kosong dan siap dipesan
                      otomatis.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF2F1]">
                    {roomBookingsForDate.map((item) => {
                      const isOngoing =
                        isViewingToday &&
                        nowMinutes >= item.startMinutes &&
                        nowMinutes < item.endMinutes;
                      const isConflicting = conflictingIds.has(item.id);
                      return (
                        <div
                          key={item.id}
                          className={`py-3 first:pt-0 last:pb-0 transition-colors ${
                            isConflicting
                              ? 'bg-[#FEF3F2] -mx-2 px-2 rounded-xl border border-[#FECDCA] my-1'
                              : ''
                          }`}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span
                                className={`font-mono tabular-nums font-bold ${
                                  isConflicting ? 'text-[#B42318]' : 'text-[#1E2F2D]'
                                }`}
                              >
                                {item.jamMulai} – {item.jamSelesai}
                              </span>
                              <span aria-hidden="true" className="text-[#9FB2AF]">
                                ·
                              </span>
                              <span className="text-[#667B78] font-mono tabular-nums">
                                {formatDuration(item.startMinutes, item.endMinutes)}
                              </span>
                            </div>

                            {isConflicting ? (
                              <span className="text-[11px] font-bold text-[#B42318] shrink-0">
                                Bentrok Jam Pilihan
                              </span>
                            ) : isOngoing ? (
                              <span className="text-[11px] font-bold text-[#A6780E] shrink-0">
                                Berlangsung
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-[#516663] shrink-0">
                                Terjadwal
                              </span>
                            )}
                          </div>

                          <div className="font-semibold text-sm text-[#1E2F2D] mt-1">
                            {item.judulKegiatan}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#516663] mt-1">
                            <span>{item.penyelenggara}</span>
                            <span aria-hidden="true">·</span>
                            <span>PIC: {item.picNama}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {item.jumlahPeserta} peserta
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Quick Time Preset Buttons */}
                {!confirmedBooking && (
                  <div className="pt-3 border-t border-[#EDF2F1] space-y-2">
                    <div className="text-[11px] font-semibold text-[#516663]">
                      Pilih Cepat Jam Populer:
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {QUICK_SLOT_PRESETS.map((slot) => {
                        const sMin = parseTimeToMinutes(slot.start);
                        const eMin = parseTimeToMinutes(slot.end);
                        const taken = roomBookingsForDate.some((b) =>
                          hasTimeOverlap(sMin, eMin, b.startMinutes, b.endMinutes)
                        );
                        const active = jamMulai === slot.start && jamSelesai === slot.end;
                        return (
                          <button
                            key={slot.label}
                            type="button"
                            onClick={() => {
                              setJamMulai(slot.start);
                              setJamSelesai(slot.end);
                              setFormError(null);
                            }}
                            className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#3D5552] text-white border-[#3D5552]'
                                : taken
                                ? 'bg-[#FEF3F2]/60 text-[#9F3A38] border-[#FECDCA]/80 hover:bg-[#FEF3F2]'
                                : 'bg-[#F7FAF9] text-[#1E2F2D] border-[#DCE6E4] hover:border-[#3D5552]/50'
                            }`}
                          >
                            <div className="font-mono tabular-nums font-semibold">
                              {slot.start}–{slot.end}
                            </div>
                            <div
                              className={`text-[10px] mt-0.5 ${
                                active
                                  ? 'text-[#DCE7E6]'
                                  : taken
                                  ? 'text-[#B42318]'
                                  : 'text-[#217A5A]'
                              }`}
                            >
                              {taken ? 'Sudah terisi' : 'Tersedia'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* RIGHT COLUMN: BOOKING FORM OR INSTANT CONFIRMATION */}
              {confirmedBooking ? (
                <section className="bg-white border border-[#DCE6E4] rounded-2xl p-5 sm:p-6 space-y-5">
                  <div className="border-b border-[#EDF2F1] pb-4 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#217A5A]">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Disetujui Otomatis · Langsung Terjadwal</span>
                    </div>
                    <h2 className="font-display font-bold text-lg text-[#1E2F2D]">
                      Booking Ruangan Berhasil Disimpan
                    </h2>
                    <p className="text-xs text-[#667B78]">
                      Jadwal Anda telah tampil di kalender Booking Ruangan RSUD dan Layar Monitor TV.
                    </p>
                  </div>

                  <div className="bg-[#F7FAF9] border border-[#DCE6E4] rounded-2xl p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2 border-b border-[#E3ECEA] pb-3">
                      <div>
                        <div className="text-[11px] font-semibold text-[#667B78]">
                          Kode Booking
                        </div>
                        <div className="font-mono tabular-nums text-xl font-bold text-[#1E2F2D] mt-0.5">
                          {confirmedBooking.id}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyBookingId(confirmedBooking.id)}
                        className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] rounded-xl cursor-pointer whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#CA9A24]" />
                        <span>{copiedId ? 'Tersalin' : 'Salin Kode'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="text-[#667B78]">Ruangan</div>
                        <div className="font-bold text-[#1E2F2D] mt-0.5">
                          {confirmedBooking.roomName}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#667B78]">Tanggal &amp; Waktu</div>
                        <div className="font-mono tabular-nums font-bold text-[#1E2F2D] mt-0.5">
                          {formatReadableDate(confirmedBooking.tanggal)} ·{' '}
                          {confirmedBooking.jamMulai}–{confirmedBooking.jamSelesai}
                        </div>
                      </div>
                      <div className="sm:col-span-2">
                        <div className="text-[#667B78]">Judul Kegiatan / Rapat</div>
                        <div className="font-semibold text-[#1E2F2D] mt-0.5">
                          {confirmedBooking.judulKegiatan}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#667B78]">Unit / Bidang Penyelenggara</div>
                        <div className="font-semibold text-[#1E2F2D] mt-0.5">
                          {confirmedBooking.penyelenggara}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#667B78]">PIC &amp; Peserta</div>
                        <div className="font-semibold text-[#1E2F2D] mt-0.5">
                          {confirmedBooking.picNama} ·{' '}
                          <span className="font-mono tabular-nums">
                            {confirmedBooking.jumlahPeserta} orang
                          </span>
                        </div>
                      </div>
                    </div>

                    {confirmedBooking.catatan && (
                      <div className="text-xs pt-2 border-t border-[#E3ECEA] text-[#3D5552]">
                        <span className="text-[#667B78]">Catatan: </span>
                        {confirmedBooking.catatan}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleBookAnother}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[46px] px-5 py-2.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      <Building2 className="w-4 h-4 text-[#F4C74E]" />
                      <span>Booking Ruangan Lainnya</span>
                    </button>
                    <button
                      type="button"
                      onClick={onExitToDashboard}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] border border-[#D5E1DF] rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      <span>Buka Dasbor Utama</span>
                    </button>
                  </div>
                </section>
              ) : (
                <form
                  onSubmit={handleSubmitBooking}
                  className="bg-white border border-[#DCE6E4] rounded-2xl p-4 sm:p-6 space-y-4"
                >
                  <div className="border-b border-[#EDF2F1] pb-3.5">
                    <h2 className="font-display font-bold text-base sm:text-lg text-[#1E2F2D]">
                      2. Isi Formulir Booking Ruangan
                    </h2>
                    <p className="text-xs text-[#667B78] mt-0.5">
                      Pemesanan langsung disetujui otomatis selama jam tidak bentrok dengan jadwal lain.
                    </p>
                  </div>

                  {formError && (
                    <div className="p-3.5 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-xs font-medium text-[#B42318]">
                      {formError}
                    </div>
                  )}

                  {/* Room + Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="qr-booking-room"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        Ruangan Rapat <span className="text-[#C83E3B]">*</span>
                      </label>
                      <select
                        id="qr-booking-room"
                        value={selectedRoomId}
                        onChange={(e) => {
                          setSelectedRoomId(e.target.value);
                          setFormError(null);
                        }}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      >
                        {activeRooms.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.namaRuangan} (Kap. {r.kapasitas})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="qr-booking-date"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        Tanggal Kegiatan <span className="text-[#C83E3B]">*</span>
                      </label>
                      <input
                        id="qr-booking-date"
                        type="date"
                        required
                        value={tanggal}
                        onChange={(e) => {
                          setTanggal(e.target.value);
                          setFormError(null);
                        }}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    </div>
                  </div>

                  {/* Time Range */}
                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="qr-booking-start"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        Jam Mulai <span className="text-[#C83E3B]">*</span>
                      </label>
                      <input
                        id="qr-booking-start"
                        type="time"
                        required
                        value={jamMulai}
                        onChange={(e) => {
                          setJamMulai(e.target.value);
                          setFormError(null);
                        }}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="qr-booking-end"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        Jam Selesai <span className="text-[#C83E3B]">*</span>
                      </label>
                      <input
                        id="qr-booking-end"
                        type="time"
                        required
                        value={jamSelesai}
                        onChange={(e) => {
                          setJamSelesai(e.target.value);
                          setFormError(null);
                        }}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    </div>
                  </div>

                  {/* Live Conflict Detection Status */}
                  {!timeValidation.validTime ? (
                    <div className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-3 text-xs text-[#B42318] flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{timeValidation.reason}</span>
                    </div>
                  ) : timeValidation.conflicts.length > 0 ? (
                    <div className="rounded-xl border border-[#FECDCA] bg-[#FEF3F2] p-3.5 space-y-2.5">
                      <div className="flex items-start gap-2 text-xs text-[#B42318]">
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <div className="font-bold">
                            Jadwal Bentrok Terdeteksi ({timeValidation.conflicts.length} agenda)
                          </div>
                          {timeValidation.conflicts.map((c) => (
                            <div key={c.id} className="text-[11px] leading-snug">
                              <span className="font-mono tabular-nums font-semibold">
                                {c.jamMulai}–{c.jamSelesai}
                              </span>{' '}
                              · {c.judulKegiatan} ({c.penyelenggara})
                            </div>
                          ))}
                        </div>
                      </div>

                      {timeValidation.suggestion ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (!timeValidation.suggestion) return;
                            setJamMulai(timeValidation.suggestion.start);
                            setJamSelesai(timeValidation.suggestion.end);
                            setFormError(null);
                          }}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#F4C74E]" />
                          <span>
                            Gunakan Slot Kosong Berikutnya ({timeValidation.suggestion.start}–
                            {timeValidation.suggestion.end})
                          </span>
                        </button>
                      ) : (
                        <div className="text-[11px] text-[#9F3A38]">
                          Tidak ada slot kosong tersisa pada tanggal ini untuk durasi tersebut.
                          Silakan pilih ruangan atau tanggal lain.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[#CBE7DA] bg-[#F4FAF7] px-3.5 py-2.5 text-xs text-[#217A5A] flex items-center gap-2">
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>
                        Slot{' '}
                        <strong className="font-mono tabular-nums">
                          {jamMulai}–{jamSelesai}
                        </strong>{' '}
                        tersedia tanpa bentrok · langsung disetujui otomatis.
                      </span>
                    </div>
                  )}

                  {/* Activity Title */}
                  <div>
                    <label
                      htmlFor="qr-booking-judul"
                      className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                    >
                      Judul Kegiatan / Rapat <span className="text-[#C83E3B]">*</span>
                    </label>
                    <input
                      id="qr-booking-judul"
                      type="text"
                      required
                      maxLength={200}
                      value={judulKegiatan}
                      onChange={(e) => setJudulKegiatan(e.target.value)}
                      placeholder="Contoh: Rapat Koordinasi Mutu & Keselamatan Pasien"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                    />
                  </div>

                  {/* Organizer Unit */}
                  <div>
                    <label
                      htmlFor="qr-booking-unit"
                      className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                    >
                      Unit / Bidang Penyelenggara <span className="text-[#C83E3B]">*</span>
                    </label>
                    <select
                      id="qr-booking-unit"
                      value={penyelenggaraSelect}
                      onChange={(e) => setPenyelenggaraSelect(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                    >
                      <optgroup label="Struktur Manajemen & Bidang">
                        <option value="Direksi & Sekretariat Direktur">
                          Direksi &amp; Sekretariat Direktur
                        </option>
                        {BIDANG_LIST.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </optgroup>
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
                        Unit / Komite / Pihak Lainnya...
                      </option>
                    </select>

                    {penyelenggaraSelect === OTHER_UNIT_VALUE && (
                      <input
                        type="text"
                        required
                        maxLength={160}
                        value={penyelenggaraCustom}
                        onChange={(e) => setPenyelenggaraCustom(e.target.value)}
                        placeholder="Ketik nama unit / komite penyelenggara"
                        className="mt-2 w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    )}
                  </div>

                  {/* PIC & Participant Count */}
                  <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-3.5">
                    <div>
                      <label
                        htmlFor="qr-booking-pic"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        Nama Penanggung Jawab (PIC) <span className="text-[#C83E3B]">*</span>
                      </label>
                      <input
                        id="qr-booking-pic"
                        type="text"
                        required
                        maxLength={120}
                        value={picNama}
                        onChange={(e) => setPicNama(e.target.value)}
                        placeholder="Nama lengkap pemesan ruangan"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="qr-booking-peserta"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        Jumlah Peserta <span className="text-[#C83E3B]">*</span>
                      </label>
                      <input
                        id="qr-booking-peserta"
                        type="number"
                        min={1}
                        max={2000}
                        required
                        value={jumlahPeserta}
                        onChange={(e) => setJumlahPeserta(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    </div>
                  </div>

                  {capacityExceeded && selectedRoom && (
                    <div className="rounded-xl border border-[#EED38A] bg-[#FBF5E6] px-3.5 py-2.5 text-xs text-[#8A6108]">
                      Jumlah peserta (<strong className="font-mono tabular-nums">{jumlahPeserta}</strong>)
                      melebihi kapasitas standar {selectedRoom.namaRuangan} (
                      <strong className="font-mono tabular-nums">{selectedRoom.kapasitas}</strong>{' '}
                      orang). Pastikan penataan kursi memadai atau pilih Aula Pertemuan.
                    </div>
                  )}

                  {/* Optional Notes */}
                  <div>
                    <label
                      htmlFor="qr-booking-catatan"
                      className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                    >
                      Catatan / Kebutuhan Tambahan{' '}
                      <span className="font-normal text-[#667B78]">(Opsional)</span>
                    </label>
                    <textarea
                      id="qr-booking-catatan"
                      rows={2}
                      maxLength={1000}
                      value={catatan}
                      onChange={(e) => setCatatan(e.target.value)}
                      placeholder="Contoh: Butuh proyektor, mic wireless, atau penataan kursi bentuk U"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                    />
                  </div>

                  {/* Submit Footer */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#EDF2F1]">
                    <div className="text-[11px] text-[#667B78] flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#217A5A] shrink-0" />
                      <span>{authHint}</span>
                    </div>
                    <button
                      type="submit"
                      disabled={
                        submitting ||
                        !timeValidation.validTime ||
                        timeValidation.conflicts.length > 0
                      }
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-3 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-4 h-4 text-[#F4C74E]" />
                      <span>
                        {submitting ? 'Menyimpan Jadwal...' : 'Kirim & Jadwalkan Ruangan'}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
