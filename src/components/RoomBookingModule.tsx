import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  MapPin,
  Monitor,
  Plus,
  Printer,
  QrCode,
  Search,
  Settings2,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  BIDANG_LIST,
  getTodayIsoDate,
  hasTimeOverlap,
  MasterUnit,
  MeetingRoom,
  minutesToTimeStr,
  parseTimeToMinutes,
  ROOM_ACCENT_PRESETS,
  RoomBooking,
  SEKSI_LIST,
  UserAccount,
} from '../types';
import { FIREBASE_PROJECT_ID } from '../firebase';
import { canManageRooms } from '../utils/rbac';
import {
  exportMeetingRoomsToExcel,
  exportRoomBookingsToExcel,
} from '../utils/excelExport';
import { buildBookingQrUrl, QrCodeImage } from './QrCodeImage';

export interface RoomBookingFormPayload {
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

interface RoomBookingModuleProps {
  rooms: MeetingRoom[];
  roomsNeedSeed: boolean;
  bookings: RoomBooking[];
  currentUser: UserAccount;
  masterUnits: MasterUnit[];
  onCreateBooking: (payload: RoomBookingFormPayload) => Promise<boolean>;
  onUpdateBooking: (bookingId: string, payload: RoomBookingFormPayload) => Promise<boolean>;
  onCancelBooking: (bookingId: string, alasanBatal: string) => Promise<boolean>;
  onDeleteBooking: (bookingId: string) => Promise<boolean>;
  onSaveRoom: (room: MeetingRoom, isNew: boolean) => Promise<boolean>;
  onDeleteRoom: (roomId: string) => Promise<boolean>;
  onSeedDefaultRooms: () => Promise<void>;
  onOpenTvMonitor: () => void;
  onOpenQrBooking?: () => void;
  onExportSuccess?: (msg: string) => void;
}

type BookingSubTab = 'harian' | 'mingguan' | 'saya' | 'kelola_ruangan';

const TIMELINE_START_HOUR = 7;
const TIMELINE_END_HOUR = 21;
const TIMELINE_HOURS = Array.from(
  { length: TIMELINE_END_HOUR - TIMELINE_START_HOUR },
  (_, i) => TIMELINE_START_HOUR + i
);
const TIMELINE_START_MIN = TIMELINE_START_HOUR * 60;
const TIMELINE_TOTAL_MIN = (TIMELINE_END_HOUR - TIMELINE_START_HOUR) * 60;

const HARI_SINGKAT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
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

function getMondayOfWeek(iso: string): string {
  const d = parseIsoDateLocal(iso);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toIsoDateLocal(d);
}

function formatReadableDate(iso: string): string {
  const d = parseIsoDateLocal(iso);
  return `${HARI_PENUH[d.getDay()]}, ${d.getDate()} ${BULAN_SINGKAT[d.getMonth()]} ${d.getFullYear()}`;
}

function formatShortDate(iso: string): string {
  const d = parseIsoDateLocal(iso);
  return `${d.getDate()} ${BULAN_SINGKAT[d.getMonth()]}`;
}

function formatDuration(startMin: number, endMin: number): string {
  const diff = Math.max(0, endMin - startMin);
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h > 0 && m > 0) return `${h}j ${m}m`;
  if (h > 0) return `${h} jam`;
  return `${m} menit`;
}

function resolveDefaultOrganizer(user: UserAccount): string {
  if (user.unitScope && user.unitScope !== 'ALL') return user.unitScope;
  if (user.seksiScope && user.seksiScope !== 'ALL') return user.seksiScope;
  if (user.bidangScope && user.bidangScope !== 'ALL') return user.bidangScope;
  if (user.role === 'DIREKTUR') return 'Direksi RSUD';
  if (user.role === 'SEKRETARIS') return 'Sekretariat Direktur RSUD';
  return user.jabatan || 'Manajemen RSUD';
}

function findNextAvailableSlot(
  bookingsForRoomDate: RoomBooking[],
  desiredStartMin: number,
  desiredDurationMin: number
): { start: string; end: string } | null {
  const duration = Math.max(30, Math.min(480, desiredDurationMin));
  const sorted = [...bookingsForRoomDate].sort((a, b) => a.startMinutes - b.startMinutes);
  let candidateStart = Math.max(7 * 60, desiredStartMin);

  for (let step = 0; step < 30; step += 1) {
    const candidateEnd = candidateStart + duration;
    if (candidateEnd > 21 * 60) return null;
    const collision = sorted.find((b) =>
      hasTimeOverlap(candidateStart, candidateEnd, b.startMinutes, b.endMinutes)
    );
    if (!collision) {
      return {
        start: minutesToTimeStr(candidateStart),
        end: minutesToTimeStr(candidateEnd),
      };
    }
    // Jump directly to end of the colliding booking
    candidateStart = collision.endMinutes;
  }
  return null;
}

export const RoomBookingModule: React.FC<RoomBookingModuleProps> = ({
  rooms,
  roomsNeedSeed,
  bookings,
  currentUser,
  masterUnits,
  onCreateBooking,
  onUpdateBooking,
  onCancelBooking,
  onDeleteBooking,
  onSaveRoom,
  onDeleteRoom,
  onSeedDefaultRooms,
  onOpenTvMonitor,
  onOpenQrBooking,
  onExportSuccess,
}) => {
  const isRoomAdmin = canManageRooms(currentUser.role);
  const todayIso = getTodayIsoDate();

  const [activeTab, setActiveTab] = useState<BookingSubTab>('harian');
  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [weekAnchorDate, setWeekAnchorDate] = useState<string>(() => getMondayOfWeek(todayIso));
  const [weeklyRoomFilter, setWeeklyRoomFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [myBookingsScope, setMyBookingsScope] = useState<'mine' | 'all'>('mine');
  const [myStatusFilter, setMyStatusFilter] = useState<'ALL' | 'TERJADWAL' | 'DIBATALKAN'>('ALL');

  // Live minute ticker for "now" indicator on daily timeline
  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  useEffect(() => {
    const t = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 30000);
    return () => clearInterval(t);
  }, []);

  // Create/Edit Booking Modal State
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null);
  const [formRoomId, setFormRoomId] = useState<string>('');
  const [formTanggal, setFormTanggal] = useState<string>(todayIso);
  const [formJamMulai, setFormJamMulai] = useState<string>('09:00');
  const [formJamSelesai, setFormJamSelesai] = useState<string>('10:30');
  const [formJudul, setFormJudul] = useState<string>('');
  const [formPenyelenggara, setFormPenyelenggara] = useState<string>(() =>
    resolveDefaultOrganizer(currentUser)
  );
  const [formPicNama, setFormPicNama] = useState<string>(currentUser.namaLengkap);
  const [formPeserta, setFormPeserta] = useState<number>(10);
  const [formCatatan, setFormCatatan] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingBooking, setSavingBooking] = useState(false);

  // Detail & Cancel Modal State
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelingNow, setCancelingNow] = useState(false);
  const [confirmPermanentDeleteId, setConfirmPermanentDeleteId] = useState<string | null>(null);

  // Room Management Form State (Admin / Sekretaris)
  const [roomFormOpen, setRoomFormOpen] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [roomNameInput, setRoomNameInput] = useState('');
  const [roomLocationInput, setRoomLocationInput] = useState('');
  const [roomCapacityInput, setRoomCapacityInput] = useState(20);
  const [roomDescInput, setRoomDescInput] = useState('');
  const [roomColorInput, setRoomColorInput] = useState('#3D5552');
  const [roomActiveInput, setRoomActiveInput] = useState(true);
  const [roomSortInput, setRoomSortInput] = useState(4);
  const [savingRoom, setSavingRoom] = useState(false);
  const [roomFormError, setRoomFormError] = useState<string | null>(null);
  const [confirmDeleteRoomId, setConfirmDeleteRoomId] = useState<string | null>(null);
  const [seedingRooms, setSeedingRooms] = useState(false);

  // Printable QR Booking Poster Modal State
  const [qrPosterModalOpen, setQrPosterModalOpen] = useState(false);
  const [qrBookingPng, setQrBookingPng] = useState('');
  const [copiedQrUrl, setCopiedQrUrl] = useState(false);

  const qrBookingUrl = useMemo(() => buildBookingQrUrl(), []);

  const handleCopyQrUrl = async () => {
    try {
      await navigator.clipboard.writeText(qrBookingUrl);
      setCopiedQrUrl(true);
      setTimeout(() => setCopiedQrUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrBookingPng) return;
    const link = document.createElement('a');
    link.href = qrBookingPng;
    link.download = 'QR-Booking-Ruangan-RSUD.png';
    link.click();
  };

  const activeRooms = useMemo(
    () =>
      rooms
        .filter((r) => r.active)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.namaRuangan.localeCompare(b.namaRuangan)),
    [rooms]
  );

  const scheduledBookings = useMemo(
    () => bookings.filter((b) => b.status === 'TERJADWAL'),
    [bookings]
  );

  // Organizer suggestions from RSUD official units, seksi, bidang
  const organizerSuggestions = useMemo(() => {
    const set = new Set<string>([
      'Direksi RSUD',
      'Sekretariat Direktur RSUD',
      'Komite Medik RSUD',
      'Komite Keperawatan RSUD',
      'Komite Mutu & Keselamatan Pasien',
      ...BIDANG_LIST,
      ...SEKSI_LIST,
      ...masterUnits.map((u) => u.namaUnit),
    ]);
    return Array.from(set);
  }, [masterUnits]);

  // Live Summary Metrics for Today
  const todayMetrics = useMemo(() => {
    const todayActive = scheduledBookings.filter((b) => b.tanggal === todayIso);
    const liveNow = todayActive.filter(
      (b) => nowMinutes >= b.startMinutes && nowMinutes < b.endMinutes
    );
    const occupiedRoomIds = new Set(liveNow.map((b) => b.roomId));
    const availableRoomsNow = activeRooms.filter((r) => !occupiedRoomIds.has(r.id));
    return {
      totalToday: todayActive.length,
      occupiedNowCount: occupiedRoomIds.size,
      availableNowCount: availableRoomsNow.length,
      availableRoomNames: availableRoomsNow.map((r) => r.namaRuangan),
      liveNowBookings: liveNow,
    };
  }, [scheduledBookings, activeRooms, todayIso, nowMinutes]);

  // Daily filtered bookings
  const dailyBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scheduledBookings
      .filter((b) => b.tanggal === selectedDate)
      .filter((b) => {
        if (!q) return true;
        return (
          b.judulKegiatan.toLowerCase().includes(q) ||
          b.penyelenggara.toLowerCase().includes(q) ||
          b.picNama.toLowerCase().includes(q) ||
          b.roomName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.startMinutes - b.startMinutes);
  }, [scheduledBookings, selectedDate, searchQuery]);

  // Weekly 7-day range
  const weekDays = useMemo(() => {
    const monday = getMondayOfWeek(weekAnchorDate);
    return Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
  }, [weekAnchorDate]);

  const weeklyBookingsByDate = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map: Record<string, RoomBooking[]> = {};
    weekDays.forEach((iso) => {
      map[iso] = [];
    });
    scheduledBookings.forEach((b) => {
      if (!map[b.tanggal]) return;
      if (weeklyRoomFilter !== 'ALL' && b.roomId !== weeklyRoomFilter) return;
      if (
        q &&
        !b.judulKegiatan.toLowerCase().includes(q) &&
        !b.penyelenggara.toLowerCase().includes(q) &&
        !b.picNama.toLowerCase().includes(q) &&
        !b.roomName.toLowerCase().includes(q)
      ) {
        return;
      }
      map[b.tanggal].push(b);
    });
    Object.values(map).forEach((arr) =>
      arr.sort((a, b) => a.startMinutes - b.startMinutes)
    );
    return map;
  }, [scheduledBookings, weekDays, weeklyRoomFilter, searchQuery]);

  // Personal / All bookings list
  const myFilteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings
      .filter((b) => {
        if (myBookingsScope === 'mine' || !isRoomAdmin) {
          return b.createdByUid === currentUser.id;
        }
        return true;
      })
      .filter((b) => (myStatusFilter === 'ALL' ? true : b.status === myStatusFilter))
      .filter((b) => {
        if (!q) return true;
        return (
          b.judulKegiatan.toLowerCase().includes(q) ||
          b.penyelenggara.toLowerCase().includes(q) ||
          b.picNama.toLowerCase().includes(q) ||
          b.roomName.toLowerCase().includes(q) ||
          b.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const dCmp = b.tanggal.localeCompare(a.tanggal);
        if (dCmp !== 0) return dCmp;
        return a.startMinutes - b.startMinutes;
      });
  }, [bookings, myBookingsScope, isRoomAdmin, currentUser.id, myStatusFilter, searchQuery]);

  // Live conflict check inside modal
  const modalTimeValidation = useMemo(() => {
    const startMin = parseTimeToMinutes(formJamMulai);
    const endMin = parseTimeToMinutes(formJamSelesai);
    if (startMin < 0 || endMin < 0) {
      return {
        validTime: false,
        reason: 'Format jam tidak valid.',
        conflicts: [] as RoomBooking[],
        suggestion: null as { start: string; end: string } | null,
      };
    }
    if (endMin <= startMin) {
      return {
        validTime: false,
        reason: 'Jam selesai harus lebih akhir dari jam mulai.',
        conflicts: [] as RoomBooking[],
        suggestion: null as { start: string; end: string } | null,
      };
    }
    if (endMin - startMin < 15) {
      return {
        validTime: false,
        reason: 'Durasi peminjaman ruangan minimal 15 menit.',
        conflicts: [] as RoomBooking[],
        suggestion: null as { start: string; end: string } | null,
      };
    }

    const sameRoomDay = scheduledBookings.filter(
      (b) =>
        b.roomId === formRoomId &&
        b.tanggal === formTanggal &&
        b.id !== editingBookingId
    );
    const conflicts = sameRoomDay.filter((b) =>
      hasTimeOverlap(startMin, endMin, b.startMinutes, b.endMinutes)
    );
    const suggestion =
      conflicts.length > 0
        ? findNextAvailableSlot(sameRoomDay, startMin, endMin - startMin)
        : null;

    return {
      validTime: true,
      reason: null,
      conflicts,
      suggestion,
    };
  }, [
    formJamMulai,
    formJamSelesai,
    formRoomId,
    formTanggal,
    editingBookingId,
    scheduledBookings,
  ]);

  const selectedFormRoom = useMemo(
    () => rooms.find((r) => r.id === formRoomId) || activeRooms[0] || null,
    [rooms, activeRooms, formRoomId]
  );

  const selectedBooking = useMemo(
    () => bookings.find((b) => b.id === selectedBookingId) || null,
    [bookings, selectedBookingId]
  );

  const openNewBookingModal = (opts?: {
    roomId?: string;
    tanggal?: string;
    jamMulai?: string;
    jamSelesai?: string;
  }) => {
    const fallbackRoom = activeRooms[0]?.id || rooms[0]?.id || 'ROOM-DIREKSI';
    setEditingBookingId(null);
    setFormRoomId(opts?.roomId || fallbackRoom);
    setFormTanggal(opts?.tanggal || selectedDate || todayIso);
    setFormJamMulai(opts?.jamMulai || '09:00');
    setFormJamSelesai(opts?.jamSelesai || '10:30');
    setFormJudul('');
    setFormPenyelenggara(resolveDefaultOrganizer(currentUser));
    setFormPicNama(currentUser.namaLengkap);
    setFormPeserta(10);
    setFormCatatan('');
    setFormError(null);
    setBookingModalOpen(true);
  };

  const openEditBookingModal = (b: RoomBooking) => {
    setSelectedBookingId(null);
    setShowCancelConfirm(false);
    setEditingBookingId(b.id);
    setFormRoomId(b.roomId);
    setFormTanggal(b.tanggal);
    setFormJamMulai(b.jamMulai);
    setFormJamSelesai(b.jamSelesai);
    setFormJudul(b.judulKegiatan);
    setFormPenyelenggara(b.penyelenggara);
    setFormPicNama(b.picNama);
    setFormPeserta(b.jumlahPeserta);
    setFormCatatan(b.catatan);
    setFormError(null);
    setBookingModalOpen(true);
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const targetRoom = rooms.find((r) => r.id === formRoomId);
    if (!targetRoom) {
      setFormError('Pilih ruangan terlebih dahulu.');
      return;
    }
    if (!targetRoom.active && !editingBookingId) {
      setFormError('Ruangan ini sedang nonaktif. Silakan pilih ruangan aktif lainnya.');
      return;
    }
    if (!modalTimeValidation.validTime) {
      setFormError(modalTimeValidation.reason || 'Periksa kembali jam mulai dan selesai.');
      return;
    }
    if (modalTimeValidation.conflicts.length > 0) {
      setFormError(
        'Jadwal bentrok dengan kegiatan lain di ruangan ini. Silakan pilih jam kosong lain.'
      );
      return;
    }
    if (formJudul.trim().length < 2) {
      setFormError('Judul kegiatan minimal 2 karakter.');
      return;
    }
    if (formPenyelenggara.trim().length < 2) {
      setFormError('Unit/Bidang penyelenggara wajib diisi.');
      return;
    }
    if (formPicNama.trim().length < 2) {
      setFormError('Nama penanggung jawab (PIC) wajib diisi.');
      return;
    }

    setSavingBooking(true);
    try {
      const payload: RoomBookingFormPayload = {
        roomId: targetRoom.id,
        roomName: targetRoom.namaRuangan,
        tanggal: formTanggal,
        jamMulai: formJamMulai,
        jamSelesai: formJamSelesai,
        judulKegiatan: formJudul.trim(),
        penyelenggara: formPenyelenggara.trim(),
        picNama: formPicNama.trim(),
        jumlahPeserta: Math.max(1, Math.min(2000, Number(formPeserta) || 1)),
        catatan: formCatatan.trim(),
      };
      const ok = editingBookingId
        ? await onUpdateBooking(editingBookingId, payload)
        : await onCreateBooking(payload);

      if (ok) {
        setSelectedDate(formTanggal);
        setBookingModalOpen(false);
      }
    } finally {
      setSavingBooking(false);
    }
  };

  const handleConfirmCancelBooking = async () => {
    if (!selectedBooking) return;
    setCancelingNow(true);
    try {
      const ok = await onCancelBooking(
        selectedBooking.id,
        cancelReason.trim() || 'Dibatalkan oleh penyelenggara'
      );
      if (ok) {
        setShowCancelConfirm(false);
        setCancelReason('');
        setSelectedBookingId(null);
      }
    } finally {
      setCancelingNow(false);
    }
  };

  // Room Management Handlers (Admin / Sekretaris)
  const openCreateRoomForm = () => {
    setEditingRoomId(null);
    setRoomNameInput('');
    setRoomLocationInput('');
    setRoomCapacityInput(20);
    setRoomDescInput('');
    setRoomColorInput(ROOM_ACCENT_PRESETS[rooms.length % ROOM_ACCENT_PRESETS.length].hex);
    setRoomActiveInput(true);
    setRoomSortInput(rooms.length + 1);
    setRoomFormError(null);
    setRoomFormOpen(true);
  };

  const openEditRoomForm = (room: MeetingRoom) => {
    setEditingRoomId(room.id);
    setRoomNameInput(room.namaRuangan);
    setRoomLocationInput(room.lokasi);
    setRoomCapacityInput(room.kapasitas);
    setRoomDescInput(room.deskripsi);
    setRoomColorInput(room.colorAccent);
    setRoomActiveInput(room.active);
    setRoomSortInput(room.sortOrder);
    setRoomFormError(null);
    setRoomFormOpen(true);
  };

  const handleRoomFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoomFormError(null);
    if (roomNameInput.trim().length < 2) {
      setRoomFormError('Nama ruangan minimal 2 karakter.');
      return;
    }
    const cleanCap = Math.max(1, Math.min(2000, Number(roomCapacityInput) || 1));
    const roomId =
      editingRoomId ||
      `ROOM-${roomNameInput
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .slice(0, 18)}-${Math.floor(100 + Math.random() * 900)}`;

    setSavingRoom(true);
    try {
      const ok = await onSaveRoom(
        {
          id: roomId,
          namaRuangan: roomNameInput.trim(),
          lokasi: roomLocationInput.trim(),
          kapasitas: cleanCap,
          deskripsi: roomDescInput.trim(),
          colorAccent: roomColorInput,
          active: roomActiveInput,
          sortOrder: Math.max(0, Math.min(1000, Number(roomSortInput) || 1)),
        },
        !editingRoomId
      );
      if (ok) {
        setRoomFormOpen(false);
      }
    } finally {
      setSavingRoom(false);
    }
  };

  const weeklyFlatBookings = useMemo(
    () => weekDays.flatMap((iso) => weeklyBookingsByDate[iso] || []),
    [weekDays, weeklyBookingsByDate]
  );

  const activeExportCount =
    activeTab === 'harian'
      ? dailyBookings.length
      : activeTab === 'mingguan'
      ? weeklyFlatBookings.length
      : activeTab === 'saya'
      ? myFilteredBookings.length
      : rooms.length;

  const handleExportCurrentTabExcel = () => {
    if (activeTab === 'kelola_ruangan') {
      const count = exportMeetingRoomsToExcel(rooms);
      onExportSuccess?.(
        `Daftar Master Ruangan (${count} ruangan) berhasil diunduh ke Excel (.xlsx).`
      );
      return;
    }
    if (activeTab === 'harian') {
      const count = exportRoomBookingsToExcel(dailyBookings, `Harian_${selectedDate}`);
      onExportSuccess?.(
        `Jadwal Ruangan Harian ${selectedDate} (${count} agenda) berhasil diunduh ke Excel (.xlsx).`
      );
      return;
    }
    if (activeTab === 'mingguan') {
      const count = exportRoomBookingsToExcel(
        weeklyFlatBookings,
        `Mingguan_${weekDays[0] || selectedDate}`
      );
      onExportSuccess?.(
        `Jadwal Ruangan Mingguan (${count} agenda) berhasil diunduh ke Excel (.xlsx).`
      );
      return;
    }
    const scopeLabel =
      myBookingsScope === 'mine' || !isRoomAdmin ? 'Booking_Saya' : 'Semua_Booking';
    const count = exportRoomBookingsToExcel(myFilteredBookings, scopeLabel);
    onExportSuccess?.(
      `Rekap Booking Ruangan (${count} baris) berhasil diunduh ke Excel (.xlsx).`
    );
  };

  const isViewingToday = selectedDate === todayIso;
  const nowLinePct =
    nowMinutes >= TIMELINE_START_MIN && nowMinutes <= TIMELINE_END_HOUR * 60
      ? ((nowMinutes - TIMELINE_START_MIN) / TIMELINE_TOTAL_MIN) * 100
      : null;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div
        className={`bg-white border border-[#DDE6E4] rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          qrPosterModalOpen ? 'no-print' : ''
        }`}
      >
        <div className="min-w-0">
          <h1 className="font-display text-lg font-bold text-[#1E2F2D] tracking-tight">
            Booking Ruangan RSUD
          </h1>
          <p className="text-xs text-[#516663] mt-0.5">
            Penjadwalan otomatis anti-bentrok untuk Ruang Rapat Direksi, Ruang Aula, Ruang Rapat Komite, dan ruangan rapat lainnya.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={activeExportCount === 0}
            onClick={handleExportCurrentTabExcel}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
            <span>
              Unduh Excel (
              <span className="font-mono tabular-nums">{activeExportCount}</span>)
            </span>
          </button>

          <button
            type="button"
            onClick={() => setQrPosterModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#3D5552] bg-white hover:border-[#CA9A24] border border-[#D5E1DF] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <QrCode className="w-4 h-4 text-[#CA9A24]" />
            <span>Poster QR Booking</span>
          </button>

          <button
            type="button"
            onClick={onOpenTvMonitor}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Monitor className="w-4 h-4 text-[#CA9A24]" />
            <span>Mode Monitor TV</span>
          </button>

          <button
            type="button"
            onClick={() => openNewBookingModal()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 text-[#F4C74E]" />
            <span>Booking Ruangan</span>
          </button>
        </div>
      </div>

      {/* Live Operational Status Strip (3 Metrics, Single Elevation, Tabular Numerals) */}
      <div
        className={`grid grid-cols-1 md:grid-cols-3 gap-4 ${
          qrPosterModalOpen ? 'no-print' : ''
        }`}
      >
        <div className="bg-white border border-[#DDE6E4] rounded-2xl p-4">
          <div className="text-xs font-medium text-[#516663]">Ruangan Tersedia Saat Ini</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-display font-mono tabular-nums text-2xl font-bold text-[#16A34A]">
              {todayMetrics.availableNowCount}
            </span>
            <span className="text-xs text-[#7B8E8B] font-mono tabular-nums">
              / {activeRooms.length} ruangan aktif
            </span>
          </div>
          <div className="mt-1 text-xs text-[#516663] truncate">
            {todayMetrics.availableRoomNames.length > 0
              ? todayMetrics.availableRoomNames.join(' · ')
              : 'Seluruh ruangan sedang terpakai'}
          </div>
        </div>

        <div className="bg-white border border-[#DDE6E4] rounded-2xl p-4">
          <div className="text-xs font-medium text-[#516663]">Sedang Digunakan Sekarang</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-display font-mono tabular-nums text-2xl font-bold text-[#1E2F2D]">
              {todayMetrics.occupiedNowCount}
            </span>
            <span className="text-xs text-[#7B8E8B]">kegiatan berlangsung</span>
          </div>
          <div className="mt-1 text-xs text-[#516663] truncate">
            {todayMetrics.liveNowBookings.length > 0
              ? `${todayMetrics.liveNowBookings[0].roomName} · ${todayMetrics.liveNowBookings[0].judulKegiatan}`
              : 'Tidak ada rapat yang sedang berlangsung'}
          </div>
        </div>

        <div className="bg-white border border-[#DDE6E4] rounded-2xl p-4">
          <div className="text-xs font-medium text-[#516663]">Agenda Terjadwal Hari Ini</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-display font-mono tabular-nums text-2xl font-bold text-[#3D5552]">
              {todayMetrics.totalToday}
            </span>
            <span className="text-xs text-[#7B8E8B]">
              sesi · {scheduledBookings.length} total aktif
            </span>
          </div>
          <div className="mt-1 text-xs text-[#516663] truncate">
            {formatReadableDate(todayIso)}
          </div>
        </div>
      </div>

      {/* Main Workspace Surface */}
      <div
        className={`bg-white border border-[#DDE6E4] rounded-2xl overflow-hidden ${
          qrPosterModalOpen ? 'no-print' : ''
        }`}
      >
        {/* Sub-Tabs & Search Bar */}
        <div className="px-5 py-4 border-b border-[#E5ECEB] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#F2F6F5] rounded-xl overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('harian')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'harian'
                  ? 'bg-white text-[#1E2F2D] shadow-xs'
                  : 'text-[#516663] hover:text-[#1E2F2D]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-[#CA9A24]" />
              <span>Timeline Harian</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('mingguan')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'mingguan'
                  ? 'bg-white text-[#1E2F2D] shadow-xs'
                  : 'text-[#516663] hover:text-[#1E2F2D]'
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5 text-[#CA9A24]" />
              <span>Kalender Mingguan</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('saya')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'saya'
                  ? 'bg-white text-[#1E2F2D] shadow-xs'
                  : 'text-[#516663] hover:text-[#1E2F2D]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 text-[#CA9A24]" />
              <span>{isRoomAdmin ? 'Daftar Booking' : 'Booking Saya'}</span>
            </button>

            {isRoomAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('kelola_ruangan')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'kelola_ruangan'
                    ? 'bg-white text-[#1E2F2D] shadow-xs'
                    : 'text-[#516663] hover:text-[#1E2F2D]'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5 text-[#CA9A24]" />
                <span>Kelola Ruangan ({rooms.length})</span>
              </button>
            )}
          </div>

          {activeTab !== 'kelola_ruangan' && (
            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-[#7B8E8B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari agenda, unit, PIC, ruangan..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] placeholder:text-[#8FA39F] focus:outline-none focus:border-[#3D5552]"
              />
            </div>
          )}
        </div>

        {/* ================================================================
            TAB 1: TIMELINE HARIAN (07:00 - 21:00)
           ================================================================ */}
        {activeTab === 'harian' && (
          <div className="p-5 space-y-5">
            {/* Date Control Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDate(addDaysIso(selectedDate, -1))}
                  aria-label="Hari sebelumnya"
                  className="p-2 rounded-xl border border-[#DCE6E4] bg-white hover:bg-[#F4F7F6] text-[#3D5552] transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayIso)}
                  className="px-3 py-2 text-xs font-semibold rounded-xl border border-[#DCE6E4] bg-white hover:bg-[#F4F7F6] text-[#3D5552] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(addDaysIso(selectedDate, 1))}
                  aria-label="Hari berikutnya"
                  className="p-2 rounded-xl border border-[#DCE6E4] bg-white hover:bg-[#F4F7F6] text-[#3D5552] transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
                  className="px-3 py-1.5 text-xs font-mono tabular-nums rounded-xl border border-[#DCE6E4] bg-[#F8FAFA] text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div className="text-xs text-[#516663]">
                <span className="font-semibold text-[#1E2F2D]">
                  {formatReadableDate(selectedDate)}
                </span>{' '}
                ·{' '}
                <span className="font-mono tabular-nums">
                  {dailyBookings.length} jadwal aktif
                </span>{' '}
                · Klik petak jam kosong untuk pesan cepat
              </div>
            </div>

            {/* Horizontal Swimlane Timeline Grid */}
            <div className="border border-[#DDE6E4] rounded-xl overflow-x-auto">
              <div className="min-w-[920px]">
                {/* Hour Ruler Header */}
                <div className="grid grid-cols-[220px_1fr] bg-[#F4F7F6] border-b border-[#DDE6E4]">
                  <div className="px-4 py-3 text-xs font-semibold text-[#3D5552] border-r border-[#DDE6E4]">
                    Ruangan &amp; Kapasitas
                  </div>
                  <div className="grid grid-cols-14">
                    {TIMELINE_HOURS.map((hour) => (
                      <div
                        key={hour}
                        className="py-3 text-center font-mono tabular-nums text-[11px] font-semibold text-[#516663] border-r last:border-r-0 border-[#E5ECEB]"
                      >
                        {String(hour).padStart(2, '0')}:00
                      </div>
                    ))}
                  </div>
                </div>

                {/* Room Swimlanes */}
                {activeRooms.length === 0 ? (
                  <div className="p-10 text-center text-xs text-[#516663]">
                    Belum ada ruangan aktif. Hubungi Admin atau Sekretaris untuk mengaktifkan ruangan.
                  </div>
                ) : (
                  activeRooms.map((room) => {
                    const roomDayBookings = dailyBookings.filter(
                      (b) => b.roomId === room.id
                    );
                    const liveItem = isViewingToday
                      ? roomDayBookings.find(
                          (b) => nowMinutes >= b.startMinutes && nowMinutes < b.endMinutes
                        )
                      : null;

                    return (
                      <div
                        key={room.id}
                        className="grid grid-cols-[220px_1fr] border-b last:border-b-0 border-[#E5ECEB] bg-white"
                      >
                        {/* Left Room Info Column */}
                        <div className="px-4 py-4 border-r border-[#DDE6E4] flex flex-col justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: room.colorAccent }}
                                aria-hidden="true"
                              />
                              <span className="font-display font-bold text-xs text-[#1E2F2D] leading-snug">
                                {room.namaRuangan}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#516663] mt-1">
                              Kapasitas{' '}
                              <span className="font-mono tabular-nums font-semibold text-[#1E2F2D]">
                                {room.kapasitas}
                              </span>{' '}
                              · {room.lokasi || 'Gedung RSUD'}
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px]">
                            <span
                              className={`font-semibold ${
                                liveItem ? 'text-[#DC2626]' : 'text-[#16A34A]'
                              }`}
                            >
                              {isViewingToday
                                ? liveItem
                                  ? 'Sedang Dipakai'
                                  : 'Tersedia Sekarang'
                                : `${roomDayBookings.length} agenda`}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                openNewBookingModal({
                                  roomId: room.id,
                                  tanggal: selectedDate,
                                })
                              }
                              className="text-[#3D5552] hover:text-[#CA9A24] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              + Pesan
                            </button>
                          </div>
                        </div>

                        {/* Right Interactive Time Track */}
                        <div className="relative min-h-[96px]">
                          {/* Background Clickable Hour Cells */}
                          <div className="grid grid-cols-14 h-full min-h-[96px]">
                            {TIMELINE_HOURS.map((hour) => {
                              const startStr = `${String(hour).padStart(2, '0')}:00`;
                              const endStr = `${String(Math.min(21, hour + 1)).padStart(2, '0')}:00`;
                              return (
                                <button
                                  key={hour}
                                  type="button"
                                  title={`Pesan ${room.namaRuangan} pukul ${startStr} – ${endStr}`}
                                  onClick={() =>
                                    openNewBookingModal({
                                      roomId: room.id,
                                      tanggal: selectedDate,
                                      jamMulai: startStr,
                                      jamSelesai: endStr,
                                    })
                                  }
                                  className="h-full border-r last:border-r-0 border-[#EEF3F2] hover:bg-[#F4F8F7] transition-colors cursor-pointer"
                                />
                              );
                            })}
                          </div>

                          {/* Current Time Indicator Line */}
                          {isViewingToday && nowLinePct !== null && (
                            <div
                              aria-hidden="true"
                              className="absolute top-0 bottom-0 w-[2px] bg-[#DC2626] z-20 pointer-events-none"
                              style={{ left: `${nowLinePct}%` }}
                            />
                          )}

                          {/* Scheduled Booking Blocks */}
                          {roomDayBookings.map((b) => {
                            const clampedStart = Math.max(TIMELINE_START_MIN, b.startMinutes);
                            const clampedEnd = Math.min(
                              TIMELINE_END_HOUR * 60,
                              Math.max(clampedStart + 20, b.endMinutes)
                            );
                            const leftPct =
                              ((clampedStart - TIMELINE_START_MIN) / TIMELINE_TOTAL_MIN) * 100;
                            const widthPct = Math.max(
                              3.5,
                              ((clampedEnd - clampedStart) / TIMELINE_TOTAL_MIN) * 100
                            );
                            const isMine = b.createdByUid === currentUser.id;

                            return (
                              <button
                                key={b.id}
                                type="button"
                                onClick={() => {
                                  setSelectedBookingId(b.id);
                                  setShowCancelConfirm(false);
                                  setCancelReason('');
                                  setConfirmPermanentDeleteId(null);
                                }}
                                style={{
                                  left: `${leftPct}%`,
                                  width: `${widthPct}%`,
                                  backgroundColor: room.colorAccent,
                                }}
                                className="absolute top-2 bottom-2 z-10 rounded-xl px-2.5 py-2 text-left text-white shadow-xs hover:brightness-110 transition-all cursor-pointer overflow-hidden flex flex-col justify-between"
                              >
                                <div className="min-w-0">
                                  <div className="font-mono tabular-nums text-[10px] font-semibold opacity-90 truncate">
                                    {b.jamMulai}–{b.jamSelesai}
                                    {isMine ? ' · Saya' : ''}
                                  </div>
                                  <div className="font-display font-bold text-xs leading-tight truncate mt-0.5">
                                    {b.judulKegiatan}
                                  </div>
                                </div>
                                <div className="text-[10px] opacity-90 truncate">
                                  {b.penyelenggara}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Clean Daily List Below Timeline for Fast Scanning */}
            <div className="pt-1">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-sm font-bold text-[#1E2F2D]">
                  Rincian Agenda {formatReadableDate(selectedDate)}
                </h2>
                <span className="font-mono tabular-nums text-xs text-[#516663]">
                  {dailyBookings.length} jadwal
                </span>
              </div>

              {dailyBookings.length === 0 ? (
                <div className="border border-dashed border-[#CBD8D5] rounded-xl py-8 px-4 text-center">
                  <div className="text-sm font-semibold text-[#1E2F2D]">
                    Belum ada jadwal ruangan pada tanggal ini
                  </div>
                  <p className="text-xs text-[#516663] mt-1">
                    Seluruh ruangan tersedia. Klik tombol di bawah atau klik langsung petak jam di timeline untuk membuat booking.
                  </p>
                  <button
                    type="button"
                    onClick={() => openNewBookingModal({ tanggal: selectedDate })}
                    className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>Buat Booking Pertama</span>
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#E9F0EE] border border-[#DDE6E4] rounded-xl overflow-hidden">
                  {dailyBookings.map((b) => {
                    const room = rooms.find((r) => r.id === b.roomId);
                    const isLive =
                      isViewingToday &&
                      nowMinutes >= b.startMinutes &&
                      nowMinutes < b.endMinutes;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setSelectedBookingId(b.id);
                          setShowCancelConfirm(false);
                          setCancelReason('');
                          setConfirmPermanentDeleteId(null);
                        }}
                        className="w-full px-4 py-3 bg-white hover:bg-[#F7FAF9] transition-colors text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="font-mono tabular-nums text-xs font-bold text-[#3D5552] w-28 shrink-0 pt-0.5">
                            {b.jamMulai} – {b.jamSelesai}
                            <div className="text-[11px] font-normal text-[#7B8E8B]">
                              {formatDuration(b.startMinutes, b.endMinutes)}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="font-display font-bold text-sm text-[#1E2F2D] truncate">
                              {b.judulKegiatan}
                            </div>
                            <div className="text-xs text-[#516663] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                              <span
                                className="font-semibold"
                                style={{ color: room?.colorAccent || '#3D5552' }}
                              >
                                {b.roomName}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{b.penyelenggara}</span>
                              <span aria-hidden="true">·</span>
                              <span>PIC {b.picNama}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {b.jumlahPeserta} peserta
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-xs font-semibold shrink-0">
                          {isLive ? (
                            <span className="text-[#DC2626]">Sedang Berlangsung</span>
                          ) : (
                            <span className="text-[#16A34A]">Terjadwal</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================
            TAB 2: KALENDER MINGGUAN (7 HARI)
           ================================================================ */}
        {activeTab === 'mingguan' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWeekAnchorDate(addDaysIso(weekAnchorDate, -7))}
                  aria-label="Minggu sebelumnya"
                  className="p-2 rounded-xl border border-[#DCE6E4] bg-white hover:bg-[#F4F7F6] text-[#3D5552] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setWeekAnchorDate(getMondayOfWeek(todayIso))}
                  className="px-3 py-2 text-xs font-semibold rounded-xl border border-[#DCE6E4] bg-white hover:bg-[#F4F7F6] text-[#3D5552] cursor-pointer whitespace-nowrap"
                >
                  Minggu Ini
                </button>
                <button
                  type="button"
                  onClick={() => setWeekAnchorDate(addDaysIso(weekAnchorDate, 7))}
                  aria-label="Minggu berikutnya"
                  className="p-2 rounded-xl border border-[#DCE6E4] bg-white hover:bg-[#F4F7F6] text-[#3D5552] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="text-xs font-semibold text-[#1E2F2D] ml-1">
                  {formatShortDate(weekDays[0])} – {formatShortDate(weekDays[6])}{' '}
                  {parseIsoDateLocal(weekDays[6]).getFullYear()}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="weekly-room-filter"
                  className="text-xs text-[#516663] whitespace-nowrap"
                >
                  Filter Ruangan:
                </label>
                <select
                  id="weekly-room-filter"
                  value={weeklyRoomFilter}
                  onChange={(e) => setWeeklyRoomFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-medium bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                >
                  <option value="ALL">Semua Ruangan Aktif</option>
                  {activeRooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.namaRuangan}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
              {weekDays.map((iso) => {
                const d = parseIsoDateLocal(iso);
                const isToday = iso === todayIso;
                const items = weeklyBookingsByDate[iso] || [];

                return (
                  <div
                    key={iso}
                    className={`rounded-xl border flex flex-col min-h-[260px] ${
                      isToday
                        ? 'border-[#3D5552] bg-[#F7FAF9]'
                        : 'border-[#DDE6E4] bg-white'
                    }`}
                  >
                    <div className="px-3 py-2.5 border-b border-[#E5ECEB] flex items-center justify-between">
                      <div>
                        <div className="text-[11px] font-semibold text-[#516663]">
                          {HARI_SINGKAT[d.getDay()]}
                        </div>
                        <div
                          className={`font-display font-mono tabular-nums text-sm font-bold ${
                            isToday ? 'text-[#3D5552]' : 'text-[#1E2F2D]'
                          }`}
                        >
                          {formatShortDate(iso)}
                        </div>
                      </div>
                      <button
                        type="button"
                        title={`Booking pada ${formatReadableDate(iso)}`}
                        onClick={() =>
                          openNewBookingModal({
                            tanggal: iso,
                            roomId:
                              weeklyRoomFilter !== 'ALL' ? weeklyRoomFilter : undefined,
                          })
                        }
                        className="p-1.5 rounded-lg text-[#3D5552] hover:bg-[#E7EFED] transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="p-2 space-y-2 flex-1">
                      {items.length === 0 ? (
                        <div className="py-8 text-center text-[11px] text-[#8FA39F]">
                          Kosong
                        </div>
                      ) : (
                        items.map((b) => {
                          const room = rooms.find((r) => r.id === b.roomId);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                setSelectedBookingId(b.id);
                                setShowCancelConfirm(false);
                                setCancelReason('');
                                setConfirmPermanentDeleteId(null);
                              }}
                              className="w-full text-left p-2.5 rounded-lg border border-[#E1EAE8] bg-white hover:border-[#3D5552] transition-colors cursor-pointer space-y-1"
                            >
                              <div className="flex items-center justify-between gap-1 text-[10px]">
                                <span className="font-mono tabular-nums font-bold text-[#1E2F2D]">
                                  {b.jamMulai}–{b.jamSelesai}
                                </span>
                                <span
                                  className="w-2 h-2 rounded-xs shrink-0"
                                  style={{
                                    backgroundColor: room?.colorAccent || '#3D5552',
                                  }}
                                />
                              </div>
                              <div className="font-semibold text-xs text-[#1E2F2D] line-clamp-2 leading-snug">
                                {b.judulKegiatan}
                              </div>
                              <div className="text-[10px] text-[#516663] truncate">
                                {b.roomName}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================================================================
            TAB 3: BOOKING SAYA / SEMUA BOOKING RSUD
           ================================================================ */}
        {activeTab === 'saya' && (
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                {isRoomAdmin && (
                  <div className="flex items-center gap-1 p-1 bg-[#F2F6F5] rounded-xl">
                    <button
                      type="button"
                      onClick={() => setMyBookingsScope('mine')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                        myBookingsScope === 'mine'
                          ? 'bg-white text-[#1E2F2D] shadow-xs'
                          : 'text-[#516663]'
                      }`}
                    >
                      Booking Saya
                    </button>
                    <button
                      type="button"
                      onClick={() => setMyBookingsScope('all')}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                        myBookingsScope === 'all'
                          ? 'bg-white text-[#1E2F2D] shadow-xs'
                          : 'text-[#516663]'
                      }`}
                    >
                      Semua Booking RSUD ({bookings.length})
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1 p-1 bg-[#F2F6F5] rounded-xl">
                  {(['ALL', 'TERJADWAL', 'DIBATALKAN'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setMyStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap ${
                        myStatusFilter === st
                          ? 'bg-white text-[#1E2F2D] shadow-xs'
                          : 'text-[#516663]'
                      }`}
                    >
                      {st === 'ALL'
                        ? 'Semua Status'
                        : st === 'TERJADWAL'
                        ? 'Terjadwal'
                        : 'Dibatalkan'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-xs text-[#516663] font-mono tabular-nums">
                Menampilkan {myFilteredBookings.length} booking
              </div>
            </div>

            {myFilteredBookings.length === 0 ? (
              <div className="border border-dashed border-[#CBD8D5] rounded-xl py-10 px-4 text-center">
                <div className="text-sm font-semibold text-[#1E2F2D]">
                  Belum ada riwayat pemesanan pada filter ini
                </div>
                <p className="text-xs text-[#516663] mt-1">
                  Anda dapat membuat jadwal baru kapan saja — langsung disetujui otomatis jika jam kosong.
                </p>
                <button
                  type="button"
                  onClick={() => openNewBookingModal()}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Booking Ruangan Sekarang</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto border border-[#DDE6E4] rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[#F4F7F6] border-b border-[#DDE6E4] text-[11px] font-semibold text-[#516663]">
                      <th className="py-3 px-4">Tanggal &amp; Jam</th>
                      <th className="py-3 px-4">Ruangan</th>
                      <th className="py-3 px-4">Kegiatan &amp; Penyelenggara</th>
                      <th className="py-3 px-4">Peserta</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF3F2] text-xs">
                    {myFilteredBookings.map((b) => {
                      const canEditThis =
                        b.status === 'TERJADWAL' &&
                        (b.createdByUid === currentUser.id || isRoomAdmin);
                      return (
                        <tr key={b.id} className="hover:bg-[#F9FBFA]">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-semibold text-[#1E2F2D]">
                              {formatShortDate(b.tanggal)}{' '}
                              {parseIsoDateLocal(b.tanggal).getFullYear()}
                            </div>
                            <div className="font-mono tabular-nums text-[11px] text-[#516663]">
                              {b.jamMulai} – {b.jamSelesai}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-semibold text-[#3D5552] whitespace-nowrap">
                            {b.roomName}
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            <div className="font-semibold text-[#1E2F2D] truncate">
                              {b.judulKegiatan}
                            </div>
                            <div className="text-[11px] text-[#516663] truncate">
                              {b.penyelenggara} · PIC {b.picNama}
                            </div>
                            {b.status === 'DIBATALKAN' && b.alasanBatal && (
                              <div className="text-[11px] text-[#DC2626] mt-0.5 truncate">
                                Alasan: {b.alasanBatal}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[#1E2F2D] whitespace-nowrap">
                            {b.jumlahPeserta} org
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {b.status === 'TERJADWAL' ? (
                              <span className="font-semibold text-[#16A34A]">
                                Terjadwal
                              </span>
                            ) : (
                              <span className="font-semibold text-[#DC2626]">
                                Dibatalkan
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBookingId(b.id);
                                setShowCancelConfirm(false);
                                setCancelReason('');
                                setConfirmPermanentDeleteId(null);
                              }}
                              className="text-xs font-semibold text-[#3D5552] hover:text-[#CA9A24] cursor-pointer"
                            >
                              Detail
                            </button>
                            {canEditThis && (
                              <button
                                type="button"
                                onClick={() => openEditBookingModal(b)}
                                className="text-xs font-semibold text-[#516663] hover:text-[#1E2F2D] cursor-pointer"
                              >
                                Ubah
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ================================================================
            TAB 4: KELOLA MASTER RUANGAN (SUPER ADMIN & SEKRETARIS)
           ================================================================ */}
        {activeTab === 'kelola_ruangan' && isRoomAdmin && (
          <div className="p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-[#1E2F2D]">
                  Daftar Master Ruangan Rapat RSUD
                </h2>
                <p className="text-xs text-[#516663] mt-0.5">
                  Tambah ruangan baru, perbarui kapasitas dan lokasi, atau nonaktifkan sementara ruangan yang sedang direnovasi.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {roomsNeedSeed && (
                  <button
                    type="button"
                    disabled={seedingRooms}
                    onClick={async () => {
                      setSeedingRooms(true);
                      try {
                        await onSeedDefaultRooms();
                      } finally {
                        setSeedingRooms(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-[#FBF5E6] hover:bg-[#F5E8C7] border border-[#CA9A24]/40 rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    <span>
                      {seedingRooms
                        ? 'Menyimpan...'
                        : 'Simpan 3 Ruangan Awal ke Firestore'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={openCreateRoomForm}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Tambah Ruangan</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {rooms.map((room) => {
                const upcomingCount = scheduledBookings.filter(
                  (b) => b.roomId === room.id && b.tanggal >= todayIso
                ).length;

                return (
                  <div
                    key={room.id}
                    className={`rounded-xl border p-4 flex flex-col justify-between gap-4 ${
                      room.active
                        ? 'border-[#DDE6E4] bg-white'
                        : 'border-[#E5ECEB] bg-[#F8FAFA] opacity-75'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3 h-3 rounded-sm shrink-0"
                            style={{ backgroundColor: room.colorAccent }}
                          />
                          <h3 className="font-display font-bold text-sm text-[#1E2F2D] truncate">
                            {room.namaRuangan}
                          </h3>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            room.active ? 'text-[#16A34A]' : 'text-[#7B8E8B]'
                          }`}
                        >
                          {room.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>

                      <div className="mt-2 space-y-1 text-xs text-[#516663]">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#7B8E8B] shrink-0" />
                          <span className="truncate">
                            {room.lokasi || 'Lokasi belum diatur'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-[#7B8E8B] shrink-0" />
                          <span className="font-mono tabular-nums">
                            Kapasitas {room.kapasitas} orang · {upcomingCount} jadwal mendatang
                          </span>
                        </div>
                      </div>

                      {room.deskripsi && (
                        <p className="mt-2.5 text-xs text-[#516663] leading-relaxed">
                          {room.deskripsi}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#EEF3F2] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditRoomForm(room)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#3D5552] hover:bg-[#F2F6F5] rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onSaveRoom({ ...room, active: !room.active }, false)
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold text-[#516663] hover:text-[#1E2F2D] hover:bg-[#F2F6F5] rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          {room.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      </div>

                      {confirmDeleteRoomId === room.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteRoom(room.id);
                              setConfirmDeleteRoomId(null);
                            }}
                            className="px-2 py-1 text-[11px] font-semibold text-white bg-[#DC2626] rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            Ya, Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRoomId(null)}
                            className="px-2 py-1 text-[11px] font-semibold text-[#516663] cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          title="Hapus ruangan"
                          onClick={() => setConfirmDeleteRoomId(room.id)}
                          className="p-1.5 text-[#8FA39F] hover:text-[#DC2626] rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* ====================================================================
          MODAL 1: CREATE / EDIT BOOKING WITH LIVE CONFLICT DETECTOR
         ==================================================================== */}
      {bookingModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white border border-[#DDE6E4] rounded-2xl w-full max-w-xl shadow-xl overflow-hidden my-auto">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold">
                  {editingBookingId ? 'Ubah Jadwal Booking Ruangan' : 'Booking Ruangan Baru'}
                </h2>
                <p className="text-xs text-[#DCE7E6] mt-0.5">
                  Persetujuan otomatis langsung terjadwal selama slot jam tidak bentrok.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookingModalOpen(false)}
                aria-label="Tutup modal"
                className="p-1.5 rounded-lg text-[#DCE7E6] hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBookingSubmit} className="p-6 space-y-4">
              {/* Room & Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Pilih Ruangan *
                  </label>
                  <select
                    value={formRoomId}
                    onChange={(e) => setFormRoomId(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  >
                    {rooms
                      .filter((r) => r.active || r.id === formRoomId)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.namaRuangan} (Kap. {r.kapasitas})
                          {!r.active ? ' [Nonaktif]' : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Tanggal Penggunaan *
                  </label>
                  <input
                    type="date"
                    value={formTanggal}
                    onChange={(e) => setFormTanggal(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>

              {/* Start & End Time */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Jam Mulai *
                  </label>
                  <input
                    type="time"
                    value={formJamMulai}
                    onChange={(e) => setFormJamMulai(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Jam Selesai *
                  </label>
                  <input
                    type="time"
                    value={formJamSelesai}
                    onChange={(e) => setFormJamSelesai(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>

              {/* Real-Time Anti-Conflict Status Panel */}
              {!modalTimeValidation.validTime ? (
                <div className="rounded-xl border border-[#F59E0B]/50 bg-[#FEF9EC] px-4 py-3 flex items-start gap-2.5 text-xs text-[#92400E]">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>{modalTimeValidation.reason}</span>
                </div>
              ) : modalTimeValidation.conflicts.length > 0 ? (
                <div className="rounded-xl border border-[#DC2626]/40 bg-[#FEF2F2] p-4 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs font-bold text-[#B91C1C]">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Bentrok Jadwal ({modalTimeValidation.conflicts.length} agenda bertabrakan)
                    </span>
                  </div>
                  <div className="space-y-1.5 pl-6">
                    {modalTimeValidation.conflicts.map((c) => (
                      <div key={c.id} className="text-xs text-[#7F1D1D]">
                        <span className="font-mono tabular-nums font-bold">
                          {c.jamMulai}–{c.jamSelesai}
                        </span>{' '}
                        · <span className="font-semibold">{c.judulKegiatan}</span> ({c.penyelenggara})
                      </div>
                    ))}
                  </div>
                  {modalTimeValidation.suggestion && (
                    <div className="pl-6 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (!modalTimeValidation.suggestion) return;
                          setFormJamMulai(modalTimeValidation.suggestion.start);
                          setFormJamSelesai(modalTimeValidation.suggestion.end);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Clock className="w-3.5 h-3.5 text-[#F4C74E]" />
                        <span>
                          Gunakan Slot Kosong Berikutnya ({modalTimeValidation.suggestion.start} –{' '}
                          {modalTimeValidation.suggestion.end})
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-[#16A34A]/35 bg-[#F0FDF4] px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#166534]">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
                    <span>Slot Tersedia — Langsung Terjadwal Otomatis</span>
                  </div>
                  <span className="font-mono tabular-nums text-[11px]">
                    {formatDuration(
                      parseTimeToMinutes(formJamMulai),
                      parseTimeToMinutes(formJamSelesai)
                    )}
                  </span>
                </div>
              )}

              {/* Title */}
              <div>
                <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                  Judul Kegiatan / Agenda Rapat *
                </label>
                <input
                  type="text"
                  value={formJudul}
                  onChange={(e) => setFormJudul(e.target.value)}
                  maxLength={200}
                  required
                  placeholder="Contoh: Rapat Koordinasi Evaluasi Mutu Pelayanan Triwulan IV"
                  className="w-full px-3.5 py-2 text-xs bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] placeholder:text-[#8FA39F] focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              {/* Organizer & PIC */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Unit / Bidang Penyelenggara *
                  </label>
                  <input
                    type="text"
                    list="rsud-organizer-list"
                    value={formPenyelenggara}
                    onChange={(e) => setFormPenyelenggara(e.target.value)}
                    maxLength={160}
                    required
                    placeholder="Contoh: Bidang Pelayanan Kesehatan"
                    className="w-full px-3.5 py-2 text-xs bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                  <datalist id="rsud-organizer-list">
                    {organizerSuggestions.map((item) => (
                      <option key={item} value={item} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Penanggung Jawab (PIC) *
                  </label>
                  <input
                    type="text"
                    value={formPicNama}
                    onChange={(e) => setFormPicNama(e.target.value)}
                    maxLength={120}
                    required
                    placeholder="Nama PIC rapat"
                    className="w-full px-3.5 py-2 text-xs bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>

              {/* Participants & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Estimasi Peserta *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={formPeserta}
                    onChange={(e) => setFormPeserta(Number(e.target.value))}
                    required
                    className="w-full px-3.5 py-2 text-xs font-mono tabular-nums bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                    Catatan Tambahan (Opsional)
                  </label>
                  <input
                    type="text"
                    value={formCatatan}
                    onChange={(e) => setFormCatatan(e.target.value)}
                    maxLength={1000}
                    placeholder="Contoh: Persiapan LCD & meja U-shape 15 menit sebelumnya"
                    className="w-full px-3.5 py-2 text-xs bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] placeholder:text-[#8FA39F] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>

              {/* Capacity Advisory Warning */}
              {selectedFormRoom && formPeserta > selectedFormRoom.kapasitas && (
                <div className="rounded-xl border border-[#D97706]/40 bg-[#FEF9EC] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[#92400E]">
                  <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                  <span>
                    Estimasi{' '}
                    <span className="font-mono tabular-nums font-bold">{formPeserta}</span>{' '}
                    peserta melebihi kapasitas {selectedFormRoom.namaRuangan} (
                    <span className="font-mono tabular-nums font-bold">
                      {selectedFormRoom.kapasitas}
                    </span>{' '}
                    orang). Pertimbangkan ruangan berkapasitas lebih besar seperti Ruang Aula.
                  </span>
                </div>
              )}

              {formError && (
                <div className="rounded-xl border border-[#DC2626]/40 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
                  {formError}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-[#EEF3F2]">
                <button
                  type="button"
                  onClick={() => setBookingModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-[#516663] hover:text-[#1E2F2D] bg-[#F4F7F6] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    savingBooking ||
                    !modalTimeValidation.validTime ||
                    modalTimeValidation.conflicts.length > 0
                  }
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-50 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  {savingBooking
                    ? 'Menyimpan...'
                    : editingBookingId
                    ? 'Simpan Perubahan Jadwal'
                    : 'Konfirmasi & Jadwalkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 2: BOOKING DETAIL & CANCELLATION
         ==================================================================== */}
      {selectedBooking && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white border border-[#DDE6E4] rounded-2xl w-full max-w-lg shadow-xl overflow-hidden my-auto">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-mono tabular-nums text-[11px] text-[#F4C74E]">
                  {selectedBooking.id} ·{' '}
                  {selectedBooking.status === 'TERJADWAL' ? 'TERJADWAL' : 'DIBATALKAN'}
                </div>
                <h2 className="font-display text-base font-bold truncate mt-0.5">
                  {selectedBooking.judulKegiatan}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBookingId(null)}
                aria-label="Tutup detail"
                className="p-1.5 rounded-lg text-[#DCE7E6] hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-[#7B8E8B]">Ruangan</div>
                  <div className="font-semibold text-[#1E2F2D] mt-0.5">
                    {selectedBooking.roomName}
                  </div>
                </div>
                <div>
                  <div className="text-[#7B8E8B]">Tanggal</div>
                  <div className="font-semibold text-[#1E2F2D] mt-0.5">
                    {formatReadableDate(selectedBooking.tanggal)}
                  </div>
                </div>
                <div>
                  <div className="text-[#7B8E8B]">Waktu Penggunaan</div>
                  <div className="font-mono tabular-nums font-bold text-[#3D5552] mt-0.5">
                    {selectedBooking.jamMulai} – {selectedBooking.jamSelesai} (
                    {formatDuration(
                      selectedBooking.startMinutes,
                      selectedBooking.endMinutes
                    )}
                    )
                  </div>
                </div>
                <div>
                  <div className="text-[#7B8E8B]">Estimasi Peserta</div>
                  <div className="font-mono tabular-nums font-semibold text-[#1E2F2D] mt-0.5">
                    {selectedBooking.jumlahPeserta} orang
                  </div>
                </div>
                <div>
                  <div className="text-[#7B8E8B]">Penyelenggara</div>
                  <div className="font-semibold text-[#1E2F2D] mt-0.5">
                    {selectedBooking.penyelenggara}
                  </div>
                </div>
                <div>
                  <div className="text-[#7B8E8B]">Penanggung Jawab (PIC)</div>
                  <div className="font-semibold text-[#1E2F2D] mt-0.5">
                    {selectedBooking.picNama}
                  </div>
                </div>
              </div>

              {selectedBooking.catatan && (
                <div className="pt-3 border-t border-[#EEF3F2]">
                  <div className="text-[#7B8E8B]">Catatan</div>
                  <div className="text-[#1E2F2D] mt-1 leading-relaxed">
                    {selectedBooking.catatan}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-[#EEF3F2] text-[11px] text-[#7B8E8B]">
                Dipesan oleh <span className="font-semibold text-[#516663]">{selectedBooking.createdByName}</span>
                {selectedBooking.createdAtLabel ? ` pada ${selectedBooking.createdAtLabel}` : ''}
              </div>

              {selectedBooking.status === 'DIBATALKAN' && (
                <div className="rounded-xl border border-[#DC2626]/35 bg-[#FEF2F2] px-4 py-3 text-[#991B1B]">
                  <div className="font-bold">Jadwal Ini Telah Dibatalkan</div>
                  {selectedBooking.alasanBatal && (
                    <div className="mt-0.5">Alasan: {selectedBooking.alasanBatal}</div>
                  )}
                </div>
              )}

              {/* Inline Cancellation Confirmation */}
              {showCancelConfirm && (
                <div className="rounded-xl border border-[#DC2626]/35 bg-[#FEF2F2] p-4 space-y-3">
                  <div className="font-bold text-[#991B1B]">
                    Konfirmasi Pembatalan Jadwal
                  </div>
                  <input
                    type="text"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    maxLength={400}
                    placeholder="Alasan pembatalan (contoh: Agenda dijadwalkan ulang)"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#FCA5A5] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#DC2626]"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCancelConfirm(false)}
                      className="px-3 py-1.5 text-xs font-semibold text-[#516663] cursor-pointer"
                    >
                      Kembali
                    </button>
                    <button
                      type="button"
                      disabled={cancelingNow}
                      onClick={() => void handleConfirmCancelBooking()}
                      className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      {cancelingNow ? 'Membatalkan...' : 'Ya, Batalkan Jadwal'}
                    </button>
                  </div>
                </div>
              )}

              {/* Action Footer */}
              <div className="pt-3 border-t border-[#EEF3F2] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {selectedBooking.status === 'TERJADWAL' &&
                    (selectedBooking.createdByUid === currentUser.id || isRoomAdmin) && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditBookingModal(selectedBooking)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] rounded-xl cursor-pointer whitespace-nowrap"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Ubah Jadwal</span>
                        </button>
                        {!showCancelConfirm && (
                          <button
                            type="button"
                            onClick={() => setShowCancelConfirm(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] rounded-xl cursor-pointer whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Batalkan</span>
                          </button>
                        )}
                      </>
                    )}

                  {isRoomAdmin && selectedBooking.status === 'DIBATALKAN' && (
                    confirmPermanentDeleteId === selectedBooking.id ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await onDeleteBooking(selectedBooking.id);
                            if (ok) {
                              setConfirmPermanentDeleteId(null);
                              setSelectedBookingId(null);
                            }
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] rounded-xl cursor-pointer whitespace-nowrap"
                        >
                          Konfirmasi Hapus Permanen
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmPermanentDeleteId(null)}
                          className="text-xs font-semibold text-[#516663] cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmPermanentDeleteId(selectedBooking.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#7B8E8B] hover:text-[#DC2626] cursor-pointer whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus Riwayat</span>
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedBookingId(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#1E2F2D] bg-[#F4F7F6] hover:bg-[#E7EFED] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODAL 3: CREATE / EDIT MASTER ROOM (ADMIN & SEKRETARIS)
         ==================================================================== */}
      {roomFormOpen && isRoomAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white border border-[#DDE6E4] rounded-2xl w-full max-w-md shadow-xl overflow-hidden my-auto">
            <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#F4C74E]" />
                <h2 className="font-display text-base font-bold">
                  {editingRoomId ? 'Edit Master Ruangan' : 'Tambah Ruangan Baru'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRoomFormOpen(false)}
                className="p-1 text-[#DCE7E6] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRoomFormSubmit} className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-[#1E2F2D] mb-1.5">
                  Nama Ruangan *
                </label>
                <input
                  type="text"
                  value={roomNameInput}
                  onChange={(e) => setRoomNameInput(e.target.value)}
                  maxLength={120}
                  required
                  placeholder="Contoh: Ruang Rapat Diklat"
                  className="w-full px-3.5 py-2 bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#1E2F2D] mb-1.5">
                    Kapasitas (Orang) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={2000}
                    value={roomCapacityInput}
                    onChange={(e) => setRoomCapacityInput(Number(e.target.value))}
                    required
                    className="w-full px-3.5 py-2 font-mono tabular-nums bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1E2F2D] mb-1.5">
                    Urutan Tampil
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={roomSortInput}
                    onChange={(e) => setRoomSortInput(Number(e.target.value))}
                    className="w-full px-3.5 py-2 font-mono tabular-nums bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[#1E2F2D] mb-1.5">
                  Lokasi Gedung / Lantai
                </label>
                <input
                  type="text"
                  value={roomLocationInput}
                  onChange={(e) => setRoomLocationInput(e.target.value)}
                  maxLength={160}
                  placeholder="Contoh: Lantai 2 · Gedung Manajemen RSUD"
                  className="w-full px-3.5 py-2 bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#1E2F2D] mb-1.5">
                  Keterangan / Fasilitas Tetap
                </label>
                <textarea
                  rows={2}
                  value={roomDescInput}
                  onChange={(e) => setRoomDescInput(e.target.value)}
                  maxLength={500}
                  placeholder="Contoh: Dilengkapi proyektor, layar lebar, dan sistem audio rapat."
                  className="w-full px-3.5 py-2 bg-[#F8FAFA] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#1E2F2D] mb-1.5">
                  Warna Penanda di Kalender
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {ROOM_ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setRoomColorInput(preset.hex)}
                      title={preset.label}
                      className={`w-7 h-7 rounded-lg cursor-pointer transition-transform ${
                        roomColorInput.toUpperCase() === preset.hex.toUpperCase()
                          ? 'ring-2 ring-offset-2 ring-[#1E2F2D] scale-105'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={roomActiveInput}
                  onChange={(e) => setRoomActiveInput(e.target.checked)}
                  className="rounded border-[#CBD8D5] text-[#3D5552] focus:ring-[#3D5552]"
                />
                <span className="font-medium text-[#1E2F2D]">
                  Ruangan aktif dan dapat dipesan pegawai RSUD
                </span>
              </label>

              {roomFormError && (
                <div className="rounded-xl border border-[#DC2626]/40 bg-[#FEF2F2] px-3 py-2 text-[#B91C1C]">
                  {roomFormError}
                </div>
              )}

              <div className="pt-2 border-t border-[#EEF3F2] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRoomFormOpen(false)}
                  className="px-4 py-2 font-semibold text-[#516663] bg-[#F4F7F6] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingRoom}
                  className="px-4 py-2 font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  {savingRoom ? 'Menyimpan...' : 'Simpan Ruangan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL: POSTER QR BOOKING RUANGAN RSUD (SINGLE PRINTABLE POSTER) */}
      {/* ==================================================================== */}
      {qrPosterModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#1E2F2D]/55 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-[#DCE6E4] rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-5 my-auto shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#EDF2F1] pb-4">
              <div>
                <h2 className="font-display font-bold text-lg text-[#1E2F2D]">
                  Poster QR Booking Ruangan RSUD
                </h2>
                <p className="text-xs text-[#516663] mt-0.5">
                  Cetak dan tempel di area ruang rapat atau meja Sekretariat agar pegawai cukup pindai dari HP tanpa login.
                </p>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-[#F4C74E]" />
                  <span>Cetak Poster</span>
                </button>
                <button
                  type="button"
                  onClick={() => setQrPosterModalOpen(false)}
                  aria-label="Tutup modal poster QR booking"
                  className="p-2 text-[#516663] hover:text-[#1E2F2D] bg-[#F3F7F6] rounded-xl cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Single Printable QR Poster Card */}
            <div className="border border-[#DCE6E4] rounded-2xl p-6 bg-[#FAFDFC] flex flex-col items-center text-center space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-bold tracking-wide text-[#3D5552]">
                  SIM-SETDIR · BOOKING RUANGAN RAPAT RSUD
                </div>
                <div className="text-[11px] text-[#516663]">
                  {activeRooms.map((r) => r.namaRuangan).join(' · ')}
                </div>
              </div>

              <QrCodeImage
                value={qrBookingUrl}
                size={224}
                alt="QR Code Booking Ruangan RSUD"
                onDataUrlReady={setQrBookingPng}
              />

              <div className="w-full max-w-sm text-left bg-white border border-[#E3ECEA] rounded-xl p-3.5 space-y-1.5 text-xs text-[#3D5552]">
                <div className="font-bold text-[#1E2F2D] text-center pb-1 border-b border-[#EDF2F1]">
                  Cara Pesan Ruangan via Scan QR
                </div>
                <div>
                  <span className="font-mono font-bold text-[#CA9A24]">01.</span> Pindai kode QR
                  menggunakan kamera ponsel Anda.
                </div>
                <div>
                  <span className="font-mono font-bold text-[#CA9A24]">02.</span> Pilih ruangan dan
                  cek jadwal ruangan hari ini (deteksi bentrok otomatis).
                </div>
                <div>
                  <span className="font-mono font-bold text-[#CA9A24]">03.</span> Isi kegiatan,
                  unit, dan nama PIC lalu kirim — langsung terjadwal otomatis.
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 no-print">
                <button
                  type="button"
                  onClick={() => void handleCopyQrUrl()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedQrUrl ? 'Tautan Tersalin!' : 'Salin Tautan'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  disabled={!qrBookingPng}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-white border border-[#D5E1DF] hover:border-[#CA9A24] disabled:opacity-50 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#CA9A24]" />
                  <span>Unduh PNG</span>
                </button>
                {onOpenQrBooking ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQrPosterModalOpen(false);
                      onOpenQrBooking();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>Uji Form QR</span>
                  </button>
                ) : (
                  <a
                    href={qrBookingUrl}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#F4C74E]" />
                    <span>Uji Form QR</span>
                  </a>
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#FBF5E6] border border-[#EED38A] text-xs text-[#6B4E08] leading-relaxed no-print">
              <strong>Info Scan Tanpa Login:</strong> Pastikan metode masuk{' '}
              <strong>Anonymous</strong> sudah aktif di Firebase Console proyek{' '}
              <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span>{' '}
              (<em>Authentication → Sign-in method → Anonymous → Enable</em>) agar seluruh pegawai
              dapat langsung memesan ruangan lewat QR tanpa layar login.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
