import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  LogIn,
  Printer,
  QrCode,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  BIDANG_LIST,
  DEFAULT_MASTER_UNITS,
  LETTER_URGENCY_LIST,
  LetterLog,
  LetterUrgency,
  MasterUnit,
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
  completeLetterHandoverInFirestore,
  createLetterLogInFirestore,
  getLetterLogById,
} from '../services/firestoreService';
import { SignaturePad } from './SignaturePad';
import { buildLetterQrUrl, QrCodeImage } from './QrCodeImage';

export type QrKioskMode = 'surat-masuk' | 'surat-terima' | 'surat-serah';

interface LetterQrKioskViewProps {
  initialMode: QrKioskMode;
  initialKode?: string;
  masterUnits?: MasterUnit[];
  onExitToDashboard: () => void;
}

const OTHER_UNIT_VALUE = '__CUSTOM_UNIT__';

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIsoDateId(iso: string | undefined): string {
  if (!iso) return '-';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getUrgencyStyle(urgensi: LetterUrgency): {
  textClass: string;
  surfaceClass: string;
  hint: string;
} {
  if (urgensi === 'Sangat Segera') {
    return {
      textClass: 'text-[#B42318]',
      surfaceClass: 'bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]',
      hint: 'Prioritas cito / segera ditindaklanjuti Direksi',
    };
  }
  if (urgensi === 'Segera') {
    return {
      textClass: 'text-[#A6780E]',
      surfaceClass: 'bg-[#FBF5E6] border-[#EED38A] text-[#9A6F0C]',
      hint: 'Perlu diproses dan diteruskan hari ini',
    };
  }
  return {
    textClass: 'text-[#3D5552]',
    surfaceClass: 'bg-[#F3F7F6] border-[#D5E1DF] text-[#3D5552]',
    hint: 'Surat administrasi rutin / reguler',
  };
}

export const LetterQrKioskView: React.FC<LetterQrKioskViewProps> = ({
  initialMode,
  initialKode = '',
  masterUnits = DEFAULT_MASTER_UNITS,
  onExitToDashboard,
}) => {
  const [activeTab, setActiveTab] = useState<'masuk' | 'serah'>(
    initialMode === 'surat-masuk' ? 'masuk' : 'serah'
  );

  // Kiosk Auth State
  const [authStatus, setAuthStatus] = useState<'checking' | 'ready' | 'needs_login'>('checking');
  const [actorUid, setActorUid] = useState<string>('');
  const [authHint, setAuthHint] = useState<string>('');
  const [anonDisabledWarning, setAnonDisabledWarning] = useState(false);

  // Fallback Staff Login State (only shown if Anonymous Auth is not enabled yet)
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState<string | null>(null);

  // Stage 1: Pengajuan ke Sekretaris
  const [tglMasukSurat, setTglMasukSurat] = useState(todayIsoDate());
  const [namaPengaju, setNamaPengaju] = useState('');
  const [unitPengajuSelect, setUnitPengajuSelect] = useState(
    masterUnits[0]?.namaUnit || DEFAULT_MASTER_UNITS[0].namaUnit
  );
  const [unitPengajuCustom, setUnitPengajuCustom] = useState('');
  const [urgensi, setUrgensi] = useState<LetterUrgency>('Biasa');
  const [perihal, setPerihal] = useState('');
  const [ttdPengaju, setTtdPengaju] = useState('');
  const [submittingStage1, setSubmittingStage1] = useState(false);
  const [stage1Error, setStage1Error] = useState<string | null>(null);
  const [submittedReceipt, setSubmittedReceipt] = useState<LetterLog | null>(null);
  const [receiptQrDataUrl, setReceiptQrDataUrl] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Stage 2: Pemberian dari Sekretaris ke Unit Terkait
  const [lookupCode, setLookupCode] = useState(initialKode.trim().toUpperCase());
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [loadedLetter, setLoadedLetter] = useState<LetterLog | null>(null);

  const [tglDiberikanSurat, setTglDiberikanSurat] = useState(todayIsoDate());
  const [namaPenerima, setNamaPenerima] = useState('');
  const [unitPenerimaSelect, setUnitPenerimaSelect] = useState(
    masterUnits[0]?.namaUnit || DEFAULT_MASTER_UNITS[0].namaUnit
  );
  const [unitPenerimaCustom, setUnitPenerimaCustom] = useState('');
  const [catatanPenyerahan, setCatatanPenyerahan] = useState('');
  const [ttdPenerima, setTtdPenerima] = useState('');
  const [submittingStage2, setSubmittingStage2] = useState(false);
  const [stage2Error, setStage2Error] = useState<string | null>(null);

  const groupedUnits = useMemo(() => {
    const source = masterUnits.length > 0 ? masterUnits : DEFAULT_MASTER_UNITS;
    return BIDANG_LIST.map((bidang) => ({
      bidang,
      units: source.filter((u) => u.bidang === bidang),
    })).filter((g) => g.units.length > 0);
  }, [masterUnits]);

  const initAuth = useCallback(async () => {
    setAuthStatus('checking');
    setLoginErr(null);
    try {
      const res = await ensureQrKioskAuth();
      setActorUid(res.uid);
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

  const handleLookupLetter = useCallback(
    async (codeToSearch: string) => {
      const clean = codeToSearch.trim().toUpperCase();
      if (!clean) {
        setLookupError('Masukkan Kode Antrian surat (contoh: SRT-261220-XXXX).');
        return;
      }
      setLookupBusy(true);
      setLookupError(null);
      setStage2Error(null);
      try {
        const found = await getLetterLogById(clean);
        if (!found) {
          setLoadedLetter(null);
          setLookupError(
            `Kode Antrian "${clean}" tidak ditemukan. Pastikan kode sesuai dengan kartu resi pengajuan.`
          );
          return;
        }
        setLoadedLetter(found);
        setLookupCode(found.kodeAntrian);
        if (found.unitPengaju) {
          const existsInMaster = (masterUnits.length > 0 ? masterUnits : DEFAULT_MASTER_UNITS).some(
            (u) => u.namaUnit === found.unitPengaju
          );
          if (existsInMaster) {
            setUnitPenerimaSelect(found.unitPengaju);
            setUnitPenerimaCustom('');
          }
        }
      } catch (err) {
        setLookupError(
          err instanceof Error
            ? 'Gagal memuat data surat. Pastikan koneksi internet aktif dan sesi QR terhubung.'
            : 'Gagal memuat data surat.'
        );
      } finally {
        setLookupBusy(false);
      }
    },
    [masterUnits]
  );

  // Auto-load letter if ?kode=SRT-... was scanned from a Unique Letter QR
  useEffect(() => {
    if (authStatus === 'ready' && initialKode.trim() && activeTab === 'serah' && !loadedLetter) {
      void handleLookupLetter(initialKode);
    }
  }, [authStatus, initialKode, activeTab, loadedLetter, handleLookupLetter]);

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
      setAuthHint(`Terhubung sebagai ${cred.user.email || 'Akun Google RSUD'}`);
      setAuthStatus('ready');
    } catch (err) {
      setLoginErr(formatFirebaseAuthError(err).message);
    } finally {
      setLoginBusy(false);
    }
  };

  const handleSubmitStage1 = async (e: React.FormEvent) => {
    e.preventDefault();
    setStage1Error(null);
    const resolvedUnit =
      unitPengajuSelect === OTHER_UNIT_VALUE
        ? unitPengajuCustom.trim()
        : unitPengajuSelect.trim();

    if (!tglMasukSurat) {
      setStage1Error('Tanggal Masuk Surat wajib diisi.');
      return;
    }
    if (namaPengaju.trim().length < 2) {
      setStage1Error('Nama yang mengajukan wajib diisi (minimal 2 karakter).');
      return;
    }
    if (resolvedUnit.length < 2) {
      setStage1Error('Unit pengaju wajib dipilih atau diisi.');
      return;
    }
    if (!ttdPengaju) {
      setStage1Error('Tanda tangan digital pengaju wajib dibubuhkan sebagai bukti validasi.');
      return;
    }
    if (!actorUid) {
      setStage1Error('Sesi QR belum siap. Muat ulang halaman atau masuk dengan akun RSUD.');
      return;
    }

    setSubmittingStage1(true);
    try {
      const created = await createLetterLogInFirestore(
        {
          tglMasukSurat,
          namaPengaju: namaPengaju.trim(),
          unitPengaju: resolvedUnit,
          urgensi,
          perihal: perihal.trim(),
          ttdPengajuDataUrl: ttdPengaju,
        },
        actorUid,
        masterUnits
      );
      setSubmittedReceipt(created);
    } catch (err) {
      setStage1Error(
        err instanceof Error
          ? `Gagal menyimpan pengajuan surat: ${err.message.slice(0, 180)}`
          : 'Gagal menyimpan pengajuan surat ke database.'
      );
    } finally {
      setSubmittingStage1(false);
    }
  };

  const handleSubmitStage2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loadedLetter) return;
    setStage2Error(null);

    const resolvedUnit =
      unitPenerimaSelect === OTHER_UNIT_VALUE
        ? unitPenerimaCustom.trim()
        : unitPenerimaSelect.trim();

    if (!tglDiberikanSurat) {
      setStage2Error('Tanggal diberikan surat wajib diisi.');
      return;
    }
    if (namaPenerima.trim().length < 2) {
      setStage2Error('Nama penerima surat wajib diisi (minimal 2 karakter).');
      return;
    }
    if (resolvedUnit.length < 2) {
      setStage2Error('Unit penerima wajib dipilih atau diisi.');
      return;
    }
    if (!ttdPenerima) {
      setStage2Error('Tanda tangan digital penerima wajib dibubuhkan sebagai bukti validasi.');
      return;
    }
    if (!actorUid) {
      setStage2Error('Sesi QR belum siap.');
      return;
    }

    setSubmittingStage2(true);
    try {
      const updated = await completeLetterHandoverInFirestore(
        loadedLetter,
        {
          tglDiberikanSurat,
          namaPenerima: namaPenerima.trim(),
          unitPenerima: resolvedUnit,
          catatanPenyerahan: catatanPenyerahan.trim(),
          ttdPenerimaDataUrl: ttdPenerima,
        },
        actorUid,
        masterUnits
      );
      setLoadedLetter(updated);
    } catch (err) {
      setStage2Error(
        err instanceof Error
          ? `Gagal menyimpan bukti serah-terima: ${err.message.slice(0, 180)}`
          : 'Gagal menyimpan bukti serah-terima.'
      );
    } finally {
      setSubmittingStage2(false);
    }
  };

  const resetStage1Form = () => {
    setSubmittedReceipt(null);
    setTglMasukSurat(todayIsoDate());
    setNamaPengaju('');
    setUrgensi('Biasa');
    setPerihal('');
    setTtdPengaju('');
    setStage1Error(null);
    setCopiedCode(false);
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQr = (kode: string) => {
    if (!receiptQrDataUrl) return;
    const link = document.createElement('a');
    link.href = receiptQrDataUrl;
    link.download = `QR-${kode}.png`;
    link.click();
  };

  return (
    <div className="min-h-screen bg-[#DCE7E6] py-5 px-3 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-4">
        {/* Top Compact Brand Header */}
        <header className="bg-[#3D5552] text-white rounded-2xl px-5 py-4 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#2E423F] border border-white/10 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5 text-[#F4C74E]" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display font-bold text-sm sm:text-base tracking-tight text-white truncate">
                Ekspedisi Arsip Surat RSUD
              </h1>
              <p className="text-[11px] text-[#C8DAD7] truncate">
                Formulir QR Meja Sekretaris · Kode Antrian &amp; TTD Digital
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitToDashboard}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#2E423F] hover:bg-[#243432] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#F4C74E]" />
            <span className="hidden sm:inline">Dasbor Utama</span>
            <span className="sm:hidden">Dasbor</span>
          </button>
        </header>

        {/* Segmented Mode Switcher */}
        <div className="bg-white border border-[#DCE6E4] rounded-2xl p-1.5 grid grid-cols-2 gap-1.5 no-print">
          <button
            type="button"
            onClick={() => {
              setActiveTab('masuk');
              setStage1Error(null);
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'masuk'
                ? 'bg-[#3D5552] text-white shadow-xs'
                : 'text-[#516663] hover:text-[#1E2F2D] hover:bg-[#F3F7F6]'
            }`}
          >
            1. Pengajuan ke Sekretaris
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('serah');
              setStage2Error(null);
            }}
            className={`py-2.5 px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === 'serah'
                ? 'bg-[#3D5552] text-white shadow-xs'
                : 'text-[#516663] hover:text-[#1E2F2D] hover:bg-[#F3F7F6]'
            }`}
          >
            2. Terima dari Sekretaris
          </button>
        </div>

        {/* Auth Loading State */}
        {authStatus === 'checking' && (
          <div className="bg-white border border-[#DCE6E4] rounded-2xl p-8 text-center space-y-3">
            <div className="w-9 h-9 mx-auto rounded-full border-2 border-[#3D5552] border-t-transparent animate-spin" />
            <p className="text-sm font-semibold text-[#1E2F2D]">
              Menyiapkan formulir QR Ekspedisi Surat...
            </p>
            <p className="text-xs text-[#667B78]">
              Menghubungkan sesi aman ke basis data RSUD.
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
                    pegawai dapat scan QR tanpa login.
                  </p>
                )}
              </div>
            </div>

            <form onSubmit={handleFallbackPasswordLogin} className="space-y-3 pt-2 border-t border-[#EDF2F1]">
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
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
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
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={loginBusy}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4 text-[#F4C74E]" />
                  <span>{loginBusy ? 'Memverifikasi...' : 'Masuk & Lanjutkan Form QR'}</span>
                </button>
                <button
                  type="button"
                  disabled={loginBusy}
                  onClick={() => void handleFallbackGoogleLogin()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] border border-[#D5E1DF] rounded-xl cursor-pointer whitespace-nowrap"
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
            {/* TAB 1: PENGAJUAN KE SEKRETARIS */}
            {activeTab === 'masuk' && (
              <>
                {submittedReceipt ? (
                  <section className="bg-white border border-[#DCE6E4] rounded-2xl p-5 sm:p-6 space-y-5">
                    <div className="flex items-start justify-between gap-3 border-b border-[#EDF2F1] pb-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-[#217A5A]">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Pengajuan Surat Tercatat &amp; Tervalidasi</span>
                        </div>
                        <h2 className="font-display font-bold text-lg text-[#1E2F2D] mt-1">
                          Kartu Resi Ekspedisi Surat RSUD
                        </h2>
                        <p className="text-xs text-[#667B78] mt-0.5">
                          Tunjukkan Kode Antrian atau QR ini kepada Sekretaris saat serah-terima surat.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] rounded-xl cursor-pointer whitespace-nowrap shrink-0 no-print"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Cetak</span>
                      </button>
                    </div>

                    {/* Queue Code + Urgency + Unique Letter QR */}
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-5 items-center bg-[#F7FAF9] border border-[#DCE6E4] rounded-2xl p-4 sm:p-5">
                      <div className="space-y-3">
                        <div>
                          <div className="text-[11px] font-semibold text-[#667B78]">
                            Kode Antrian Otomatis
                          </div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-tight text-[#1E2F2D]">
                              {submittedReceipt.kodeAntrian}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(submittedReceipt.kodeAntrian)}
                              className="p-2 rounded-lg bg-white border border-[#D5E1DF] text-[#3D5552] hover:border-[#CA9A24] cursor-pointer no-print"
                              title="Salin kode antrian"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                          </div>
                          {copiedCode && (
                            <div className="text-[11px] font-semibold text-[#217A5A] mt-0.5">
                              Kode antrian disalin ke papan klip.
                            </div>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#E3ECEA]">
                          <div>
                            <div className="text-[#667B78]">Urgensi Surat</div>
                            <div
                              className={`font-bold mt-0.5 ${
                                getUrgencyStyle(submittedReceipt.urgensi).textClass
                              }`}
                            >
                              {submittedReceipt.urgensi}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#667B78]">Tgl Masuk Surat</div>
                            <div className="font-mono tabular-nums font-semibold text-[#1E2F2D] mt-0.5">
                              {formatIsoDateId(submittedReceipt.tglMasukSurat)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#667B78]">Nama Pengaju</div>
                            <div className="font-semibold text-[#1E2F2D] mt-0.5">
                              {submittedReceipt.namaPengaju}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#667B78]">Unit Asal</div>
                            <div className="font-semibold text-[#1E2F2D] mt-0.5">
                              {submittedReceipt.unitPengaju}
                            </div>
                          </div>
                        </div>

                        {submittedReceipt.perihal && (
                          <div className="text-xs pt-2 border-t border-[#E3ECEA]">
                            <span className="text-[#667B78]">Perihal / No. Surat: </span>
                            <span className="font-medium text-[#1E2F2D]">
                              {submittedReceipt.perihal}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col items-center gap-2">
                        <QrCodeImage
                          value={buildLetterQrUrl('surat-serah', submittedReceipt.kodeAntrian)}
                          size={156}
                          alt={`QR Unik Surat ${submittedReceipt.kodeAntrian}`}
                          onDataUrlReady={setReceiptQrDataUrl}
                        />
                        <div className="text-[11px] text-[#516663] text-center font-medium">
                          QR Unik Serah-Terima Surat
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadQr(submittedReceipt.kodeAntrian)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3D5552] hover:text-[#1E2F2D] cursor-pointer no-print"
                        >
                          <Download className="w-3.5 h-3.5 text-[#CA9A24]" />
                          <span>Unduh QR PNG</span>
                        </button>
                      </div>
                    </div>

                    {/* Signature Proof Preview */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-[#EDF2F1] pt-4">
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-[#1E2F2D]">
                          Bukti Tanda Tangan Pengaju
                        </div>
                        <div className="text-[11px] text-[#667B78] font-mono tabular-nums">
                          Tercatat: {submittedReceipt.submittedAtLabel} · Status: Diajukan ke Sekretaris
                        </div>
                      </div>
                      <img
                        src={submittedReceipt.ttdPengajuDataUrl}
                        alt="TTD Digital Pengaju"
                        className="h-16 w-44 object-contain rounded-lg border border-[#DCE6E4] bg-white p-1"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#EDF2F1] no-print">
                      <button
                        type="button"
                        onClick={resetStage1Form}
                        className="px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] rounded-xl cursor-pointer whitespace-nowrap"
                      >
                        Ajukan Surat Baru Lainnya
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setLoadedLetter(submittedReceipt);
                          setLookupCode(submittedReceipt.kodeAntrian);
                          setActiveTab('serah');
                        }}
                        className="px-4 py-2.5 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] border border-[#D5E1DF] rounded-xl cursor-pointer whitespace-nowrap"
                      >
                        Buka Tahap Serah-Terima Surat Ini
                      </button>
                    </div>
                  </section>
                ) : (
                  <form
                    onSubmit={handleSubmitStage1}
                    className="bg-white border border-[#DCE6E4] rounded-2xl p-5 sm:p-6 space-y-5"
                  >
                    <div className="border-b border-[#EDF2F1] pb-3.5">
                      <h2 className="font-display font-bold text-base sm:text-lg text-[#1E2F2D]">
                        Pengajuan Surat ke Sekretaris
                      </h2>
                      <p className="text-xs text-[#667B78] mt-0.5">
                        Lengkapi data surat masuk, pilih tingkat urgensi, dan bubuhkan tanda tangan digital. Kode antrian terbit otomatis.
                      </p>
                    </div>

                    {stage1Error && (
                      <div className="p-3.5 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-xs font-medium text-[#B42318]">
                        {stage1Error}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="qr-tgl-masuk"
                          className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                        >
                          1. Tanggal Masuk Surat <span className="text-[#C83E3B]">*</span>
                        </label>
                        <input
                          id="qr-tgl-masuk"
                          type="date"
                          required
                          value={tglMasukSurat}
                          onChange={(e) => setTglMasukSurat(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="qr-nama-pengaju"
                          className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                        >
                          2. Nama yang Mengajukan <span className="text-[#C83E3B]">*</span>
                        </label>
                        <input
                          id="qr-nama-pengaju"
                          type="text"
                          required
                          maxLength={120}
                          value={namaPengaju}
                          onChange={(e) => setNamaPengaju(e.target.value)}
                          placeholder="Nama lengkap pegawai pengaju"
                          className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="qr-unit-pengaju"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        3. Unit Pengaju <span className="text-[#C83E3B]">*</span>
                      </label>
                      <select
                        id="qr-unit-pengaju"
                        value={unitPengajuSelect}
                        onChange={(e) => setUnitPengajuSelect(e.target.value)}
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      >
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
                          Unit / Instalasi / Pihak Eksternal Lainnya...
                        </option>
                      </select>

                      {unitPengajuSelect === OTHER_UNIT_VALUE && (
                        <input
                          type="text"
                          required
                          maxLength={120}
                          value={unitPengajuCustom}
                          onChange={(e) => setUnitPengajuCustom(e.target.value)}
                          placeholder="Ketik nama unit / instalasi pengaju"
                          className="mt-2 w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                        />
                      )}
                    </div>

                    {/* 4. Urgensi Surat */}
                    <div>
                      <div className="block text-xs font-semibold text-[#1E2F2D] mb-1.5">
                        4. Urgensi Surat <span className="text-[#C83E3B]">*</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {LETTER_URGENCY_LIST.map((lvl) => {
                          const active = urgensi === lvl;
                          const style = getUrgencyStyle(lvl);
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setUrgensi(lvl)}
                              className={`py-2.5 px-2.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer text-center ${
                                active
                                  ? `${style.surfaceClass} ring-2 ring-[#3D5552]/25`
                                  : 'bg-[#F7FAF9] border-[#D5E1DF] text-[#516663] hover:text-[#1E2F2D]'
                              }`}
                            >
                              {lvl}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-[#667B78] mt-1.5">
                        {getUrgencyStyle(urgensi).hint}
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="qr-perihal"
                        className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                      >
                        Perihal / Nomor Surat Fisik{' '}
                        <span className="font-normal text-[#667B78]">(Opsional)</span>
                      </label>
                      <input
                        id="qr-perihal"
                        type="text"
                        maxLength={300}
                        value={perihal}
                        onChange={(e) => setPerihal(e.target.value)}
                        placeholder="Ringkasan singkat isi atau nomor surat agar mudah dicari"
                        className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    </div>

                    <SignaturePad
                      label="Tanda Tangan Digital Pengaju"
                      helperText="TTD + Kode Antrian otomatis menjadi bukti resmi pengajuan ke Sekretaris."
                      value={ttdPengaju}
                      onChange={setTtdPengaju}
                      disabled={submittingStage1}
                    />

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#EDF2F1]">
                      <div className="text-[11px] text-[#667B78] flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#217A5A] shrink-0" />
                        <span>{authHint}</span>
                      </div>
                      <button
                        type="submit"
                        disabled={submittingStage1}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Send className="w-4 h-4 text-[#F4C74E]" />
                        <span>
                          {submittingStage1
                            ? 'Menyimpan & Menerbitkan Kode...'
                            : 'Kirim & Terbitkan Kode Antrian'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}

            {/* TAB 2: PEMBERIAN DARI SEKRETARIS KE UNIT TERKAIT */}
            {activeTab === 'serah' && (
              <div className="space-y-4">
                {/* Lookup Bar */}
                <div className="bg-white border border-[#DCE6E4] rounded-2xl p-5 space-y-3 no-print">
                  <div>
                    <h2 className="font-display font-bold text-base text-[#1E2F2D]">
                      Pemberian Surat dari Sekretaris ke Unit Terkait
                    </h2>
                    <p className="text-xs text-[#667B78] mt-0.5">
                      Pindai QR Unik surat atau masukkan Kode Antrian surat yang akan diterima.
                    </p>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleLookupLetter(lookupCode);
                    }}
                    className="flex flex-col sm:flex-row gap-2.5"
                  >
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-[#7A908D] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={lookupCode}
                        onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
                        placeholder="Masukkan Kode Antrian (contoh: SRT-261220-XXXX)"
                        className="w-full pl-10 pr-3.5 py-2.5 text-sm font-mono uppercase bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={lookupBusy}
                      className="px-4 py-2.5 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl cursor-pointer whitespace-nowrap"
                    >
                      {lookupBusy ? 'Mencari...' : 'Muat Data Surat'}
                    </button>
                  </form>
                  {lookupError && (
                    <div className="p-3 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-xs font-medium text-[#B42318]">
                      {lookupError}
                    </div>
                  )}
                </div>

                {/* Loaded Letter Card & Stage 2 Form or Completed Proof */}
                {loadedLetter && (
                  <section className="bg-white border border-[#DCE6E4] rounded-2xl p-5 sm:p-6 space-y-5">
                    {/* Stage 1 Reference Header */}
                    <div className="bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3ECEA] pb-2.5">
                        <div className="flex items-center gap-2.5 text-xs">
                          <span className="font-mono tabular-nums font-bold text-sm text-[#1E2F2D]">
                            {loadedLetter.kodeAntrian}
                          </span>
                          <span aria-hidden="true" className="text-[#9FB2AF]">
                            ·
                          </span>
                          <span
                            className={`font-bold ${
                              getUrgencyStyle(loadedLetter.urgensi).textClass
                            }`}
                          >
                            Urgensi {loadedLetter.urgensi}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-semibold ${
                            loadedLetter.status === 'DISERAHKAN_KE_UNIT'
                              ? 'text-[#217A5A]'
                              : 'text-[#A6780E]'
                          }`}
                        >
                          {loadedLetter.status === 'DISERAHKAN_KE_UNIT'
                            ? 'Sudah Diserahkan ke Unit'
                            : 'Menunggu Serah-Terima Unit'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <div className="text-[#667B78]">Tgl Masuk Surat</div>
                          <div className="font-mono tabular-nums font-semibold text-[#1E2F2D] mt-0.5">
                            {formatIsoDateId(loadedLetter.tglMasukSurat)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#667B78]">Diajukan Oleh</div>
                          <div className="font-semibold text-[#1E2F2D] mt-0.5">
                            {loadedLetter.namaPengaju}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#667B78]">Unit Pengaju</div>
                          <div className="font-semibold text-[#1E2F2D] mt-0.5">
                            {loadedLetter.unitPengaju}
                          </div>
                        </div>
                      </div>

                      {loadedLetter.perihal && (
                        <div className="text-xs text-[#3D5552] pt-1">
                          <span className="text-[#667B78]">Perihal: </span>
                          {loadedLetter.perihal}
                        </div>
                      )}
                    </div>

                    {/* Completed Receipt if ALREADY handed over */}
                    {loadedLetter.status === 'DISERAHKAN_KE_UNIT' ? (
                      <div className="space-y-4">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#217A5A]">
                            <FileCheck2 className="w-4 h-4" />
                            <span>Bukti Validasi Serah-Terima Surat Lengkap</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#3D5552] bg-[#F3F7F6] hover:bg-[#E7EFEE] rounded-lg cursor-pointer no-print"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Cetak Bukti</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs border-y border-[#EDF2F1] py-3.5">
                          <div>
                            <div className="text-[#667B78]">Tgl Diberikan Surat</div>
                            <div className="font-mono tabular-nums font-semibold text-[#1E2F2D] mt-0.5">
                              {formatIsoDateId(loadedLetter.tglDiberikanSurat)}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#667B78]">Nama Penerima</div>
                            <div className="font-semibold text-[#1E2F2D] mt-0.5">
                              {loadedLetter.namaPenerima}
                            </div>
                          </div>
                          <div>
                            <div className="text-[#667B78]">Unit Penerima</div>
                            <div className="font-semibold text-[#1E2F2D] mt-0.5">
                              {loadedLetter.unitPenerima}
                            </div>
                          </div>
                        </div>

                        {loadedLetter.catatanPenyerahan && (
                          <div className="text-xs text-[#3D5552]">
                            <span className="text-[#667B78]">Catatan Serah-Terima: </span>
                            {loadedLetter.catatanPenyerahan}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="p-3.5 rounded-xl border border-[#DCE6E4] bg-[#FBFDFC] space-y-2">
                            <div className="text-[11px] font-semibold text-[#516663]">
                              TTD Pengaju · {loadedLetter.namaPengaju}
                            </div>
                            <img
                              src={loadedLetter.ttdPengajuDataUrl}
                              alt="TTD Pengaju"
                              className="h-20 w-full object-contain bg-white rounded-lg border border-[#E6EFED]"
                            />
                            <div className="text-[11px] font-mono tabular-nums text-[#667B78]">
                              {loadedLetter.submittedAtLabel}
                            </div>
                          </div>
                          <div className="p-3.5 rounded-xl border border-[#DCE6E4] bg-[#FBFDFC] space-y-2">
                            <div className="text-[11px] font-semibold text-[#516663]">
                              TTD Penerima · {loadedLetter.namaPenerima}
                            </div>
                            {loadedLetter.ttdPenerimaDataUrl && (
                              <img
                                src={loadedLetter.ttdPenerimaDataUrl}
                                alt="TTD Penerima"
                                className="h-20 w-full object-contain bg-white rounded-lg border border-[#E6EFED]"
                              />
                            )}
                            <div className="text-[11px] font-mono tabular-nums text-[#667B78]">
                              {loadedLetter.handedOverAtLabel}
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Active Stage 2 Form */
                      <form onSubmit={handleSubmitStage2} className="space-y-4">
                        {stage2Error && (
                          <div className="p-3.5 rounded-xl bg-[#FEF3F2] border border-[#FECDCA] text-xs font-medium text-[#B42318]">
                            {stage2Error}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div>
                            <label
                              htmlFor="qr-tgl-diberikan"
                              className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                            >
                              1. Tanggal Diberikan Surat <span className="text-[#C83E3B]">*</span>
                            </label>
                            <input
                              id="qr-tgl-diberikan"
                              type="date"
                              required
                              value={tglDiberikanSurat}
                              onChange={(e) => setTglDiberikanSurat(e.target.value)}
                              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="qr-nama-penerima"
                              className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                            >
                              2. Nama Penerima <span className="text-[#C83E3B]">*</span>
                            </label>
                            <input
                              id="qr-nama-penerima"
                              type="text"
                              required
                              maxLength={120}
                              value={namaPenerima}
                              onChange={(e) => setNamaPenerima(e.target.value)}
                              placeholder="Nama lengkap penerima di unit terkait"
                              className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="qr-unit-penerima"
                            className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                          >
                            3. Unit Penerima <span className="text-[#C83E3B]">*</span>
                          </label>
                          <select
                            id="qr-unit-penerima"
                            value={unitPenerimaSelect}
                            onChange={(e) => setUnitPenerimaSelect(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                          >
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
                              Unit / Instalasi / Pihak Eksternal Lainnya...
                            </option>
                          </select>

                          {unitPenerimaSelect === OTHER_UNIT_VALUE && (
                            <input
                              type="text"
                              required
                              maxLength={120}
                              value={unitPenerimaCustom}
                              onChange={(e) => setUnitPenerimaCustom(e.target.value)}
                              placeholder="Ketik nama unit penerima surat"
                              className="mt-2 w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                            />
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="qr-catatan-serah"
                            className="block text-xs font-semibold text-[#1E2F2D] mb-1.5"
                          >
                            Catatan Serah-Terima{' '}
                            <span className="font-normal text-[#667B78]">(Opsional)</span>
                          </label>
                          <input
                            id="qr-catatan-serah"
                            type="text"
                            maxLength={500}
                            value={catatanPenyerahan}
                            onChange={(e) => setCatatanPenyerahan(e.target.value)}
                            placeholder="Contoh: Disposisi Direktur asli diterima 2 lembar"
                            className="w-full px-3.5 py-2.5 text-sm bg-[#F7FAF9] border border-[#D5E1DF] rounded-xl text-[#1E2F2D] focus:outline-none focus:border-[#3D5552]"
                          />
                        </div>

                        <SignaturePad
                          label="Tanda Tangan Digital Penerima Surat"
                          helperText="Setelah dikonfirmasi, status surat terkunci sebagai Diserahkan ke Unit."
                          value={ttdPenerima}
                          onChange={setTtdPenerima}
                          disabled={submittingStage2}
                        />

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#EDF2F1]">
                          <div className="text-[11px] text-[#667B78] flex items-center gap-1.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#217A5A] shrink-0" />
                            <span>Terikat ke kode {loadedLetter.kodeAntrian}</span>
                          </div>
                          <button
                            type="submit"
                            disabled={submittingStage2}
                            className="inline-flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold text-white bg-[#3D5552] hover:bg-[#2E423F] disabled:opacity-60 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-4 h-4 text-[#F4C74E]" />
                            <span>
                              {submittingStage2
                                ? 'Menyimpan Bukti Terima...'
                                : 'Konfirmasi Terima Surat & Simpan TTD'}
                            </span>
                          </button>
                        </div>
                      </form>
                    )}
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
