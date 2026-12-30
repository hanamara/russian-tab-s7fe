import type { VocabRecord } from '../db/database';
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
 * Orders words by how well the student has mastered their meaning in Anki (FSRS).
 * Best-learned words (Review state, highest stability, most reps) come first for Pronunciation Anki!
 */
export function sortVocabByBestLearned(items: VocabRecord[]): VocabRecord[] {
  return [...items].sort((a, b) => {
    // 1) Review/learned cards before brand-new cards
    const aLearned = a.card.reps > 0 ? 1 : 0;
    const bLearned = b.card.reps > 0 ? 1 : 0;
    if (aLearned !== bLearned) return bLearned - aLearned;

    // 2) Higher FSRS stability first (stronger meaning memory)
    const aStab = a.card.stability ?? 0;
    const bStab = b.card.stability ?? 0;
    if (Math.abs(aStab - bStab) > 0.01) return bStab - aStab;

    // 3) More successful reps first
    if (a.card.reps !== b.card.reps) return b.card.reps - a.card.reps;

    // 4) Tie-breaker: shortest word first
    return getCyrillicLetterCount(a.stressed) - getCyrillicLetterCount(b.stressed);
  });
}
