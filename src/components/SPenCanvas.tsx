import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eraser,
  Grid,
  Hand,
  PenTool,
  RotateCcw,
  Trash2,
} from 'lucide-react';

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
}

export interface SPenCanvasProps {
  /** Semi-transparent cursive or print text to trace */
  ghostText?: string;
  /** Whether ghostText uses Russian cursive font */
  ghostCursive?: boolean;
  /** Ghost font size in px */
  ghostFontSize?: number;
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
  placeholderHint?: string;
}

const PEN_COLORS = [
  { id: 'ink-blue', label: '잉크 블루', value: '#3b82f6' },
  { id: 'ink-auto', label: '기본 잉크', value: 'auto' },
  { id: 'ink-red', label: '교정 레드', value: '#f43f5e' },
  { id: 'ink-emerald', label: '에메랄드', value: '#10b981' },
];

export const SPenCanvas: React.FC<SPenCanvasProps> = ({
  ghostText = '',
  ghostCursive = true,
  ghostFontSize = 132,
  spenOnlyMode,
  onToggleSpenOnly,
  showGuides = true,
  onToggleGuides,
  ghostOpacity: initialGhostOpacity = 0.22,
  resetKey,
  onStrokeComplete,
  compact = false,
  placeholderHint = 'S펜으로 여기에 자유롭게 써보세요 (사이드 버튼 = 지우개)',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const strokesRef = useRef<Stroke[]>([]);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);

  const [strokeCount, setStrokeCount] = useState(0);
  const [selectedColor, setSelectedColor] = useState<string>('auto');
  const [penWidth, setPenWidth] = useState<number>(4.5);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [localGuides, setLocalGuides] = useState<boolean>(showGuides);
  const [ghostOpacity, setGhostOpacity] = useState<number>(initialGhostOpacity);
  const [lastPointerInfo, setLastPointerInfo] = useState<string | null>(null);

  useEffect(() => {
    setLocalGuides(showGuides);
  }, [showGuides]);

  const resolveInkColor = useCallback((colorChoice: string): string => {
    if (colorChoice !== 'auto') return colorChoice;
    const theme = document.documentElement.getAttribute('data-theme');
    return theme === 'sepia' || theme === 'light' ? '#1e293b' : '#f1f5f9';
  }, []);

  const drawSingleStroke = useCallback((ctx: CanvasRenderingContext2D, stroke: Stroke) => {
    const pts = stroke.points;
    if (pts.length === 0) return;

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
      const radius = Math.max(1.2, (stroke.baseWidth * (0.45 + 0.85 * p.pressure)) / 2);
      ctx.beginPath();
      ctx.arc(p.x, p.y, stroke.isEraser ? radius * 2.5 : radius, 0, Math.PI * 2);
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
        ? stroke.baseWidth * 4.2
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

    const dpr = window.devicePixelRatio || 1;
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
      const dpr = window.devicePixelRatio || 1;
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

  // Auto-clear when switching letter / word / drill
  useEffect(() => {
    if (resetKey === undefined) return;
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    redrawAll();
  }, [resetKey, redrawAll]);

  const toCanvasPoint = (e: PointerEvent | React.PointerEvent): StrokePoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    // Mouse events report pressure 0.5 when pressed, pen reports 0..1
    const rawPressure =
      e.pointerType === 'pen'
        ? Math.max(0.08, e.pressure || 0.5)
        : 0.55;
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

    // Detect S Pen barrel/side button (bitmask 32) or dedicated eraser tip (button 5)
    const isSideButtonEraser =
      e.pointerType === 'pen' && ((e.buttons & 32) !== 0 || e.button === 5);
    const isEraser = tool === 'eraser' || isSideButtonEraser;

    const pt = toCanvasPoint(e);
    activeStrokeRef.current = {
      points: [pt],
      color: resolveInkColor(selectedColor),
      baseWidth: penWidth,
      isEraser,
    };

    const typeLabel =
      e.pointerType === 'pen'
        ? `S펜 · 필압 ${Math.round(pt.pressure * 100)}%${isSideButtonEraser ? ' (버튼 지우개)' : ''}`
        : e.pointerType === 'mouse'
          ? '마우스 입력'
          : '터치 입력';
    setLastPointerInfo(typeLabel);
    redrawAll();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId || !activeStrokeRef.current) return;
    e.preventDefault();

    const nativeEvt = e.nativeEvent;
    const coalesced = nativeEvt.getCoalescedEvents?.() ?? [nativeEvt];
    const stroke = activeStrokeRef.current;

    for (const evt of coalesced) {
      const pt = toCanvasPoint(evt);
      const last = stroke.points[stroke.points.length - 1];
      const dx = pt.x - last.x;
      const dy = pt.y - last.y;
      if (dx * dx + dy * dy >= 1.2) {
        stroke.points.push(pt);
      }
    }

    if (e.pointerType === 'pen') {
      setLastPointerInfo(
        `S펜 · 필압 ${Math.round((e.pressure || 0.5) * 100)}%${stroke.isEraser ? ' (지우개)' : ''}`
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
    redrawAll();
  };

  const handleUndo = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setStrokeCount(strokesRef.current.length);
    redrawAll();
  };

  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    redrawAll();
  };

  const toggleGuides = () => {
    const next = !localGuides;
    setLocalGuides(next);
    onToggleGuides?.(next);
  };

  return (
    <div className="flex flex-col h-full w-full rounded-2xl overflow-hidden surface select-none">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
        <div className="flex items-center gap-1.5">
          {/* Pen / Eraser toggle */}
          <button
            type="button"
            onClick={() => setTool('pen')}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              tool === 'pen'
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
              tool === 'eraser'
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
            }`}
            title="지우개 (S펜 사이드 버튼으로도 동작)"
          >
            <Eraser className="w-3.5 h-3.5" />
            {!compact && <span>지우개</span>}
          </button>

          {/* Ink color dots */}
          <div className="flex items-center gap-1.5 ml-1 pl-2 border-l border-[var(--border-subtle)]">
            {PEN_COLORS.map((c) => {
              const dotBg =
                c.value === 'auto' ? 'linear-gradient(135deg, #f8fafc 50%, #1e293b 50%)' : c.value;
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
                    active ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-surface-2)] scale-110' : 'opacity-75 hover:opacity-100'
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
        </div>

        {/* Right controls: Palm rejection, Guides, Undo, Clear */}
        <div className="flex items-center gap-1.5">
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
              {/* 65-degree slant guide pattern: dx = dy * cot(65°) ≈ dy * 0.4663 */}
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
            {/* Ascender line */}
            <line
              x1="0"
              y1="24%"
              x2="100%"
              y2="24%"
              stroke="var(--guide-line)"
              strokeWidth="1"
              strokeDasharray="6 6"
            />
            {/* X-height (lowercase top) line */}
            <line
              x1="0"
              y1="44%"
              x2="100%"
              y2="44%"
              stroke="var(--guide-line)"
              strokeWidth="1.25"
            />
            {/* Baseline */}
            <line
              x1="0"
              y1="66%"
              x2="100%"
              y2="66%"
              stroke="var(--guide-base)"
              strokeWidth="1.75"
            />
            {/* Descender line */}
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

        {/* Ghost Tracing Text */}
        {ghostText && ghostOpacity > 0 && (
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
        )}

        {/* Empty hint */}
        {strokeCount === 0 && !ghostText && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-6 text-center">
            <span className="text-sm text-[var(--text-muted)]">{placeholderHint}</span>
          </div>
        )}

        {/* Actual Drawing Canvas */}
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="absolute inset-0 w-full h-full cursor-crosshair"
          style={{ touchAction: 'none' }}
        />

        {/* Bottom status bar inside canvas */}
        <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between pointer-events-none text-[11px] text-[var(--text-muted)]">
          <span>{lastPointerInfo ?? (spenOnlyMode ? '팜 리젝션 대기 중 (S펜으로 필기)' : 'S펜·터치 입력 가능')}</span>

          {ghostText && (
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
};
