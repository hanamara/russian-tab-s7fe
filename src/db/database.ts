import Dexie, { type EntityTable } from 'dexie';
import type { Card } from 'ts-fsrs';
import { INITIAL_VOCAB, type VocabItem } from '../data/vocabulary';
import { INITIAL_KOREAN_VOCAB, type KoreanVocabItem } from '../data/koreanVocab';
import { createNewFsrsCard } from '../lib/fsrs';
import type { AppLanguage } from '../i18n/translations';
import type { MessageLang, TriTranslation } from '../lib/translate';

export type ThemeMode = 'dark' | 'sepia' | 'light';
export type UserRole = 'unset' | 'student' | 'teacher';
export type MasteryStep = 1 | 2 | 3 | 4; // 1=memorize, 2=pronunciation, 3=spelling, 4=mastered

export interface SyncConfig {
  gistId: string;
  token: string;
  autoSync: boolean;
  lastSyncedAt?: string;
}

export interface VocabRecord extends VocabItem {
  card: Card;
  pronunciationCard?: Card;
  sketchDataUrl?: string;
  addedBy?: 'builtin' | 'student' | 'teacher';
  masteryStep?: MasteryStep;
  teacherAudio?: string;
  studentAudio?: string;
  pronunciationScore?: number;
  teacherNote?: string;
  updatedAt?: string;
}

export interface KoreanVocabRecord extends KoreanVocabItem {
  card: Card;
  pronunciationCard?: Card;
  addedBy?: 'builtin' | 'student' | 'teacher';
  teacherAudio?: string; // Recorded by Seonghun (Korean teacher)
  studentAudio?: string; // Recorded by Meline (Korean student)
  pronunciationScore?: number;
  teacherNote?: string;
  updatedAt?: string;
}

export interface KoreanGrammarSummary {
  id: 'summary';
  particlesCorrect: number;
  particlesTotal: number;
  politeCorrect: number;
  politeTotal: number;
  sentencesCorrect: number;
  sentencesTotal: number;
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

export interface HandwritingSubmission {
  id: string;
  letterId: string;
  imageDataUrl: string;
  createdAt: string;
  teacherComment?: string;
  teacherRating?: 'great' | 'good' | 'practice';
  reviewedAt?: string;
}

export interface TeacherLetterAudio {
  letterId: string;
  audioDataUrl: string;
  updatedAt: string;
}

export interface TeacherLetterSpecimen {
  letterId: string;
  imageDataUrl: string;
  comment?: string;
  updatedAt: string;
}

export interface ThreadMessage {
  id: string;
  targetType: 'letter' | 'word' | 'ko_letter' | 'ko_word' | 'daily';
  targetId: string;
  targetLabel?: string; // e.g. "А а", "приве́т", "ㄱ", "물", or "일상 대화"
  parentId?: string; // Reply to another message ("코멘트의 코멘트")
  author: 'student' | 'teacher';
  text: string;
  audioDataUrl?: string;
  detectedLang: MessageLang;
  translations?: TriTranslation;
  createdAt: string;
  updatedAt?: string;
}

export interface CatchmindGuess {
  author: 'student' | 'teacher';
  text: string;
  correct: boolean;
  createdAt: string;
}

export interface CatchmindRound {
  id: string;
  drawer: 'student' | 'teacher';
  promptId: string;
  emoji?: string;
  stressed: string;
  pronunciation?: string;
  korean: string;
  english?: string;
  koreanAliases?: string[];
  russianAliases?: string[];
  englishAliases?: string[];
  exampleRu?: string;
  exampleKo?: string;
  drawingDataUrl: string;
  status: 'guessing' | 'solved' | 'revealed';
  guesses: CatchmindGuess[];
  solvedBy?: 'student' | 'teacher';
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  type: 'word' | 'audio' | 'feedback';
  titleKo: string;
  titleRu: string;
  body: string;
  targetTab: 'alphabet' | 'vocab' | 'dashboard' | 'teach';
  targetId?: string;
  createdAt: string;
  read: boolean;
}

export interface GrammarSummary {
  id: 'summary';
  genderCorrect: number;
  genderTotal: number;
  casesCorrect: number;
  casesTotal: number;
  verbsCorrect: number;
  verbsTotal: number;
}

export interface AppSettings {
  id: 'default';
  role: UserRole;
  language: AppLanguage;
  theme: ThemeMode;
  showStress: boolean;
  spenOnlyMode: boolean;
  ttsRate: number;
  showPropisiGuides: boolean;
  ghostOpacity: number;
  syncConfig?: SyncConfig;
  teacherGeneralNote?: string;
  teacherGeneralNoteAt?: string;
  seonghunGeneralNote?: string;
  seonghunGeneralNoteAt?: string;
  dailyNewWordLimit?: number;
  dailyNewWordsDate?: string;
  dailyNewWordsStudied?: number;
  koDailyNewWordLimit?: number;
  koDailyNewWordsDate?: string;
  koDailyNewWordsStudied?: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  role: 'unset',
  language: 'ko',
  theme: 'dark',
  showStress: true,
  spenOnlyMode: true,
  ttsRate: 0.85,
  showPropisiGuides: true,
  ghostOpacity: 0.22,
  dailyNewWordLimit: 10,
};

export const DEFAULT_GRAMMAR_SUMMARY: GrammarSummary = {
  id: 'summary',
  genderCorrect: 0,
  genderTotal: 0,
  casesCorrect: 0,
  casesTotal: 0,
  verbsCorrect: 0,
  verbsTotal: 0,
};

export const DEFAULT_KO_GRAMMAR_SUMMARY: KoreanGrammarSummary = {
  id: 'summary',
  particlesCorrect: 0,
  particlesTotal: 0,
  politeCorrect: 0,
  politeTotal: 0,
  sentencesCorrect: 0,
  sentencesTotal: 0,
};

class RussianStudyDB extends Dexie {
  vocab!: EntityTable<VocabRecord, 'id'>;
  letterProgress!: EntityTable<LetterProgress, 'letterId'>;
  dailyActivity!: EntityTable<DailyActivity, 'date'>;
  settings!: EntityTable<AppSettings, 'id'>;
  handwritingSubmissions!: EntityTable<HandwritingSubmission, 'id'>;
  teacherLetterAudio!: EntityTable<TeacherLetterAudio, 'letterId'>;
  teacherLetterSpecimens!: EntityTable<TeacherLetterSpecimen, 'letterId'>;
  threadMessages!: EntityTable<ThreadMessage, 'id'>;
  catchmindRounds!: EntityTable<CatchmindRound, 'id'>;
  notifications!: EntityTable<AppNotification, 'id'>;
  grammarSummary!: EntityTable<GrammarSummary, 'id'>;
  // Meline's Korean study & Seonghun's Korean teaching tables
  koVocab!: EntityTable<KoreanVocabRecord, 'id'>;
  koLetterProgress!: EntityTable<LetterProgress, 'letterId'>;
  koDailyActivity!: EntityTable<DailyActivity, 'date'>;
  koHandwritingSubmissions!: EntityTable<HandwritingSubmission, 'id'>;
  koTeacherLetterAudio!: EntityTable<TeacherLetterAudio, 'letterId'>;
  koTeacherLetterSpecimens!: EntityTable<TeacherLetterSpecimen, 'letterId'>;
  koGrammarSummary!: EntityTable<KoreanGrammarSummary, 'id'>;

  constructor() {
    super('KirillitsaStudioDB');
    this.version(1).stores({
      vocab: 'id, deckId, isCustom',
      letterProgress: 'letterId, mastered',
      dailyActivity: 'date',
      settings: 'id',
    });

    this.version(2).stores({
      vocab: 'id, deckId, isCustom, addedBy, masteryStep',
      letterProgress: 'letterId, mastered',
      dailyActivity: 'date',
      settings: 'id',
      handwritingSubmissions: 'id, letterId, createdAt',
      teacherLetterAudio: 'letterId',
      notifications: 'id, createdAt, read',
      grammarSummary: 'id',
    });

    this.version(3).stores({
      vocab: 'id, deckId, isCustom, addedBy, masteryStep',
      letterProgress: 'letterId, mastered',
      dailyActivity: 'date',
      settings: 'id',
      handwritingSubmissions: 'id, letterId, createdAt',
      teacherLetterAudio: 'letterId',
      teacherLetterSpecimens: 'letterId',
      notifications: 'id, createdAt, read',
      grammarSummary: 'id',
    });

    this.version(4).stores({
      vocab: 'id, deckId, isCustom, addedBy, masteryStep',
      letterProgress: 'letterId, mastered',
      dailyActivity: 'date',
      settings: 'id',
      handwritingSubmissions: 'id, letterId, createdAt',
      teacherLetterAudio: 'letterId',
      teacherLetterSpecimens: 'letterId',
      threadMessages: 'id, targetType, targetId, parentId, createdAt',
      notifications: 'id, createdAt, read',
      grammarSummary: 'id',
    });

    this.version(5).stores({
      vocab: 'id, deckId, isCustom, addedBy, masteryStep',
      letterProgress: 'letterId, mastered',
      dailyActivity: 'date',
      settings: 'id',
      handwritingSubmissions: 'id, letterId, createdAt',
      teacherLetterAudio: 'letterId',
      teacherLetterSpecimens: 'letterId',
      threadMessages: 'id, targetType, targetId, parentId, createdAt',
      catchmindRounds: 'id, status, drawer, createdAt, updatedAt',
      notifications: 'id, createdAt, read',
      grammarSummary: 'id',
    });

    this.version(6).stores({
      vocab: 'id, deckId, isCustom, addedBy, masteryStep',
      letterProgress: 'letterId, mastered',
      dailyActivity: 'date',
      settings: 'id',
      handwritingSubmissions: 'id, letterId, createdAt',
      teacherLetterAudio: 'letterId',
      teacherLetterSpecimens: 'letterId',
      threadMessages: 'id, targetType, targetId, parentId, createdAt',
      catchmindRounds: 'id, status, drawer, createdAt, updatedAt',
      notifications: 'id, createdAt, read',
      grammarSummary: 'id',
      koVocab: 'id, deckId, isCustom, addedBy',
      koLetterProgress: 'letterId, mastered',
      koDailyActivity: 'date',
      koHandwritingSubmissions: 'id, letterId, createdAt',
      koTeacherLetterAudio: 'letterId',
      koTeacherLetterSpecimens: 'letterId',
      koGrammarSummary: 'id',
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

export function readCachedRole(): UserRole | null {
  try {
    const val = localStorage.getItem('kirillitsa_role');
    if (val === 'student' || val === 'teacher' || val === 'unset') return val;
  } catch {
    // ignore
  }
  return null;
}

export function writeCachedRole(role: UserRole): void {
  try {
    localStorage.setItem('kirillitsa_role', role);
  } catch {
    // ignore
  }
}

export function readCachedLanguage(): AppLanguage | null {
  try {
    const val = localStorage.getItem('kirillitsa_lang');
    if (val === 'ko' || val === 'ru') return val;
  } catch {
    // ignore
  }
  return null;
}

export function writeCachedLanguage(lang: AppLanguage): void {
  try {
    localStorage.setItem('kirillitsa_lang', lang);
  } catch {
    // ignore
  }
}

export async function initializeDatabase(): Promise<void> {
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
  } else {
    // Migrate v1 settings safely without overwriting existing preferences
    const patch: Partial<AppSettings> = {};
    if (!existingSettings.role) patch.role = 'unset';
    if (!existingSettings.language) patch.language = 'ko';
    if (Object.keys(patch).length > 0) {
      await db.settings.put({ ...DEFAULT_SETTINGS, ...existingSettings, ...patch, id: 'default' });
    }
  }

  const existingGrammar = await db.grammarSummary.get('summary');
  if (!existingGrammar) {
    await db.grammarSummary.put(DEFAULT_GRAMMAR_SUMMARY);
  }

  const existingKoGrammar = await db.koGrammarSummary.get('summary');
  if (!existingKoGrammar) {
    await db.koGrammarSummary.put(DEFAULT_KO_GRAMMAR_SUMMARY);
  }

  const existingIds = new Set((await db.vocab.toCollection().primaryKeys()) as string[]);
  const toInsert: VocabRecord[] = [];
  const now = new Date();

  for (const item of INITIAL_VOCAB) {
    if (!existingIds.has(item.id)) {
      toInsert.push({
        ...item,
        addedBy: 'builtin',
        masteryStep: 1,
        card: createNewFsrsCard(now),
      });
    }
  }

  if (toInsert.length > 0) {
    await db.vocab.bulkAdd(toInsert);
  }

  const existingKoIds = new Set((await db.koVocab.toCollection().primaryKeys()) as string[]);
  const koToInsert: KoreanVocabRecord[] = [];
  for (const item of INITIAL_KOREAN_VOCAB) {
    if (!existingKoIds.has(item.id)) {
      koToInsert.push({
        ...item,
        addedBy: 'builtin',
        card: createNewFsrsCard(now),
      });
    }
  }
  if (koToInsert.length > 0) {
    await db.koVocab.bulkAdd(koToInsert);
  }
}

export async function recordKoreanActivity(delta: {
  reviewsCount?: number;
  lettersPracticed?: number;
  grammarSolved?: number;
}): Promise<void> {
  const date = getTodayKey();
  const current = (await db.koDailyActivity.get(date)) ?? {
    date,
    reviewsCount: 0,
    lettersPracticed: 0,
    grammarSolved: 0,
  };
  await db.koDailyActivity.put({
    date,
    reviewsCount: current.reviewsCount + (delta.reviewsCount ?? 0),
    lettersPracticed: current.lettersPracticed + (delta.lettersPracticed ?? 0),
    grammarSolved: current.grammarSolved + (delta.grammarSolved ?? 0),
  });
}

export async function recordKoreanGrammarAttempt(
  category: 'particles' | 'polite' | 'sentences',
  correct: boolean
): Promise<void> {
  const current = (await db.koGrammarSummary.get('summary')) ?? DEFAULT_KO_GRAMMAR_SUMMARY;
  const next = { ...current };
  if (category === 'particles') {
    next.particlesTotal += 1;
    if (correct) next.particlesCorrect += 1;
  } else if (category === 'polite') {
    next.politeTotal += 1;
    if (correct) next.politeCorrect += 1;
  } else {
    next.sentencesTotal += 1;
    if (correct) next.sentencesCorrect += 1;
  }
  await db.koGrammarSummary.put(next);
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

export async function recordGrammarAttempt(
  category: 'gender' | 'cases' | 'verbs',
  correct: boolean
): Promise<void> {
  const current = (await db.grammarSummary.get('summary')) ?? DEFAULT_GRAMMAR_SUMMARY;
  const next = { ...current };
  if (category === 'gender') {
    next.genderTotal += 1;
    if (correct) next.genderCorrect += 1;
  } else if (category === 'cases') {
    next.casesTotal += 1;
    if (correct) next.casesCorrect += 1;
  } else {
    next.verbsTotal += 1;
    if (correct) next.verbsCorrect += 1;
  }
  await db.grammarSummary.put(next);
}

export async function exportBackupJson(): Promise<string> {
  const [
    vocab,
    letterProgress,
    dailyActivity,
    settings,
    handwritingSubmissions,
    teacherLetterAudio,
    teacherLetterSpecimens,
    threadMessages,
    catchmindRounds,
    notifications,
    grammarSummary,
    koVocab,
    koLetterProgress,
    koDailyActivity,
    koHandwritingSubmissions,
    koTeacherLetterAudio,
    koTeacherLetterSpecimens,
    koGrammarSummary,
  ] = await Promise.all([
    db.vocab.toArray(),
    db.letterProgress.toArray(),
    db.dailyActivity.toArray(),
    db.settings.toArray(),
    db.handwritingSubmissions.toArray(),
    db.teacherLetterAudio.toArray(),
    db.teacherLetterSpecimens.toArray(),
    db.threadMessages.toArray(),
    db.catchmindRounds.toArray(),
    db.notifications.toArray(),
    db.grammarSummary.toArray(),
    db.koVocab.toArray(),
    db.koLetterProgress.toArray(),
    db.koDailyActivity.toArray(),
    db.koHandwritingSubmissions.toArray(),
    db.koTeacherLetterAudio.toArray(),
    db.koTeacherLetterSpecimens.toArray(),
    db.koGrammarSummary.toArray(),
  ]);

  return JSON.stringify(
    {
      schemaVersion: 6,
      exportedAt: new Date().toISOString(),
      appVersion: __APP_VERSION__,
      vocab,
      letterProgress,
      dailyActivity,
      settings,
      handwritingSubmissions,
      teacherLetterAudio,
      teacherLetterSpecimens,
      threadMessages,
      catchmindRounds,
      notifications,
      grammarSummary,
      koVocab,
      koLetterProgress,
      koDailyActivity,
      koHandwritingSubmissions,
      koTeacherLetterAudio,
      koTeacherLetterSpecimens,
      koGrammarSummary,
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
    handwritingSubmissions?: HandwritingSubmission[];
    teacherLetterAudio?: TeacherLetterAudio[];
    teacherLetterSpecimens?: TeacherLetterSpecimen[];
    threadMessages?: ThreadMessage[];
    catchmindRounds?: CatchmindRound[];
    notifications?: AppNotification[];
    grammarSummary?: GrammarSummary[];
    koVocab?: KoreanVocabRecord[];
    koLetterProgress?: LetterProgress[];
    koDailyActivity?: DailyActivity[];
    koHandwritingSubmissions?: HandwritingSubmission[];
    koTeacherLetterAudio?: TeacherLetterAudio[];
    koTeacherLetterSpecimens?: TeacherLetterSpecimen[];
    koGrammarSummary?: KoreanGrammarSummary[];
  };

  if (!Array.isArray(parsed.vocab)) {
    throw new Error('올바른 백업 파일 형식이 아닙니다.');
  }

  const restoredVocab: VocabRecord[] = parsed.vocab.map((item) => ({
    ...item,
    card: {
      ...item.card,
      due: new Date(item.card.due),
      last_review: item.card.last_review ? new Date(item.card.last_review) : undefined,
    },
    pronunciationCard: item.pronunciationCard
      ? {
          ...item.pronunciationCard,
          due: new Date(item.pronunciationCard.due),
          last_review: item.pronunciationCard.last_review
            ? new Date(item.pronunciationCard.last_review)
            : undefined,
        }
      : undefined,
  }));

  await db.transaction(
    'rw',
    [
      db.vocab,
      db.letterProgress,
      db.dailyActivity,
      db.settings,
      db.handwritingSubmissions,
      db.teacherLetterAudio,
      db.teacherLetterSpecimens,
      db.threadMessages,
      db.catchmindRounds,
      db.notifications,
      db.grammarSummary,
      db.koVocab,
      db.koLetterProgress,
      db.koDailyActivity,
      db.koHandwritingSubmissions,
      db.koTeacherLetterAudio,
      db.koTeacherLetterSpecimens,
      db.koGrammarSummary,
    ],
    async () => {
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
      if (Array.isArray(parsed.handwritingSubmissions)) {
        await db.handwritingSubmissions.clear();
        await db.handwritingSubmissions.bulkPut(parsed.handwritingSubmissions);
      }
      if (Array.isArray(parsed.teacherLetterAudio)) {
        await db.teacherLetterAudio.clear();
        await db.teacherLetterAudio.bulkPut(parsed.teacherLetterAudio);
      }
      if (Array.isArray(parsed.teacherLetterSpecimens)) {
        await db.teacherLetterSpecimens.clear();
        await db.teacherLetterSpecimens.bulkPut(parsed.teacherLetterSpecimens);
      }
      if (Array.isArray(parsed.threadMessages)) {
        await db.threadMessages.clear();
        await db.threadMessages.bulkPut(parsed.threadMessages);
      }
      if (Array.isArray(parsed.catchmindRounds)) {
        await db.catchmindRounds.clear();
        await db.catchmindRounds.bulkPut(parsed.catchmindRounds);
      }
      if (Array.isArray(parsed.notifications)) {
        await db.notifications.clear();
        await db.notifications.bulkPut(parsed.notifications);
      }
      if (Array.isArray(parsed.grammarSummary) && parsed.grammarSummary.length > 0) {
        await db.grammarSummary.put(parsed.grammarSummary[0]);
      }
      if (Array.isArray(parsed.settings) && parsed.settings.length > 0) {
        await db.settings.put({ ...DEFAULT_SETTINGS, ...parsed.settings[0], id: 'default' });
      }
      if (Array.isArray(parsed.koVocab)) {
        const restoredKo = parsed.koVocab.map((item) => ({
          ...item,
          card: {
            ...item.card,
            due: new Date(item.card.due),
            last_review: item.card.last_review ? new Date(item.card.last_review) : undefined,
          },
          pronunciationCard: item.pronunciationCard
            ? {
                ...item.pronunciationCard,
                due: new Date(item.pronunciationCard.due),
                last_review: item.pronunciationCard.last_review
                  ? new Date(item.pronunciationCard.last_review)
                  : undefined,
              }
            : undefined,
        }));
        await db.koVocab.clear();
        await db.koVocab.bulkPut(restoredKo);
      }
      if (Array.isArray(parsed.koLetterProgress)) {
        await db.koLetterProgress.clear();
        await db.koLetterProgress.bulkPut(parsed.koLetterProgress);
      }
      if (Array.isArray(parsed.koDailyActivity)) {
        await db.koDailyActivity.clear();
        await db.koDailyActivity.bulkPut(parsed.koDailyActivity);
      }
      if (Array.isArray(parsed.koHandwritingSubmissions)) {
        await db.koHandwritingSubmissions.clear();
        await db.koHandwritingSubmissions.bulkPut(parsed.koHandwritingSubmissions);
      }
      if (Array.isArray(parsed.koTeacherLetterAudio)) {
        await db.koTeacherLetterAudio.clear();
        await db.koTeacherLetterAudio.bulkPut(parsed.koTeacherLetterAudio);
      }
      if (Array.isArray(parsed.koTeacherLetterSpecimens)) {
        await db.koTeacherLetterSpecimens.clear();
        await db.koTeacherLetterSpecimens.bulkPut(parsed.koTeacherLetterSpecimens);
      }
      if (Array.isArray(parsed.koGrammarSummary) && parsed.koGrammarSummary.length > 0) {
        await db.koGrammarSummary.put(parsed.koGrammarSummary[0]);
      }
    }
  );

  return {
    vocabCount: restoredVocab.length,
    daysCount: parsed.dailyActivity?.length ?? 0,
  };
}
