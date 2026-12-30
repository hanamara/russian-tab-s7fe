import Dexie, { type EntityTable } from 'dexie';
import type { Card } from 'ts-fsrs';
import { INITIAL_VOCAB, type VocabItem } from '../data/vocabulary';
import { createNewFsrsCard } from '../lib/fsrs';

export type ThemeMode = 'dark' | 'sepia' | 'light';

export interface VocabRecord extends VocabItem {
  card: Card;
  sketchDataUrl?: string; // Optional S Pen handwritten memo on card
}

export interface LetterProgress {
  letterId: string;
  practicedCount: number;
  mastered: boolean;
  lastPracticedAt?: string;
}

export interface DailyActivity {
  date: string; // YYYY-MM-DD
  reviewsCount: number;
  lettersPracticed: number;
  grammarSolved: number;
}

export interface AppSettings {
  id: 'default';
  theme: ThemeMode;
  showStress: boolean;
  spenOnlyMode: boolean; // Palm rejection: ignore finger touches on canvas
  ttsRate: number;
  showPropisiGuides: boolean;
  ghostOpacity: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  theme: 'dark',
  showStress: true,
  spenOnlyMode: true,
  ttsRate: 0.85,
  showPropisiGuides: true,
  ghostOpacity: 0.22,
};

class RussianStudyDB extends Dexie {
  vocab!: EntityTable<VocabRecord, 'id'>;
  letterProgress!: EntityTable<LetterProgress, 'letterId'>;
  dailyActivity!: EntityTable<DailyActivity, 'date'>;
  settings!: EntityTable<AppSettings, 'id'>;

  constructor() {
    super('KirillitsaStudioDB');
    this.version(1).stores({
      vocab: 'id, deckId, isCustom',
      letterProgress: 'letterId, mastered',
      dailyActivity: 'date',
      settings: 'id',
    });
  }
}

export const db = new RussianStudyDB();

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function initializeDatabase(): Promise<void> {
  // Ask browser for persistent storage so Android Chrome doesn't evict IndexedDB
  if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
    try {
      await navigator.storage.persist();
    } catch {
      // Ignore permission failure
    }
  }

  const existingSettings = await db.settings.get('default');
  if (!existingSettings) {
    await db.settings.put(DEFAULT_SETTINGS);
  }

  // Seed any missing initial vocabulary items (safe for future app updates adding new words!)
  const existingIds = new Set((await db.vocab.toCollection().primaryKeys()) as string[]);
  const toInsert: VocabRecord[] = [];
  const now = new Date();

  for (const item of INITIAL_VOCAB) {
    if (!existingIds.has(item.id)) {
      toInsert.push({
        ...item,
        card: createNewFsrsCard(now),
      });
    }
  }

  if (toInsert.length > 0) {
    await db.vocab.bulkAdd(toInsert);
  }
}

export async function recordActivity(delta: {
  reviewsCount?: number;
  lettersPracticed?: number;
  grammarSolved?: number;
}): Promise<void> {
  const date = getTodayKey();
  const current = (await db.dailyActivity.get(date)) ?? {
    date,
    reviewsCount: 0,
    lettersPracticed: 0,
    grammarSolved: 0,
  };

  await db.dailyActivity.put({
    date,
    reviewsCount: current.reviewsCount + (delta.reviewsCount ?? 0),
    lettersPracticed: current.lettersPracticed + (delta.lettersPracticed ?? 0),
    grammarSolved: current.grammarSolved + (delta.grammarSolved ?? 0),
  });
}

export async function exportBackupJson(): Promise<string> {
  const [vocab, letterProgress, dailyActivity, settings] = await Promise.all([
    db.vocab.toArray(),
    db.letterProgress.toArray(),
    db.dailyActivity.toArray(),
    db.settings.toArray(),
  ]);

  return JSON.stringify(
    {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      appVersion: __APP_VERSION__,
      vocab,
      letterProgress,
      dailyActivity,
      settings,
    },
    null,
    2
  );
}

export async function importBackupJson(raw: string): Promise<{ vocabCount: number; daysCount: number }> {
  const parsed = JSON.parse(raw) as {
    vocab?: VocabRecord[];
    letterProgress?: LetterProgress[];
    dailyActivity?: DailyActivity[];
    settings?: AppSettings[];
  };

  if (!Array.isArray(parsed.vocab)) {
    throw new Error('올바른 백업 파일 형식이 아닙니다.');
  }

  // Restore Date objects inside FSRS Card fields
  const restoredVocab: VocabRecord[] = parsed.vocab.map((item) => ({
    ...item,
    card: {
      ...item.card,
      due: new Date(item.card.due),
      last_review: item.card.last_review ? new Date(item.card.last_review) : undefined,
    },
  }));

  await db.transaction('rw', [db.vocab, db.letterProgress, db.dailyActivity, db.settings], async () => {
    await db.vocab.clear();
    await db.vocab.bulkPut(restoredVocab);

    if (Array.isArray(parsed.letterProgress)) {
      await db.letterProgress.clear();
      await db.letterProgress.bulkPut(parsed.letterProgress);
    }
    if (Array.isArray(parsed.dailyActivity)) {
      await db.dailyActivity.clear();
      await db.dailyActivity.bulkPut(parsed.dailyActivity);
    }
    if (Array.isArray(parsed.settings) && parsed.settings.length > 0) {
      await db.settings.put({ ...DEFAULT_SETTINGS, ...parsed.settings[0], id: 'default' });
    }
  });

  return {
    vocabCount: restoredVocab.length,
    daysCount: parsed.dailyActivity?.length ?? 0,
  };
}
