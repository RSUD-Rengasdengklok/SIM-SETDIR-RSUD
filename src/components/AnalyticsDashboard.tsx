import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowUpRight,
  FileSpreadsheet,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import { STAGE_META, UnitRequest } from '../types';
import { exportAnalyticsToExcel } from '../utils/excelExport';

interface AnalyticsDashboardProps {
  requests: UnitRequest[];
  onSelectRequest: (req: UnitRequest) => void;
  onExportSuccess?: (msg: string) => void;
}

const CHART_COLORS = ['#3D5552', '#CA9A24', '#14A89A', '#1985A1', '#6D8A86', '#C83E3B'];

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  requests,
  onSelectRequest,
  onExportSuccess,
}) => {
  const categoryData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of requests) {
      map.set(r.kategori, (map.get(r.kategori) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, jumlah]) => ({ name, jumlah }))
      .sort((a, b) => b.jumlah - a.jumlah);
  }, [requests]);

  const budgetData = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of requests) {
      map.set(r.targetAnggaran, (map.get(r.targetAnggaran) ?? 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, jumlah]) => ({ name, jumlah }))
      .sort((a, b) => b.jumlah - a.jumlah);
  }, [requests]);

  const bidangData = useMemo(() => {
    const map = new Map<
      string,
      { bidang: string; total: number; kasiDone: number; kabidDone: number; kritis: number }
    >();
    for (const r of requests) {
      const cur = map.get(r.bidang) ?? {
        bidang: r.bidang,
        total: 0,
        kasiDone: 0,
        kabidDone: 0,
        kritis: 0,
      };
      cur.total += 1;
      if (r.masukanKasi.trim()) cur.kasiDone += 1;
      if (r.masukanKabid.trim()) cur.kabidDone += 1;
      if (r.prioritas === 'Kritis') cur.kritis += 1;
      map.set(r.bidang, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [requests]);

  const systemicClusters = useMemo(() => {
    const nuha = requests.filter((r) =>
      `${r.kendala} ${r.kebutuhan}`.toLowerCase().includes('nuha')
    );
    const alkesPumpMonitor = requests.filter((r) => {
      const t = `${r.kendala} ${r.kebutuhan}`.toLowerCase();
      return (
        t.includes('monitor') ||
        t.includes('pump') ||
        t.includes('alkes') ||
        t.includes('ventilator')
      );
    });
    const sdm = requests.filter((r) => {
      const t = `${r.kendala} ${r.kebutuhan}`.toLowerCase();
      return (
        t.includes('sdm') ||
        t.includes('perawat') ||
        t.includes('analis') ||
        t.includes('bidan') ||
        t.includes('pramumasak')
      );
    });
    const sopPolicy = requests.filter((r) => r.butuhKebijakanDirektur);

    return [
      {
        title: 'Gangguan Server SIM RS NUHA & PACS',
        count: nuha.length,
        impact: 'Menghambat pendaftaran, anamnesa, hasil radiologi, lab, dan klaim Casemix.',
        recommendation:
          'Percepat pengadaan server baru & pemasangan UPS per lantai (koordinasi SIM RS + IPSRS).',
        sampleUnits: nuha.map((r) => r.instalasi),
      },
      {
        title: 'Kesenjangan Alkes Kritis & RBA 2027',
        count: alkesPumpMonitor.length,
        impact:
          'Unit rawat inap, PICU, dan NICU masih saling meminjam monitor, syringe pump, dan infus pump.',
        recommendation:
          'Kunci pagu prioritas RBA 2027 serta kawal garansi perbaikan 1 ventilator ICU oleh vendor.',
        sampleUnits: alkesPumpMonitor.map((r) => r.instalasi),
      },
      {
        title: 'Kekurangan SDM Klinis & Penunjang',
        count: sdm.length,
        impact:
          'Beban kerja shift tinggi di Ranap Soekarno, PICU, Fatmawati, Lab, Gizi, dan Kelistrikan IPSRS.',
        recommendation:
          'Wajibkan seluruh unit menyerahkan Nota Dinas analisis beban kerja (ABK) riil ke Keperawatan & TU.',
        sampleUnits: sdm.map((r) => r.instalasi),
      },
      {
        title: 'Kebijakan, SOP & Kepdir Menunggu Penetapan',
        count: sopPolicy.length,
        impact:
          'Membutuhkan payung hukum pimpinan untuk DPJP onsite, limbah farmasi, tarif direksi, dan Depo IGD.',
        recommendation:
          'Jadwalkan rapat pimpinan khusus pengesahan paket regulasi RSUD bersama Komite Medik & Yanmed.',
        sampleUnits: sopPolicy.map((r) => r.instalasi),
      },
    ];
  }, [requests]);

  const directorAgenda = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.butuhKebijakanDirektur ||
          r.prioritas === 'Kritis' ||
          r.stage === 'VERIFIKASI_SEKRETARIS'
      ),
    [requests]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#1E2F2D]">
            Analitik &amp; Evaluasi Kebijakan Strategis
          </h1>
          <p className="text-sm text-[#516663] mt-0.5">
            Pemetaan klaster kendala lintas instalasi, rasio kepatuhan validasi bidang, dan agenda keputusan prioritas Direktur.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="text-xs font-mono tabular-nums text-[#516663] bg-white px-3.5 py-2 rounded-xl border border-[#DCE6E4] whitespace-nowrap">
            Basis Analisis: {requests.length} laporan unit
          </div>
          <button
            type="button"
            disabled={requests.length === 0}
            onClick={() => {
              const count = exportAnalyticsToExcel(requests);
              onExportSuccess?.(
                `Rekap Analitik Kebijakan (${count} laporan, 7 sheet) berhasil diunduh ke Excel (.xlsx).`
              );
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#3D5552] bg-[#F4F7F6] hover:bg-[#E7EFED] border border-[#DCE6E4] disabled:opacity-45 disabled:cursor-not-allowed rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#16A34A]" />
            <span>Unduh Excel Analitik</span>
          </button>
        </div>
      </div>

      {/* Systemic Clusters Grid */}
      <section className="bg-white rounded-[22px] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EEEC] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#CA9A24]" />
            <h2 className="text-sm font-bold text-[#1E2F2D]">
              Temuan Klaster Kendala Sistemik Lintas Unit
            </h2>
          </div>
          <span className="text-xs text-[#7B8E8B]">Terdeteksi otomatis dari laporan lapangan</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#E6EEEC]">
          {systemicClusters.map((c, idx) => (
            <div
              key={c.title}
              className={`p-5 space-y-2.5 ${idx >= 2 ? 'md:border-t md:border-[#E6EEEC]' : ''}`}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-sm font-bold text-[#1E2F2D]">{c.title}</h3>
                <span className="w-10 h-10 rounded-full bg-[#3D5552] text-[#F4C74E] font-mono text-sm font-bold tabular-nums flex items-center justify-center shrink-0">
                  {c.count}
                </span>
              </div>
              <p className="text-xs text-[#516663] leading-relaxed">{c.impact}</p>
              <div className="text-xs text-[#1E2F2D] pt-1">
                <span className="font-semibold text-[#B5871B]">Rekomendasi Kebijakan: </span>
                {c.recommendation}
              </div>
              <div className="text-[11px] text-[#7B8E8B] truncate">
                Unit terdampak: {Array.from(new Set(c.sampleUnits)).slice(0, 4).join(' · ')}
                {c.sampleUnits.length > 4 ? ` (+${c.sampleUnits.length - 4} lainnya)` : ''}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Two-Column Recharts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        <section className="bg-white rounded-[22px] p-6 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-[#1E2F2D]">
              Distribusi Pengajuan Berdasarkan Kategori Kendala
            </h2>
            <p className="text-xs text-[#7B8E8B] mt-0.5">
              Mengukur konsentrasi permasalahan operasional per jenis sumber daya rumah sakit.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={categoryData}
                layout="vertical"
                margin={{ top: 4, right: 24, left: 16, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F1" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#7B8E8B' }}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={130}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#1E2F2D' }}
                />
                <Tooltip
                  cursor={{ fill: '#F7FAF9' }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #DCE6E4',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="jumlah" name="Jumlah Pengajuan" radius={[0, 6, 6, 0]} barSize={16}>
                  {categoryData.map((entry, idx) => (
                    <Cell key={entry.name} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="bg-white rounded-[22px] p-6 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-bold text-[#1E2F2D]">
              Sebaran Target Pendanaan &amp; Jalur Penyelesaian
            </h2>
            <p className="text-xs text-[#7B8E8B] mt-0.5">
              Perbandingan kebutuhan Anggaran 2026, usulan RBA 2027, dan penyelesaian non-anggaran/SOP.
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={budgetData} margin={{ top: 8, right: 16, left: -10, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EEF2F1" vertical={false} />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#1E2F2D' }}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#7B8E8B' }}
                />
                <Tooltip
                  cursor={{ fill: '#F7FAF9' }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #DCE6E4',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="jumlah" name="Jumlah Tiket" radius={[8, 8, 0, 0]} barSize={32}>
                  {budgetData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={
                        entry.name === 'RBA 2027'
                          ? '#3D5552'
                          : entry.name === 'Anggaran 2026'
                          ? '#14A89A'
                          : entry.name === 'Non-Anggaran / SOP'
                          ? '#1985A1'
                          : '#CA9A24'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Kinerja Validasi per Bidang */}
      <section className="bg-white rounded-[22px] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EEEC]">
          <h2 className="text-sm font-bold text-[#1E2F2D]">
            Rapor Kinerja Respons &amp; Validasi per Bidang / Bagian
          </h2>
          <p className="text-xs text-[#7B8E8B] mt-0.5">
            Memantau kelengkapan analisis Kasi/Kasubbag dan validasi Kabid/Kabag untuk setiap kelompok unit binaan.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F7FAF9] border-b border-[#E6EEEC] text-[#516663]">
                <th className="py-3.5 px-6 font-semibold">Bidang / Bagian Pembina</th>
                <th className="py-3.5 px-4 font-semibold text-right">Total Tiket</th>
                <th className="py-3.5 px-4 font-semibold text-right">Analisis Kasi</th>
                <th className="py-3.5 px-4 font-semibold text-right">Validasi Kabid</th>
                <th className="py-3.5 px-4 font-semibold text-right">Prioritas Kritis</th>
                <th className="py-3.5 px-6 font-semibold">Kelengkapan Validasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F1]">
              {bidangData.map((row) => {
                const pct = row.total > 0 ? Math.round((row.kabidDone / row.total) * 100) : 0;
                return (
                  <tr key={row.bidang} className="hover:bg-[#F7FAF9]">
                    <td className="py-3.5 px-6 font-semibold text-[#1E2F2D]">{row.bidang}</td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#1E2F2D]">
                      {row.total}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#516663]">
                      {row.kasiDone}/{row.total}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#516663]">
                      {row.kabidDone}/{row.total}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#C83E3B] font-semibold">
                      {row.kritis}
                    </td>
                    <td className="py-3.5 px-6 min-w-[180px]">
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-2 bg-[#EDF2F1] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#3D5552] rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-[#1E2F2D] w-9 text-right">
                          {pct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Strategic Decision Queue for Director */}
      <section className="bg-white rounded-[22px] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E6EEEC] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#C83E3B]" />
            <div>
              <h2 className="text-sm font-bold text-[#1E2F2D]">
                Daftar Prioritas Agenda Keputusan &amp; Disposisi Direktur ({directorAgenda.length})
              </h2>
              <p className="text-xs text-[#7B8E8B]">
                Pengajuan berstatus Kritis atau memerlukan penetapan kebijakan strategis pimpinan rumah sakit.
              </p>
            </div>
          </div>
        </div>
        <div className="divide-y divide-[#EDF2F1]">
          {directorAgenda.map((item) => (
            <div
              key={item.id}
              onClick={() => onSelectRequest(item)}
              className="px-6 py-4 hover:bg-[#F7FAF9] flex flex-col md:flex-row md:items-center justify-between gap-3 cursor-pointer"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-mono font-bold tabular-nums text-[#3D5552]">
                    {item.id}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#1E2F2D]">{item.instalasi}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#C83E3B] font-medium flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    {item.butuhKebijakanDirektur ? 'Kebijakan Direktur' : 'Prioritas Kritis'}
                  </span>
                </div>
                <p className="text-xs text-[#516663] line-clamp-1">{item.kebutuhan}</p>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <div className="text-right text-xs">
                  <div className="font-semibold text-[#1E2F2D]">
                    {STAGE_META[item.stage].label}
                  </div>
                  <div className="text-[11px] text-[#7B8E8B]">{item.targetAnggaran}</div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectRequest(item);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer whitespace-nowrap"
                >
                  <span>Disposisi</span>
                  <ArrowUpRight className="w-3.5 h-3.5 text-[#F4C74E]" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
