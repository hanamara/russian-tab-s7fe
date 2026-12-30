import { State, type Card } from './fsrs';
import type { AppLanguage } from '../i18n/translations';

export type MasteryTierId = 'new' | 'short' | 'days' | 'weeks' | 'months';

export interface MasteryTierInfo {
  id: MasteryTierId;
  labelKo: string;
  labelRu: string;
  rangeKo: string;
  rangeRu: string;
  color: string;
  bg: string;
}

export const MASTERY_TIERS: MasteryTierInfo[] = [
  {
    id: 'new',
    labelKo: '미학습',
    labelRu: 'Новые',
    rangeKo: '아직 안 봄',
    rangeRu: 'Не изучено',
    color: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.16)',
  },
  {
    id: 'short',
    labelKo: '단기 (분·시간)',
    labelRu: 'Мин / часы',
    rangeKo: '1일 미만',
    rangeRu: '< 1 дн.',
    color: '#f43f5e',
    bg: 'rgba(244, 63, 94, 0.16)',
  },
  {
    id: 'days',
    labelKo: '단기 암기 (1~6일)',
    labelRu: '1–6 дней',
    rangeKo: '1~6일 간격',
    rangeRu: '1–6 дн.',
    color: '#f59e0b',
    bg: 'rgba(245, 158, 11, 0.16)',
  },
  {
    id: 'weeks',
    labelKo: '장기 기억 (1~4주)',
    labelRu: '1–4 недели',
    rangeKo: '7~29일 간격',
    rangeRu: '7–29 дн.',
    color: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.16)',
  },
  {
    id: 'months',
    labelKo: '완전 암기 (1개월+)',
    labelRu: '1+ месяц 🏆',
    rangeKo: '30일 이상',
    rangeRu: '30+ дн.',
    color: '#5b8cff',
    bg: 'rgba(91, 140, 255, 0.18)',
  },
];

/**
 * Computes the actual scheduled Anki interval in milliseconds for a card.
 * Longer interval = student has pressed Good/Easy repeatedly and retains the word longer!
 */
export function getCardIntervalMs(card?: Card): number {
  if (!card || card.state === State.New || card.reps === 0) return 0;

  const dueMs = card.due instanceof Date ? card.due.getTime() : new Date(card.due).getTime();
  const lastMs = card.last_review
    ? card.last_review instanceof Date
      ? card.last_review.getTime()
      : new Date(card.last_review).getTime()
    : 0;

  if (lastMs > 0 && dueMs > lastMs) {
    return dueMs - lastMs;
  }

  if (card.scheduled_days && card.scheduled_days > 0) {
    return card.scheduled_days * 24 * 60 * 60 * 1000;
  }

  // Fallback for initial short-term learning step
  return 60 * 1000;
}

export function getMasteryTierFromIntervalMs(intervalMs: number): MasteryTierInfo {
  if (intervalMs <= 0) return MASTERY_TIERS[0];
  const dayMs = 24 * 60 * 60 * 1000;
  if (intervalMs < dayMs) return MASTERY_TIERS[1];
  if (intervalMs < 7 * dayMs) return MASTERY_TIERS[2];
  if (intervalMs < 30 * dayMs) return MASTERY_TIERS[3];
  return MASTERY_TIERS[4];
}

export function formatIntervalDuration(intervalMs: number, lang: AppLanguage): string {
  if (intervalMs <= 0) return lang === 'ru' ? 'Новое' : '미학습';
  const mins = Math.max(1, Math.round(intervalMs / 60000));
  if (mins < 60) return lang === 'ru' ? `${mins} мин` : `${mins}분`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return lang === 'ru' ? `${hours} ч` : `${hours}시간`;
  const days = Math.round(hours / 24);
  if (days < 30) return lang === 'ru' ? `${days} дн.` : `${days}일`;
  const months = Math.round((days / 30) * 10) / 10;
  const cleanMonths = Number.isInteger(months) ? String(months) : months.toFixed(1);
  return lang === 'ru' ? `${cleanMonths} мес.` : `${cleanMonths}개월`;
}

export interface MasteryBreakdown {
  total: number;
  learned: number;
  counts: Record<MasteryTierId, number>;
}

export function summarizeIntervals(intervalsMs: number[]): MasteryBreakdown {
  const counts: Record<MasteryTierId, number> = {
    new: 0,
    short: 0,
    days: 0,
    weeks: 0,
    months: 0,
  };

  for (const ms of intervalsMs) {
    const tier = getMasteryTierFromIntervalMs(ms);
    counts[tier.id]++;
  }

  return {
    total: intervalsMs.length,
    learned: intervalsMs.length - counts.new,
    counts,
  };
}
