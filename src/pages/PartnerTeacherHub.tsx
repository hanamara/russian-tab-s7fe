import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Mail,
  MessageSquare,
  Mic,
  PenTool,
  Plus,
  RefreshCw,
  Send,
  Square,
  UserCheck,
  Volume2,
} from 'lucide-react';
import { CYRILLIC_ALPHABET } from '../data/alphabet';
import { HANGUL_ALPHABET } from '../data/hangul';
import { INITIAL_KOREAN_VOCAB } from '../data/koreanVocab';
import { INITIAL_VOCAB, type Gender, type PartOfSpeech } from '../data/vocabulary';
import {
  db,
  DEFAULT_GRAMMAR_SUMMARY,
  DEFAULT_KO_GRAMMAR_SUMMARY,
  type AppSettings,
  type DailyActivity,
  type HandwritingSubmission,
  type ThreadMessage,
} from '../db/database';
import { playAudioDataUrl, startVoiceRecording, type ActiveRecorder } from '../lib/audio';
import { useDeviceInputProfile } from '../lib/device';
import { createNewFsrsCard } from '../lib/fsrs';
import {
  fetchFullGistState,
  pushKoTeacherPackToGist,
  pushTeacherPackToGist,
  syncConversationsToGist,
  type FullGistState,
  type KoTeacherCustomWord,
  type KoTeacherPackPayload,
  type TeacherCustomWord,
  type TeacherPackPayload,
} from '../lib/gistSync';
import {
  formatIntervalDuration,
  getCardIntervalMs,
  getMasteryTierFromIntervalMs,
} from '../lib/mastery';
import { speakKorean, speakRussian } from '../lib/tts';
import { sortKoreanVocabShortestFirst, sortVocabShortestFirst } from '../lib/wordOrder';
import { AnkiMasteryBar } from '../components/AnkiMasteryBar';
import { LetterThreadPanel } from '../components/LetterThreadPanel';
import { SPenCanvas, type SPenCanvasHandle } from '../components/SPenCanvas';
import { ThreadContextCard } from '../components/ThreadContextCard';

interface PartnerTeacherHubProps {
  /** 'ko' = Seonghun teaching Korean to Meline; 'ru' = Meline teaching Russian to Seonghun */
  teachLang: 'ko' | 'ru';
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

type HubSection = 'overview' | 'pronunciation' | 'handwriting' | 'letters';

export const PartnerTeacherHub: React.FC<PartnerTeacherHubProps> = ({
  teachLang,
  settings,
  onUpdateSettings,
}) => {
  const lang = settings.language;
  const { hasPenExperience } = useDeviceInputProfile();
  const isTeachingKo = teachLang === 'ko';
  const partnerName = isTeachingKo ? 'Meline' : lang === 'ru' ? 'Сонхун' : '성훈';
  const authorRole: 'student' | 'teacher' = isTeachingKo ? 'student' : 'teacher';
  const accentBg = isTeachingKo ? 'bg-blue-500' : 'bg-emerald-500';
  const accentText = isTeachingKo ? 'text-blue-400' : 'text-emerald-400';

  const [section, setSection] = useState<HubSection>('overview');
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [gistState, setGistState] = useState<FullGistState | null>(null);
  const [cheerNoteText, setCheerNoteText] = useState('');

  // Handwriting Specimen Composer
  const specimenCanvasRef = useRef<SPenCanvasHandle>(null);
  const [specimenLetterId, setSpecimenLetterId] = useState<string>(
    isTeachingKo ? HANGUL_ALPHABET[0].id : CYRILLIC_ALPHABET[0].id
  );
  const [specimenComment, setSpecimenComment] = useState('');

  // Student handwriting feedback drafts
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [ratingDrafts, setRatingDrafts] = useState<
    Record<string, 'great' | 'good' | 'practice'>
  >({});

  // Single-card pronunciation recorder
  const [audioCardIdx, setAudioCardIdx] = useState(0);
  const [recordingTarget, setRecordingTarget] = useState<string | null>(null);
  const recorderRef = useRef<ActiveRecorder | null>(null);

  // Add new word form
  const [showAddWord, setShowAddWord] = useState(false);
  const [newWord, setNewWord] = useState({
    primary: '', // Korean (when teachLang='ko') or Russian stressed (when teachLang='ru')
    meaning: '', // Russian meaning (when teachLang='ko') or Korean meaning (when teachLang='ru')
    pronunciation: '',
    gender: 'none' as Gender,
    pos: 'noun' as PartOfSpeech,
    examplePrimary: '',
  });
  const [newWordAudio, setNewWordAudio] = useState<string | undefined>(undefined);

  // Letter thread drawer & inbox selection
  const [activeThread, setActiveThread] = useState<{
    targetType: 'letter' | 'word' | 'ko_letter' | 'ko_word';
    targetId: string;
    targetLabel: string;
  } | null>(null);
  const [selectedInboxKey, setSelectedInboxKey] = useState<string | null>(null);

  useEffect(() => {
    setSpecimenLetterId(isTeachingKo ? HANGUL_ALPHABET[0].id : CYRILLIC_ALPHABET[0].id);
    setAudioCardIdx(0);
    setSelectedInboxKey(null);
  }, [isTeachingKo]);

  const loadLocalFallback = async (): Promise<FullGistState> => {
    const [
      vocab,
      letterProgress,
      dailyActivity,
      grammarSummary,
      submissions,
      letterAudios,
      letterSpecimens,
      koVocab,
      koLetterProgress,
      koDailyActivity,
      koGrammarSummary,
      koSubmissions,
      koLetterAudios,
      koLetterSpecimens,
      threadMsgs,
      catchmindRounds,
    ] = await Promise.all([
      db.vocab.toArray(),
      db.letterProgress.toArray(),
      db.dailyActivity.toArray(),
      db.grammarSummary.get('summary'),
      db.handwritingSubmissions.orderBy('createdAt').reverse().toArray(),
      db.teacherLetterAudio.toArray(),
      db.teacherLetterSpecimens.toArray(),
      db.koVocab.toArray(),
      db.koLetterProgress.toArray(),
      db.koDailyActivity.toArray(),
      db.koGrammarSummary.get('summary'),
      db.koHandwritingSubmissions.orderBy('createdAt').reverse().toArray(),
      db.koTeacherLetterAudio.toArray(),
      db.koTeacherLetterSpecimens.toArray(),
      db.threadMessages.toArray(),
      db.catchmindRounds.toArray(),
    ]);

    const ruLetterAudioMap: TeacherPackPayload['letterAudio'] = {};
    for (const a of letterAudios) ruLetterAudioMap[a.letterId] = { audioDataUrl: a.audioDataUrl, updatedAt: a.updatedAt };
    const ruSpecimenMap: NonNullable<TeacherPackPayload['letterSpecimens']> = {};
    for (const s of letterSpecimens) ruSpecimenMap[s.letterId] = { imageDataUrl: s.imageDataUrl, comment: s.comment, updatedAt: s.updatedAt };
    const ruWordAudio: TeacherPackPayload['wordAudioOverrides'] = {};
    const ruCustomWords: TeacherCustomWord[] = [];
    for (const v of vocab) {
      if (v.addedBy === 'teacher') {
        ruCustomWords.push({
          id: v.id,
          deckId: v.deckId,
          stressed: v.stressed,
          pronunciation: v.pronunciation,
          meaning: v.meaning,
          pos: v.pos,
          gender: v.gender,
          note: v.note,
          exampleRu: v.exampleRu,
          exampleKo: v.exampleKo,
          teacherAudio: v.teacherAudio,
          createdAt: v.updatedAt ?? new Date().toISOString(),
        });
      } else if (v.teacherAudio) {
        ruWordAudio[v.id] = { audioDataUrl: v.teacherAudio, updatedAt: v.updatedAt ?? new Date().toISOString() };
      }
    }
    const ruHwReviews: TeacherPackPayload['handwritingReviews'] = {};
    for (const s of submissions) {
      if (s.teacherComment) {
        ruHwReviews[s.id] = {
          teacherComment: s.teacherComment,
          teacherRating: s.teacherRating,
          reviewedAt: s.reviewedAt ?? new Date().toISOString(),
        };
      }
    }

    const koLetterAudioMap: KoTeacherPackPayload['letterAudio'] = {};
    for (const a of koLetterAudios) koLetterAudioMap[a.letterId] = { audioDataUrl: a.audioDataUrl, updatedAt: a.updatedAt };
    const koSpecimenMap: NonNullable<KoTeacherPackPayload['letterSpecimens']> = {};
    for (const s of koLetterSpecimens) koSpecimenMap[s.letterId] = { imageDataUrl: s.imageDataUrl, comment: s.comment, updatedAt: s.updatedAt };
    const koWordAudio: KoTeacherPackPayload['wordAudioOverrides'] = {};
    const koCustomWords: KoTeacherCustomWord[] = [];
    for (const v of koVocab) {
      if (v.addedBy === 'teacher') {
        koCustomWords.push({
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
          teacherAudio: v.teacherAudio,
          createdAt: v.updatedAt ?? new Date().toISOString(),
        });
      } else if (v.teacherAudio) {
        koWordAudio[v.id] = { audioDataUrl: v.teacherAudio, updatedAt: v.updatedAt ?? new Date().toISOString() };
      }
    }
    const koHwReviews: KoTeacherPackPayload['handwritingReviews'] = {};
    for (const s of koSubmissions) {
      if (s.teacherComment) {
        koHwReviews[s.id] = {
          teacherComment: s.teacherComment,
          teacherRating: s.teacherRating,
          reviewedAt: s.reviewedAt ?? new Date().toISOString(),
        };
      }
    }

    const nowIso = new Date().toISOString();
    return {
      studentProgress: {
        updatedAt: nowIso,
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
      },
      handwriting: { updatedAt: nowIso, submissions },
      teacherPack: {
        updatedAt: nowIso,
        generalNote: settings.teacherGeneralNote
          ? { text: settings.teacherGeneralNote, updatedAt: settings.teacherGeneralNoteAt ?? nowIso }
          : undefined,
        customWords: ruCustomWords,
        wordAudioOverrides: ruWordAudio,
        letterAudio: ruLetterAudioMap,
        letterSpecimens: ruSpecimenMap,
        handwritingReviews: ruHwReviews,
      },
      koStudentProgress: {
        updatedAt: nowIso,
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
      },
      koHandwriting: { updatedAt: nowIso, submissions: koSubmissions },
      koTeacherPack: {
        updatedAt: nowIso,
        generalNote: settings.seonghunGeneralNote
          ? { text: settings.seonghunGeneralNote, updatedAt: settings.seonghunGeneralNoteAt ?? nowIso }
          : undefined,
        customWords: koCustomWords,
        wordAudioOverrides: koWordAudio,
        letterAudio: koLetterAudioMap,
        letterSpecimens: koSpecimenMap,
        handwritingReviews: koHwReviews,
      },
      conversations: { updatedAt: nowIso, messages: threadMsgs },
      catchmind: { updatedAt: nowIso, rounds: catchmindRounds },
    };
  };

  const refreshData = async () => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      const cfg = settings.syncConfig;
      const state =
        cfg?.gistId && cfg?.token ? await fetchFullGistState(cfg) : await loadLocalFallback();
      setGistState(state);
      setCheerNoteText(
        isTeachingKo
          ? state.koTeacherPack.generalNote?.text ?? ''
          : state.teacherPack.generalNote?.text ?? ''
      );
      if (cfg?.gistId && cfg?.token) {
        setStatusMsg(
          lang === 'ru'
            ? `Данные (${partnerName}) обновлены!`
            : `${partnerName}의 최신 학습 진척도를 불러왔습니다!`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '동기화 오류');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    void refreshData();
  }, [settings.syncConfig?.gistId, teachLang]);

  const commitRuPack = async (nextPack: TeacherPackPayload, koMsg: string, ruMsg: string) => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      if (settings.syncConfig?.gistId && settings.syncConfig?.token) {
        await pushTeacherPackToGist(settings.syncConfig, nextPack);
      } else {
        if (nextPack.generalNote?.text) {
          onUpdateSettings({
            teacherGeneralNote: nextPack.generalNote.text,
            teacherGeneralNoteAt: nextPack.generalNote.updatedAt,
          });
        }
        for (const tw of nextPack.customWords) {
          const ex = await db.vocab.get(tw.id);
          if (!ex) {
            await db.vocab.put({
              ...tw,
              isCustom: true,
              addedBy: 'teacher',
              masteryStep: 1,
              updatedAt: tw.createdAt,
              card: createNewFsrsCard(new Date()),
            });
          } else if (tw.teacherAudio) {
            await db.vocab.update(tw.id, { teacherAudio: tw.teacherAudio });
          }
        }
        for (const [wid, info] of Object.entries(nextPack.wordAudioOverrides)) {
          await db.vocab.update(wid, { teacherAudio: info.audioDataUrl, updatedAt: info.updatedAt });
        }
        for (const [lid, a] of Object.entries(nextPack.letterAudio)) {
          await db.teacherLetterAudio.put({ letterId: lid, audioDataUrl: a.audioDataUrl, updatedAt: a.updatedAt });
        }
        for (const [lid, sp] of Object.entries(nextPack.letterSpecimens ?? {})) {
          await db.teacherLetterSpecimens.put({ letterId: lid, imageDataUrl: sp.imageDataUrl, comment: sp.comment, updatedAt: sp.updatedAt });
        }
        for (const [sid, rev] of Object.entries(nextPack.handwritingReviews)) {
          await db.handwritingSubmissions.update(sid, {
            teacherComment: rev.teacherComment,
            teacherRating: rev.teacherRating,
            reviewedAt: rev.reviewedAt,
          });
        }
      }
      setGistState((prev) => (prev ? { ...prev, teacherPack: nextPack } : prev));
      setStatusMsg(lang === 'ru' ? ruMsg : koMsg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '전송 실패');
    } finally {
      setSyncing(false);
    }
  };

  const commitKoPack = async (nextPack: KoTeacherPackPayload, koMsg: string, ruMsg: string) => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      if (settings.syncConfig?.gistId && settings.syncConfig?.token) {
        await pushKoTeacherPackToGist(settings.syncConfig, nextPack);
      } else {
        if (nextPack.generalNote?.text) {
          onUpdateSettings({
            seonghunGeneralNote: nextPack.generalNote.text,
            seonghunGeneralNoteAt: nextPack.generalNote.updatedAt,
          });
        }
        for (const kw of nextPack.customWords) {
          const ex = await db.koVocab.get(kw.id);
          if (!ex) {
            await db.koVocab.put({
              ...kw,
              isCustom: true,
              addedBy: 'teacher',
              updatedAt: kw.createdAt,
              card: createNewFsrsCard(new Date()),
            });
          } else if (kw.teacherAudio) {
            await db.koVocab.update(kw.id, { teacherAudio: kw.teacherAudio });
          }
        }
        for (const [wid, info] of Object.entries(nextPack.wordAudioOverrides)) {
          await db.koVocab.update(wid, { teacherAudio: info.audioDataUrl, updatedAt: info.updatedAt });
        }
        for (const [lid, a] of Object.entries(nextPack.letterAudio)) {
          await db.koTeacherLetterAudio.put({ letterId: lid, audioDataUrl: a.audioDataUrl, updatedAt: a.updatedAt });
        }
        for (const [lid, sp] of Object.entries(nextPack.letterSpecimens ?? {})) {
          await db.koTeacherLetterSpecimens.put({ letterId: lid, imageDataUrl: sp.imageDataUrl, comment: sp.comment, updatedAt: sp.updatedAt });
        }
        for (const [sid, rev] of Object.entries(nextPack.handwritingReviews)) {
          await db.koHandwritingSubmissions.update(sid, {
            teacherComment: rev.teacherComment,
            teacherRating: rev.teacherRating,
            reviewedAt: rev.reviewedAt,
          });
        }
      }
      setGistState((prev) => (prev ? { ...prev, koTeacherPack: nextPack } : prev));
      setStatusMsg(lang === 'ru' ? ruMsg : koMsg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '전송 실패');
    } finally {
      setSyncing(false);
    }
  };

  const toggleRecording = async (targetKey: string, onCaptured: (dataUrl: string) => void) => {
    setErrorMsg(null);
    if (recordingTarget === targetKey) {
      setRecordingTarget(null);
      if (recorderRef.current) {
        try {
          const url = await recorderRef.current.stop();
          onCaptured(url);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : '녹음 실패');
        } finally {
          recorderRef.current = null;
        }
      }
      return;
    }
    if (recorderRef.current) {
      recorderRef.current.cancel();
      recorderRef.current = null;
    }
    try {
      const rec = await startVoiceRecording();
      recorderRef.current = rec;
      setRecordingTarget(targetKey);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '마이크 권한이 필요합니다.');
    }
  };

  const handleSaveCheerNote = async () => {
    if (!gistState || !cheerNoteText.trim()) return;
    const now = new Date().toISOString();
    if (isTeachingKo) {
      await commitKoPack(
        { ...gistState.koTeacherPack, generalNote: { text: cheerNoteText.trim(), updatedAt: now }, updatedAt: now },
        'Meline 홈 화면에 응원 메시지를 보냈어요!',
        'Сообщение отправлено для Meline!'
      );
    } else {
      await commitRuPack(
        { ...gistState.teacherPack, generalNote: { text: cheerNoteText.trim(), updatedAt: now }, updatedAt: now },
        '성훈 홈 화면에 응원 메시지를 보냈어요!',
        'Сообщение отправлено Сонхуну!'
      );
    }
  };

  const handleSaveWordAudio = async (wordId: string, audioDataUrl: string) => {
    if (!gistState) return;
    const now = new Date().toISOString();
    if (isTeachingKo) {
      await commitKoPack(
        {
          ...gistState.koTeacherPack,
          wordAudioOverrides: { ...gistState.koTeacherPack.wordAudioOverrides, [wordId]: { audioDataUrl, updatedAt: now } },
          customWords: gistState.koTeacherPack.customWords.map((w) =>
            w.id === wordId ? { ...w, teacherAudio: audioDataUrl } : w
          ),
          updatedAt: now,
        },
        '한국어 발음이 저장되어 Meline 단어장에 반영되었어요!',
        'Корейская озвучка сохранена!'
      );
    } else {
      await commitRuPack(
        {
          ...gistState.teacherPack,
          wordAudioOverrides: { ...gistState.teacherPack.wordAudioOverrides, [wordId]: { audioDataUrl, updatedAt: now } },
          customWords: gistState.teacherPack.customWords.map((w) =>
            w.id === wordId ? { ...w, teacherAudio: audioDataUrl } : w
          ),
          updatedAt: now,
        },
        '러시아어 발음이 저장되어 성훈 단어장에 반영되었어요!',
        'Русская озвучка сохранена и отправлена Сонхуну!'
      );
    }
  };

  const handleSaveLetterAudio = async (letterId: string, audioDataUrl: string) => {
    if (!gistState) return;
    const now = new Date().toISOString();
    if (isTeachingKo) {
      await commitKoPack(
        {
          ...gistState.koTeacherPack,
          letterAudio: { ...gistState.koTeacherPack.letterAudio, [letterId]: { audioDataUrl, updatedAt: now } },
          updatedAt: now,
        },
        '한글 발음이 저장되었습니다!',
        'Озвучка буквы хангыля сохранена!'
      );
    } else {
      await commitRuPack(
        {
          ...gistState.teacherPack,
          letterAudio: { ...gistState.teacherPack.letterAudio, [letterId]: { audioDataUrl, updatedAt: now } },
          updatedAt: now,
        },
        '러시아어 알파벳 발음이 저장되었습니다!',
        'Озвучка буквы сохранена!'
      );
    }
  };

  const handleSaveSpecimen = async () => {
    if (!gistState) return;
    const img = specimenCanvasRef.current?.exportSnapshot();
    const existing = isTeachingKo
      ? gistState.koTeacherPack.letterSpecimens?.[specimenLetterId]
      : gistState.teacherPack.letterSpecimens?.[specimenLetterId];
    const finalImg = img || existing?.imageDataUrl || '';
    if (!finalImg && !specimenComment.trim()) {
      setErrorMsg(lang === 'ru' ? 'Напишите букву или комментарий.' : '글자를 쓰거나 코멘트를 입력해 주세요.');
      return;
    }
    const now = new Date().toISOString();
    if (isTeachingKo) {
      await commitKoPack(
        {
          ...gistState.koTeacherPack,
          letterSpecimens: {
            ...(gistState.koTeacherPack.letterSpecimens ?? {}),
            [specimenLetterId]: { imageDataUrl: finalImg, comment: specimenComment.trim() || undefined, updatedAt: now },
          },
          updatedAt: now,
        },
        '성훈 한글 필기 본보기가 Meline 한글 화면에 반영되었어요!',
        'Образец хангыля отправлен для Meline!'
      );
    } else {
      await commitRuPack(
        {
          ...gistState.teacherPack,
          letterSpecimens: {
            ...(gistState.teacherPack.letterSpecimens ?? {}),
            [specimenLetterId]: { imageDataUrl: finalImg, comment: specimenComment.trim() || undefined, updatedAt: now },
          },
          updatedAt: now,
        },
        'Meline 필기체 본보기가 성훈 필기체 화면에 반영되었어요!',
        'Ваш образец прописи отправлен Сонхуну!'
      );
    }
    setSpecimenComment('');
  };

  const handleSaveHandwritingFeedback = async (sub: HandwritingSubmission) => {
    if (!gistState) return;
    const comment = (commentDrafts[sub.id] ?? sub.teacherComment ?? '').trim();
    const rating = ratingDrafts[sub.id] ?? sub.teacherRating ?? 'good';
    if (!comment) return;
    const now = new Date().toISOString();
    if (isTeachingKo) {
      await commitKoPack(
        {
          ...gistState.koTeacherPack,
          handwritingReviews: {
            ...gistState.koTeacherPack.handwritingReviews,
            [sub.id]: { teacherComment: comment, teacherRating: rating, reviewedAt: now },
          },
          updatedAt: now,
        },
        '한글 필기 피드백을 보냈어요!',
        'Комментарий к хангылю отправлен!'
      );
    } else {
      await commitRuPack(
        {
          ...gistState.teacherPack,
          handwritingReviews: {
            ...gistState.teacherPack.handwritingReviews,
            [sub.id]: { teacherComment: comment, teacherRating: rating, reviewedAt: now },
          },
          updatedAt: now,
        },
        '필기체 피드백을 보냈어요!',
        'Комментарий к почерку отправлен Сонхуну!'
      );
    }
  };

  const handleAddWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gistState || !newWord.primary.trim() || !newWord.meaning.trim()) return;
    const now = new Date().toISOString();

    if (isTeachingKo) {
      const kw: KoTeacherCustomWord = {
        id: `ko-teacher-${Date.now()}`,
        deckId: 'teacher',
        korean: newWord.primary.trim(),
        meaningRu: newWord.meaning.trim(),
        russianPron: newWord.pronunciation.trim(),
        pos: newWord.pos,
        exampleKo: newWord.examplePrimary.trim() || newWord.primary.trim(),
        exampleRu: newWord.meaning.trim(),
        teacherAudio: newWordAudio,
        createdAt: now,
      };
      await commitKoPack(
        { ...gistState.koTeacherPack, customWords: [kw, ...(gistState.koTeacherPack.customWords ?? [])], updatedAt: now },
        `새 한국어 단어 「${kw.korean}」가 Meline 단어장에 추가되었어요!`,
        `Слово «${kw.korean}» добавлено для Meline!`
      );
    } else {
      const rw: TeacherCustomWord = {
        id: `teacher-${Date.now()}`,
        deckId: 'teacher',
        stressed: newWord.primary.trim(),
        meaning: newWord.meaning.trim(),
        pronunciation: newWord.pronunciation.trim() || (newWordAudio ? '원어민 녹음' : 'TTS 참고'),
        gender: newWord.gender,
        pos: newWord.pos,
        exampleRu: newWord.examplePrimary.trim() || newWord.primary.trim(),
        exampleKo: newWord.meaning.trim(),
        teacherAudio: newWordAudio,
        createdAt: now,
      };
      await commitRuPack(
        { ...gistState.teacherPack, customWords: [rw, ...(gistState.teacherPack.customWords ?? [])], updatedAt: now },
        `새 러시아어 단어 「${rw.stressed}」가 성훈 단어장에 추가되었어요!`,
        `Слово «${rw.stressed}» добавлено Сонхуну!`
      );
    }

    setNewWord({ primary: '', meaning: '', pronunciation: '', gender: 'none', pos: 'noun', examplePrimary: '' });
    setNewWordAudio(undefined);
    setShowAddWord(false);
  };

  const handleMessageSaved = async (saved: ThreadMessage) => {
    setGistState((prev) => {
      if (!prev) return prev;
      const exists = prev.conversations.messages.some((m) => m.id === saved.id);
      const nextMsgs = exists
        ? prev.conversations.messages.map((m) => (m.id === saved.id ? saved : m))
        : [...prev.conversations.messages, saved];
      return { ...prev, conversations: { updatedAt: new Date().toISOString(), messages: nextMsgs } };
    });
    if (settings.syncConfig?.gistId && settings.syncConfig?.token) {
      try {
        const merged = await syncConversationsToGist(settings.syncConfig, [saved]);
        setGistState((prev) =>
          prev ? { ...prev, conversations: { updatedAt: new Date().toISOString(), messages: merged } } : prev
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '편지 동기화 오류');
      }
    }
  };

  // =========================================================================
  // UNIFIED DERIVED STATS (works identically for teachLang === 'ko' OR 'ru')
  // =========================================================================
  const totalLetters = isTeachingKo ? HANGUL_ALPHABET.length : CYRILLIC_ALPHABET.length;
  const masteredLetters = isTeachingKo
    ? (gistState?.koStudentProgress?.letterProgress ?? []).filter((l) => l.mastered).length
    : (gistState?.studentProgress?.letterProgress ?? []).filter((l) => l.mastered).length;

  const unifiedVocab = useMemo(() => {
    if (isTeachingKo) {
      return (gistState?.koStudentProgress?.vocabProgress ?? []).map((v) => ({
        id: v.id,
        primary: v.korean,
        meaning: v.meaningRu,
        reps: v.reps,
        intervalMs: v.intervalMs ?? 0,
        studentAudio: v.studentAudio,
        pronunciationScore: v.pronunciationScore,
      }));
    }
    return (gistState?.studentProgress?.vocabProgress ?? []).map((v) => ({
      id: v.id,
      primary: v.stressed,
      meaning: v.meaning,
      reps: v.reps,
      intervalMs: v.intervalMs ?? 0,
      studentAudio: v.studentAudio,
      pronunciationScore: v.pronunciationScore,
    }));
  }, [gistState, isTeachingKo]);

  const learnedWordsCount = unifiedVocab.filter((v) => v.reps > 0).length;
  const studentRecordings = unifiedVocab.filter((v) => Boolean(v.studentAudio));
  const topMastered = useMemo(
    () => [...unifiedVocab].filter((v) => v.intervalMs > 0).sort((a, b) => b.intervalMs - a.intervalMs).slice(0, 12),
    [unifiedVocab]
  );

  const grammarPct = useMemo(() => {
    if (isTeachingKo) {
      const g = gistState?.koStudentProgress?.grammarSummary ?? DEFAULT_KO_GRAMMAR_SUMMARY;
      const tot = g.particlesTotal + g.politeTotal + g.sentencesTotal;
      const ok = g.particlesCorrect + g.politeCorrect + g.sentencesCorrect;
      return tot > 0 ? Math.round((ok / tot) * 100) : 0;
    }
    const g = gistState?.studentProgress?.grammarSummary ?? DEFAULT_GRAMMAR_SUMMARY;
    const tot = g.genderTotal + g.casesTotal + g.verbsTotal;
    const ok = g.genderCorrect + g.casesCorrect + g.verbsCorrect;
    return tot > 0 ? Math.round((ok / tot) * 100) : 0;
  }, [gistState, isTeachingKo]);

  const submissions: HandwritingSubmission[] = isTeachingKo
    ? gistState?.koHandwriting?.submissions ?? []
    : gistState?.handwriting?.submissions ?? [];

  const audioQueue = useMemo(() => {
    const learned = [...unifiedVocab]
      .filter((v) => v.intervalMs > 0 || v.reps > 0)
      .sort((a, b) => b.intervalMs - a.intervalMs || b.reps - a.reps);
    const learnedIds = new Set(learned.map((l) => l.id));

    if (isTeachingKo) {
      const teacherAdded = (gistState?.koTeacherPack?.customWords ?? [])
        .filter((w) => !learnedIds.has(w.id))
        .map((w) => ({ id: w.id, primary: w.korean, meaning: w.meaningRu, reps: 0, intervalMs: 0 }));
      const builtins = sortKoreanVocabShortestFirst(INITIAL_KOREAN_VOCAB)
        .filter((w) => !learnedIds.has(w.id))
        .slice(0, 20)
        .map((w) => ({ id: w.id, primary: w.korean, meaning: w.meaningRu, reps: 0, intervalMs: 0 }));
      return [...learned, ...teacherAdded, ...builtins];
    }

    const teacherAdded = (gistState?.teacherPack?.customWords ?? [])
      .filter((w) => !learnedIds.has(w.id))
      .map((w) => ({ id: w.id, primary: w.stressed, meaning: w.meaning, reps: 0, intervalMs: 0 }));
    const builtins = sortVocabShortestFirst(INITIAL_VOCAB)
      .filter((w) => !learnedIds.has(w.id))
      .slice(0, 20)
      .map((w) => ({ id: w.id, primary: w.stressed, meaning: w.meaning, reps: 0, intervalMs: 0 }));
    return [...learned, ...teacherAdded, ...builtins];
  }, [unifiedVocab, gistState, isTeachingKo]);

  const currentAudioWord = audioQueue[audioCardIdx % Math.max(1, audioQueue.length)] ?? null;
  const currentAudioSaved = useMemo(() => {
    if (!currentAudioWord || !gistState) return undefined;
    if (isTeachingKo) {
      return (
        gistState.koTeacherPack.wordAudioOverrides[currentAudioWord.id]?.audioDataUrl ??
        gistState.koTeacherPack.customWords.find((w) => w.id === currentAudioWord.id)?.teacherAudio
      );
    }
    return (
      gistState.teacherPack.wordAudioOverrides[currentAudioWord.id]?.audioDataUrl ??
      gistState.teacherPack.customWords.find((w) => w.id === currentAudioWord.id)?.teacherAudio
    );
  }, [currentAudioWord, gistState, isTeachingKo]);

  const allConversations = gistState?.conversations.messages ?? [];
  const relevantConversations = useMemo(() => {
    const allowed = isTeachingKo ? new Set(['ko_letter', 'ko_word']) : new Set(['letter', 'word']);
    return allConversations.filter((m) => allowed.has(m.targetType));
  }, [allConversations, isTeachingKo]);

  const inboxThreads = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        targetType: 'letter' | 'word' | 'ko_letter' | 'ko_word';
        targetId: string;
        targetLabel: string;
        count: number;
        hasVoice: boolean;
        lastAt: string;
        lastPreview: string;
      }
    >();
    for (const m of relevantConversations) {
      if (m.targetType === 'daily') continue;
      const key = `${m.targetType}:${m.targetId}`;
      const existing = map.get(key);
      const preview = (lang === 'ru' ? m.translations?.ru : m.translations?.ko) || m.text || '🎙 음성 편지';
      if (!existing) {
        map.set(key, {
          key,
          targetType: m.targetType,
          targetId: m.targetId,
          targetLabel: m.targetLabel || m.targetId,
          count: 1,
          hasVoice: Boolean(m.audioDataUrl),
          lastAt: m.createdAt,
          lastPreview: preview,
        });
      } else {
        existing.count += 1;
        if (m.audioDataUrl) existing.hasVoice = true;
        if (m.createdAt > existing.lastAt) {
          existing.lastAt = m.createdAt;
          existing.lastPreview = preview;
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  }, [relevantConversations, lang]);

  const last14Days = useMemo(() => {
    const rows = isTeachingKo
      ? gistState?.koStudentProgress?.dailyActivity ?? []
      : gistState?.studentProgress?.dailyActivity ?? [];
    const actMap = new Map<string, DailyActivity>();
    for (const d of rows) actMap.set(d.date, d);
    const out: { label: string; total: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      const row = actMap.get(key);
      out.push({
        label: `${dt.getMonth() + 1}/${dt.getDate()}`,
        total: row ? row.reviewsCount + row.lettersPracticed + row.grammarSolved : 0,
      });
    }
    return out;
  }, [gistState, isTeachingKo]);
  const maxDayVal = Math.max(5, ...last14Days.map((d) => d.total));

  const renderContext = (
    targetType: 'letter' | 'word' | 'ko_letter' | 'ko_word',
    targetId: string
  ) => {
    if (!gistState) return undefined;
    return (
      <ThreadContextCard
        targetType={targetType}
        targetId={targetId}
        lang={lang}
        gistState={gistState}
        recordingTarget={recordingTarget}
        onToggleRecordWordAudio={(wid) =>
          void toggleRecording(`inbox-word-${wid}`, (url) => void handleSaveWordAudio(wid, url))
        }
        onToggleRecordLetterAudio={(lid) =>
          void toggleRecording(`inbox-letter-${lid}`, (url) => void handleSaveLetterAudio(lid, url))
        }
        onJumpToLetterSpecimen={(lid) => {
          setSpecimenLetterId(lid);
          const existingComment = isTeachingKo
            ? gistState.koTeacherPack.letterSpecimens?.[lid]?.comment ?? ''
            : gistState.teacherPack.letterSpecimens?.[lid]?.comment ?? '';
          setSpecimenComment(existingComment);
          setActiveThread(null);
          setSection('handwriting');
        }}
      />
    );
  };

  return (
    <div className="p-4 lg:p-7 max-w-6xl mx-auto space-y-5">
      {/* Cozy Partner-Teaching Header Banner */}
      <div className="surface rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className={`w-12 h-12 rounded-2xl ${accentBg} text-white flex items-center justify-center shadow-sm shrink-0`}>
            <UserCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg lg:text-xl font-bold">
              {isTeachingKo
                ? lang === 'ru'
                  ? '🇰🇷 Помогать Meline с корейским'
                  : '🇰🇷 Meline 한국어 가르치기 (성훈 선생님)'
                : lang === 'ru'
                  ? '🇷🇺 Помогать Сонхуну с русским (Учитель Meline)'
                  : '🇷🇺 성훈 러시아어 가르치기 (Meline 선생님)'}
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {isTeachingKo
                ? lang === 'ru'
                  ? 'Смотрите прогресс Meline, озвучивайте корейские слова и проверяйте прописи хангыля!'
                  : 'Meline의 한국어 공부 현황을 확인하고, 한국어 발음·한글 본보기·질문 답장을 남겨줄 수 있어요.'
                : lang === 'ru'
                  ? 'Смотрите прогресс Сонхуна, озвучивайте русские слова и проверяйте прописи!'
                  : '성훈의 러시아어 공부 진척도·필기체를 확인하고, 러시아어 발음 녹음과 피드백을 남겨주세요.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void refreshData()}
          disabled={syncing}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl surface-2 text-xs font-bold disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{lang === 'ru' ? 'Обновить' : '새로고침'}</span>
        </button>
      </div>

      {/* Sub-Section Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'overview', label: lang === 'ru' ? 'Прогресс' : '진척도', icon: BarChart3 },
            {
              id: 'pronunciation',
              label: isTeachingKo
                ? lang === 'ru'
                  ? 'Озвучка (KO)'
                  : '한국어 발음 녹음'
                : lang === 'ru'
                  ? 'Озвучка (RU)'
                  : '러시아어 발음 녹음',
              icon: Mic,
            },
            {
              id: 'handwriting',
              label: `${isTeachingKo ? (lang === 'ru' ? 'Хангыль' : '한글 본보기·첨삭') : lang === 'ru' ? 'Прописи' : '필기체 본보기·첨삭'} (${submissions.length})`,
              icon: PenTool,
            },
            {
              id: 'letters',
              label: `${lang === 'ru' ? 'Письма' : '질문 편지함'} (${relevantConversations.length})`,
              icon: Mail,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-xs font-bold whitespace-nowrap transition ${
                active
                  ? `${accentBg} text-white shadow-xs`
                  : 'surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {(statusMsg || errorMsg) && (
        <div>
          {statusMsg && (
            <div className="rounded-xl px-4 py-2.5 bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{statusMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="rounded-xl px-4 py-2.5 bg-rose-500/15 border border-rose-500/35 text-rose-400 text-xs font-semibold mt-1">
              {errorMsg}
            </div>
          )}
        </div>
      )}

      {/* SECTION 1: OVERVIEW */}
      {section === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="surface rounded-2xl p-4">
              <div className="text-xs text-[var(--text-secondary)]">
                {isTeachingKo
                  ? lang === 'ru'
                    ? 'Хангыль (40 букв)'
                    : '한글 40자'
                  : lang === 'ru'
                    ? 'Алфавит (33 буквы)'
                    : '키릴 33자'}
              </div>
              <div className="text-2xl font-bold text-blue-400 mt-1">
                {masteredLetters} / {totalLetters}
              </div>
            </div>
            <div className="surface rounded-2xl p-4">
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru' ? 'Изучено слов (Anki)' : 'Anki 학습 단어'}
              </div>
              <div className="text-2xl font-bold text-emerald-400 mt-1">{learnedWordsCount}</div>
            </div>
            <div className="surface rounded-2xl p-4">
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru' ? 'Точность грамматики' : '문법 정답률'}
              </div>
              <div className="text-2xl font-bold text-amber-400 mt-1">{grammarPct}%</div>
            </div>
            <div className="surface rounded-2xl p-4">
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru' ? 'Прислано прописей' : '제출된 필기'}
              </div>
              <div className="text-2xl font-bold text-rose-400 mt-1">{submissions.length}</div>
            </div>
          </div>

          <AnkiMasteryBar intervalsMs={unifiedVocab.map((v) => v.intervalMs)} lang={lang} />

          {topMastered.length > 0 && (
            <div className="surface rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-sm">
                {lang === 'ru'
                  ? `Лучше всего запомненные слова (${partnerName})`
                  : `${partnerName}이(가) Anki로 가장 잘 외운 단어 TOP`}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                {topMastered.map((w) => {
                  const tier = getMasteryTierFromIntervalMs(w.intervalMs);
                  return (
                    <div key={w.id} className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm truncate">{w.primary}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">{w.meaning}</div>
                      </div>
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                        style={{ backgroundColor: tier.bg, color: tier.color }}
                      >
                        {formatIntervalDuration(w.intervalMs, lang)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1-Line Cheer Message to Partner's Home Screen */}
          <div className="surface rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-sm">
              <MessageSquare className={`w-4 h-4 ${accentText}`} />
              <span>
                {lang === 'ru'
                  ? `Короткое сообщение на главную для ${partnerName}`
                  : `${partnerName} 홈 화면 상단에 띄울 한 줄 응원 메시지`}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={cheerNoteText}
                onChange={(e) => setCheerNoteText(e.target.value)}
                placeholder={
                  lang === 'ru'
                    ? 'Напишите пару тёплых слов или совет...'
                    : `${partnerName}에게 응원이나 공부 팁을 남겨보세요...`
                }
                className="flex-1 px-4 py-2.5 rounded-xl surface-2 text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSaveCheerNote()}
                disabled={syncing || !cheerNoteText.trim()}
                className={`flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl ${accentBg} text-white text-xs font-bold disabled:opacity-40 shrink-0`}
              >
                <Send className="w-4 h-4" />
                <span>{lang === 'ru' ? 'Отправить' : '보내기'}</span>
              </button>
            </div>
          </div>

          {/* 14-Day Activity Chart */}
          <div className="surface rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-sm">
              {lang === 'ru' ? 'Активность за 14 дней' : '최근 14일 학습 활동'}
            </h3>
            <div className="h-28 flex items-end gap-1.5 pt-3">
              {last14Days.map((d) => (
                <div key={d.label} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[10px] text-[var(--text-muted)]">{d.total > 0 ? d.total : ''}</span>
                  <div
                    className={`w-full rounded-t-md ${isTeachingKo ? 'bg-blue-500/75' : 'bg-emerald-500/75'}`}
                    style={{
                      height: `${Math.max(4, Math.round((d.total / maxDayVal) * 72))}px`,
                      opacity: d.total > 0 ? 1 : 0.18,
                    }}
                  />
                  <span className="text-[9px] text-[var(--text-muted)]">{d.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Partner's Pronunciation Recordings */}
          {studentRecordings.length > 0 && (
            <div className="surface rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Mic className={`w-4 h-4 ${accentText}`} />
                <span>
                  {lang === 'ru'
                    ? `Записи произношения (${partnerName})`
                    : `${partnerName}이(가) 녹음한 단어 발음 듣기`}
                </span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {studentRecordings.map((w) => (
                  <div key={w.id} className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">{w.primary}</div>
                      <div className="text-xs text-[var(--text-secondary)]">
                        {w.meaning}
                        {w.pronunciationScore !== undefined && ` · ${w.pronunciationScore}%`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void playAudioDataUrl(w.studentAudio!)}
                      className={`flex items-center gap-1 px-3 py-1.5 rounded-lg ${accentBg}/15 ${accentText} text-xs font-bold`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{lang === 'ru' ? 'Слушать' : '듣기'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: 1-CARD PRONUNCIATION RECORDER */}
      {section === 'pronunciation' && (
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-bold text-base">
                {isTeachingKo
                  ? lang === 'ru'
                    ? 'Озвучка корейских слов для Meline'
                    : '한국어 발음 녹음 (Meline이 잘 외운 단어부터!)'
                  : lang === 'ru'
                    ? 'Озвучка русских слов для Сонхуна'
                    : '러시아어 발음 녹음 (성훈이 잘 외운 단어부터!)'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru'
                  ? 'Озвучивайте только те слова, которые хотите — по 1 карточке!'
                  : '원하는 단어만 편하게 1개씩 녹음해 주세요. 부담 없이 넘겨도 됩니다!'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddWord((v) => !v)}
              className="flex items-center gap-1 px-3.5 py-2 rounded-xl surface-2 text-xs font-bold shrink-0"
            >
              <Plus className={`w-4 h-4 ${accentText}`} />
              <span>{lang === 'ru' ? 'Новое слово' : '새 단어 추가'}</span>
            </button>
          </div>

          {showAddWord && (
            <form onSubmit={handleAddWord} className="surface rounded-2xl p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  required
                  placeholder={isTeachingKo ? '한국어 단어 (예: 딸기)' : 'Русское слово (напр. кот)'}
                  value={newWord.primary}
                  onChange={(e) => setNewWord({ ...newWord, primary: e.target.value })}
                  className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
                />
                <input
                  required
                  placeholder={isTeachingKo ? '러시아어 / 영어 뜻 (예: клубника)' : '뜻 (한국어 / 영어)'}
                  value={newWord.meaning}
                  onChange={(e) => setNewWord({ ...newWord, meaning: e.target.value })}
                  className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void toggleRecording('new-word', setNewWordAudio)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold ${
                    recordingTarget === 'new-word' ? 'bg-rose-500 text-white animate-pulse' : 'surface-2 text-[var(--accent)]'
                  }`}
                >
                  {recordingTarget === 'new-word' ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  <span>
                    {recordingTarget === 'new-word'
                      ? '녹음 중지'
                      : newWordAudio
                        ? '✓ 녹음됨 (다시 녹음)'
                        : lang === 'ru'
                          ? 'Записать голос'
                          : '발음 녹음 (선택)'}
                  </span>
                </button>
                <button type="submit" className={`px-5 py-2 rounded-xl ${accentBg} text-white text-xs font-bold`}>
                  {lang === 'ru' ? 'Добавить' : '단어 추가'}
                </button>
              </div>
            </form>
          )}

          {currentAudioWord && (
            <div className="surface rounded-3xl p-7 text-center space-y-6">
              <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2 flex-wrap">
                  <span>
                    {(audioCardIdx % audioQueue.length) + 1} / {audioQueue.length}
                  </span>
                  {currentAudioWord.intervalMs > 0 && (() => {
                    const tier = getMasteryTierFromIntervalMs(currentAudioWord.intervalMs);
                    return (
                      <span
                        className="px-2.5 py-0.5 rounded-full font-bold"
                        style={{ backgroundColor: tier.bg, color: tier.color }}
                      >
                        {partnerName}: {formatIntervalDuration(currentAudioWord.intervalMs, lang)} ★
                      </span>
                    );
                  })()}
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-semibold ${
                      currentAudioSaved ? 'bg-emerald-500/15 text-emerald-400' : 'surface-2 text-[var(--text-muted)]'
                    }`}
                  >
                    {currentAudioSaved ? (lang === 'ru' ? '✓ Озвучено' : '✓ 녹음 완료') : lang === 'ru' ? 'Не озвучено' : '미녹음 (선택)'}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveThread({
                        targetType: isTeachingKo ? 'ko_word' : 'word',
                        targetId: currentAudioWord.id,
                        targetLabel: `${currentAudioWord.primary} (${currentAudioWord.meaning})`,
                      })
                    }
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-bold"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>{lang === 'ru' ? 'Письмо' : '편지'}</span>
                  </button>
                </div>
              </div>

              <div className="py-4 space-y-2">
                <div className="text-5xl font-bold tracking-tight">{currentAudioWord.primary}</div>
                <div className="text-base text-[var(--text-secondary)]">{currentAudioWord.meaning}</div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    void toggleRecording(`card-${currentAudioWord.id}`, (url) =>
                      void handleSaveWordAudio(currentAudioWord.id, url)
                    )
                  }
                  className={`flex items-center gap-2 px-6 py-4 rounded-2xl text-sm font-bold shadow-sm transition ${
                    recordingTarget === `card-${currentAudioWord.id}`
                      ? 'bg-rose-500 text-white animate-pulse'
                      : `${accentBg} text-white hover:opacity-95`
                  }`}
                >
                  {recordingTarget === `card-${currentAudioWord.id}` ? (
                    <Square className="w-5 h-5" />
                  ) : (
                    <Mic className="w-5 h-5" />
                  )}
                  <span>
                    {recordingTarget === `card-${currentAudioWord.id}`
                      ? lang === 'ru'
                        ? 'Остановить'
                        : '녹음 중지'
                      : currentAudioSaved
                        ? lang === 'ru'
                          ? 'Перезаписать голос'
                          : '다시 녹음하기'
                        : lang === 'ru'
                          ? 'Записать моё произношение'
                          : '이 단어 발음 녹음하기'}
                  </span>
                </button>

                {currentAudioSaved ? (
                  <button
                    type="button"
                    onClick={() => void playAudioDataUrl(currentAudioSaved)}
                    className="flex items-center gap-1.5 px-4 py-4 rounded-2xl surface-2 text-sm font-bold"
                  >
                    <Volume2 className={`w-5 h-5 ${accentText}`} />
                    <span>{lang === 'ru' ? 'Слушать' : '내 녹음 듣기'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      isTeachingKo
                        ? speakKorean(currentAudioWord.primary, 0.9)
                        : speakRussian(currentAudioWord.primary, 0.9)
                    }
                    className="flex items-center gap-1.5 px-4 py-4 rounded-2xl surface-2 text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>TTS</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => setAudioCardIdx((i) => (i - 1 + audioQueue.length) % audioQueue.length)}
                  className="flex items-center gap-1 px-4 py-2.5 rounded-xl surface-2 text-xs font-bold"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Назад' : '이전 단어'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAudioCardIdx((i) => (i + 1) % audioQueue.length)}
                  className={`flex items-center gap-1 px-5 py-2.5 rounded-xl ${accentBg} text-white text-xs font-bold`}
                >
                  <span>{lang === 'ru' ? 'Следующее слово' : '다음 단어'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 3: HANDWRITING SPECIMEN COMPOSER + PARTNER REVIEW */}
      {section === 'handwriting' && (
        <div className="space-y-6">
          {hasPenExperience ? (
          <div className="surface rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="font-bold text-base">
                ✍️{' '}
                {isTeachingKo
                  ? lang === 'ru'
                    ? 'Написать образец хангыля + комментарий для Meline'
                    : '성훈 실제 한글 필기 본보기 쓰기 + 코멘트 남기기'
                  : lang === 'ru'
                    ? 'Написать свой образец прописи + комментарий для Сонхуна'
                    : 'Meline 실제 필기체 본보기 쓰기 + 코멘트 남기기'}
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {isTeachingKo
                ? HANGUL_ALPHABET.map((l) => {
                    const active = l.id === specimenLetterId;
                    const hasSpec = Boolean(gistState?.koTeacherPack?.letterSpecimens?.[l.id]);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          setSpecimenLetterId(l.id);
                          setSpecimenComment(gistState?.koTeacherPack?.letterSpecimens?.[l.id]?.comment ?? '');
                        }}
                        className={`w-9 h-9 rounded-lg text-sm font-bold transition ${
                          active
                            ? 'bg-blue-500 text-white'
                            : hasSpec
                              ? 'bg-blue-500/18 text-blue-400 border border-blue-500/40'
                              : 'surface-2 text-[var(--text-primary)]'
                        }`}
                      >
                        {l.char}
                      </button>
                    );
                  })
                : [...CYRILLIC_ALPHABET]
                    .sort((a, b) => a.order - b.order)
                    .map((l) => {
                      const active = l.id === specimenLetterId;
                      const hasSpec = Boolean(gistState?.teacherPack?.letterSpecimens?.[l.id]);
                      return (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => {
                            setSpecimenLetterId(l.id);
                            setSpecimenComment(gistState?.teacherPack?.letterSpecimens?.[l.id]?.comment ?? '');
                          }}
                          className={`w-9 h-9 rounded-lg font-cyrillic text-sm font-bold transition ${
                            active
                              ? 'bg-emerald-500 text-white'
                              : hasSpec
                                ? 'bg-emerald-500/18 text-emerald-400 border border-emerald-500/40'
                                : 'surface-2 text-[var(--text-primary)]'
                          }`}
                        >
                          {l.upper}
                        </button>
                      );
                    })}
            </div>

            {(() => {
              const koL = HANGUL_ALPHABET.find((l) => l.id === specimenLetterId) ?? HANGUL_ALPHABET[0];
              const ruL = CYRILLIC_ALPHABET.find((l) => l.id === specimenLetterId) ?? CYRILLIC_ALPHABET[0];
              const ghost = isTeachingKo ? `${koL.char} ${koL.syllableDemo}` : `${ruL.upper} ${ruL.lower}`;
              const label = isTeachingKo ? `${koL.char} (${koL.nameKo})` : `${ruL.upper} ${ruL.lower}`;
              return (
                <>
                  <div className="h-[240px]">
                    <SPenCanvas
                      ref={specimenCanvasRef}
                      ghostText={ghost}
                      ghostCursive={!isTeachingKo}
                      ghostFontSize={118}
                      spenOnlyMode={false}
                      showGuides={!isTeachingKo}
                      drawingMode={isTeachingKo}
                      ghostOpacity={0.14}
                      resetKey={specimenLetterId}
                      compact
                      placeholderHint={`여기에 「${ghost}」 본보기를 써주세요`}
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={specimenComment}
                      onChange={(e) => setSpecimenComment(e.target.value)}
                      placeholder={lang === 'ru' ? 'Комментарий к этой букве...' : '이 글자 필기 팁/코멘트 (선택)...'}
                      className="flex-1 px-3.5 py-2.5 rounded-xl surface-2 text-xs outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setActiveThread({
                          targetType: isTeachingKo ? 'ko_letter' : 'letter',
                          targetId: specimenLetterId,
                          targetLabel: label,
                        })
                      }
                      className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold shrink-0"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>{lang === 'ru' ? 'Письмо' : '이 글자 편지'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveSpecimen()}
                      disabled={syncing}
                      className={`px-5 py-2.5 rounded-xl ${accentBg} text-white text-xs font-bold shrink-0`}
                    >
                      {lang === 'ru' ? 'Сохранить образец' : '필기 본보기 · 코멘트 저장'}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
          ) : (
            <div className="surface rounded-2xl p-4 text-xs text-[var(--text-secondary)]">
              📱{' '}
              {lang === 'ru'
                ? 'На смартфоне без пера рисование образца скрыто — проверяйте прописи ниже! При подключении XPPen Deco mini7 или на планшете поле появится автоматически.'
                : '펜이 없는 스마트폰에서는 본보기 쓰기 패드를 숨겼어요. 아래에서 제출된 필기를 편하게 첨삭해 주세요! (탭 S7 FE · XPPen 연결 시 자동 표시)'}
            </div>
          )}

          {/* Partner Submitted Handwriting Gallery */}
          <div className="space-y-3">
            <h3 className="font-bold text-base">
              {lang === 'ru'
                ? `Прописи от ${partnerName} (${submissions.length})`
                : `${partnerName}이(가) 제출한 필기 첨삭 (${submissions.length})`}
            </h3>
            {submissions.length === 0 ? (
              <div className="surface rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
                {lang === 'ru' ? 'Пока нет отправленных прописей.' : '아직 제출된 필기가 없습니다.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {submissions.map((sub) => {
                  const koL = HANGUL_ALPHABET.find((l) => l.id === sub.letterId);
                  const ruL = CYRILLIC_ALPHABET.find((l) => l.id === sub.letterId);
                  const badge = isTeachingKo
                    ? koL
                      ? `${koL.char} (${koL.syllableDemo})`
                      : sub.letterId
                    : ruL
                      ? `${ruL.upper} ${ruL.lower}`
                      : sub.letterId;
                  const existingReview = isTeachingKo
                    ? gistState?.koTeacherPack?.handwritingReviews[sub.id]
                    : gistState?.teacherPack?.handwritingReviews[sub.id];
                  const draftComment =
                    commentDrafts[sub.id] ?? existingReview?.teacherComment ?? sub.teacherComment ?? '';
                  const draftRating =
                    ratingDrafts[sub.id] ?? existingReview?.teacherRating ?? sub.teacherRating ?? 'good';

                  return (
                    <div key={sub.id} className="surface rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="px-3 py-1 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] font-bold text-base">
                          {badge}
                        </span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {new Date(sub.createdAt).toLocaleString(lang === 'ru' ? 'ru-RU' : 'ko-KR')}
                        </span>
                      </div>
                      <img
                        src={sub.imageDataUrl}
                        alt={badge}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[#faf6ec]"
                      />
                      <div className="flex items-center gap-1.5">
                        {(
                          [
                            { id: 'great', label: lang === 'ru' ? '⭐ Отлично' : '⭐ 최고' },
                            { id: 'good', label: lang === 'ru' ? '👍 Хорошо' : '👍 좋음' },
                            { id: 'practice', label: lang === 'ru' ? '✍️ Ещё раз' : '✍️ 조금 더' },
                          ] as const
                        ).map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setRatingDrafts((d) => ({ ...d, [sub.id]: r.id }))}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                              draftRating === r.id ? `${accentBg} text-white` : 'surface-2 text-[var(--text-secondary)]'
                            }`}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={draftComment}
                          onChange={(e) => setCommentDrafts((d) => ({ ...d, [sub.id]: e.target.value }))}
                          placeholder={lang === 'ru' ? 'Комментарий...' : '피드백을 남겨주세요...'}
                          className="flex-1 px-3 py-2 rounded-xl surface-2 text-xs outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveHandwritingFeedback(sub)}
                          disabled={syncing || !draftComment.trim()}
                          className={`px-3.5 py-2 rounded-xl ${accentBg} text-white text-xs font-bold disabled:opacity-40 shrink-0`}
                        >
                          {lang === 'ru' ? 'Отправить' : '전송'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 4: PARTNER Q&A LETTER INBOX WITH CONTEXT CARDS */}
      {section === 'letters' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 space-y-2">
            <h2 className="font-bold text-sm px-1">
              ✉️{' '}
              {isTeachingKo
                ? lang === 'ru'
                  ? 'Вопросы Meline (Хангыль и слова)'
                  : 'Meline의 한국어 질문 편지함'
                : lang === 'ru'
                  ? 'Вопросы Сонхуна (Буквы и слова)'
                  : '성훈의 러시아어 질문 편지함'}
            </h2>
            {inboxThreads.length === 0 ? (
              <div className="surface rounded-2xl p-6 text-center text-xs text-[var(--text-muted)]">
                {lang === 'ru'
                  ? 'Пока нет писем по буквам или словам.'
                  : '아직 글자나 단어에서 주고받은 편지가 없어요.'}
              </div>
            ) : (
              inboxThreads.map((th) => {
                const active = (selectedInboxKey ?? inboxThreads[0]?.key) === th.key;
                const isLetter = th.targetType === 'letter' || th.targetType === 'ko_letter';
                const hasHw = isLetter && submissions.some((s) => s.letterId === th.targetId);
                return (
                  <button
                    key={th.key}
                    type="button"
                    onClick={() => setSelectedInboxKey(th.key)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition ${
                      active
                        ? isTeachingKo
                          ? 'bg-blue-500/15 border-blue-500/45'
                          : 'bg-emerald-500/15 border-emerald-500/45'
                        : 'surface hover:border-[var(--accent)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm truncate">
                        {isLetter ? '🔤 ' : '📖 '}
                        {th.targetLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-bold shrink-0">
                        {th.count}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-1">
                      {th.lastPreview}
                    </div>
                    {(hasHw || th.hasVoice) && (
                      <div className="flex items-center gap-1.5 mt-1.5 text-[10px]">
                        {hasHw && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-400 font-semibold">
                            ✍️ {lang === 'ru' ? 'Есть пропись' : '필기 포함'}
                          </span>
                        )}
                        {th.hasVoice && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-semibold">
                            🎙 {lang === 'ru' ? 'Голос' : '음성 편지'}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="lg:col-span-8">
            {(() => {
              const current = inboxThreads.find((x) => x.key === selectedInboxKey) ?? inboxThreads[0];
              if (!current) {
                return (
                  <div className="surface rounded-2xl p-10 text-center text-sm text-[var(--text-muted)]">
                    {lang === 'ru' ? 'Выберите переписку слева' : '왼쪽에서 대화를 선택해 주세요.'}
                  </div>
                );
              }
              return (
                <LetterThreadPanel
                  open
                  inline
                  contextSlot={renderContext(current.targetType, current.targetId)}
                  targetType={current.targetType}
                  targetId={current.targetId}
                  targetLabel={current.targetLabel}
                  authorRole={authorRole}
                  uiLang={lang}
                  messages={allConversations}
                  onMessageSaved={(m) => void handleMessageSaved(m)}
                />
              );
            })()}
          </div>
        </div>
      )}

      <LetterThreadPanel
        open={activeThread !== null}
        onClose={() => setActiveThread(null)}
        contextSlot={activeThread ? renderContext(activeThread.targetType, activeThread.targetId) : undefined}
        targetType={activeThread?.targetType ?? (isTeachingKo ? 'ko_word' : 'word')}
        targetId={activeThread?.targetId ?? ''}
        targetLabel={activeThread?.targetLabel ?? ''}
        authorRole={authorRole}
        uiLang={lang}
        messages={allConversations}
        onMessageSaved={(m) => void handleMessageSaved(m)}
      />
    </div>
  );
};
