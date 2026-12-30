import React from 'react';
import { splitStressSegments } from '../lib/stress';
import type { Gender } from '../data/vocabulary';

interface RussianTextProps {
  text: string;
  showStress?: boolean;
  className?: string;
  highlightStress?: boolean;
}

export const RussianText: React.FC<RussianTextProps> = ({
  text,
  showStress = true,
  className = '',
  highlightStress = true,
}) => {
  const segments = splitStressSegments(text, showStress);

  return (
    <span className={`font-cyrillic ${className}`}>
      {segments.map((seg, idx) =>
        seg.isStressed && highlightStress ? (
          <span key={idx} className="text-[var(--accent)] font-semibold">
            {seg.text}
          </span>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </span>
  );
};

const GENDER_META: Record<
  Exclude<Gender, 'none'>,
  { short: string; label: string; bg: string; fg: string }
> = {
  m: { short: 'м.', label: '남성', bg: 'rgba(59, 130, 246, 0.18)', fg: '#60a5fa' },
  f: { short: 'ж.', label: '여성', bg: 'rgba(244, 63, 94, 0.18)', fg: '#fb7185' },
  n: { short: 'ср.', label: '중성', bg: 'rgba(16, 185, 129, 0.18)', fg: '#34d399' },
  pl: { short: 'мн.', label: '복수', bg: 'rgba(168, 85, 247, 0.18)', fg: '#c084fc' },
};

export const GenderBadge: React.FC<{ gender: Gender; showKorean?: boolean }> = ({
  gender,
  showKorean = true,
}) => {
  if (gender === 'none') return null;
  const meta = GENDER_META[gender];
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold tracking-tight"
      style={{ backgroundColor: meta.bg, color: meta.fg }}
    >
      <span>{meta.short}</span>
      {showKorean && <span className="opacity-90">{meta.label}</span>}
    </span>
  );
};
