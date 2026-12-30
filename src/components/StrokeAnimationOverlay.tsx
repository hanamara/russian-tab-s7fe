import React, { useEffect, useRef, useState } from 'react';
import type { LetterStrokeGuide } from '../data/strokePaths';

interface StrokeAnimationOverlayProps {
  guide: LetterStrokeGuide;
  /** Whether the animated pen preview is currently playing */
  playing: boolean;
  /** Faded trace guide opacity (0..0.5) */
  ghostOpacity: number;
  /** Show numbered start points (1, 2, 3...) */
  showNumbers?: boolean;
  /** Increment to restart animation from stroke 1 */
  replayNonce?: number;
}

interface StartPoint {
  x: number;
  y: number;
}

export const StrokeAnimationOverlay: React.FC<StrokeAnimationOverlayProps> = ({
  guide,
  playing,
  ghostOpacity,
  showNumbers = true,
  replayNonce = 0,
}) => {
  const pathRefs = useRef<(SVGPathElement | null)[]>([]);
  const activePathRefs = useRef<(SVGPathElement | null)[]>([]);
  const nibRef = useRef<SVGGElement | null>(null);
  const [startPoints, setStartPoints] = useState<StartPoint[]>([]);
  const [activeStrokeIndex, setActiveStrokeIndex] = useState<number>(0);

  // Measure start points of each stroke whenever guide changes
  useEffect(() => {
    const pts: StartPoint[] = [];
    for (let i = 0; i < guide.strokes.length; i++) {
      const el = pathRefs.current[i];
      if (el) {
        try {
          const pt = el.getPointAtLength(0);
          pts.push({ x: pt.x, y: pt.y });
        } catch {
          pts.push({ x: 0, y: 0 });
        }
      }
    }
    setStartPoints(pts);
  }, [guide]);

  // Smooth requestAnimationFrame stroke-by-stroke animation
  useEffect(() => {
    const strokes = guide.strokes;
    if (!playing || strokes.length === 0) {
      // Hide animated progress strokes and nib when paused
      for (let i = 0; i < strokes.length; i++) {
        const el = activePathRefs.current[i];
        if (el) {
          el.style.opacity = '0';
        }
      }
      if (nibRef.current) {
        nibRef.current.style.opacity = '0';
      }
      return;
    }

    const lengths = strokes.map((_, i) => {
      const el = activePathRefs.current[i];
      if (!el) return 0;
      const len = el.getTotalLength();
      el.style.strokeDasharray = `${len}`;
      el.style.strokeDashoffset = `${len}`;
      el.style.opacity = '1';
      return len;
    });

    // Compute per-stroke duration proportional to length (readable beginner speed)
    const speedPxPerSec = 135;
    const minStrokeMs = 450;
    const pauseBetweenStrokesMs = 260;
    const pauseAfterLoopMs = 950;

    const strokeDurations = lengths.map((len) =>
      Math.max(minStrokeMs, (len / speedPxPerSec) * 1000)
    );

    const timeline: { start: number; end: number; idx: number }[] = [];
    let cursor = 120;
    for (let i = 0; i < strokes.length; i++) {
      const start = cursor;
      const end = start + strokeDurations[i];
      timeline.push({ start, end, idx: i });
      cursor = end + pauseBetweenStrokesMs;
    }
    const totalCycleMs = cursor + pauseAfterLoopMs;

    let rafId = 0;
    let startTs: number | null = null;

    const step = (ts: number) => {
      if (startTs === null) startTs = ts;
      const elapsed = (ts - startTs) % totalCycleMs;

      let currentIdx = -1;
      let nibPt: { x: number; y: number } | null = null;

      for (let i = 0; i < timeline.length; i++) {
        const seg = timeline[i];
        const el = activePathRefs.current[i];
        const len = lengths[i];
        if (!el) continue;

        if (elapsed < seg.start) {
          el.style.strokeDashoffset = `${len}`;
          el.style.opacity = '0';
        } else if (elapsed <= seg.end) {
          const progress = Math.min(1, (elapsed - seg.start) / Math.max(1, seg.end - seg.start));
          // Slight ease-in-out for natural pen movement
          const eased = progress < 0.5
            ? 2 * progress * progress
            : 1 - Math.pow(-2 * progress + 2, 2) / 2;
          const drawn = len * eased;
          el.style.strokeDashoffset = `${Math.max(0, len - drawn)}`;
          el.style.opacity = '1';
          currentIdx = i;
          try {
            const pt = el.getPointAtLength(drawn);
            nibPt = { x: pt.x, y: pt.y };
          } catch {
            // ignore
          }
        } else {
          el.style.strokeDashoffset = '0';
          el.style.opacity = '0.55';
        }
      }

      if (currentIdx !== -1) {
        setActiveStrokeIndex(currentIdx);
      }

      if (nibRef.current) {
        if (nibPt) {
          nibRef.current.style.opacity = '1';
          nibRef.current.setAttribute('transform', `translate(${nibPt.x}, ${nibPt.y})`);
        } else {
          nibRef.current.style.opacity = '0';
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [guide, playing, replayNonce]);

  return (
    <svg
      viewBox="0 0 420 220"
      preserveAspectRatio="xMidYMid meet"
      className="absolute inset-0 w-full h-full pointer-events-none select-none"
    >
      {/* 1. Static faded tracing guide (controlled by ghostOpacity slider) */}
      <g style={{ opacity: Math.max(0.06, ghostOpacity) }}>
        {guide.strokes.map((s, idx) => (
          <path
            key={`base-${guide.letterId}-${idx}`}
            ref={(el) => {
              pathRefs.current[idx] = el;
            }}
            d={s.d}
            fill="none"
            stroke="var(--text-primary)"
            strokeWidth={5.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </g>

      {/* 2. Animated progressive stroke paths (shown before pen touches screen) */}
      <g>
        {guide.strokes.map((s, idx) => (
          <path
            key={`anim-${guide.letterId}-${idx}`}
            ref={(el) => {
              activePathRefs.current[idx] = el;
            }}
            d={s.d}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={5.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ opacity: 0 }}
          />
        ))}
      </g>

      {/* 3. Numbered stroke start markers (shows where to begin each stroke) */}
      {showNumbers && ghostOpacity > 0 && (
        <g>
          {startPoints.map((pt, idx) => {
            const isCurrent = playing && activeStrokeIndex === idx;
            return (
              <g
                key={`num-${guide.letterId}-${idx}`}
                transform={`translate(${pt.x}, ${pt.y})`}
                style={{ opacity: isCurrent ? 0.95 : 0.55 }}
              >
                <circle
                  r={isCurrent ? 8.5 : 7}
                  fill={isCurrent ? '#f59e0b' : 'var(--accent)'}
                  stroke="var(--bg-canvas)"
                  strokeWidth={1.5}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#ffffff"
                  fontSize="9"
                  fontWeight="700"
                >
                  {idx + 1}
                </text>
              </g>
            );
          })}
        </g>
      )}

      {/* 4. Glowing animated pen nib */}
      <g ref={nibRef} style={{ opacity: 0 }}>
        <circle r={11} fill="rgba(245, 158, 11, 0.28)" />
        <circle r={5.5} fill="#f59e0b" stroke="#ffffff" strokeWidth={2} />
      </g>
    </svg>
  );
};
