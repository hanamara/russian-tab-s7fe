import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';

const scheduler = fsrs(
  generatorParameters({
    enable_fuzz: true,
    maximum_interval: 365,
  })
);

export { Rating, State };
export type { Card, Grade };

export function createNewFsrsCard(now = new Date()): Card {
  return createEmptyCard(now);
}

export function hydrateCardDates(card: Card): Card {
  return {
    ...card,
    due: card.due instanceof Date ? card.due : new Date(card.due),
    last_review: card.last_review
      ? card.last_review instanceof Date
        ? card.last_review
        : new Date(card.last_review)
      : undefined,
  };
}

export function isCardDue(card: Card, now = new Date()): boolean {
  const hydrated = hydrateCardDates(card);
  return hydrated.due.getTime() <= now.getTime();
}

export function getSchedulingPreview(card: Card, now = new Date()) {
  const hydrated = hydrateCardDates(card);
  const outcomes = scheduler.repeat(hydrated, now);

    const grades: { rating: Grade; label: string; color: string }[] = [
    { rating: Rating.Again, label: '다시', color: '#ef4444' },
    { rating: Rating.Hard, label: '어려움', color: '#f59e0b' },
    { rating: Rating.Good, label: '알맞음', color: '#22c55e' },
    { rating: Rating.Easy, label: '쉬움', color: '#5b8cff' },
  ];

  return grades.map((g) => {
    const nextCard = outcomes[g.rating].card;
    return {
      ...g,
      nextCard,
      intervalLabel: formatIntervalKo(now, nextCard.due),
    };
  });
}

export function formatIntervalKo(from: Date, to: Date): string {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return '곧';
  if (mins < 60) return `${mins}분`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}시간`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}일`;
  const months = Math.round(days / 30);
  return `${months}개월`;
}
