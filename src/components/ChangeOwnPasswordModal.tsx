import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { UserAccount } from '../types';
import {
  changeOwnPassword,
  formatFirebaseAuthError,
  isCurrentUserPasswordProvider,
  toStaffEmail,
} from '../firebase';

interface ChangeOwnPasswordModalProps {
  open: boolean;
  currentUser: UserAccount;
  onClose: () => void;
  onSuccess?: (newPassword: string) => void | Promise<void>;
}

export const ChangeOwnPasswordModal: React.FC<ChangeOwnPasswordModalProps> = ({
  open,
  currentUser,
  onClose,
  onSuccess,
}) => {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successDone, setSuccessDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setSubmitting(false);
    setErrorMsg(null);
    setSuccessDone(false);
  }, [open]);

  if (!open) return null;

  const canUsePasswordAuth = isCurrentUserPasswordProvider();
  const displayEmail = currentUser.email || toStaffEmail(currentUser.username);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const oldPass = currentPassword.trim();
    const nextPass = newPassword.trim();
    const confirmPass = confirmPassword.trim();

    if (!oldPass) {
      setErrorMsg('Masukkan kata sandi Anda saat ini.');
      return;
    }
    if (nextPass.length < 6) {
      setErrorMsg('Kata sandi baru minimal 6 karakter.');
      return;
    }
    if (nextPass !== confirmPass) {
      setErrorMsg('Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    if (oldPass === nextPass) {
      setErrorMsg('Kata sandi baru harus berbeda dari kata sandi saat ini.');
      return;
    }

    setSubmitting(true);
    try {
      await changeOwnPassword(oldPass, nextPass);
      if (onSuccess) {
        await onSuccess(nextPass);
      }
      setSuccessDone(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setErrorMsg(
          'Kata sandi saat ini salah. Periksa kembali atau hubungi Super Admin / Sekretaris jika lupa.'
        );
      } else {
        setErrorMsg(formatFirebaseAuthError(err).message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1E2F2D]/50">
      <div className="w-full max-w-md bg-white rounded-[22px] shadow-2xl border border-[#DCE6E4] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#3D5552] text-white flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#F4C74E]" />
              <span>Ganti Kata Sandi Mandiri</span>
            </h3>
            <p className="text-[11px] text-[#DCE7E6] mt-0.5 font-mono truncate">
              @{currentUser.username} · {currentUser.namaLengkap}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 text-[#DCE7E6] hover:text-white rounded-lg cursor-pointer disabled:opacity-40"
            aria-label="Tutup jendela ganti kata sandi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6">
          {!canUsePasswordAuth ? (
            <div className="space-y-4">
              <div className="p-4 bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#1E2F2D]">
                  <ShieldCheck className="w-4 h-4 text-[#3D5552]" />
                  <span>Akun Terhubung Google Sign-In (SSO)</span>
                </div>
                <p className="text-xs text-[#516663] leading-relaxed">
                  Akun Anda (<code className="font-mono">{displayEmail}</code>) masuk menggunakan autentikasi Google, sehingga kata sandi dikelola langsung oleh keamanan Akun Google Anda.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer"
                >
                  Tutup
                </button>
                <a
                  href="https://myaccount.google.com/security"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F]"
                >
                  <span>Keamanan Akun Google</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#F4C74E]" />
                </a>
              </div>
            </div>
          ) : successDone ? (
            <div className="space-y-4">
              <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0 mt-0.5" />
                <div className="text-xs text-[#166534] space-y-1">
                  <div className="font-bold">Kata Sandi Berhasil Diperbarui</div>
                  <p className="leading-relaxed">
                    Kata sandi baru untuk akun <strong className="font-mono">@{currentUser.username}</strong> sudah aktif. Sesi kerja Anda tetap berjalan tanpa perlu masuk ulang.
                  </p>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              {errorMsg && (
                <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-xs text-[#991B1B] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Kata Sandi Saat Ini *
                </label>
                <div className="relative">
                  <input
                    type={showCurrent ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    disabled={submitting}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Masukkan kata sandi yang sedang dipakai"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrent((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                    tabIndex={-1}
                  >
                    {showCurrent ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Kata Sandi Baru (minimal 6 karakter) *
                </label>
                <div className="relative">
                  <input
                    type={showNew ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    disabled={submitting}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Masukkan kata sandi baru"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNew((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                    tabIndex={-1}
                  >
                    {showNew ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#516663] mb-1">
                  Konfirmasi Kata Sandi Baru *
                </label>
                <div className="relative">
                  <input
                    type={showConfirm ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    disabled={submitting}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ketik ulang kata sandi baru"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm font-mono bg-[#F7FAF9] border border-[#DCE6E4] rounded-xl focus:outline-none focus:border-[#3D5552] focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7B8E8B] hover:text-[#1E2F2D] cursor-pointer"
                    tabIndex={-1}
                  >
                    {showConfirm ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {confirmPassword.length > 0 && confirmPassword !== newPassword && (
                  <p className="text-[11px] text-[#DC2626] mt-1">
                    Konfirmasi sandi belum cocok dengan kata sandi baru.
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-[#E6EEEC] flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-[#516663] border border-[#DCE6E4] rounded-xl cursor-pointer disabled:opacity-40"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#3D5552] rounded-xl hover:bg-[#2E423F] disabled:opacity-50 cursor-pointer"
                >
                  {submitting && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F4C74E]" />
                  )}
                  <span>
                    {submitting ? 'Menyimpan Sandi…' : 'Simpan Kata Sandi Baru'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
