import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Download, ZoomIn, ZoomOut } from 'lucide-react';

interface ReceiptViewerModalProps {
  isOpen: boolean;
  onClose: () => void;
  receiptUrl: string | null;
  description: string;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;

interface TransformState {
  scale: number;
  x: number;
  y: number;
}

function getTouchDistance(t1: Touch, t2: Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function getTouchMidpoint(t1: Touch, t2: Touch): { x: number; y: number } {
  return {
    x: (t1.clientX + t2.clientX) / 2,
    y: (t1.clientY + t2.clientY) / 2,
  };
}

export const ReceiptViewerModal: React.FC<ReceiptViewerModalProps> = ({
  isOpen,
  onClose,
  receiptUrl,
  description,
}) => {
  const [transform, setTransform] = useState<TransformState>({ scale: 1, x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const transformRef = useRef<TransformState>({ scale: 1, x: 0, y: 0 });

  // Active gesture state stored in refs for smooth 60fps updates
  const pinchRef = useRef<{
    startDist: number;
    startScale: number;
    startX: number;
    startY: number;
    midX: number;
    midY: number;
  } | null>(null);

  const panRef = useRef<{
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const mouseDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });

  const clampTransform = useCallback((scale: number, x: number, y: number): TransformState => {
    const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
    if (nextScale <= 1.01) {
      return { scale: 1, x: 0, y: 0 };
    }

    const container = containerRef.current;
    const img = imgRef.current;
    if (!container || !img) {
      return { scale: nextScale, x, y };
    }

    const cw = container.clientWidth;
    const ch = container.clientHeight;
    const iw = img.offsetWidth;
    const ih = img.offsetHeight;

    const maxX = Math.max(0, (iw * nextScale - cw) / 2);
    const maxY = Math.max(0, (ih * nextScale - ch) / 2);

    return {
      scale: nextScale,
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  }, []);

  const applyTransform = useCallback(
    (scale: number, x: number, y: number) => {
      const clamped = clampTransform(scale, x, y);
      transformRef.current = clamped;
      setTransform(clamped);
    },
    [clampTransform]
  );

  const zoomAtPoint = useCallback(
    (targetScale: number, clientX?: number, clientY?: number) => {
      const curr = transformRef.current;
      const clampedScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, targetScale));
      if (clampedScale <= 1.01) {
        applyTransform(1, 0, 0);
        return;
      }

      const container = containerRef.current;
      if (!container || clientX === undefined || clientY === undefined) {
        const ratio = clampedScale / curr.scale;
        applyTransform(clampedScale, curr.x * ratio, curr.y * ratio);
        return;
      }

      const rect = container.getBoundingClientRect();
      const px = clientX - (rect.left + rect.width / 2);
      const py = clientY - (rect.top + rect.height / 2);
      const ratio = clampedScale / curr.scale;
      const nextX = px - (px - curr.x) * ratio;
      const nextY = py - (py - curr.y) * ratio;
      applyTransform(clampedScale, nextX, nextY);
    },
    [applyTransform]
  );

  // Reset zoom whenever modal opens/closes or image changes
  useEffect(() => {
    transformRef.current = { scale: 1, x: 0, y: 0 };
    setTransform({ scale: 1, x: 0, y: 0 });
    setIsInteracting(false);
    pinchRef.current = null;
    panRef.current = null;
    mouseDragRef.current = null;
  }, [isOpen, receiptUrl]);

  // Attach non-passive touch & wheel listeners so pinch-to-zoom works reliably on mobile
  useEffect(() => {
    if (!isOpen || !receiptUrl) return;
    const el = containerRef.current;
    if (!el) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        setIsInteracting(true);
        panRef.current = null;
        const rect = el.getBoundingClientRect();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
        pinchRef.current = {
          startDist: dist || 1,
          startScale: transformRef.current.scale,
          startX: transformRef.current.x,
          startY: transformRef.current.y,
          midX: mid.x - (rect.left + rect.width / 2),
          midY: mid.y - (rect.top + rect.height / 2),
        };
      } else if (e.touches.length === 1) {
        const touch = e.touches[0];
        const now = Date.now();
        const prevTap = lastTapRef.current;
        const tapDist = Math.hypot(touch.clientX - prevTap.x, touch.clientY - prevTap.y);

        // Double-tap to zoom in/out
        if (now - prevTap.time < 280 && tapDist < 32) {
          e.preventDefault();
          lastTapRef.current = { time: 0, x: 0, y: 0 };
          setIsInteracting(false);
          if (transformRef.current.scale > 1.05) {
            applyTransform(1, 0, 0);
          } else {
            zoomAtPoint(DOUBLE_TAP_SCALE, touch.clientX, touch.clientY);
          }
          return;
        }

        lastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };

        if (transformRef.current.scale > 1.01) {
          e.preventDefault();
          setIsInteracting(true);
          panRef.current = {
            startClientX: touch.clientX,
            startClientY: touch.clientY,
            startX: transformRef.current.x,
            startY: transformRef.current.y,
          };
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault();
        const p = pinchRef.current;
        const rect = el.getBoundingClientRect();
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        const mid = getTouchMidpoint(e.touches[0], e.touches[1]);
        const currentMidX = mid.x - (rect.left + rect.width / 2);
        const currentMidY = mid.y - (rect.top + rect.height / 2);

        const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, p.startScale * (dist / p.startDist)));
        const ratio = nextScale / p.startScale;
        const nextX = currentMidX - (p.midX - p.startX) * ratio;
        const nextY = currentMidY - (p.midY - p.startY) * ratio;

        applyTransform(nextScale, nextX, nextY);
      } else if (e.touches.length === 1 && panRef.current && transformRef.current.scale > 1.01) {
        e.preventDefault();
        const pan = panRef.current;
        const touch = e.touches[0];
        const dx = touch.clientX - pan.startClientX;
        const dy = touch.clientY - pan.startClientY;
        applyTransform(transformRef.current.scale, pan.startX + dx, pan.startY + dy);
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchRef.current = null;
      }
      if (e.touches.length === 1 && transformRef.current.scale > 1.01) {
        // Seamlessly continue panning with remaining finger
        const touch = e.touches[0];
        panRef.current = {
          startClientX: touch.clientX,
          startClientY: touch.clientY,
          startX: transformRef.current.x,
          startY: transformRef.current.y,
        };
      } else {
        panRef.current = null;
        setIsInteracting(false);
        if (transformRef.current.scale <= 1.01) {
          applyTransform(1, 0, 0);
        }
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      zoomAtPoint(transformRef.current.scale * factor, e.clientX, e.clientY);
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: false });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd);
    el.addEventListener('touchcancel', handleTouchEnd);
    el.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('wheel', handleWheel);
    };
  }, [isOpen, receiptUrl, applyTransform, zoomAtPoint]);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (transformRef.current.scale <= 1.01) return;
    e.preventDefault();
    setIsInteracting(true);
    mouseDragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: transformRef.current.x,
      startY: transformRef.current.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!mouseDragRef.current) return;
    const d = mouseDragRef.current;
    applyTransform(
      transformRef.current.scale,
      d.startX + (e.clientX - d.startClientX),
      d.startY + (e.clientY - d.startClientY)
    );
  };

  const handleMouseUp = () => {
    if (mouseDragRef.current) {
      mouseDragRef.current = null;
      setIsInteracting(false);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (transformRef.current.scale > 1.05) {
      applyTransform(1, 0, 0);
    } else {
      zoomAtPoint(DOUBLE_TAP_SCALE, e.clientX, e.clientY);
    }
  };

  if (!isOpen || !receiptUrl) return null;

  const isZoomed = transform.scale > 1.01;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-[#132238] rounded-3xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 dark:border-[#223d66] transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1626]">
          <div className="min-w-0 pr-2">
            <h3 className="font-extrabold text-slate-800 dark:text-slate-100 text-sm truncate max-w-[280px]">
              Comprovante: {description}
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Nota Fiscal / Comprovante</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          ref={containerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onDoubleClick={handleDoubleClick}
          className={`p-4 bg-slate-900 flex items-center justify-center max-h-[70vh] overflow-hidden touch-none select-none ${
            isZoomed ? (isInteracting ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-zoom-in'
          }`}
        >
          <img
            ref={imgRef}
            src={receiptUrl}
            alt={`Comprovante de ${description}`}
            draggable={false}
            style={{
              transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
              transformOrigin: 'center center',
            }}
            className={`max-h-[65vh] w-auto max-w-full object-contain rounded-lg shadow-lg will-change-transform ${
              isInteracting ? '' : 'transition-transform duration-150 ease-out'
            }`}
          />
        </div>

        <div className="p-3 bg-slate-50 dark:bg-[#0c1626] flex items-center justify-between gap-2 px-4 sm:px-5 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => zoomAtPoint(transform.scale - 0.5)}
              disabled={transform.scale <= MIN_SCALE}
              title="Diminuir zoom"
              aria-label="Diminuir zoom"
              className="w-7 h-7 rounded-lg flex items-center justify-center bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => applyTransform(1, 0, 0)}
              title="Restaurar zoom (100%)"
              className="min-w-[44px] h-7 px-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer tabular-nums"
            >
              {Math.round(transform.scale * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoomAtPoint(transform.scale + 0.5)}
              disabled={transform.scale >= MAX_SCALE}
              title="Aumentar zoom"
              aria-label="Aumentar zoom"
              className="w-7 h-7 rounded-lg flex items-center justify-center bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
          <a
            href={receiptUrl}
            download={`comprovante_${description.replace(/\s+/g, '_')}.jpg`}
            className="flex items-center gap-1.5 text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 bg-blue-50 dark:bg-blue-950/70 hover:bg-blue-100 dark:hover:bg-blue-900/50 px-3 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Baixar Foto</span>
          </a>
        </div>
      </div>
    </div>
  );
};
