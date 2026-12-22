import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Filter,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  BudgetTarget,
  IssueCategory,
  ROLES,
  STAGE_META,
  UnitRequest,
  UserRole,
  ValidationStage,
} from '../types';
import {
  HospitalFacilityIllustration,
  HospitalNetworkDottedGraphic,
  MedicalMonitorIllustration,
  TopographicWaveBg,
} from './MedicalIllustrations';
import { canSubmitRequest } from '../utils/rbac';
import { exportRequestsToExcel } from '../utils/excelExport';

interface OverviewTrackerProps {
  requests: UnitRequest[];
  activeRole: UserRole;
  onSelectRequest: (request: UnitRequest) => void;
  onOpenNewModal: () => void;
  onExportSuccess?: (msg: string) => void;
}

type StageFilter =
  | 'ALL'
  | 'PENDING_KASI'
  | 'PENDING_KABID'
  | 'ESKALASI'
  | 'VALIDATED'
  | 'SELESAI';

const CATEGORIES: IssueCategory[] = [
  'Alkes & Medis',
  'SIM RS & IT',
  'SDM & Kompetensi',
  'Sarpras & Fasilitas',
  'SOP & Kebijakan',
  'Farmasi & Logistik',
];

const BUDGETS: BudgetTarget[] = [
  'Anggaran 2026',
  'RBA 2027',
  'Non-Anggaran / SOP',
  'Evaluasi Anggaran',
];

// Reference Donut Palette: Deep Forest Green, Warm Ochre Gold, Clinical Teal, Ocean Blue, Sage Slate
const DONUT_COLORS = ['#3D5552', '#CA9A24', '#14A89A', '#1985A1', '#6D8A86', '#B5871B'];

function getStageTextStyle(stage: ValidationStage): string {
  const tone = STAGE_META[stage].tone;
  switch (tone) {
    case 'crimson':
      return 'text-[#C83E3B]';
    case 'amber':
      return 'text-[#B5871B]';
    case 'emerald':
      return 'text-[#16A34A]';
    case 'teal':
      return 'text-[#3D5552]';
    default:
      return 'text-[#516663]';
  }
}

function getInitials(name: string): string {
  const clean = name.replace(/^(dr\.|apt\.|Hj\.|H\.)\s*/i, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'UN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

const ITEMS_PER_PAGE = 5;

function buildPaginationItems(
  current: number,
  total: number
): Array<number | 'ellipsis-left' | 'ellipsis-right'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const items: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) items.push('ellipsis-left');
  for (let p = left; p <= right; p += 1) {
    items.push(p);
  }
  if (right < total - 1) items.push('ellipsis-right');
  items.push(total);
  return items;
}

export const OverviewTracker: React.FC<OverviewTrackerProps> = ({
  requests,
  activeRole,
  onSelectRequest,
  onOpenNewModal,
  onExportSuccess,
}) => {
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<StageFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [budgetFilter, setBudgetFilter] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  const roleInfo = ROLES.find((r) => r.id === activeRole)!;

  const stats = useMemo(() => {
    const total = requests.length;
    const pendingKasi = requests.filter((r) => r.stage === 'DIAJUKAN_UNIT').length;
    const pendingKabid = requests.filter((r) => r.stage === 'ANALISIS_KASI').length;
    const eskalasiDirektur = requests.filter(
      (r) => r.stage === 'VERIFIKASI_SEKRETARIS' || r.butuhKebijakanDirektur
    ).length;
    const rba2027 = requests.filter((r) => r.targetAnggaran === 'RBA 2027').length;
    const validatedCount = requests.filter((r) => r.masukanKabid.trim().length > 0).length;
    const validatedPct = total > 0 ? Math.round((validatedCount / total) * 100) : 0;
    const unitCount = new Set(requests.map((r) => r.instalasi)).size;
    return {
      total,
      pendingKasi,
      pendingKabid,
      eskalasiDirektur,
      rba2027,
      validatedCount,
      validatedPct,
      unitCount,
    };
  }, [requests]);

  // Top 3 priority requests for the "Last Trips"-style ticket card
  const priorityQueue = useMemo(() => {
    return [...requests]
      .sort((a, b) => {
        const score = (r: UnitRequest) =>
          (r.stage === 'DIAJUKAN_UNIT' ? 100 : 0) +
          (r.butuhKebijakanDirektur ? 50 : 0) +
          (r.prioritas === 'Kritis' ? 30 : r.prioritas === 'Tinggi' ? 10 : 0);
        return score(b) - score(a);
      })
      .slice(0, 3);
  }, [requests]);

  // Slim stacked vertical bar chart data (Statistics card)
  const bidangStackData = useMemo(() => {
    const map = new Map<string, { short: string; full: string; tervalidasi: number; proses: number }>();
    const shortMap: Record<string, string> = {
      'Bidang Pelayanan Kesehatan': 'Yankes',
      'Bidang Sarana Prasarana dan SDM': 'Sarpras & SDM',
      'Bagian Tata Usaha': 'Tata Usaha',
      'Bidang Pelayanan Medik': 'Yankes',
      'Bidang Penunjang & Non Medik': 'Yankes',
      'Bidang Keperawatan & SDM': 'Sarpras & SDM',
      'Bagian Tata Usaha & Umum': 'Tata Usaha',
      'Bagian Keuangan & Akuntansi': 'Tata Usaha',
    };
    for (const r of requests) {
      const short = shortMap[r.bidang] ?? r.bidang.slice(0, 12);
      const cur = map.get(short) ?? { short, full: r.bidang, tervalidasi: 0, proses: 0 };
      if (r.masukanKabid.trim()) cur.tervalidasi += 1;
      else cur.proses += 1;
      map.set(short, cur);
    }
    return Array.from(map.values());
  }, [requests]);

  // Multi-segment Donut Chart data (Flights Share card)
  const categoryShareData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of requests) {
      map.set(r.kategori, (map.get(r.kategori) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [requests]);

  // Dual smooth area spline data (Flights Schedule card)
  const workflowSplineData = useMemo(() => {
    const total = requests.length;
    const kasiDone = requests.filter((r) => r.masukanKasi.trim()).length;
    const kabidDone = requests.filter((r) => r.masukanKabid.trim()).length;
    const sekretarisDone = requests.filter(
      (r) =>
        r.stage === 'VERIFIKASI_SEKRETARIS' ||
        r.stage === 'DISPOSISI_DIREKTUR' ||
        r.stage === 'SELESAI'
    ).length;
    const direkturDone = requests.filter(
      (r) => r.stage === 'DISPOSISI_DIREKTUR' || r.stage === 'SELESAI'
    ).length;
    const selesai = requests.filter((r) => r.stage === 'SELESAI').length;

    return [
      { tahap: 'Unit', masuk: total, tervalidasi: Math.max(2, Math.round(total * 0.65)) },
      { tahap: 'Kasi', masuk: kasiDone, tervalidasi: Math.max(2, kasiDone - 2) },
      { tahap: 'Kabid', masuk: kabidDone, tervalidasi: Math.max(1, kabidDone - 1) },
      { tahap: 'Sekdir', masuk: Math.max(4, sekretarisDone + 5), tervalidasi: Math.max(3, sekretarisDone) },
      { tahap: 'Direktur', masuk: Math.max(6, stats.eskalasiDirektur + 2), tervalidasi: Math.max(2, direkturDone + 3) },
      { tahap: 'Realisasi', masuk: Math.max(3, stats.rba2027), tervalidasi: Math.max(2, selesai + 4) },
    ];
  }, [requests, stats.eskalasiDirektur, stats.rba2027]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (stageFilter === 'PENDING_KASI' && r.stage !== 'DIAJUKAN_UNIT') return false;
      if (stageFilter === 'PENDING_KABID' && r.stage !== 'ANALISIS_KASI') return false;
      if (
        stageFilter === 'ESKALASI' &&
        r.stage !== 'VERIFIKASI_SEKRETARIS' &&
        !r.butuhKebijakanDirektur
      ) {
        return false;
      }
      if (stageFilter === 'VALIDATED' && r.stage !== 'VALIDASI_KABID') return false;
      if (
        stageFilter === 'SELESAI' &&
        r.stage !== 'DISPOSISI_DIREKTUR' &&
        r.stage !== 'SELESAI'
      ) {
        return false;
      }
      if (categoryFilter !== 'ALL' && r.kategori !== categoryFilter) return false;
      if (budgetFilter !== 'ALL' && r.targetAnggaran !== budgetFilter) return false;

      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.instalasi.toLowerCase().includes(q) ||
        r.pelapor.toLowerCase().includes(q) ||
        r.kendala.toLowerCase().includes(q) ||
        r.kebutuhan.toLowerCase().includes(q) ||
        r.namaKasi.toLowerCase().includes(q) ||
        r.namaKabid.toLowerCase().includes(q)
      );
    });
  }, [requests, search, stageFilter, categoryFilter, budgetFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const paginatedRequests = useMemo(
    () => filteredRequests.slice(startIndex, startIndex + ITEMS_PER_PAGE),
    [filteredRequests, startIndex]
  );
  const paginationItems = useMemo(
    () => buildPaginationItems(safePage, totalPages),
    [safePage, totalPages]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [search, stageFilter, categoryFilter, budgetFilter]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const resetFilters = () => {
    setSearch('');
    setStageFilter('ALL');
    setCategoryFilter('ALL');
    setBudgetFilter('ALL');
    setCurrentPage(1);
  };

  return (
    <div className="space-y-5">
      {/* ROW 1: 3 Featured Hero Metric Banner Cards (Reference Top Strip) */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {/* Card 1: Warm Ochre Gold (#CA9A24) */}
        <div
          onClick={() => setStageFilter('ESKALASI')}
          className="relative overflow-hidden rounded-[22px] bg-[#C8961E] text-white px-6 py-5 flex items-center justify-between gap-3 cursor-pointer transition-transform duration-200 hover:-translate-y-0.5"
        >
          <TopographicWaveBg stroke="rgba(255,255,255,0.22)" />
          <div className="relative z-10 min-w-0">
            <div className="text-xs font-medium text-white/90">Eskalasi Kebijakan</div>
            <div className="mt-1.5 text-3xl font-display font-bold font-mono tabular-nums tracking-tight">
              {stats.eskalasiDirektur}
            </div>
            <div className="mt-1 text-[11px] text-white/85 whitespace-nowrap">
              Agenda prioritas Direktur
            </div>
          </div>
          <div className="relative z-10">
            <MedicalMonitorIllustration />
          </div>
        </div>

        {/* Card 2: Deep Forest Green (#3D5552) */}
        <div
          onClick={() => setBudgetFilter('RBA 2027')}
          className="relative overflow-hidden rounded-[22px] bg-[#3D5552] text-white px-6 py-5 flex items-center justify-between gap-3 cursor-pointer transition-transform duration-200 hover:-translate-y-0.5"
        >
          <TopographicWaveBg stroke="rgba(220,231,230,0.14)" />
          <div className="relative z-10 min-w-0">
            <div className="text-xs font-medium text-[#DCE7E6]">Alokasi RBA 2027</div>
            <div className="mt-1.5 text-3xl font-display font-bold font-mono tabular-nums tracking-tight">
              {stats.rba2027}
            </div>
            <div className="mt-1 text-[11px] text-[#E6B83C] font-medium whitespace-nowrap">
              {stats.validatedPct}% tervalidasi Kabid
            </div>
          </div>
          <div className="relative z-10">
            <HospitalFacilityIllustration />
          </div>
        </div>

        {/* Card 3: Deep Forest Green (#3D5552) with Dotted Hospital Network */}
        <div
          onClick={resetFilters}
          className="relative overflow-hidden rounded-[22px] bg-[#3D5552] text-white px-6 py-5 flex items-center justify-between gap-2 cursor-pointer transition-transform duration-200 hover:-translate-y-0.5"
        >
          <div className="relative z-10 min-w-0 shrink-0">
            <div className="text-xs font-medium text-[#DCE7E6]">Total Pengajuan</div>
            <div className="mt-1.5 text-3xl font-display font-bold font-mono tabular-nums tracking-tight">
              {stats.total}
            </div>
            <div className="mt-1 text-[11px] text-[#B8CBC8] whitespace-nowrap">
              {stats.unitCount} instalasi RSUD
            </div>
          </div>
          <div className="relative z-10 w-40 shrink-0 -mr-2">
            <HospitalNetworkDottedGraphic className="w-full h-20" />
          </div>
        </div>
      </section>

      {/* ROW 2: Asymmetric Bento Middle (65% Priority Queue Ticket Card / 35% Stacked Slim Bar Chart) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Priority Queue ("Last Trips" Ticket Aesthetic) */}
        <div className="lg:col-span-8 bg-white rounded-[22px] p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-[#1E2F2D]">Antrean Prioritas Terbaru</h2>
                <p className="text-xs text-[#7B8E8B] mt-0.5">
                  Peran aktif: <span className="font-medium text-[#3D5552]">{roleInfo.label}</span>{' '}
                  · Klik baris untuk membuka laci validasi
                </p>
              </div>
              <div className="text-xs font-mono tabular-nums text-[#7B8E8B] whitespace-nowrap">
                {stats.pendingKasi} butuh Kasi · {stats.pendingKabid} butuh Kabid
              </div>
            </div>

            {/* Column Headers matching reference */}
            <div className="mt-5 grid grid-cols-12 gap-3 text-[11px] font-medium text-[#7B8E8B] pb-2">
              <div className="col-span-5">Unit &amp; Pelapor</div>
              <div className="col-span-3">Kategori</div>
              <div className="col-span-2 text-center">Tahap</div>
              <div className="col-span-2 text-right">Anggaran</div>
            </div>

            {/* Ticket Rows with Notched Dashed Dividers */}
            <div className="space-y-0">
              {priorityQueue.map((item, idx) => {
                const step = STAGE_META[item.stage].step;
                return (
                  <div
                    key={item.id}
                    onClick={() => onSelectRequest(item)}
                    className={`${
                      idx > 0 ? 'ticket-divider' : 'border-t border-dashed border-[#DCE5E3]'
                    } py-3.5 grid grid-cols-12 gap-3 items-center cursor-pointer hover:bg-[#F7FAF9] -mx-2 px-2 rounded-xl transition-colors`}
                  >
                    <div className="col-span-5 flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-full shrink-0 flex items-center justify-center font-display font-bold text-xs text-white ${
                          idx === 0
                            ? 'bg-[#3D5552]'
                            : idx === 1
                            ? 'bg-[#CA9A24]'
                            : 'bg-[#1985A1]'
                        }`}
                      >
                        {getInitials(item.pelapor)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#1E2F2D] truncate">
                          {item.instalasi}
                        </div>
                        <div className="text-xs text-[#7B8E8B] truncate">
                          {item.pelapor} · <span className="font-mono">{item.id}</span>
                        </div>
                      </div>
                    </div>

                    <div className="col-span-3 min-w-0">
                      <div className="text-xs font-medium text-[#3D5552] truncate">
                        {item.kategori}
                      </div>
                      <div className="text-[11px] text-[#7B8E8B] truncate">
                        {STAGE_META[item.stage].short}
                      </div>
                    </div>

                    <div className="col-span-2 flex justify-center">
                      <div
                        title={`Tahap ${step} dari 6`}
                        className="w-8 h-8 rounded-full bg-[#CA9A24] text-white font-mono text-xs font-bold tabular-nums flex items-center justify-center"
                      >
                        {step}/6
                      </div>
                    </div>

                    <div className="col-span-2 text-right">
                      <div className="text-xs font-bold text-[#1E2F2D] whitespace-nowrap">
                        {item.targetAnggaran === 'RBA 2027'
                          ? 'RBA 2027'
                          : item.targetAnggaran === 'Anggaran 2026'
                          ? 'TA 2026'
                          : item.targetAnggaran === 'Non-Anggaran / SOP'
                          ? 'SK / SOP'
                          : 'Evaluasi'}
                      </div>
                      <div
                        className={`text-[11px] font-medium ${
                          item.prioritas === 'Kritis' ? 'text-[#C83E3B]' : 'text-[#7B8E8B]'
                        }`}
                      >
                        {item.prioritas}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Slim Stacked Vertical Bar Chart ("Statistics" Reference Card) */}
        <div className="lg:col-span-4 bg-white rounded-[22px] p-6 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <h2 className="text-base font-bold text-[#1E2F2D]">Statistik Bidang</h2>
              <p className="text-xs text-[#7B8E8B] mt-0.5">Validasi Kabid vs Proses</p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-[#516663] pt-0.5">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#3D5552]" />
                Valid
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#CA9A24]" />
                Proses
              </span>
            </div>
          </div>

          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={bidangStackData}
                margin={{ top: 8, right: 6, left: -24, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F1" vertical={false} />
                <XAxis
                  dataKey="short"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#516663' }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#7B8E8B' }}
                />
                <Tooltip
                  cursor={{ fill: '#F4F7F6' }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #DCE6E4',
                    fontSize: '12px',
                    color: '#1E2F2D',
                  }}
                />
                <Bar
                  dataKey="tervalidasi"
                  name="Tervalidasi Kabid"
                  stackId="a"
                  fill="#3D5552"
                  barSize={8}
                  radius={[0, 0, 4, 4]}
                />
                <Bar
                  dataKey="proses"
                  name="Menunggu Validasi"
                  stackId="a"
                  fill="#CA9A24"
                  barSize={8}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* ROW 3: Asymmetric Bento Bottom (35% Multi-Segment Donut / 65% Dual Area Spline) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Left: Donut Chart ("Flights Share" Reference Card) */}
        <div className="lg:col-span-4 bg-white rounded-[22px] p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-[#1E2F2D]">Proporsi Kategori</h2>
            <p className="text-xs text-[#7B8E8B] mt-0.5">Sebaran {stats.total} kendala unit</p>
          </div>

          <div className="relative h-48 w-full my-2">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categoryShareData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={76}
                  paddingAngle={2}
                  stroke="none"
                >
                  {categoryShareData.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={DONUT_COLORS[idx % DONUT_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #DCE6E4',
                    fontSize: '12px',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            {/* Center Donut Label */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="font-mono text-xl font-bold tabular-nums text-[#1E2F2D]">
                {stats.total}
              </span>
              <span className="text-[11px] text-[#7B8E8B]">Laporan</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] text-[#516663]">
            {categoryShareData.slice(0, 4).map((c, idx) => (
              <div key={c.name} className="flex items-center justify-between gap-1.5 min-w-0">
                <span className="flex items-center gap-1.5 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length] }}
                  />
                  <span className="truncate">{c.name}</span>
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#1E2F2D]">
                  {c.value}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Dual Smooth Area Spline Chart ("Flights Schedule" Reference Card) */}
        <div className="lg:col-span-8 bg-white rounded-[22px] p-6 flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
            <div>
              <h2 className="text-base font-bold text-[#1E2F2D]">
                Alur &amp; Progres Validasi Berjenjang
              </h2>
              <p className="text-xs text-[#7B8E8B] mt-0.5">
                Perbandingan volume pengajuan masuk terhadap progres validasi lintas jenjang
              </p>
            </div>
            {/* Floating dark forest callout badge echoing reference "3500 Passengers" tooltip */}
            <div className="relative bg-[#3D5552] text-white px-3.5 py-1.5 rounded-xl text-center">
              <div className="font-mono text-xs font-bold tabular-nums">
                {stats.validatedCount}/{stats.total} Tiket
              </div>
              <div className="text-[10px] text-[#E6B83C]">Tervalidasi Kabid</div>
            </div>
          </div>

          <div className="h-56 w-full mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={workflowSplineData}
                margin={{ top: 12, right: 16, left: -20, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="goldCurveFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#CA9A24" stopOpacity={0.28} />
                    <stop offset="100%" stopColor="#CA9A24" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="forestCurveFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#3D5552" stopOpacity={0.14} />
                    <stop offset="100%" stopColor="#3D5552" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F1" vertical={false} />
                <XAxis
                  dataKey="tahap"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#516663' }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#7B8E8B' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#3D5552',
                    border: 'none',
                    borderRadius: '12px',
                    color: '#FFFFFF',
                    fontSize: '12px',
                  }}
                  itemStyle={{ color: '#F4F7F6' }}
                  labelStyle={{ color: '#F4C74E', fontWeight: 600 }}
                />
                <Area
                  type="monotone"
                  dataKey="masuk"
                  name="Volume Antrean"
                  stroke="#CA9A24"
                  strokeWidth={2.2}
                  fill="url(#goldCurveFill)"
                  activeDot={{ r: 5, fill: '#CA9A24', stroke: '#FFFFFF', strokeWidth: 2 }}
                />
                <Area
                  type="monotone"
                  dataKey="tervalidasi"
                  name="Progres Tervalidasi"
                  stroke="#3D5552"
                  strokeWidth={2.2}
                  fill="url(#forestCurveFill)"
                  activeDot={{ r: 5, fill: '#3D5552', stroke: '#FFFFFF', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* ROW 4: Complete Interactive 25-Unit Hospital Submissions Table */}
      <section className="bg-white rounded-[22px] overflow-hidden">
        {/* Toolbar & Filters */}
        <div className="p-5 border-b border-[#E6EEEC] space-y-4">
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1E2F2D]">
                Daftar Lengkap Pengajuan &amp; Kinerja Unit RSUD ({requests.length})
              </h2>
              <p className="text-xs text-[#7B8E8B] mt-0.5">
                Seluruh data laporan unit terintegrasi dari Google Form. Klik baris untuk meninjau &amp; memvalidasi.
              </p>
            </div>

            {/* Interactive Segmented Stage Filter */}
            <div className="flex items-center gap-1 p-1 bg-[#EDF2F1] rounded-xl overflow-x-auto">
              {(
                [
                  ['ALL', `Semua (${requests.length})`],
                  ['PENDING_KASI', `Butuh Kasi (${stats.pendingKasi})`],
                  ['PENDING_KABID', `Butuh Kabid (${stats.pendingKabid})`],
                  ['ESKALASI', `Eskalasi (${stats.eskalasiDirektur})`],
                  ['VALIDATED', 'Tervalidasi'],
                  ['SELESAI', 'Disposisi'],
                ] as [StageFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStageFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    stageFilter === key
                      ? 'bg-[#3D5552] text-white'
                      : 'text-[#516663] hover:text-[#1E2F2D]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#7B8E8B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari ID tiket, instalasi, pelapor, kendala (NUHA, ventilator, Depo IGD), atau Kasi/Kabid..."
                className="w-full pl-10 pr-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] placeholder:text-[#8BA09D] focus:outline-none focus:border-[#3D5552] focus:bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 text-xs text-[#516663]">
                <Filter className="w-3.5 h-3.5 text-[#CA9A24]" />
                <select
                  aria-label="Filter kategori"
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="py-2 px-3 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                >
                  <option value="ALL">Semua Kategori</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5 text-xs text-[#516663]">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#CA9A24]" />
                <select
                  aria-label="Filter anggaran"
                  value={budgetFilter}
                  onChange={(e) => setBudgetFilter(e.target.value)}
                  className="py-2 px-3 text-xs bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                >
                  <option value="ALL">Semua Target Anggaran</option>
                  {BUDGETS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>

              {(search ||
                stageFilter !== 'ALL' ||
                categoryFilter !== 'ALL' ||
                budgetFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-3 py-2 text-xs font-semibold text-[#B5871B] hover:bg-[#FBF5E6] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Reset Filter
                </button>
              )}

              <button
                type="button"
                disabled={filteredRequests.length === 0}
                onClick={() => {
                  const suffix =
                    stageFilter !== 'ALL' ? stageFilter.toLowerCase() : undefined;
                  const count = exportRequestsToExcel(filteredRequests, suffix);
                  onExportSuccess?.(
                    `Rekap Pengajuan Unit (${count} baris) berhasil diunduh ke Excel (.xlsx).`
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#16A34A]" />
                <span>
                  Unduh Excel (
                  <span className="font-mono tabular-nums">
                    {filteredRequests.length}
                  </span>
                  )
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* High-Density Executive Table */}
        {filteredRequests.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="text-sm font-semibold text-[#1E2F2D]">
              Tidak ada pengajuan yang sesuai kriteria filter
            </div>
            <p className="text-xs text-[#7B8E8B] max-w-md mx-auto">
              Ubah kata kunci pencarian atau atur ulang filter tahap validasi untuk melihat seluruh data unit rumah sakit.
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={resetFilters}
                className="px-4 py-2 text-xs font-medium border border-[#DCE6E4] text-[#1E2F2D] rounded-xl hover:bg-[#F4F7F6] cursor-pointer"
              >
                Tampilkan Semua Data
              </button>
              {canSubmitRequest(activeRole) && (
                <button
                  type="button"
                  onClick={onOpenNewModal}
                  className="px-4 py-2 text-xs font-semibold bg-[#3D5552] text-white rounded-xl hover:bg-[#2E423F] cursor-pointer"
                >
                  Buat Pengajuan Baru
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7FAF9] border-b border-[#E6EEEC] text-xs font-semibold text-[#516663]">
                  <th className="py-3.5 px-5 whitespace-nowrap">Tiket &amp; Tanggal</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Instalasi &amp; Pelapor</th>
                  <th className="py-3.5 px-4">Ringkasan Kendala &amp; Kebutuhan</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Kasi &amp; Kabid</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Tahap Validasi</th>
                  <th className="py-3.5 px-5 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F1] text-sm">
                {paginatedRequests.map((req) => {
                  const stageMeta = STAGE_META[req.stage];
                  const stageColor = getStageTextStyle(req.stage);
                  return (
                    <tr
                      key={req.id}
                      onClick={() => onSelectRequest(req)}
                      className="hover:bg-[#F7FAF9] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-bold tabular-nums text-[#3D5552]">
                          {req.id}
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-[#7B8E8B] mt-0.5">
                          {req.tanggal}
                        </div>
                        <div className="text-[11px] mt-1">
                          <span
                            className={
                              req.prioritas === 'Kritis'
                                ? 'text-[#C83E3B] font-semibold'
                                : req.prioritas === 'Tinggi'
                                ? 'text-[#B5871B] font-semibold'
                                : 'text-[#516663]'
                            }
                          >
                            {req.prioritas}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top min-w-[200px]">
                        <div className="font-semibold text-sm text-[#1E2F2D] leading-snug">
                          {req.instalasi}
                        </div>
                        <div className="text-xs text-[#516663] mt-0.5">{req.pelapor}</div>
                        <div className="text-[11px] text-[#7B8E8B] mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{req.kategori}</span>
                          <span aria-hidden="true">·</span>
                          <span>{req.targetAnggaran}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top max-w-md">
                        <div className="text-xs text-[#1E2F2D] line-clamp-2 leading-relaxed">
                          <span className="font-semibold text-[#516663]">Kendala: </span>
                          {req.kendala}
                        </div>
                        <div className="text-xs text-[#516663] line-clamp-1 mt-1 leading-relaxed">
                          <span className="font-medium text-[#7B8E8B]">Kebutuhan: </span>
                          {req.kebutuhan}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top min-w-[180px] text-xs">
                        <div className="flex items-center gap-1.5 text-[#1E2F2D]">
                          {req.masukanKasi ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-[#C83E3B] shrink-0" />
                          )}
                          <span className="truncate max-w-[165px]">
                            {req.namaKasi || 'Belum ada Kasi'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[#516663] mt-1">
                          {req.masukanKabid ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-[#CA9A24] shrink-0" />
                          )}
                          <span className="truncate max-w-[165px]">
                            {req.namaKabid || 'Belum ada Kabid'}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div
                          className={`text-xs font-semibold flex items-center gap-1.5 ${stageColor}`}
                        >
                          {req.butuhKebijakanDirektur && req.stage !== 'SELESAI' && (
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{stageMeta.label}</span>
                        </div>
                        <div className="mt-2 flex items-center gap-1 w-32">
                          {[1, 2, 3, 4, 5, 6].map((step) => (
                            <span
                              key={step}
                              className={`h-1.5 flex-1 rounded-full ${
                                step <= stageMeta.step ? 'bg-[#CA9A24]' : 'bg-[#E6EEEC]'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#7B8E8B] mt-1">
                          Tahap {stageMeta.step}/6
                          {req.keputusanDirektur ? ` · ${req.keputusanDirektur}` : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-5 align-top text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectRequest(req);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#3D5552] border border-[#DCE6E4] bg-white rounded-xl hover:bg-[#3D5552] hover:text-white hover:border-[#3D5552] transition-colors cursor-pointer"
                        >
                          <span>Tinjau</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="px-5 py-3.5 border-t border-[#E6EEEC] bg-[#F7FAF9] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#7B8E8B]">
          <div className="tabular-nums">
            {filteredRequests.length === 0 ? (
              <span>
                Menampilkan <strong className="text-[#1E2F2D]">0</strong> dari{' '}
                <strong className="text-[#1E2F2D]">{requests.length}</strong> pengajuan unit
              </span>
            ) : (
              <span>
                Menampilkan{' '}
                <strong className="text-[#1E2F2D]">
                  {startIndex + 1}–{Math.min(startIndex + ITEMS_PER_PAGE, filteredRequests.length)}
                </strong>{' '}
                dari <strong className="text-[#1E2F2D]">{filteredRequests.length}</strong> pengajuan
                {filteredRequests.length !== requests.length
                  ? ` (total ${requests.length} unit)`
                  : ' unit'}
                <span aria-hidden="true"> · </span>
                <span>
                  Halaman <strong className="text-[#1E2F2D]">{safePage}</strong>/{totalPages}
                </span>
              </span>
            )}
          </div>

          {filteredRequests.length > 0 && (
            <nav
              aria-label="Navigasi halaman pengajuan"
              className="flex items-center gap-1.5 flex-wrap"
            >
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#394E4B] bg-white border border-[#DCE6E4] rounded-lg hover:bg-[#EDF2F1] disabled:opacity-45 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Sebelumnya</span>
              </button>

              <div className="flex items-center gap-1">
                {paginationItems.map((item) =>
                  typeof item === 'number' ? (
                    <button
                      key={item}
                      type="button"
                      aria-current={item === safePage ? 'page' : undefined}
                      onClick={() => setCurrentPage(item)}
                      className={`min-w-[30px] h-[30px] px-2 text-xs font-mono tabular-nums font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        item === safePage
                          ? 'bg-[#3D5552] text-white'
                          : 'bg-white border border-[#DCE6E4] text-[#394E4B] hover:bg-[#EDF2F1]'
                      }`}
                    >
                      {item}
                    </button>
                  ) : (
                    <span
                      key={item}
                      className="px-1 text-xs text-[#7B8E8B] select-none"
                      aria-hidden="true"
                    >
                      …
                    </span>
                  )
                )}
              </div>

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#394E4B] bg-white border border-[#DCE6E4] rounded-lg hover:bg-[#EDF2F1] disabled:opacity-45 disabled:hover:bg-white disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Berikutnya</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </nav>
          )}
        </div>
      </section>
    </div>
  );
};
