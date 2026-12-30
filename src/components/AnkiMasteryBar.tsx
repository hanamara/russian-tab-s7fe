import React from 'react';
import type { AppLanguage } from '../i18n/translations';
import { MASTERY_TIERS, summarizeIntervals } from '../lib/mastery';

interface AnkiMasteryBarProps {
  intervalsMs: number[];
  lang: AppLanguage;
  title?: string;
  compact?: boolean;
}

export const AnkiMasteryBar: React.FC<AnkiMasteryBarProps> = ({
  intervalsMs,
  lang,
  title,
  compact = false,
}) => {
  const summary = summarizeIntervals(intervalsMs);
  const total = Math.max(1, summary.total);

  return (
    <div className={compact ? 'space-y-2' : 'surface rounded-2xl p-4 lg:p-5 space-y-3'}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs lg:text-sm font-bold">
          {title ??
            (lang === 'ru'
              ? 'Прогресс памяти Anki (по интервалу повторения)'
              : 'Anki 기억 유지 기간별 진척도 (복습 간격 기준)')}
        </div>
        <span className="text-xs font-semibold text-[var(--text-secondary)]">
          {lang === 'ru'
            ? `Изучается: ${summary.learned} / ${summary.total}`
            : `학습 진행: ${summary.learned} / ${summary.total}단어`}
        </span>
      </div>

      {/* Stacked Segmented Bar */}
      <div className="w-full h-3 rounded-full bg-[var(--bg-surface-2)] overflow-hidden flex">
        {MASTERY_TIERS.filter((tier) => tier.id !== 'new').map((tier) => {
          const count = summary.counts[tier.id];
          if (count === 0) return null;
          const pct = Math.max(2, (count / total) * 100);
          return (
            <div
              key={tier.id}
              style={{ width: `${pct}%`, backgroundColor: tier.color }}
              title={`${lang === 'ru' ? tier.labelRu : tier.labelKo}: ${count}`}
            />
          );
        })}
      </div>

      {/* Tier Chips */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {MASTERY_TIERS.map((tier) => {
          const count = summary.counts[tier.id];
          return (
            <div
              key={tier.id}
              className="rounded-xl px-2.5 py-2 flex items-center justify-between gap-1.5"
              style={{ backgroundColor: tier.bg }}
            >
              <div className="min-w-0">
                <div
                  className="text-[11px] font-bold truncate"
                  style={{ color: tier.color }}
                >
                  {lang === 'ru' ? tier.labelRu : tier.labelKo}
                </div>
                {!compact && (
                  <div className="text-[10px] text-[var(--text-muted)]">
                    {lang === 'ru' ? tier.rangeRu : tier.rangeKo}
                  </div>
                )}
              </div>
              <span className="text-sm font-bold shrink-0" style={{ color: tier.color }}>
                {count}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
