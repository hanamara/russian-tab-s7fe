import {
  db,
  DEFAULT_GRAMMAR_SUMMARY,
  DEFAULT_KO_GRAMMAR_SUMMARY,
  type AppNotification,
  type CatchmindRound,
  type DailyActivity,
  type GrammarSummary,
  type HandwritingSubmission,
  type KoreanGrammarSummary,
  type KoreanVocabRecord,
  type LetterProgress,
  type MasteryStep,
  type SyncConfig,
  type ThreadMessage,
  type VocabRecord,
} from '../db/database';
import { CYRILLIC_ALPHABET } from '../data/alphabet';
import { HANGUL_ALPHABET } from '../data/hangul';
import type { Gender, PartOfSpeech } from '../data/vocabulary';
import { createNewFsrsCard } from './fsrs';
import { getCardIntervalMs } from './mastery';

const GITHUB_API = 'https://api.github.com/gists';

export interface SyncedVocabSummary {
  id: string;
  deckId: string;
  stressed: string;
  meaning: string;
  pronunciation?: string;
  gender?: Gender;
  pos?: PartOfSpeech;
  note?: string;
  exampleRu?: string;
  exampleKo?: string;
  addedBy?: 'builtin' | 'student' | 'teacher';
  masteryStep: MasteryStep;
  state: number;
  reps: number;
  lapses: number;
  stability?: number;
  intervalMs?: number;
  due: string;
  pronunciationReps?: number;
  pronunciationIntervalMs?: number;
  pronunciationScore?: number;
  studentAudio?: string;
}

export interface StudentProgressPayload {
  updatedAt: string;
  dailyActivity: DailyActivity[];
  letterProgress: LetterProgress[];
  grammarSummary: GrammarSummary;
  vocabProgress: SyncedVocabSummary[];
}

export interface HandwritingPayload {
  updatedAt: string;
  submissions: HandwritingSubmission[];
}

export interface TeacherCustomWord {
  id: string;
  deckId: string;
  stressed: string;
  pronunciation: string;
  meaning: string;
  pos: PartOfSpeech;
  gender: Gender;
  note?: string;
  exampleRu: string;
  exampleKo: string;
  teacherAudio?: string;
  createdAt: string;
}

export interface TeacherPackPayload {
  updatedAt: string;
  generalNote?: {
    text: string;
    updatedAt: string;
  };
  customWords: TeacherCustomWord[];
  wordAudioOverrides: Record<string, { audioDataUrl: string; updatedAt: string }>;
  letterAudio: Record<string, { audioDataUrl: string; updatedAt: string }>;
  letterSpecimens?: Record<
    string,
    { imageDataUrl: string; comment?: string; updatedAt: string }
  >;
  handwritingReviews: Record<
    string,
    {
      teacherComment: string;
      teacherRating?: 'great' | 'good' | 'practice';
      reviewedAt: string;
    }
  >;
}

export interface ConversationsPayload {
  updatedAt: string;
  messages: ThreadMessage[];
}

export interface CatchmindPayload {
  updatedAt: string;
  rounds: CatchmindRound[];
}

export interface SyncedKoVocabSummary {
  id: string;
  deckId: string;
  korean: string;
  russianPron: string;
  meaningRu: string;
  meaningEn?: string;
  pos?: PartOfSpeech;
  note?: string;
  exampleKo?: string;
  exampleRu?: string;
  addedBy?: 'builtin' | 'student' | 'teacher';
  state: number;
  reps: number;
  lapses: number;
  stability?: number;
  intervalMs?: number;
  due: string;
  pronunciationReps?: number;
  pronunciationIntervalMs?: number;
  pronunciationScore?: number;
  studentAudio?: string;
}

export interface KoStudentProgressPayload {
  updatedAt: string;
  dailyActivity: DailyActivity[];
  letterProgress: LetterProgress[];
  grammarSummary: KoreanGrammarSummary;
  vocabProgress: SyncedKoVocabSummary[];
}

export interface KoTeacherCustomWord {
  id: string;
  deckId: string;
  korean: string;
  russianPron: string;
  meaningRu: string;
  meaningEn?: string;
  pos: PartOfSpeech;
  note?: string;
  exampleKo: string;
  exampleRu: string;
  teacherAudio?: string;
  createdAt: string;
}

export interface KoTeacherPackPayload {
  updatedAt: string;
  generalNote?: {
    text: string;
    updatedAt: string;
  };
  customWords: KoTeacherCustomWord[];
  wordAudioOverrides: Record<string, { audioDataUrl: string; updatedAt: string }>;
  letterAudio: Record<string, { audioDataUrl: string; updatedAt: string }>;
  letterSpecimens?: Record<
    string,
    { imageDataUrl: string; comment?: string; updatedAt: string }
  >;
  handwritingReviews: Record<
    string,
    {
      teacherComment: string;
      teacherRating?: 'great' | 'good' | 'practice';
      reviewedAt: string;
    }
  >;
}

export interface FullGistState {
  studentProgress: StudentProgressPayload;
  handwriting: HandwritingPayload;
  teacherPack: TeacherPackPayload;
  koStudentProgress: KoStudentProgressPayload;
  koHandwriting: HandwritingPayload;
  koTeacherPack: KoTeacherPackPayload;
  conversations: ConversationsPayload;
  catchmind: CatchmindPayload;
}

const EMPTY_STUDENT_PROGRESS: StudentProgressPayload = {
  updatedAt: '',
  dailyActivity: [],
  letterProgress: [],
  grammarSummary: DEFAULT_GRAMMAR_SUMMARY,
  vocabProgress: [],
};

const EMPTY_HANDWRITING: HandwritingPayload = {
  updatedAt: '',
  submissions: [],
};

const EMPTY_TEACHER_PACK: TeacherPackPayload = {
  updatedAt: '',
  customWords: [],
  wordAudioOverrides: {},
  letterAudio: {},
  letterSpecimens: {},
  handwritingReviews: {},
};

const EMPTY_CONVERSATIONS: ConversationsPayload = {
  updatedAt: '',
  messages: [],
};

const EMPTY_CATCHMIND: CatchmindPayload = {
  updatedAt: '',
  rounds: [],
};

const EMPTY_KO_STUDENT_PROGRESS: KoStudentProgressPayload = {
  updatedAt: '',
  dailyActivity: [],
  letterProgress: [],
  grammarSummary: DEFAULT_KO_GRAMMAR_SUMMARY,
  vocabProgress: [],
};

const EMPTY_KO_TEACHER_PACK: KoTeacherPackPayload = {
  updatedAt: '',
  customWords: [],
  wordAudioOverrides: {},
  letterAudio: {},
  letterSpecimens: {},
  handwritingReviews: {},
};

function authHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
  };
}

async function parseGistFile<T>(
  files: Record<string, { content?: string; truncated?: boolean; raw_url?: string }>,
  filename: string,
  fallback: T
): Promise<T> {
  const f = files[filename];
  if (!f) return fallback;
  let raw = f.content ?? '';
  if (f.truncated && f.raw_url) {
    const res = await fetch(f.raw_url);
    if (res.ok) raw = await res.text();
  }
  if (!raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Creates a private (unlisted) GitHub Gist to serve as the 2-person sync store.
 */
export async function createNewSyncGist(token: string): Promise<string> {
  const now = new Date().toISOString();
  const res = await fetch(GITHUB_API, {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify({
      description: 'Kirillitsa Studio (Russian Tab S7 FE) 2-Person Study Sync',
      public: false,
      files: {
        'student_progress.json': {
          content: JSON.stringify({ ...EMPTY_STUDENT_PROGRESS, updatedAt: now }, null, 2),
        },
        'handwriting_submissions.json': {
          content: JSON.stringify({ ...EMPTY_HANDWRITING, updatedAt: now }, null, 2),
        },
        'teacher_pack.json': {
          content: JSON.stringify({ ...EMPTY_TEACHER_PACK, updatedAt: now }, null, 2),
        },
        'conversations.json': {
          content: JSON.stringify({ ...EMPTY_CONVERSATIONS, updatedAt: now }, null, 2),
        },
        'catchmind.json': {
          content: JSON.stringify({ ...EMPTY_CATCHMIND, updatedAt: now }, null, 2),
        },
        'ko_student_progress.json': {
          content: JSON.stringify({ ...EMPTY_KO_STUDENT_PROGRESS, updatedAt: now }, null, 2),
        },
        'ko_handwriting_submissions.json': {
          content: JSON.stringify({ ...EMPTY_HANDWRITING, updatedAt: now }, null, 2),
        },
        'ko_teacher_pack.json': {
          content: JSON.stringify({ ...EMPTY_KO_TEACHER_PACK, updatedAt: now }, null, 2),
        },
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gist 생성 실패 (${res.status}): 토큰에 gist 권한이 있는지 확인해 주세요. ${text.slice(0, 120)}`);
  }

  const data = (await res.json()) as { id: string };
  return data.id;
}

/**
 * Fetches all 3 sync files from the shared private Gist.
 */
export async function fetchFullGistState(config: SyncConfig): Promise<FullGistState> {
  const res = await fetch(`${GITHUB_API}/${config.gistId.trim()}`, {
    headers: authHeaders(config.token),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`동기화 불러오기 실패 (${res.status}): Gist ID 또는 토큰을 확인해 주세요.`);
  }

  const gist = (await res.json()) as {
    files: Record<string, { content?: string; truncated?: boolean; raw_url?: string }>;
  };

  const [
    studentProgress,
    handwriting,
    teacherPack,
    koStudentProgress,
    koHandwriting,
    koTeacherPack,
    conversations,
    catchmind,
  ] = await Promise.all([
    parseGistFile(gist.files, 'student_progress.json', EMPTY_STUDENT_PROGRESS),
    parseGistFile(gist.files, 'handwriting_submissions.json', EMPTY_HANDWRITING),
    parseGistFile(gist.files, 'teacher_pack.json', EMPTY_TEACHER_PACK),
    parseGistFile(gist.files, 'ko_student_progress.json', EMPTY_KO_STUDENT_PROGRESS),
    parseGistFile(gist.files, 'ko_handwriting_submissions.json', EMPTY_HANDWRITING),
    parseGistFile(gist.files, 'ko_teacher_pack.json', EMPTY_KO_TEACHER_PACK),
    parseGistFile(gist.files, 'conversations.json', EMPTY_CONVERSATIONS),
    parseGistFile(gist.files, 'catchmind.json', EMPTY_CATCHMIND),
  ]);

  return {
    studentProgress,
    handwriting,
    teacherPack,
    koStudentProgress,
    koHandwriting,
    koTeacherPack,
    conversations,
    catchmind,
  };
}

/**
 * Student Sync:
 * 1) Pulls `teacher_pack.json` and merges any new words, native audio, or feedback (+ creates notifications!).
 * 2) Pushes local `student_progress.json` and `handwriting_submissions.json` (never overwrites `teacher_pack.json`).
 */
export async function syncAsStudent(config: SyncConfig): Promise<{
  newNotifications: number;
  syncedAt: string;
}> {
  const remote = await fetchFullGistState(config);
  const teacherPack = remote.teacherPack;
  let newNotifications = 0;

  const existingNotifications = await db.notifications.toArray();
  const notifIds = new Set(existingNotifications.map((n) => n.id));

  const addNotifIfNew = async (notif: AppNotification) => {
    if (notifIds.has(notif.id)) return;
    notifIds.add(notif.id);
    await db.notifications.put(notif);
    newNotifications++;
  };

  // 1a. Merge Teacher Custom Words
  for (const tw of teacherPack.customWords ?? []) {
    const existing = await db.vocab.get(tw.id);
    if (!existing) {
      const record: VocabRecord = {
        id: tw.id,
        deckId: tw.deckId || 'teacher',
        stressed: tw.stressed,
        pronunciation: tw.pronunciation || '원어민 녹음 참고',
        meaning: tw.meaning,
        pos: tw.pos || 'noun',
        gender: tw.gender || 'none',
        note: tw.note,
        exampleRu: tw.exampleRu || tw.stressed,
        exampleKo: tw.exampleKo || tw.meaning,
        isCustom: true,
        addedBy: 'teacher',
        masteryStep: 1,
        teacherAudio: tw.teacherAudio,
        updatedAt: tw.createdAt,
        card: createNewFsrsCard(new Date()),
      };
      await db.vocab.put(record);
      await addNotifIfNew({
        id: `word-${tw.id}`,
        type: 'word',
        titleKo: `선생님이 새 단어를 추가했어요: ${tw.stressed}`,
        titleRu: `Учитель добавил слово: ${tw.stressed}`,
        body: `${tw.meaning}${tw.teacherAudio ? ' (🎙 원어민 발음 포함)' : ''}`,
        targetTab: 'vocab',
        targetId: tw.id,
        createdAt: tw.createdAt || new Date().toISOString(),
        read: false,
      });
    } else if (tw.teacherAudio && tw.teacherAudio !== existing.teacherAudio) {
      await db.vocab.update(tw.id, { teacherAudio: tw.teacherAudio });
      await addNotifIfNew({
        id: `word-audio-${tw.id}-${tw.createdAt}`,
        type: 'audio',
        titleKo: `원어민 발음이 등록됐어요: ${tw.stressed}`,
        titleRu: `Добавлена озвучка слова: ${tw.stressed}`,
        body: tw.meaning,
        targetTab: 'vocab',
        targetId: tw.id,
        createdAt: tw.createdAt || new Date().toISOString(),
        read: false,
      });
    }
  }

  // 1b. Merge Teacher Audio Overrides on existing words
  for (const [wordId, info] of Object.entries(teacherPack.wordAudioOverrides ?? {})) {
    const existing = await db.vocab.get(wordId);
    if (existing && info.audioDataUrl && existing.teacherAudio !== info.audioDataUrl) {
      await db.vocab.update(wordId, {
        teacherAudio: info.audioDataUrl,
        updatedAt: info.updatedAt,
      });
      await addNotifIfNew({
        id: `override-audio-${wordId}-${info.updatedAt}`,
        type: 'audio',
        titleKo: `단어 원어민 발음 도착: ${existing.stressed}`,
        titleRu: `Учитель озвучил слово: ${existing.stressed}`,
        body: `${existing.meaning} — 이제 선생님 목소리로 들어보세요!`,
        targetTab: 'vocab',
        targetId: wordId,
        createdAt: info.updatedAt,
        read: false,
      });
    }
  }

  // 1c. Merge Teacher Native Letter Audio
  for (const [letterId, info] of Object.entries(teacherPack.letterAudio ?? {})) {
    const existing = await db.teacherLetterAudio.get(letterId);
    if (!existing || existing.updatedAt !== info.updatedAt) {
      await db.teacherLetterAudio.put({
        letterId,
        audioDataUrl: info.audioDataUrl,
        updatedAt: info.updatedAt,
      });
      const letterObj = CYRILLIC_ALPHABET.find((l) => l.id === letterId);
      const label = letterObj ? `${letterObj.upper} ${letterObj.lower}` : letterId;
      await addNotifIfNew({
        id: `letter-audio-${letterId}-${info.updatedAt}`,
        type: 'audio',
        titleKo: `알파벳 원어민 발음 도착: ${label}`,
        titleRu: `Учитель озвучил букву: ${label}`,
        body: `필기체 랩에서 ${label} 원어민 발음을 들어보세요!`,
        targetTab: 'alphabet',
        targetId: letterId,
        createdAt: info.updatedAt,
        read: false,
      });
    }
  }

  // 1c-2. Merge Teacher Handwritten Cursive Specimens for Letters
  for (const [letterId, spec] of Object.entries(teacherPack.letterSpecimens ?? {})) {
    const existing = await db.teacherLetterSpecimens.get(letterId);
    if (!existing || existing.updatedAt !== spec.updatedAt) {
      await db.teacherLetterSpecimens.put({
        letterId,
        imageDataUrl: spec.imageDataUrl,
        comment: spec.comment,
        updatedAt: spec.updatedAt,
      });
      const letterObj = CYRILLIC_ALPHABET.find((l) => l.id === letterId);
      const label = letterObj ? `${letterObj.upper} ${letterObj.lower}` : letterId;
      await addNotifIfNew({
        id: `letter-spec-${letterId}-${spec.updatedAt}`,
        type: 'feedback',
        titleKo: `선생님이 필기체 본보기(${label})를 직접 써줬어요!`,
        titleRu: `Учитель написал образец прописи: ${label}`,
        body: spec.comment || `${label} 선생님 필기체를 확인해 보세요!`,
        targetTab: 'alphabet',
        targetId: letterId,
        createdAt: spec.updatedAt,
        read: false,
      });
    }
  }

  // 1d. Merge Teacher Handwriting Reviews
  for (const [subId, rev] of Object.entries(teacherPack.handwritingReviews ?? {})) {
    const existing = await db.handwritingSubmissions.get(subId);
    if (existing && existing.reviewedAt !== rev.reviewedAt) {
      await db.handwritingSubmissions.update(subId, {
        teacherComment: rev.teacherComment,
        teacherRating: rev.teacherRating,
        reviewedAt: rev.reviewedAt,
      });
      const letterObj = CYRILLIC_ALPHABET.find((l) => l.id === existing.letterId);
      const label = letterObj ? `${letterObj.upper} ${letterObj.lower}` : existing.letterId;
      await addNotifIfNew({
        id: `hw-review-${subId}-${rev.reviewedAt}`,
        type: 'feedback',
        titleKo: `선생님이 필기(${label})에 피드백을 남겼어요!`,
        titleRu: `Комментарий учителя к букве ${label}`,
        body: rev.teacherComment,
        targetTab: 'alphabet',
        targetId: existing.letterId,
        createdAt: rev.reviewedAt,
        read: false,
      });
    }
  }

  // 1e. Merge General Teacher Note
  if (teacherPack.generalNote?.text) {
    const currentSettings = await db.settings.get('default');
    if (currentSettings && currentSettings.teacherGeneralNoteAt !== teacherPack.generalNote.updatedAt) {
      await db.settings.update('default', {
        teacherGeneralNote: teacherPack.generalNote.text,
        teacherGeneralNoteAt: teacherPack.generalNote.updatedAt,
      });
      await addNotifIfNew({
        id: `general-note-${teacherPack.generalNote.updatedAt}`,
        type: 'feedback',
        titleKo: '선생님이 새 응원·피드백 메시지를 보냈어요',
        titleRu: 'Новое сообщение от учителя',
        body: teacherPack.generalNote.text,
        targetTab: 'dashboard',
        createdAt: teacherPack.generalNote.updatedAt,
        read: false,
      });
    }
  }

  // 1f. Union-merge Conversations (Letter-style threaded comments & voice messages)
  const localMessages = await db.threadMessages.toArray();
  const mergedMap = new Map<string, ThreadMessage>();
  for (const m of localMessages) mergedMap.set(m.id, m);

  for (const rm of remote.conversations.messages ?? []) {
    const existing = mergedMap.get(rm.id);
    if (!existing) {
      mergedMap.set(rm.id, rm);
      await db.threadMessages.put(rm);
      if (rm.author === 'teacher') {
        const previewText = rm.translations?.ko || rm.text || '🎙 음성 편지';
        const isDaily = rm.targetType === 'daily';
        const isKoQuestion = rm.targetType === 'ko_letter' || rm.targetType === 'ko_word';
        await addNotifIfNew({
          id: `msg-${rm.id}`,
          type: 'feedback',
          titleKo: isDaily
            ? 'Meline이 일상 대화방에 메시지를 보냈어요'
            : isKoQuestion
              ? `Meline의 한국어 질문 (${rm.targetLabel || rm.targetId})`
              : `Meline 편지 도착 (${rm.targetLabel || rm.targetId})`,
          titleRu: isDaily
            ? 'Новое сообщение от Meline в общем чате'
            : `Письмо от Meline (${rm.targetLabel || rm.targetId})`,
          body: previewText,
          targetTab: isDaily
            ? 'dashboard'
            : isKoQuestion
              ? 'teach'
              : rm.targetType === 'letter'
                ? 'alphabet'
                : 'vocab',
          targetId: rm.targetId,
          createdAt: rm.createdAt,
          read: false,
        });
      }
    } else if (
      (rm.updatedAt && (!existing.updatedAt || rm.updatedAt > existing.updatedAt)) ||
      (rm.text && !existing.text) ||
      (rm.translations && !existing.translations)
    ) {
      mergedMap.set(rm.id, rm);
      await db.threadMessages.put(rm);
    }
  }

  const mergedMessages = Array.from(mergedMap.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );

  // 1g. Union-merge Catchmind Mini-Game Rounds
  const localRounds = await db.catchmindRounds.toArray();
  const mergedRounds = mergeCatchmindRounds(localRounds, remote.catchmind.rounds ?? []);
  const localRoundIds = new Set(localRounds.map((r) => r.id));
  for (const r of mergedRounds) {
    await db.catchmindRounds.put(r);
    if (!localRoundIds.has(r.id) && r.drawer === 'teacher' && r.status === 'guessing') {
      await addNotifIfNew({
        id: `cm-new-${r.id}`,
        type: 'feedback',
        titleKo: '🎨 선생님이 캐치마인드 새 그림을 그렸어요!',
        titleRu: '🎨 Учитель нарисовал новое слово в Крокодиле!',
        body: '홈 화면에서 그림을 보고 러시아어/한국어로 맞춰보세요!',
        targetTab: 'dashboard',
        targetId: r.id,
        createdAt: r.createdAt,
        read: false,
      });
    }
  }

  // 2. Push Student Progress + Handwriting Submissions + Merged Conversations
  const [vocab, letterProgress, dailyActivity, grammarSummary, submissions] = await Promise.all([
    db.vocab.toArray(),
    db.letterProgress.toArray(),
    db.dailyActivity.toArray(),
    db.grammarSummary.get('summary'),
    db.handwritingSubmissions.orderBy('createdAt').reverse().limit(40).toArray(),
  ]);

  const syncedAt = new Date().toISOString();
  const progressPayload: StudentProgressPayload = {
    updatedAt: syncedAt,
    dailyActivity,
    letterProgress,
    grammarSummary: grammarSummary ?? DEFAULT_GRAMMAR_SUMMARY,
    vocabProgress: vocab.map((v) => ({
      id: v.id,
      deckId: v.deckId,
      stressed: v.stressed,
      meaning: v.meaning,
      pronunciation: v.pronunciation,
      gender: v.gender,
      pos: v.pos,
      note: v.note,
      exampleRu: v.exampleRu,
      exampleKo: v.exampleKo,
      addedBy: v.addedBy,
      masteryStep: v.masteryStep ?? 1,
      state: v.card.state,
      reps: v.card.reps,
      lapses: v.card.lapses,
      stability: v.card.stability,
      intervalMs: getCardIntervalMs(v.card),
      due: v.card.due instanceof Date ? v.card.due.toISOString() : String(v.card.due),
      pronunciationReps: v.pronunciationCard?.reps ?? 0,
      pronunciationIntervalMs: getCardIntervalMs(v.pronunciationCard),
      pronunciationScore: v.pronunciationScore,
      studentAudio: v.studentAudio,
    })),
  };

  const handwritingPayload: HandwritingPayload = {
    updatedAt: syncedAt,
    submissions,
  };

  const patchRes = await fetch(`${GITHUB_API}/${config.gistId.trim()}`, {
    method: 'PATCH',
    headers: authHeaders(config.token),
    body: JSON.stringify({
      files: {
        'student_progress.json': { content: JSON.stringify(progressPayload) },
        'handwriting_submissions.json': { content: JSON.stringify(handwritingPayload) },
        'conversations.json': {
          content: JSON.stringify({ updatedAt: syncedAt, messages: mergedMessages }),
        },
        'catchmind.json': {
          content: JSON.stringify({ updatedAt: syncedAt, rounds: mergedRounds.slice(0, 40) }),
        },
      },
    }),
  });

  if (!patchRes.ok) {
    throw new Error(`학생 진척도 업로드 실패 (${patchRes.status})`);
  }

  const s = await db.settings.get('default');
  if (s?.syncConfig) {
    await db.settings.update('default', {
      syncConfig: { ...s.syncConfig, lastSyncedAt: syncedAt },
    });
  }

  return { newNotifications, syncedAt };
}

/**
 * Teacher Sync: Updates ONLY `teacher_pack.json` in the shared Gist so student data is never overwritten.
 */
export async function pushTeacherPackToGist(
  config: SyncConfig,
  pack: TeacherPackPayload
): Promise<string> {
  const updatedAt = new Date().toISOString();
  const nextPack: TeacherPackPayload = { ...pack, updatedAt };

  const res = await fetch(`${GITHUB_API}/${config.gistId.trim()}`, {
    method: 'PATCH',
    headers: authHeaders(config.token),
    body: JSON.stringify({
      files: {
        'teacher_pack.json': { content: JSON.stringify(nextPack) },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`선생님 데이터 전송 실패 (${res.status})`);
  }

  const s = await db.settings.get('default');
  if (s?.syncConfig) {
    await db.settings.update('default', {
      syncConfig: { ...s.syncConfig, lastSyncedAt: updatedAt },
    });
  }
  return updatedAt;
}

/**
 * Union-merges and pushes conversation thread messages to `conversations.json` without touching student progress.
 */
export async function syncConversationsToGist(
  config: SyncConfig,
  newOrLocalMessages: ThreadMessage[]
): Promise<ThreadMessage[]> {
  const remote = await fetchFullGistState(config);
  const map = new Map<string, ThreadMessage>();
  for (const rm of remote.conversations.messages ?? []) map.set(rm.id, rm);
  for (const lm of newOrLocalMessages) map.set(lm.id, lm);

  const merged = Array.from(map.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const updatedAt = new Date().toISOString();

  const res = await fetch(`${GITHUB_API}/${config.gistId.trim()}`, {
    method: 'PATCH',
    headers: authHeaders(config.token),
    body: JSON.stringify({
      files: {
        'conversations.json': {
          content: JSON.stringify({ updatedAt, messages: merged }),
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`편지 동기화 실패 (${res.status})`);
  }

  return merged;
}

export function mergeCatchmindRounds(
  a: CatchmindRound[],
  b: CatchmindRound[]
): CatchmindRound[] {
  const map = new Map<string, CatchmindRound>();
  const rank = (s: CatchmindRound['status']) => (s === 'guessing' ? 0 : 1);

  for (const r of [...a, ...b]) {
    const existing = map.get(r.id);
    if (!existing) {
      map.set(r.id, r);
    } else {
      const rScore = rank(r.status);
      const eScore = rank(existing.status);
      if (
        rScore > eScore ||
        (rScore === eScore &&
          ((r.updatedAt || r.createdAt) > (existing.updatedAt || existing.createdAt) ||
            r.guesses.length > existing.guesses.length))
      ) {
        map.set(r.id, r);
      }
    }
  }

  return Array.from(map.values()).sort((x, y) => y.createdAt.localeCompare(x.createdAt));
}

/**
 * Union-merges and pushes Catchmind rounds to `catchmind.json` without overwriting other files.
 */
export async function syncCatchmindToGist(
  config: SyncConfig,
  changedRounds: CatchmindRound[]
): Promise<CatchmindRound[]> {
  const remote = await fetchFullGistState(config);
  const merged = mergeCatchmindRounds(remote.catchmind.rounds ?? [], changedRounds).slice(0, 40);
  const updatedAt = new Date().toISOString();

  const res = await fetch(`${GITHUB_API}/${config.gistId.trim()}`, {
    method: 'PATCH',
    headers: authHeaders(config.token),
    body: JSON.stringify({
      files: {
        'catchmind.json': {
          content: JSON.stringify({ updatedAt, rounds: merged }),
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`캐치마인드 동기화 실패 (${res.status})`);
  }

  return merged;
}

/**
 * Seonghun pushes his Korean-teaching pack (`ko_teacher_pack.json`) for Meline!
 */
export async function pushKoTeacherPackToGist(
  config: SyncConfig,
  pack: KoTeacherPackPayload
): Promise<string> {
  const updatedAt = new Date().toISOString();
  const nextPack: KoTeacherPackPayload = { ...pack, updatedAt };

  const res = await fetch(`${GITHUB_API}/${config.gistId.trim()}`, {
    method: 'PATCH',
    headers: authHeaders(config.token),
    body: JSON.stringify({
      files: {
        'ko_teacher_pack.json': { content: JSON.stringify(nextPack) },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`한국어 선생님 데이터 전송 실패 (${res.status})`);
  }

  const s = await db.settings.get('default');
  if (s?.syncConfig) {
    await db.settings.update('default', {
      syncConfig: { ...s.syncConfig, lastSyncedAt: updatedAt },
    });
  }
  return updatedAt;
}

/**
 * Meline Sync (Korean Student + Russian Teacher):
 * 1) Pulls `ko_teacher_pack.json` (Seonghun's Korean words, audio, Hangul specimens, feedback),
 *    merges `conversations.json` and `catchmind.json`, creates notifications for Meline!
 * 2) Pushes Meline's Korean study progress (`ko_student_progress.json`, `ko_handwriting_submissions.json`)
 *    plus merged conversations and catchmind rounds.
 */
export async function syncAsMeline(config: SyncConfig): Promise<{
  newNotifications: number;
  syncedAt: string;
}> {
  const remote = await fetchFullGistState(config);
  const koPack = remote.koTeacherPack;
  let newNotifications = 0;

  const existingNotifications = await db.notifications.toArray();
  const notifIds = new Set(existingNotifications.map((n) => n.id));
  const addNotifIfNew = async (notif: AppNotification) => {
    if (notifIds.has(notif.id)) return;
    notifIds.add(notif.id);
    await db.notifications.put(notif);
    newNotifications++;
  };

  // 1a. Merge Seonghun's custom Korean words
  for (const kw of koPack.customWords ?? []) {
    const existing = await db.koVocab.get(kw.id);
    if (!existing) {
      const rec: KoreanVocabRecord = {
        id: kw.id,
        deckId: kw.deckId || 'teacher',
        korean: kw.korean,
        russianPron: kw.russianPron || '',
        meaningRu: kw.meaningRu,
        meaningEn: kw.meaningEn,
        pos: kw.pos || 'noun',
        note: kw.note,
        exampleKo: kw.exampleKo || kw.korean,
        exampleRu: kw.exampleRu || kw.meaningRu,
        isCustom: true,
        addedBy: 'teacher',
        teacherAudio: kw.teacherAudio,
        updatedAt: kw.createdAt,
        card: createNewFsrsCard(new Date()),
      };
      await db.koVocab.put(rec);
      await addNotifIfNew({
        id: `ko-word-${kw.id}`,
        type: 'word',
        titleKo: `성훈이 새 한국어 단어를 추가했어요: ${kw.korean}`,
        titleRu: `Сонхун добавил корейское слово: ${kw.korean}`,
        body: `${kw.meaningRu}${kw.teacherAudio ? ' (🎙 Озвучка)' : ''}`,
        targetTab: 'vocab',
        targetId: kw.id,
        createdAt: kw.createdAt || new Date().toISOString(),
        read: false,
      });
    } else if (kw.teacherAudio && kw.teacherAudio !== existing.teacherAudio) {
      await db.koVocab.update(kw.id, { teacherAudio: kw.teacherAudio });
    }
  }

  // 1b. Merge Seonghun's Korean word audio overrides
  for (const [wordId, info] of Object.entries(koPack.wordAudioOverrides ?? {})) {
    const existing = await db.koVocab.get(wordId);
    if (existing && info.audioDataUrl && existing.teacherAudio !== info.audioDataUrl) {
      await db.koVocab.update(wordId, {
        teacherAudio: info.audioDataUrl,
        updatedAt: info.updatedAt,
      });
      await addNotifIfNew({
        id: `ko-audio-${wordId}-${info.updatedAt}`,
        type: 'audio',
        titleKo: `한국어 발음 도착: ${existing.korean}`,
        titleRu: `Сонхун озвучил слово: ${existing.korean}`,
        body: existing.meaningRu,
        targetTab: 'vocab',
        targetId: wordId,
        createdAt: info.updatedAt,
        read: false,
      });
    }
  }

  // 1c. Merge Seonghun's Hangul audio & handwritten specimens
  for (const [letterId, info] of Object.entries(koPack.letterAudio ?? {})) {
    const existing = await db.koTeacherLetterAudio.get(letterId);
    if (!existing || existing.updatedAt !== info.updatedAt) {
      await db.koTeacherLetterAudio.put({
        letterId,
        audioDataUrl: info.audioDataUrl,
        updatedAt: info.updatedAt,
      });
    }
  }

  for (const [letterId, spec] of Object.entries(koPack.letterSpecimens ?? {})) {
    const existing = await db.koTeacherLetterSpecimens.get(letterId);
    if (!existing || existing.updatedAt !== spec.updatedAt) {
      await db.koTeacherLetterSpecimens.put({
        letterId,
        imageDataUrl: spec.imageDataUrl,
        comment: spec.comment,
        updatedAt: spec.updatedAt,
      });
      const letterObj = HANGUL_ALPHABET.find((l) => l.id === letterId);
      const label = letterObj ? letterObj.char : letterId;
      await addNotifIfNew({
        id: `ko-spec-${letterId}-${spec.updatedAt}`,
        type: 'feedback',
        titleKo: `성훈이 한글 본보기(${label})를 써줬어요!`,
        titleRu: `Сонхун написал образец хангыля: ${label}`,
        body: spec.comment || label,
        targetTab: 'alphabet',
        targetId: letterId,
        createdAt: spec.updatedAt,
        read: false,
      });
    }
  }

  // 1d. Merge Seonghun's Hangul handwriting reviews
  for (const [subId, rev] of Object.entries(koPack.handwritingReviews ?? {})) {
    const existing = await db.koHandwritingSubmissions.get(subId);
    if (existing && existing.reviewedAt !== rev.reviewedAt) {
      await db.koHandwritingSubmissions.update(subId, {
        teacherComment: rev.teacherComment,
        teacherRating: rev.teacherRating,
        reviewedAt: rev.reviewedAt,
      });
    }
  }

  // 1e. Merge Seonghun's general cheer note to Meline
  if (koPack.generalNote?.text) {
    const currentSettings = await db.settings.get('default');
    if (currentSettings && currentSettings.seonghunGeneralNoteAt !== koPack.generalNote.updatedAt) {
      await db.settings.update('default', {
        seonghunGeneralNote: koPack.generalNote.text,
        seonghunGeneralNoteAt: koPack.generalNote.updatedAt,
      });
      await addNotifIfNew({
        id: `sh-note-${koPack.generalNote.updatedAt}`,
        type: 'feedback',
        titleKo: '성훈이 새 응원 메시지를 보냈어요',
        titleRu: 'Новое сообщение от Сонхуна',
        body: koPack.generalNote.text,
        targetTab: 'dashboard',
        createdAt: koPack.generalNote.updatedAt,
        read: false,
      });
    }
  }

  // 1f. Union-merge Conversations
  const localMessages = await db.threadMessages.toArray();
  const mergedMap = new Map<string, ThreadMessage>();
  for (const m of localMessages) mergedMap.set(m.id, m);

  for (const rm of remote.conversations.messages ?? []) {
    const existing = mergedMap.get(rm.id);
    if (!existing) {
      mergedMap.set(rm.id, rm);
      await db.threadMessages.put(rm);
      if (rm.author === 'student') {
        const previewText = rm.translations?.ru || rm.text || '🎙 Голосовое письмо';
        const isDaily = rm.targetType === 'daily';
        const isRuQuestion = rm.targetType === 'letter' || rm.targetType === 'word';
        await addNotifIfNew({
          id: `m-msg-${rm.id}`,
          type: 'feedback',
          titleKo: isDaily
            ? '성훈이 일상 대화방에 메시지를 보냈어요'
            : `성훈 편지 도착 (${rm.targetLabel || rm.targetId})`,
          titleRu: isDaily
            ? 'Сонхун написал в общий чат'
            : isRuQuestion
              ? `Вопрос от Сонхуна (${rm.targetLabel || rm.targetId})`
              : `Письмо от Сонхуна (${rm.targetLabel || rm.targetId})`,
          body: previewText,
          targetTab: isDaily
            ? 'dashboard'
            : isRuQuestion
              ? 'teach'
              : rm.targetType === 'ko_letter'
                ? 'alphabet'
                : 'vocab',
          targetId: rm.targetId,
          createdAt: rm.createdAt,
          read: false,
        });
      }
    } else if (
      (rm.updatedAt && (!existing.updatedAt || rm.updatedAt > existing.updatedAt)) ||
      (rm.text && !existing.text) ||
      (rm.translations && !existing.translations)
    ) {
      mergedMap.set(rm.id, rm);
      await db.threadMessages.put(rm);
    }
  }

  const mergedMessages = Array.from(mergedMap.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );

  // 1g. Union-merge Catchmind Rounds
  const localRounds = await db.catchmindRounds.toArray();
  const mergedRounds = mergeCatchmindRounds(localRounds, remote.catchmind.rounds ?? []);
  const localRoundIds = new Set(localRounds.map((r) => r.id));
  for (const r of mergedRounds) {
    await db.catchmindRounds.put(r);
    if (!localRoundIds.has(r.id) && r.drawer === 'student' && r.status === 'guessing') {
      await addNotifIfNew({
        id: `m-cm-${r.id}`,
        type: 'feedback',
        titleKo: '🎨 성훈이 캐치마인드 새 그림을 그렸어요!',
        titleRu: '🎨 Сонхун нарисовал новое слово в Крокодиле!',
        body: 'Угадайте рисунок на главной странице!',
        targetTab: 'dashboard',
        targetId: r.id,
        createdAt: r.createdAt,
        read: false,
      });
    }
  }

  // 2. Push Meline's Korean study progress + Hangul handwriting + merged Conversations & Catchmind
  const [koVocab, koLetterProgress, koDailyActivity, koGrammarSummary, koSubmissions] =
    await Promise.all([
      db.koVocab.toArray(),
      db.koLetterProgress.toArray(),
      db.koDailyActivity.toArray(),
      db.koGrammarSummary.get('summary'),
      db.koHandwritingSubmissions.orderBy('createdAt').reverse().limit(40).toArray(),
    ]);

  const syncedAt = new Date().toISOString();
  const koProgressPayload: KoStudentProgressPayload = {
    updatedAt: syncedAt,
    dailyActivity: koDailyActivity,
    letterProgress: koLetterProgress,
    grammarSummary: koGrammarSummary ?? DEFAULT_KO_GRAMMAR_SUMMARY,
    vocabProgress: koVocab.map((v) => ({
      id: v.id,
      deckId: v.deckId,
      korean: v.korean,
      russianPron: v.russianPron,
      meaningRu: v.meaningRu,
      meaningEn: v.meaningEn,
      pos: v.pos,
      note: v.note,
      exampleKo: v.exampleKo,
      exampleRu: v.exampleRu,
      addedBy: v.addedBy,
      state: v.card.state,
      reps: v.card.reps,
      lapses: v.card.lapses,
      stability: v.card.stability,
      intervalMs: getCardIntervalMs(v.card),
      due: v.card.due instanceof Date ? v.card.due.toISOString() : String(v.card.due),
      pronunciationReps: v.pronunciationCard?.reps ?? 0,
      pronunciationIntervalMs: getCardIntervalMs(v.pronunciationCard),
      pronunciationScore: v.pronunciationScore,
      studentAudio: v.studentAudio,
    })),
  };

  const patchRes = await fetch(`${GITHUB_API}/${config.gistId.trim()}`, {
    method: 'PATCH',
    headers: authHeaders(config.token),
    body: JSON.stringify({
      files: {
        'ko_student_progress.json': { content: JSON.stringify(koProgressPayload) },
        'ko_handwriting_submissions.json': {
          content: JSON.stringify({ updatedAt: syncedAt, submissions: koSubmissions }),
        },
        'conversations.json': {
          content: JSON.stringify({ updatedAt: syncedAt, messages: mergedMessages }),
        },
        'catchmind.json': {
          content: JSON.stringify({ updatedAt: syncedAt, rounds: mergedRounds.slice(0, 40) }),
        },
      },
    }),
  });

  if (!patchRes.ok) {
    throw new Error(`Meline 학습 기록 동기화 실패 (${patchRes.status})`);
  }

  const s = await db.settings.get('default');
  if (s?.syncConfig) {
    await db.settings.update('default', {
      syncConfig: { ...s.syncConfig, lastSyncedAt: syncedAt },
    });
  }

  return { newNotifications, syncedAt };
}

/**
 * Encodes Gist ID + Token into a single URL-safe invite code for the Russian friend.
 */
export function encodeTeacherInvite(gistId: string, token: string): string {
  const json = JSON.stringify({ g: gistId.trim(), t: token.trim() });
  return btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function decodeTeacherInvite(code: string): { gistId: string; token: string } | null {
  try {
    const cleaned = code.trim().replace(/-/g, '+').replace(/_/g, '/');
    const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
    const json = decodeURIComponent(escape(atob(padded)));
    const parsed = JSON.parse(json) as { g?: string; t?: string };
    if (parsed.g && parsed.t) {
      return { gistId: parsed.g, token: parsed.t };
    }
    return null;
  } catch {
    return null;
  }
}

export function buildTeacherInviteUrl(gistId: string, token: string): string {
  const code = encodeTeacherInvite(gistId, token);
  return `${window.location.origin}${window.location.pathname}?invite=${code}`;
}
