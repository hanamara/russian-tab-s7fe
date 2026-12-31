import type { KoreanVocabRecord, VocabRecord } from '../db/database';
import { getCardIntervalMs } from './mastery';
import { stripStress } from './stress';

/**
 * Counts pure Cyrillic alphabet characters in a Russian word/phrase.
 * Used to sort vocabulary from fewest letters (easiest) to longest.
 */
export function getCyrillicLetterCount(stressed: string): number {
  const letters = stripStress(stressed).match(/[а-яё]/gi);
  return letters ? letters.length : stressed.length;
}

/**
 * Sorts words so teacher-assigned words come first,
 * followed strictly by shortest (fewest alphabet letters) Russian words first!
 */
export function sortVocabShortestFirst<T extends { id: string; stressed: string; addedBy?: string }>(
  items: T[]
): T[] {
  return [...items].sort((a, b) => {
    const aTeacher = a.addedBy === 'teacher' ? 0 : 1;
    const bTeacher = b.addedBy === 'teacher' ? 0 : 1;
    if (aTeacher !== bTeacher) return aTeacher - bTeacher;

    const aLen = getCyrillicLetterCount(a.stressed);
    const bLen = getCyrillicLetterCount(b.stressed);
    if (aLen !== bLen) return aLen - bLen;

    return a.id.localeCompare(b.id, undefined, { numeric: true });
  });
}

/**
 * Orders words by Anki scheduled review interval (longest retention interval FIRST!).
 * E.g. 3 months > 14 days > 3 days > 10 minutes > new.
 */
export function sortVocabByBestLearned(items: VocabRecord[]): VocabRecord[] {
  return [...items].sort((a, b) => {
    const aMs = getCardIntervalMs(a.card);
    const bMs = getCardIntervalMs(b.card);
    if (aMs !== bMs) return bMs - aMs;

    if (a.card.reps !== b.card.reps) return b.card.reps - a.card.reps;

    return getCyrillicLetterCount(a.stressed) - getCyrillicLetterCount(b.stressed);
  });
}

export function getHangulSyllableCount(korean: string): number {
  const syl = korean.match(/[\uAC00-\uD7A3]/g);
  return syl ? syl.length : korean.trim().length;
}

export function sortKoreanVocabShortestFirst<
  T extends { id: string; korean: string; addedBy?: string }
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const aTeacher = a.addedBy === 'teacher' ? 0 : 1;
    const bTeacher = b.addedBy === 'teacher' ? 0 : 1;
    if (aTeacher !== bTeacher) return aTeacher - bTeacher;

    const aLen = getHangulSyllableCount(a.korean);
    const bLen = getHangulSyllableCount(b.korean);
    if (aLen !== bLen) return aLen - bLen;

    return a.id.localeCompare(b.id, undefined, { numeric: true });
  });
}

export function sortKoreanVocabByBestLearned(items: KoreanVocabRecord[]): KoreanVocabRecord[] {
  return [...items].sort((a, b) => {
    const aMs = getCardIntervalMs(a.card);
    const bMs = getCardIntervalMs(b.card);
    if (aMs !== bMs) return bMs - aMs;

    if (a.card.reps !== b.card.reps) return b.card.reps - a.card.reps;

    return getHangulSyllableCount(a.korean) - getHangulSyllableCount(b.korean);
  });
}
