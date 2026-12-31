import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  Eraser,
  Grid,
  Hand,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { LetterStrokeGuide } from '../data/strokePaths';
import { StrokeAnimationOverlay } from './StrokeAnimationOverlay';

interface StrokePoint {
  x: number;
  y: number;
  pressure: number;
}

interface Stroke {
  points: StrokePoint[];
  color: string;
  baseWidth: number;
  isEraser: boolean;
  eraserDiameter?: number;
}

export interface SPenCanvasProps {
  /** Semi-transparent cursive or print text to trace */
  ghostText?: string;
  /** Whether ghostText uses Russian cursive font */
  ghostCursive?: boolean;
  /** Ghost font size in px */
  ghostFontSize?: number;
  /** Optional vector stroke-order animation guide (plays before pen touches screen) */
  strokeGuide?: LetterStrokeGuide;
  /** Default palm rejection state */
  spenOnlyMode: boolean;
  onToggleSpenOnly?: (next: boolean) => void;
  /** Show Russian 65° Propisi slant guide lines */
  showGuides?: boolean;
  onToggleGuides?: (next: boolean) => void;
  /** Initial ghost opacity (0..0.5) */
  ghostOpacity?: number;
  /** Clear automatically whenever this key changes */
  resetKey?: string | number;
  /** Fired when user finishes a pen stroke */
  onStrokeComplete?: (strokeCount: number) => void;
  /** Compact toolbar mode for split panes */
  compact?: boolean;
  /** Full-color freehand drawing mode (for Catchmind: richer palette, no Propisi lines on export) */
  drawingMode?: boolean;
  placeholderHint?: string;
}

const PEN_COLORS = [
  { id: 'ink-blue', label: '잉크 블루', value: '#3b82f6' },
  { id: 'ink-auto', label: '기본 잉크', value: 'auto' },
  { id: 'ink-red', label: '교정 레드', value: '#f43f5e' },
  { id: 'ink-emerald', label: '에메랄드', value: '#10b981' },
];

const DRAWING_COLORS = [
  { id: 'draw-auto', label: '검정/기본', value: 'auto' },
  { id: 'draw-red', label: '빨강', value: '#ef4444' },
  { id: 'draw-amber', label: '주황·노랑', value: '#f59e0b' },
  { id: 'draw-emerald', label: '초록', value: '#10b981' },
  { id: 'draw-blue', label: '파랑', value: '#3b82f6' },
  { id: 'draw-purple', label: '보라', value: '#a855f7' },
  { id: 'draw-brown', label: '갈색', value: '#92400e' },
];

const ERASER_SIZES = [
  { id: 'sm', label: '소', diameter: 20 },
  { id: 'md', label: '중', diameter: 34 },
  { id: 'lg', label: '대', diameter: 52 },
];

/**
 * Detects Galaxy Tab S Pen left-side barrel button or dedicated stylus eraser.
 * Android Chrome / Samsung Internet maps S Pen side button to:
 * - buttons bit 2 (0x02, secondary/barrel button -> buttons === 2 on hover, 3 when touching + holding button)
 * - buttons bit 32 (0x20, eraser button -> buttons === 32 or 33)
 * - button === 2 (barrel) or button === 5 (eraser)
 */
function isPenSideButtonPressed(e: PointerEvent | React.PointerEvent): boolean {
  if (e.pointerType !== 'pen') return false;
  return (
    (e.buttons & 2) !== 0 ||
    (e.buttons & 32) !== 0 ||
    e.button === 2 ||
    e.button === 5
  );
}

export interface SPenCanvasHandle {
  exportSnapshot: () => string | null;
  hasStrokes: () => boolean;
}

export const SPenCanvas = forwardRef<SPenCanvasHandle, SPenCanvasProps>(({
  ghostText = '',
  ghostCursive = true,
  ghostFontSize = 132,
  strokeGuide,
  spenOnlyMode,
  onToggleSpenOnly,
  showGuides = true,
  onToggleGuides,
  ghostOpacity: initialGhostOpacity = 0.22,
  resetKey,
  onStrokeComplete,
  compact = false,
  drawingMode = false,
  placeholderHint = 'S펜으로 여기에 자유롭게 써보세요 (사이드 버튼 = 지우개)',
}, ref) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const eraserRingRef = useRef<HTMLDivElement>(null);

  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const [strokeCount, setStrokeCount] = useState(0);
  const [selectedColor, setSelectedColor] = useState<string>('auto');
  const [penWidth, setPenWidth] = useState<number>(4.5);
  const [eraserDiameter, setEraserDiameter] = useState<number>(34);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [sideButtonActive, setSideButtonActive] = useState<boolean>(false);
  const [localGuides, setLocalGuides] = useState<boolean>(showGuides);
  const [ghostOpacity, setGhostOpacity] = useState<number>(initialGhostOpacity);
  const [lastPointerInfo, setLastPointerInfo] = useState<string | null>(null);

  // Stroke-order animation playback state (auto-plays before pen touches down)
  const [animPlaying, setAnimPlaying] = useState<boolean>(Boolean(strokeGuide));
  const [animNonce, setAnimNonce] = useState<number>(0);

  useEffect(() => {
    setLocalGuides(showGuides);
  }, [showGuides]);

  const resolveInkColor = useCallback((colorChoice: string): string => {
    if (colorChoice !== 'auto') return colorChoice;
    const theme = document.documentElement.getAttribute('data-theme');
    return theme === 'sepia' || theme === 'light' ? '#1e293b' : '#f1f5f9';
  }, []);

  // Direct DOM update for Samsung Notes-style eraser circle preview (0 React re-renders per move)
  const updateEraserRing = useCallback(
    (visible: boolean, x = 0, y = 0, diameter = eraserDiameter) => {
      const ring = eraserRingRef.current;
      if (!ring) return;
      if (!visible) {
        ring.style.opacity = '0';
        return;
      }
      const r = diameter / 2;
      ring.style.width = `${diameter}px`;
      ring.style.height = `${diameter}px`;
      ring.style.transform = `translate3d(${x - r}px, ${y - r}px, 0)`;
      ring.style.opacity = '1';
    },
    [eraserDiameter]
  );

  const drawSingleStroke = useCallback((ctx: CanvasRenderingContext2D, stroke: Stroke) => {
    const pts = stroke.points;
    if (pts.length === 0) return;

    const eSize = stroke.eraserDiameter ?? 34;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.isEraser) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = stroke.color;
    }

    if (pts.length === 1) {
      const p = pts[0];
      const radius = stroke.isEraser
        ? eSize / 2
        : Math.max(1.2, (stroke.baseWidth * (0.45 + 0.85 * p.pressure)) / 2);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = stroke.isEraser ? 'rgba(0,0,0,1)' : stroke.color;
      ctx.fill();
      ctx.restore();
      return;
    }

    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const midX = (prev.x + curr.x) / 2;
      const midY = (prev.y + curr.y) / 2;
      const prevMidX = i === 1 ? prev.x : (pts[i - 2].x + prev.x) / 2;
      const prevMidY = i === 1 ? prev.y : (pts[i - 2].y + prev.y) / 2;

      const avgPressure = (prev.pressure + curr.pressure) / 2;
      const width = stroke.isEraser
        ? eSize
        : Math.max(1.2, stroke.baseWidth * (0.42 + 0.92 * avgPressure));

      ctx.beginPath();
      ctx.lineWidth = width;
      ctx.moveTo(prevMidX, prevMidY);
      ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      ctx.stroke();
    }

    ctx.restore();
  }, []);

  const redrawAll = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);

    for (const s of strokesRef.current) {
      drawSingleStroke(ctx, s);
    }
    if (activeStrokeRef.current) {
      drawSingleStroke(ctx, activeStrokeRef.current);
    }
  }, [drawSingleStroke]);

  // Resize canvas cleanly when Tab S7 FE rotates or split pane resizes
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      redrawAll();
    };

    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [redrawAll]);

  // Auto-clear and auto-play stroke guide when switching letter / word / drill
  useEffect(() => {
    if (resetKey === undefined) return;
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setAnimPlaying(Boolean(strokeGuide));
    setAnimNonce((n) => n + 1);
    redrawAll();
  }, [resetKey, strokeGuide, redrawAll]);

  const toCanvasPoint = (e: PointerEvent | React.PointerEvent): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const rawPressure =
      e.pointerType === 'pen' ? Math.max(0.08, e.pressure || 0.5) : 0.55;
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      pressure: rawPressure,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Hardware Palm Rejection: ignore finger/palm touch when S Pen Only Mode is active
    if (spenOnlyMode && e.pointerType === 'touch') {
      return;
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerIdRef.current = e.pointerId;

    // Pause stroke animation as soon as the user starts writing
    if (animPlaying) {
      setAnimPlaying(false);
    }

    const sideBtn = isPenSideButtonPressed(e);
    setSideButtonActive(sideBtn);
    const isEraser = tool === 'eraser' || sideBtn;

    const pt = toCanvasPoint(e);
    activeStrokeRef.current = {
      points: [pt],
      color: resolveInkColor(selectedColor),
      baseWidth: penWidth,
      isEraser,
      eraserDiameter,
    };

    if (isEraser) {
      updateEraserRing(true, pt.x, pt.y, eraserDiameter);
    } else {
      updateEraserRing(false);
    }

    const typeLabel =
      e.pointerType === 'pen'
        ? `펜 (S펜·XPPen) · 필압 ${Math.round(pt.pressure * 100)}%${sideBtn ? ' · 사이드버튼 지우개' : ''}`
        : e.pointerType === 'mouse'
          ? isEraser
            ? '마우스 · 지우개'
            : '마우스 입력'
          : isEraser
            ? '터치 · 지우개'
            : '터치 입력';
    setLastPointerInfo(typeLabel);
    redrawAll();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasPoint(e);
    const sideBtn = isPenSideButtonPressed(e);

    // 1. Handle S Pen Hover & Mouse Hover (NOT currently drawing)
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) {
      if (e.pointerType === 'pen' || e.pointerType === 'mouse') {
        if (e.pointerType === 'pen') {
          setSideButtonActive(sideBtn);
        }
        const shouldShowEraser = tool === 'eraser' || sideBtn;
        updateEraserRing(shouldShowEraser, pt.x, pt.y, eraserDiameter);

        if (e.pointerType === 'pen' && sideBtn) {
          setLastPointerInfo('펜 호버 · 사이드버튼 지우개 준비됨');
        }
      }
      return;
    }

    // 2. Active Drawing / Erasing
    e.preventDefault();
    if (e.pointerType === 'pen') {
      setSideButtonActive(sideBtn);
    }

    const nowErasing = tool === 'eraser' || sideBtn;

    // If user presses or releases the S Pen side button mid-stroke, seamlessly split the stroke!
    if (nowErasing !== activeStrokeRef.current.isEraser) {
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
      setStrokeCount(strokesRef.current.length);
      activeStrokeRef.current = {
        points: [pt],
        color: resolveInkColor(selectedColor),
        baseWidth: penWidth,
        isEraser: nowErasing,
        eraserDiameter,
      };
    }

    const nativeEvt = e.nativeEvent;
    const coalesced = nativeEvt.getCoalescedEvents?.() ?? [nativeEvt];
    const stroke = activeStrokeRef.current;

    for (const evt of coalesced) {
      const cpt = toCanvasPoint(evt);
      const last = stroke.points[stroke.points.length - 1];
      const dx = cpt.x - last.x;
      const dy = cpt.y - last.y;
      if (dx * dx + dy * dy >= 1.2) {
        stroke.points.push(cpt);
      }
    }

    if (nowErasing) {
      updateEraserRing(true, pt.x, pt.y, eraserDiameter);
    } else {
      updateEraserRing(false);
    }

    if (e.pointerType === 'pen') {
      setLastPointerInfo(
        `펜 (S펜·XPPen) · 필압 ${Math.round((e.pressure || 0.5) * 100)}%${
          sideBtn ? ' · 사이드버튼 지우개' : nowErasing ? ' · 지우개' : ''
        }`
      );
    }

    redrawAll();
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    const finished = activeStrokeRef.current;
    activeStrokeRef.current = null;
    activePointerIdRef.current = null;

    if (finished.points.length > 0) {
      strokesRef.current = [...strokesRef.current, finished];
      const nextCount = strokesRef.current.length;
      setStrokeCount(nextCount);
      if (!finished.isEraser) {
        onStrokeComplete?.(nextCount);
      }
    }

    // Keep ring visible on pen/mouse hover if still erasing, hide on finger lift
    if (e.pointerType === 'touch') {
      updateEraserRing(false);
    } else {
      const stillSideBtn = isPenSideButtonPressed(e);
      setSideButtonActive(stillSideBtn);
      const pt = toCanvasPoint(e);
      updateEraserRing(tool === 'eraser' || stillSideBtn, pt.x, pt.y, eraserDiameter);
    }

    redrawAll();
  };

  const handlePointerLeave = () => {
    setSideButtonActive(false);
    updateEraserRing(false);
  };

  const handleUndo = useCallback(() => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redrawAll();
  }, [redrawAll]);

  // XPPen Deco mini7 8 physical Express Keys & desktop shortcut support:
  // Ctrl/Cmd+Z (Undo), E (Eraser), B/P (Pen), [ / ] (Brush or Eraser size)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        handleUndo();
        setLastPointerInfo('단축키 (XPPen) · 실행 취소');
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (key === 'e') {
          setTool('eraser');
          setLastPointerInfo('단축키 (XPPen) · 지우개 모드');
        } else if (key === 'b' || key === 'p') {
          setTool('pen');
          setLastPointerInfo('단축키 (XPPen) · 펜 모드');
        } else if (key === '[') {
          if (tool === 'eraser') {
            setEraserDiameter((d) => Math.max(16, d - 10));
          } else {
            setPenWidth((w) => Math.max(2, Number((w - 1.5).toFixed(1))));
          }
        } else if (key === ']') {
          if (tool === 'eraser') {
            setEraserDiameter((d) => Math.min(64, d + 10));
          } else {
            setPenWidth((w) => Math.min(10, Number((w + 1.5).toFixed(1))));
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, tool]);

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    redrawAll();
  };

  useImperativeHandle(
    ref,
    () => ({
      hasStrokes: () => strokesRef.current.length > 0,
      exportSnapshot: () => {
        const src = canvasRef.current;
        if (!src || strokesRef.current.length === 0) return null;

        if (drawingMode) {
          // Full-color Catchmind drawing export on crisp warm paper (no Propisi lines!)
          const dpr = window.devicePixelRatio || 1;
          const srcW = Math.max(1, src.width / dpr);
          const srcH = Math.max(1, src.height / dpr);
          const outW = 560;
          const outH = Math.max(260, Math.min(420, Math.round((srcH / srcW) * outW)));

          const out = document.createElement('canvas');
          out.width = outW;
          out.height = outH;
          const ctx = out.getContext('2d');
          if (!ctx) return null;

          ctx.fillStyle = '#faf6ec';
          ctx.fillRect(0, 0, outW, outH);

          // Re-render strokes onto an isolated layer so erasers cut cleanly and white dark-mode ink turns charcoal
          const layer = document.createElement('canvas');
          layer.width = outW;
          layer.height = outH;
          const lctx = layer.getContext('2d');
          if (lctx) {
            lctx.scale(outW / srcW, outH / srcH);
            for (const s of strokesRef.current) {
              const paperColor =
                s.color === '#f1f5f9' || s.color.toLowerCase() === '#ffffff'
                  ? '#1e293b'
                  : s.color;
              drawSingleStroke(lctx, { ...s, color: paperColor });
            }
            ctx.drawImage(layer, 0, 0);
          }

          return out.toDataURL('image/webp', 0.8);
        }

        // Propisi Handwriting snapshot (~520x280) with subtle guide lines for fast Gist sync
        const out = document.createElement('canvas');
        out.width = 520;
        out.height = 280;
        const ctx = out.getContext('2d');
        if (!ctx) return null;

        // Warm paper background so dark or light strokes are always clearly readable by the teacher
        ctx.fillStyle = '#faf6ec';
        ctx.fillRect(0, 0, out.width, out.height);

        // Subtle Propisi horizontal guides
        ctx.strokeStyle = 'rgba(44, 90, 160, 0.22)';
        ctx.lineWidth = 1;
        [0.24, 0.44, 0.84].forEach((ratio) => {
          ctx.beginPath();
          ctx.moveTo(0, out.height * ratio);
          ctx.lineTo(out.width, out.height * ratio);
          ctx.stroke();
        });
        ctx.strokeStyle = 'rgba(44, 90, 160, 0.48)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, out.height * 0.66);
        ctx.lineTo(out.width, out.height * 0.66);
        ctx.stroke();

        // Draw user's strokes scaled cleanly, tinting light-mode/dark-mode white ink into crisp dark ink
        const temp = document.createElement('canvas');
        temp.width = out.width;
        temp.height = out.height;
        const tctx = temp.getContext('2d');
        if (tctx) {
          tctx.drawImage(src, 0, 0, out.width, out.height);
          // Re-color white ink (#f1f5f9) to navy ink on paper snapshot so dark-mode writing stays visible
          tctx.globalCompositeOperation = 'source-in';
          tctx.fillStyle = '#1d4ed8';
          tctx.fillRect(0, 0, out.width, out.height);
          ctx.drawImage(temp, 0, 0);
        }

        return out.toDataURL('image/webp', 0.78);
      },
    }),
    [drawingMode, drawSingleStroke]
  );

  const toggleGuides = () => {
    const next = !localGuides;
    setLocalGuides(next);
    onToggleGuides?.(next);
  };

  const effectiveEraserActive = tool === 'eraser' || sideButtonActive;

  return (
    <div
      className="flex flex-col h-full w-full rounded-2xl overflow-hidden surface select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Pen / Eraser toggle */}
          <button
            type="button"
            onClick={() => setTool('pen')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              !effectiveEraserActive
                ? 'bg-[var(--accent)] text-white shadow-sm'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
            }`}
            title="펜"
          >
            <PenTool className="w-3.5 h-3.5" />
            {!compact && <span>펜</span>}
          </button>

          <button
            type="button"
            onClick={() => setTool('eraser')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              effectiveEraserActive
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
            }`}
            title="지우개 (S펜 좌측 버튼 누르고 있으면 자동 전환)"
          >
            <Eraser className="w-3.5 h-3.5" />
            {!compact && <span>{sideButtonActive && tool !== 'eraser' ? 'S펜 지우개' : '지우개'}</span>}
          </button>

          {/* Show Eraser Size selector (Samsung Notes style) when eraser is active, else pen colors */}
          {effectiveEraserActive ? (
            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-[var(--border-subtle)]">
              <span className="text-[11px] text-[var(--text-muted)] mr-0.5">크기</span>
              {ERASER_SIZES.map((sz) => (
                <button
                  key={sz.id}
                  type="button"
                  onClick={() => setEraserDiameter(sz.diameter)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold transition ${
                    eraserDiameter === sz.diameter
                      ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  {sz.label}
                </button>
              ))}
            </div>
          ) : (
            <>
              {/* Ink color dots */}
              <div className="flex items-center gap-1.5 ml-1 pl-2 border-l border-[var(--border-subtle)]">
                {(drawingMode ? DRAWING_COLORS : PEN_COLORS).map((c) => {
                  const dotBg =
                    c.value === 'auto'
                      ? 'linear-gradient(135deg, #f8fafc 50%, #1e293b 50%)'
                      : c.value;
                  const active = selectedColor === c.value && tool === 'pen';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedColor(c.value);
                        setTool('pen');
                      }}
                      className={`w-5 h-5 rounded-full transition-transform ${
                        active
                          ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface-2)] scale-110'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ background: dotBg }}
                      title={c.label}
                    />
                  );
                })}
              </div>

              {/* Pen thickness */}
              {!compact && (
                <div className="flex items-center gap-1 ml-1 pl-2 border-l border-[var(--border-subtle)]">
                  {[3, 4.5, 6.5].map((w, i) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => setPenWidth(w)}
                      className={`w-6 h-6 rounded-md flex items-center justify-center transition ${
                        penWidth === w
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                      }`}
                      title={`굵기 ${i + 1}`}
                    >
                      <span
                        className="rounded-full bg-current"
                        style={{ width: w + 2, height: w + 2 }}
                      />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Right controls: Stroke animation replay, Palm rejection, Guides, Undo, Clear */}
        <div className="flex items-center gap-1.5">
          {strokeGuide && (
            <button
              type="button"
              onClick={() => {
                if (!animPlaying) {
                  setAnimNonce((n) => n + 1);
                  setAnimPlaying(true);
                } else {
                  setAnimPlaying(false);
                }
              }}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
                animPlaying
                  ? 'border-amber-500/50 bg-amber-500/18 text-amber-400'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent)]'
              }`}
              title="글자 위에 획순 애니메이션 재생/정지"
            >
              {animPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{animPlaying ? '획순 재생 중' : '획순 보기'}</span>
            </button>
          )}

          {onToggleSpenOnly && (
            <button
              type="button"
              onClick={() => onToggleSpenOnly(!spenOnlyMode)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                spenOnlyMode
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
              title="켜면 손바닥/손가락 터치를 무시하고 S펜 입력만 받습니다"
            >
              <Hand className="w-3.5 h-3.5" />
              <span>{spenOnlyMode ? 'S펜 전용' : '손가락 허용'}</span>
            </button>
          )}

          {!drawingMode && (
            <button
              type="button"
              onClick={toggleGuides}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium transition ${
                localGuides
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
              }`}
              title="65° 러시아어 필기체(Пропись) 가이드선"
            >
              <Grid className="w-3.5 h-3.5" />
              {!compact && <span>65° 선</span>}
            </button>
          )}

          <button
            type="button"
            onClick={handleUndo}
            disabled={strokeCount === 0}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] disabled:opacity-35 transition"
            title="실행 취소"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={handleClear}
            disabled={strokeCount === 0}
            className="p-1.5 rounded-lg text-rose-400 hover:bg-rose-500/15 disabled:opacity-35 transition"
            title="전체 지우기"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Interactive Canvas Surface */}
      <div
        ref={containerRef}
        className="relative flex-1 min-h-[240px] overflow-hidden"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        {/* Propisi 65° Russian Copybook Guide SVG (never erased by pen eraser) */}
        {localGuides && (
          <svg
            className="absolute inset-0 w-full h-full pointer-events-none"
            preserveAspectRatio="none"
          >
            <defs>
              <pattern
                id="propisi-slant"
                width="56"
                height="120"
                patternUnits="userSpaceOnUse"
              >
                <line
                  x1="56"
                  y1="0"
                  x2="0"
                  y2="120"
                  stroke="var(--guide-slant)"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#propisi-slant)" />
            <line
              x1="0"
              y1="24%"
              x2="100%"
              y2="24%"
              stroke="var(--guide-line)"
              strokeWidth="1"
              strokeDasharray="6 6"
            />
            <line
              x1="0"
              y1="44%"
              x2="100%"
              y2="44%"
              stroke="var(--guide-line)"
              strokeWidth="1.25"
            />
            <line
              x1="0"
              y1="66%"
              x2="100%"
              y2="66%"
              stroke="var(--guide-base)"
              strokeWidth="1.75"
            />
            <line
              x1="0"
              y1="84%"
              x2="100%"
              y2="84%"
              stroke="var(--guide-line)"
              strokeWidth="1"
              strokeDasharray="6 6"
            />
          </svg>
        )}

        {/* Vector Stroke-Order Animation Guide OR Font Ghost Tracing Text */}
        {strokeGuide ? (
          <StrokeAnimationOverlay
            guide={strokeGuide}
            playing={animPlaying}
            ghostOpacity={ghostOpacity}
            replayNonce={animNonce}
          />
        ) : (
          ghostText &&
          ghostOpacity > 0 && (
            <div
              className="absolute inset-0 flex items-center justify-center pointer-events-none px-4 text-center"
              style={{
                opacity: ghostOpacity,
                transform: 'translateY(-4%)',
              }}
            >
              <span
                className={`${ghostCursive ? 'font-cursive-ru' : 'font-cyrillic'} text-[var(--text-primary)] leading-none whitespace-nowrap`}
                style={{ fontSize: `${ghostFontSize}px` }}
              >
                {ghostText}
              </span>
            </div>
          )
        )}

        {/* Empty hint */}
        {strokeCount === 0 && !ghostText && !strokeGuide && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-6 text-center">
            <span className="text-sm text-[var(--text-muted)]">{placeholderHint}</span>
          </div>
        )}

        {/* Actual Drawing Canvas */}
        <canvas
          ref={canvasRef}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onPointerLeave={handlePointerLeave}
          className={`absolute inset-0 w-full h-full ${
            effectiveEraserActive ? 'cursor-none' : 'cursor-crosshair'
          }`}
          style={{ touchAction: 'none' }}
        />

        {/* Samsung Notes-style Live Eraser Area Ring Preview */}
        <div
          ref={eraserRingRef}
          className="pointer-events-none absolute top-0 left-0 rounded-full flex items-center justify-center transition-opacity duration-75"
          style={{
            opacity: 0,
            width: `${eraserDiameter}px`,
            height: `${eraserDiameter}px`,
            border: '2px solid rgba(244, 63, 94, 0.9)',
            backgroundColor: 'rgba(244, 63, 94, 0.14)',
            boxShadow: '0 0 0 1px rgba(255, 255, 255, 0.35)',
            willChange: 'transform',
          }}
        >
          <span className="w-1 h-1 rounded-full bg-rose-400" />
        </div>

        {/* Bottom status bar inside canvas */}
        <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between pointer-events-none text-[11px] text-[var(--text-muted)]">
          <span>
            {lastPointerInfo ??
              (strokeGuide && animPlaying
                ? '획순 애니메이션 재생 중 · S펜을 대면 바로 따라 쓸 수 있어요'
                : spenOnlyMode
                  ? '팜 리젝션 대기 중 (S펜으로 필기 · 사이드버튼 = 지우개)'
                  : 'S펜·터치 입력 가능')}
          </span>

          {(ghostText || strokeGuide) && (
            <div className="flex items-center gap-2 pointer-events-auto bg-[var(--bg-surface)]/85 backdrop-blur px-2.5 py-1 rounded-full border border-[var(--border-subtle)]">
              <span>본보기</span>
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.05}
                value={ghostOpacity}
                onChange={(e) => setGhostOpacity(Number(e.target.value))}
                className="w-16 accent-[var(--accent)]"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

SPenCanvas.displayName = 'SPenCanvas';
