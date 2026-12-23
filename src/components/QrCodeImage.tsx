import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeImageProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
  onDataUrlReady?: (url: string) => void;
}

export const QrCodeImage: React.FC<QrCodeImageProps> = ({
  value,
  size = 200,
  alt = 'QR Code Ekspedisi Surat RSUD',
  className = '',
  onDataUrlReady,
}) => {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#1E2F2D',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!active) return;
        setDataUrl(url);
        if (onDataUrlReady) onDataUrlReady(url);
      })
      .catch(() => {
        if (!active) return;
        setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [value, size, onDataUrlReady]);

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center bg-[#F4F7F6] border border-[#DCE6E4] rounded-xl text-[11px] text-[#667B78] text-center p-3 ${className}`}
      >
        Gagal memuat QR Code
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`bg-[#F4F7F6] rounded-xl animate-pulse ${className}`}
      />
    );
  }

  return (
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`block rounded-xl border border-[#DCE6E4] bg-white ${className}`}
    />
  );
};

export function buildLetterQrUrl(
  mode: 'surat-masuk' | 'surat-terima' | 'surat-serah',
  kode?: string
): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams();
  params.set('mode', mode);
  if (kode) {
    params.set('kode', kode.trim().toUpperCase());
  }
  return `${base}?${params.toString()}`;
}

export function buildBookingQrUrl(): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams();
  params.set('mode', 'booking-ruangan');
  return `${base}?${params.toString()}`;
}

