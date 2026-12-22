import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Clock,
  Maximize2,
  Minimize2,
  Users,
} from 'lucide-react';
import {
  getTodayIsoDate,
  MeetingRoom,
  RoomBooking,
} from '../types';

interface RoomMonitorTvViewProps {
  rooms: MeetingRoom[];
  bookings: RoomBooking[];
  onExit: () => void;
}

const HARI_ID = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

const BULAN_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function formatIndonesianFullDate(d: Date): string {
  return `${HARI_ID[d.getDay()]}, ${d.getDate()} ${BULAN_ID[d.getMonth()]} ${d.getFullYear()}`;
}

function formatClock(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatRemaining(mins: number): string {
  if (mins <= 0) return 'Segera selesai';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `Sisa ${h} jam ${m} menit`;
  if (h > 0) return `Sisa ${h} jam`;
  return `Sisa ${m} menit`;
}

export const RoomMonitorTvView: React.FC<RoomMonitorTvViewProps> = ({
  rooms,
  bookings,
  onExit,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Local client clock only (zero Firestore polling)
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen browser restrictions
    }
  };

  const todayIso = useMemo(() => getTodayIsoDate(), [now.getDate(), now.getMonth(), now.getFullYear()]);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const activeRooms = useMemo(
    () =>
      rooms
        .filter((r) => r.active)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.namaRuangan.localeCompare(b.namaRuangan)),
    [rooms]
  );

  const todayBookings = useMemo(
    () =>
      bookings
        .filter((b) => b.status === 'TERJADWAL' && b.tanggal === todayIso)
        .sort((a, b) => a.startMinutes - b.startMinutes),
    [bookings, todayIso]
  );

  const roomStates = useMemo(() => {
    return activeRooms.map((room) => {
      const roomItems = todayBookings.filter((b) => b.roomId === room.id);
      const current =
        roomItems.find(
          (b) => nowMinutes >= b.startMinutes && nowMinutes < b.endMinutes
        ) || null;
      const upcoming = roomItems.filter((b) => b.startMinutes > nowMinutes);
      const next = upcoming[0] || null;
      const progressPct = current
        ? Math.max(
            0,
            Math.min(
              100,
              Math.round(
                ((nowMinutes - current.startMinutes) /
                  Math.max(1, current.endMinutes - current.startMinutes)) *
                  100
              )
            )
          )
        : 0;
      const remainingMins = current ? Math.max(0, current.endMinutes - nowMinutes) : 0;

      return {
        room,
        current,
        next,
        totalToday: roomItems.length,
        progressPct,
        remainingMins,
      };
    });
  }, [activeRooms, todayBookings, nowMinutes]);

  const occupiedCount = roomStates.filter((s) => Boolean(s.current)).length;
  const availableCount = roomStates.length - occupiedCount;

  return (
    <div className="min-h-screen bg-[#162422] text-white flex flex-col justify-between select-none">
      {/* Top Monitor Header */}
      <header className="px-6 lg:px-10 py-5 border-b border-white/10 bg-[#1B2C29] flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#243936] border border-[#CA9A24]/40 flex items-center justify-center shrink-0">
            <Building2 className="w-6 h-6 text-[#F4C74E]" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl lg:text-2xl font-bold tracking-tight text-white">
              Papan Jadwal Ruangan RSUD
            </h1>
            <div className="flex items-center gap-2 text-xs lg:text-sm text-[#B8CBC8] mt-0.5">
              <span>{formatIndonesianFullDate(now)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {availableCount} Tersedia · {occupiedCount} Sedang Digunakan
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-5 shrink-0">
          <div className="text-right">
            <div className="font-mono tabular-nums text-3xl lg:text-4xl font-bold tracking-tight text-[#F4C74E] leading-none">
              {formatClock(now)}
            </div>
            <div className="text-xs text-[#9BB4B0] mt-1 tracking-wide">
              Waktu Indonesia Barat (WIB)
            </div>
          </div>

          <div className="flex items-center gap-2 pl-4 border-l border-white/10">
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              title={isFullscreen ? 'Keluar layar penuh' : 'Tampilkan layar penuh'}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-4 h-4 text-[#F4C74E]" />
                  <span>Keluar Penuh</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-4 h-4 text-[#F4C74E]" />
                  <span>Layar Penuh</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#2C423E] hover:bg-[#36514C] border border-white/15 text-xs font-semibold text-[#DCE7E6] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-[#F4C74E]" />
              <span>Kembali</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 16:9 Stage */}
      <main className="flex-1 px-6 lg:px-10 py-7 grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Live Per-Room Status Cards */}
        <section className="xl:col-span-8 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base lg:text-lg font-semibold text-[#DCE7E6]">
              Status Ruangan Saat Ini
            </h2>
            <div className="text-xs text-[#9BB4B0] tabular-nums">
              {activeRooms.length} Ruangan Aktif · Sinkronisasi Otomatis
            </div>
          </div>

          <div
            className={`grid grid-cols-1 ${
              activeRooms.length === 1
                ? 'md:grid-cols-1'
                : activeRooms.length === 2
                ? 'md:grid-cols-2'
                : 'md:grid-cols-2 lg:grid-cols-3'
            } gap-5`}
          >
            {roomStates.map(
              ({ room, current, next, totalToday, progressPct, remainingMins }) => {
                const isOccupied = Boolean(current);
                return (
                  <article
                    key={room.id}
                    className={`rounded-2xl border p-6 flex flex-col justify-between min-h-[300px] transition-colors ${
                      isOccupied
                        ? 'bg-[#251E20] border-[#DC2626]/55'
                        : 'bg-[#1D2F2C] border-[#16A34A]/45'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-display text-xl font-bold text-white leading-snug">
                            {room.namaRuangan}
                          </h3>
                          <p className="text-xs text-[#A8BFBB] mt-1">
                            {room.lokasi || 'Gedung Manajemen RSUD'} · Kapasitas{' '}
                            <span className="font-mono tabular-nums text-white font-semibold">
                              {room.kapasitas}
                            </span>{' '}
                            orang
                          </p>
                        </div>
                      </div>

                      {/* Explicit Color + Text Status Banner */}
                      <div
                        className={`mt-5 rounded-xl px-4 py-2.5 flex items-center justify-between text-xs font-bold tracking-wide ${
                          isOccupied
                            ? 'bg-[#DC2626] text-white'
                            : 'bg-[#16A34A] text-white'
                        }`}
                      >
                        <span>{isOccupied ? 'SEDANG DIGUNAKAN' : 'TERSEDIA SEKARANG'}</span>
                        <span className="font-mono tabular-nums opacity-95">
                          {isOccupied && current
                            ? `${current.jamMulai} – ${current.jamSelesai}`
                            : `${totalToday} agenda hari ini`}
                        </span>
                      </div>

                      {isOccupied && current ? (
                        <div className="mt-5 space-y-3">
                          <div className="font-display text-lg font-bold text-white leading-snug">
                            {current.judulKegiatan}
                          </div>
                          <div className="text-sm text-[#DCE7E6] space-y-1">
                            <div>Penyelenggara: {current.penyelenggara}</div>
                            <div className="text-xs text-[#A8BFBB]">
                              PIC: {current.picNama} ·{' '}
                              <span className="font-mono tabular-nums">
                                {current.jumlahPeserta} peserta
                              </span>
                            </div>
                          </div>

                          <div className="pt-2">
                            <div className="flex items-center justify-between text-xs text-[#F3C6C6] mb-1.5">
                              <span>Progres Penggunaan</span>
                              <span className="font-mono tabular-nums font-semibold">
                                {formatRemaining(remainingMins)}
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                              <div
                                className="h-full bg-[#F87171] rounded-full transition-all duration-500"
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-6 space-y-2">
                          <div className="text-base font-semibold text-[#D6F5E1]">
                            Ruangan siap digunakan
                          </div>
                          <p className="text-xs text-[#A8BFBB] leading-relaxed">
                            Pegawai RSUD dapat memesan ruangan ini langsung melalui menu Booking Ruangan di SIM-SETDIR.
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Next Meeting Footer */}
                    <div className="mt-6 pt-4 border-t border-white/10">
                      <div className="text-[11px] font-semibold text-[#9BB4B0]">
                        Agenda Berikutnya Hari Ini
                      </div>
                      {next ? (
                        <div className="mt-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-white truncate">
                              {next.judulKegiatan}
                            </span>
                            <span className="font-mono tabular-nums text-[#F4C74E] shrink-0">
                              {next.jamMulai} – {next.jamSelesai}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#A8BFBB] truncate mt-0.5">
                            {next.penyelenggara} · PIC {next.picNama}
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs text-[#88A19D] mt-1">
                          Tidak ada jadwal berikutnya untuk hari ini.
                        </div>
                      )}
                    </div>
                  </article>
                );
              }
            )}
          </div>
        </section>

        {/* Chronological Today Agenda Rail */}
        <aside className="xl:col-span-4 bg-[#1B2C29] border border-white/10 rounded-2xl p-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#F4C74E]" />
              <h2 className="font-display text-base font-semibold text-white">
                Daftar Agenda Hari Ini
              </h2>
            </div>
            <span className="font-mono tabular-nums text-xs font-semibold text-[#F4C74E]">
              {todayBookings.length} jadwal
            </span>
          </div>

          {todayBookings.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Clock className="w-8 h-8 text-[#5E7A75] mx-auto" />
              <div className="text-sm font-semibold text-[#DCE7E6]">
                Belum Ada Jadwal Hari Ini
              </div>
              <p className="text-xs text-[#9BB4B0] max-w-xs mx-auto leading-relaxed">
                Seluruh ruangan rapat RSUD saat ini dalam keadaan kosong dan siap dipesan.
              </p>
            </div>
          ) : (
            <div className="mt-4 space-y-3 max-h-[580px] overflow-y-auto pr-1">
              {todayBookings.map((item) => {
                const isLive =
                  nowMinutes >= item.startMinutes && nowMinutes < item.endMinutes;
                const isDone = nowMinutes >= item.endMinutes;

                return (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      isLive
                        ? 'bg-[#2B2022] border-[#DC2626]/60'
                        : isDone
                        ? 'bg-white/[0.03] border-white/8 opacity-65'
                        : 'bg-[#223532] border-white/12'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono tabular-nums font-bold text-[#F4C74E]">
                        {item.jamMulai} – {item.jamSelesai}
                      </span>
                      <span
                        className={`font-semibold ${
                          isLive
                            ? 'text-[#FCA5A5]'
                            : isDone
                            ? 'text-[#8FA8A4]'
                            : 'text-[#86EFAC]'
                        }`}
                      >
                        {isLive ? 'Berlangsung' : isDone ? 'Selesai' : 'Akan Datang'}
                      </span>
                    </div>

                    <div className="font-display font-bold text-sm text-white mt-1.5 leading-snug">
                      {item.judulKegiatan}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#B8CBC8]">
                      <span className="font-semibold text-white/90">{item.roomName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.penyelenggara}</span>
                    </div>

                    <div className="mt-1 flex items-center gap-2 text-[11px] text-[#9BB4B0]">
                      <span>PIC: {item.picNama}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Users className="w-3 h-3" />
                        {item.jumlahPeserta}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </main>

      {/* Quiet Monitor Footer */}
      <footer className="px-6 lg:px-10 py-3.5 border-t border-white/10 bg-[#1B2C29] flex flex-wrap items-center justify-between gap-3 text-xs text-[#9BB4B0]">
        <span>SIM-SETDIR RSUD · Layanan Penjadwalan Ruangan Rapat Terpadu</span>
        <span>Pembaruan jadwal berlangsung otomatis secara real-time</span>
      </footer>
    </div>
  );
};
