import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine } from 'lucide-react';

interface SignaturePadProps {
  label: string;
  helperText?: string;
  value: string;
  onChange: (dataUrl: string) => void;
  disabled?: boolean;
}

const CANVAS_WIDTH = 520;
const CANVAS_HEIGHT = 176;
const MAX_DATA_URL_LEN = 42000;

export const SignaturePad: React.FC<SignaturePadProps> = ({
  label,
  helperText,
  value,
  onChange,
  disabled = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const hasStrokeRef = useRef(Boolean(value));
  const [hasStroke, setHasStroke] = useState(Boolean(value));

  const paintWhiteBackground = (ctx: CanvasRenderingContext2D) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    paintWhiteBackground(ctx);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#1E2F2D';

    if (value) {
      const img = new Image();
      img.onload = () => {
        paintWhiteBackground(ctx);
        ctx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      };
      img.src = value;
      hasStrokeRef.current = true;
      setHasStroke(true);
    } else {
      hasStrokeRef.current = false;
      setHasStroke(false);
    }
  }, [value === '']);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = CANVAS_WIDTH / rect.width;
    const scaleY = CANVAS_HEIGHT / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const exportCompactSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas || !hasStrokeRef.current) return;

    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > MAX_DATA_URL_LEN) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    }
    if (dataUrl.length > MAX_DATA_URL_LEN) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.5);
    }
    onChange(dataUrl);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getCoords(e);
    isDrawingRef.current = true;
    hasStrokeRef.current = true;
    setHasStroke(true);

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#1E2F2D';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || disabled) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoords(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const finishStroke = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    exportCompactSignature();
  };

  const handleClear = () => {
    if (disabled) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      paintWhiteBackground(ctx);
    }
    hasStrokeRef.current = false;
    setHasStroke(false);
    onChange('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-[#1E2F2D] flex items-center gap-1.5">
          <PenLine className="w-3.5 h-3.5 text-[#CA9A24]" />
          <span>{label}</span>
          <span className="text-[#C83E3B]">*</span>
        </label>
        <button
          type="button"
          onClick={handleClear}
          disabled={disabled || !hasStroke}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#516663] hover:text-[#1E2F2D] bg-[#F4F7F6] hover:bg-[#E7EFEE] disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Eraser className="w-3.5 h-3.5" />
          <span>Hapus TTD</span>
        </button>
      </div>

      <div className="relative rounded-xl border border-[#CEDBD9] bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className={`w-full h-[148px] sm:h-[168px] block touch-none select-none ${
            disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-crosshair'
          }`}
        />

        {/* Subtle guide baseline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 bottom-6 border-b border-dashed border-[#D2DFDD]"
        />
        {!hasStroke && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#8FA4A1] px-4 text-center"
          >
            Tanda tangan langsung dengan jari atau mouse di area ini
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px] text-[#667B78]">
        <span>{helperText || 'Bukti validasi sah untuk arsip ekspedisi surat RSUD.'}</span>
        <span
          className={`font-semibold whitespace-nowrap ${
            hasStroke ? 'text-[#217A5A]' : 'text-[#8FA4A1]'
          }`}
        >
          {hasStroke ? 'TTD terekam' : 'Belum ditandatangani'}
        </span>
      </div>
    </div>
  );
};
