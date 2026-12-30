import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Languages,
  Link2,
  Mail,
  MessageSquare,
  Mic,
  Palette,
  PenTool,
  Plus,
  RefreshCw,
  Send,
  Square,
  UserCheck,
  Volume2,
} from 'lucide-react';
import { CYRILLIC_ALPHABET } from '../data/alphabet';
import { INITIAL_VOCAB, type Gender, type PartOfSpeech } from '../data/vocabulary';
import {
  db,
  DEFAULT_GRAMMAR_SUMMARY,
  type AppSettings,
  type CatchmindRound,
  type DailyActivity,
  type GrammarSummary,
  type HandwritingSubmission,
  type LetterProgress,
  type SyncConfig,
  type ThreadMessage,
} from '../db/database';
import { t } from '../i18n/translations';
import { playAudioDataUrl, startVoiceRecording, type ActiveRecorder } from '../lib/audio';
import { createNewFsrsCard } from '../lib/fsrs';
import {
  decodeTeacherInvite,
  fetchFullGistState,
  mergeCatchmindRounds,
  pushTeacherPackToGist,
  syncCatchmindToGist,
  syncConversationsToGist,
  type FullGistState,
  type SyncedVocabSummary,
  type TeacherCustomWord,
  type TeacherPackPayload,
} from '../lib/gistSync';
import {
  formatIntervalDuration,
  getCardIntervalMs,
  getMasteryTierFromIntervalMs,
} from '../lib/mastery';
import { speakRussian } from '../lib/tts';
import { sortVocabShortestFirst } from '../lib/wordOrder';
import { AnkiMasteryBar } from '../components/AnkiMasteryBar';
import { CatchmindGame } from '../components/CatchmindGame';
import { LetterThreadPanel } from '../components/LetterThreadPanel';
import { SPenCanvas, type SPenCanvasHandle } from '../components/SPenCanvas';
import { ThreadContextCard } from '../components/ThreadContextCard';

interface TeacherDashboardProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

type TeacherTab = 'overview' | 'lounge' | 'pronunciation' | 'handwriting' | 'letters' | 'sync';

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const lang = settings.language;
  const [activeTab, setActiveTab] = useState<TeacherTab>('overview');
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [gistState, setGistState] = useState<FullGistState | null>(null);
  const [inviteText, setInviteText] = useState('');
  const [generalNoteText, setGeneralNoteText] = useState('');

  // Teacher's OWN cursive handwriting specimen composer (for Alphabet!)
  const specimenCanvasRef = useRef<SPenCanvasHandle>(null);
  const [specimenLetterId, setSpecimenLetterId] = useState<string>(CYRILLIC_ALPHABET[0].id);
  const [specimenComment, setSpecimenComment] = useState('');

  // Student handwriting feedback drafts
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [ratingDrafts, setRatingDrafts] = useState<
    Record<string, 'great' | 'good' | 'practice'>
  >({});

  // Russian-first single-card pronunciation recorder
  const [audioCardIdx, setAudioCardIdx] = useState(0);
  const [recordingTarget, setRecordingTarget] = useState<string | null>(null);
  const recorderRef = useRef<ActiveRecorder | null>(null);

  // Add new word form
  const [showAddWord, setShowAddWord] = useState(false);
  const [newWord, setNewWord] = useState({
    stressed: '',
    meaning: '',
    gender: 'none' as Gender,
    pos: 'noun' as PartOfSpeech,
    exampleRu: '',
  });
  const [newWordAudio, setNewWordAudio] = useState<string | undefined>(undefined);

  // Active Letter Thread drawer / inbox selection
  const [activeThread, setActiveThread] = useState<{
    targetType: 'letter' | 'word';
    targetId: string;
    targetLabel: string;
  } | null>(null);
  const [selectedInboxKey, setSelectedInboxKey] = useState<string | null>(null);

  const loadLocalFallback = async (): Promise<FullGistState> => {
    const [
      vocab,
      letterProgress,
      dailyActivity,
      grammarSummary,
      submissions,
      letterAudios,
      letterSpecimens,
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
      db.threadMessages.toArray(),
      db.catchmindRounds.toArray(),
    ]);

    const letterAudioMap: Record<string, { audioDataUrl: string; updatedAt: string }> = {};
    for (const a of letterAudios) {
      letterAudioMap[a.letterId] = { audioDataUrl: a.audioDataUrl, updatedAt: a.updatedAt };
    }

    const letterSpecimenMap: Record<
      string,
      { imageDataUrl: string; comment?: string; updatedAt: string }
    > = {};
    for (const sp of letterSpecimens) {
      letterSpecimenMap[sp.letterId] = {
        imageDataUrl: sp.imageDataUrl,
        comment: sp.comment,
        updatedAt: sp.updatedAt,
      };
    }

    const wordAudioOverrides: Record<string, { audioDataUrl: string; updatedAt: string }> = {};
    const customWords: TeacherCustomWord[] = [];
    for (const v of vocab) {
      if (v.addedBy === 'teacher') {
        customWords.push({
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
        wordAudioOverrides[v.id] = {
          audioDataUrl: v.teacherAudio,
          updatedAt: v.updatedAt ?? new Date().toISOString(),
        };
      }
    }

    const handwritingReviews: TeacherPackPayload['handwritingReviews'] = {};
    for (const s of submissions) {
      if (s.teacherComment) {
        handwritingReviews[s.id] = {
          teacherComment: s.teacherComment,
          teacherRating: s.teacherRating,
          reviewedAt: s.reviewedAt ?? new Date().toISOString(),
        };
      }
    }

    return {
      studentProgress: {
        updatedAt: new Date().toISOString(),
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
      handwriting: {
        updatedAt: new Date().toISOString(),
        submissions,
      },
      teacherPack: {
        updatedAt: new Date().toISOString(),
        generalNote: settings.teacherGeneralNote
          ? {
              text: settings.teacherGeneralNote,
              updatedAt: settings.teacherGeneralNoteAt ?? new Date().toISOString(),
            }
          : undefined,
        customWords,
        wordAudioOverrides,
        letterAudio: letterAudioMap,
        letterSpecimens: letterSpecimenMap,
        handwritingReviews,
      },
      conversations: {
        updatedAt: new Date().toISOString(),
        messages: threadMsgs,
      },
      catchmind: {
        updatedAt: new Date().toISOString(),
        rounds: catchmindRounds,
      },
    };
  };

  const refreshData = async (overrideConfig?: SyncConfig) => {
    const cfg = overrideConfig ?? settings.syncConfig;
    setSyncing(true);
    setErrorMsg(null);
    try {
      if (cfg?.gistId && cfg?.token) {
        const remote = await fetchFullGistState(cfg);
        setGistState(remote);
        setGeneralNoteText(remote.teacherPack.generalNote?.text ?? '');
        setStatusMsg(
          lang === 'ru' ? 'Данные ученика обновлены!' : '학생의 최신 진척도를 불러왔습니다!'
        );
      } else {
        const local = await loadLocalFallback();
        setGistState(local);
        setGeneralNoteText(local.teacherPack.generalNote?.text ?? '');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '동기화 오류');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    void refreshData();
  }, [settings.syncConfig?.gistId]);

  const commitTeacherPack = async (
    nextPack: TeacherPackPayload,
    successKo: string,
    successRu: string
  ) => {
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
          const exists = await db.vocab.get(tw.id);
          if (!exists) {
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
        for (const [wordId, info] of Object.entries(nextPack.wordAudioOverrides)) {
          await db.vocab.update(wordId, {
            teacherAudio: info.audioDataUrl,
            updatedAt: info.updatedAt,
          });
        }
        for (const [letterId, a] of Object.entries(nextPack.letterAudio)) {
          await db.teacherLetterAudio.put({
            letterId,
            audioDataUrl: a.audioDataUrl,
            updatedAt: a.updatedAt,
          });
        }
        for (const [letterId, sp] of Object.entries(nextPack.letterSpecimens ?? {})) {
          await db.teacherLetterSpecimens.put({
            letterId,
            imageDataUrl: sp.imageDataUrl,
            comment: sp.comment,
            updatedAt: sp.updatedAt,
          });
        }
        for (const [subId, rev] of Object.entries(nextPack.handwritingReviews)) {
          await db.handwritingSubmissions.update(subId, {
            teacherComment: rev.teacherComment,
            teacherRating: rev.teacherRating,
            reviewedAt: rev.reviewedAt,
          });
        }
      }

      setGistState((prev) => (prev ? { ...prev, teacherPack: nextPack } : prev));
      setStatusMsg(lang === 'ru' ? successRu : successKo);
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
          const dataUrl = await recorderRef.current.stop();
          onCaptured(dataUrl);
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

  const handleSaveGeneralNote = async () => {
    if (!gistState || !generalNoteText.trim()) return;
    const now = new Date().toISOString();
    const nextPack: TeacherPackPayload = {
      ...gistState.teacherPack,
      generalNote: { text: generalNoteText.trim(), updatedAt: now },
      updatedAt: now,
    };
    await commitTeacherPack(
      nextPack,
      '학생 화면에 메시지를 보냈습니다!',
      'Сообщение отправлено ученику!'
    );
  };

  const handleSaveSpecimen = async () => {
    if (!gistState) return;
    const img = specimenCanvasRef.current?.exportSnapshot();
    const existing = gistState.teacherPack.letterSpecimens?.[specimenLetterId];
    const finalImg = img || existing?.imageDataUrl || '';
    if (!finalImg && !specimenComment.trim()) {
      setErrorMsg(
        lang === 'ru'
          ? 'Напишите букву или добавьте комментарий.'
          : '캔버스에 필기체를 써주시거나 코멘트를 입력해 주세요.'
      );
      return;
    }

    const now = new Date().toISOString();
    const nextPack: TeacherPackPayload = {
      ...gistState.teacherPack,
      letterSpecimens: {
        ...(gistState.teacherPack.letterSpecimens ?? {}),
        [specimenLetterId]: {
          imageDataUrl: finalImg,
          comment: specimenComment.trim() || undefined,
          updatedAt: now,
        },
      },
      updatedAt: now,
    };

    await commitTeacherPack(
      nextPack,
      '선생님 필기 본보기와 코멘트가 학생 알파벳 화면에 반영되었습니다!',
      'Ваш образец почерка и комментарий отправлены ученику!'
    );
    setSpecimenComment('');
  };

  const handleSaveHandwritingFeedback = async (sub: HandwritingSubmission) => {
    if (!gistState) return;
    const comment = (commentDrafts[sub.id] ?? sub.teacherComment ?? '').trim();
    const rating = ratingDrafts[sub.id] ?? sub.teacherRating ?? 'good';
    if (!comment) return;

    const now = new Date().toISOString();
    const nextPack: TeacherPackPayload = {
      ...gistState.teacherPack,
      handwritingReviews: {
        ...gistState.teacherPack.handwritingReviews,
        [sub.id]: {
          teacherComment: comment,
          teacherRating: rating,
          reviewedAt: now,
        },
      },
      updatedAt: now,
    };

    await commitTeacherPack(
      nextPack,
      '필기 피드백이 저장되었습니다!',
      'Комментарий к почерку отправлен!'
    );
  };

  const handleSaveWordAudio = async (wordId: string, audioDataUrl: string) => {
    if (!gistState) return;
    const now = new Date().toISOString();
    const nextPack: TeacherPackPayload = {
      ...gistState.teacherPack,
      wordAudioOverrides: {
        ...gistState.teacherPack.wordAudioOverrides,
        [wordId]: { audioDataUrl, updatedAt: now },
      },
      customWords: gistState.teacherPack.customWords.map((cw) =>
        cw.id === wordId ? { ...cw, teacherAudio: audioDataUrl } : cw
      ),
      updatedAt: now,
    };
    await commitTeacherPack(
      nextPack,
      '원어민 발음이 저장되었습니다! 학생 단어발음 탭에서 바로 들을 수 있어요.',
      'Озвучка сохранена и отправлена ученику!'
    );
  };

  const handleSaveLetterAudio = async (letterId: string, audioDataUrl: string) => {
    if (!gistState) return;
    const now = new Date().toISOString();
    const nextPack: TeacherPackPayload = {
      ...gistState.teacherPack,
      letterAudio: {
        ...gistState.teacherPack.letterAudio,
        [letterId]: { audioDataUrl, updatedAt: now },
      },
      updatedAt: now,
    };
    await commitTeacherPack(
      nextPack,
      '알파벳 원어민 발음이 저장되었습니다!',
      'Озвучка буквы сохранена и отправлена ученику!'
    );
  };

  const handleAddTeacherWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gistState || !newWord.stressed.trim() || !newWord.meaning.trim()) return;

    const now = new Date().toISOString();
    const wordObj: TeacherCustomWord = {
      id: `teacher-${Date.now()}`,
      deckId: 'teacher',
      stressed: newWord.stressed.trim(),
      meaning: newWord.meaning.trim(),
      pronunciation: newWordAudio ? '원어민 녹음' : 'TTS 참고',
      gender: newWord.gender,
      pos: newWord.pos,
      exampleRu: newWord.exampleRu.trim() || newWord.stressed.trim(),
      exampleKo: newWord.meaning.trim(),
      teacherAudio: newWordAudio,
      createdAt: now,
    };

    const nextPack: TeacherPackPayload = {
      ...gistState.teacherPack,
      customWords: [wordObj, ...(gistState.teacherPack.customWords ?? [])],
      updatedAt: now,
    };

    await commitTeacherPack(
      nextPack,
      `단어 "${wordObj.stressed}"가 학생 단어장에 추가되었습니다!`,
      `Слово «${wordObj.stressed}» добавлено ученику!`
    );

    setNewWord({ stressed: '', meaning: '', gender: 'none', pos: 'noun', exampleRu: '' });
    setNewWordAudio(undefined);
    setShowAddWord(false);
  };

  const handleConnectInvite = () => {
    let code = inviteText.trim();
    try {
      if (code.includes('invite=')) {
        const u = new URL(code);
        code = u.searchParams.get('invite') ?? code;
      }
    } catch {
      // raw code
    }
    const decoded = decodeTeacherInvite(code);
    if (!decoded) {
      setErrorMsg(
        lang === 'ru' ? 'Неверный код приглашения.' : '올바른 초대 코드(또는 링크)가 아닙니다.'
      );
      return;
    }
    const cfg: SyncConfig = {
      gistId: decoded.gistId,
      token: decoded.token,
      autoSync: true,
    };
    onUpdateSettings({ syncConfig: cfg });
    setInviteText('');
    void refreshData(cfg);
  };

  // Derived student stats
  const studentProg = gistState?.studentProgress;
  const letterMap = useMemo(() => {
    const m = new Map<string, LetterProgress>();
    for (const lp of studentProg?.letterProgress ?? []) m.set(lp.letterId, lp);
    return m;
  }, [studentProg]);

  const masteredLetters = (studentProg?.letterProgress ?? []).filter((l) => l.mastered).length;
  const vocabProgress: SyncedVocabSummary[] = studentProg?.vocabProgress ?? [];
  const learnedWordsCount = vocabProgress.filter((v) => v.reps > 0).length;
  const studentRecordings = vocabProgress.filter((v) => Boolean(v.studentAudio));
  const grammar: GrammarSummary = studentProg?.grammarSummary ?? DEFAULT_GRAMMAR_SUMMARY;
  const pct = (ok: number, tot: number) => (tot > 0 ? Math.round((ok / tot) * 100) : 0);

  // Prioritized words for Russian-first Teacher Audio Card:
  // Strictly longest Anki review interval FIRST (e.g. 3 months > 14 days > 3 days > 10 min)!
  const teacherAudioQueue = useMemo(() => {
    const learned = [...vocabProgress]
      .filter((v) => (v.intervalMs ?? 0) > 0 || v.reps > 0)
      .sort((a, b) => (b.intervalMs ?? 0) - (a.intervalMs ?? 0) || b.reps - a.reps);

    const learnedIds = new Set(learned.map((l) => l.id));
    const shortestBuiltins = sortVocabShortestFirst(INITIAL_VOCAB)
      .filter((w) => !learnedIds.has(w.id))
      .slice(0, 20)
      .map((w) => ({
        id: w.id,
        stressed: w.stressed,
        meaning: w.meaning,
        reps: 0,
        intervalMs: 0,
      }));

    const teacherAdded = (gistState?.teacherPack.customWords ?? [])
      .filter((cw) => !learnedIds.has(cw.id))
      .map((cw) => ({
        id: cw.id,
        stressed: cw.stressed,
        meaning: cw.meaning,
        reps: 0,
        intervalMs: 0,
      }));

    return [
      ...learned.map((l) => ({
        id: l.id,
        stressed: l.stressed,
        meaning: l.meaning,
        reps: l.reps,
        intervalMs: l.intervalMs ?? 0,
      })),
      ...teacherAdded,
      ...shortestBuiltins,
    ];
  }, [vocabProgress, gistState?.teacherPack.customWords]);

  const allConversations: ThreadMessage[] = gistState?.conversations.messages ?? [];
  const allCatchmindRounds: CatchmindRound[] = gistState?.catchmind?.rounds ?? [];
  const studyConversations = useMemo(
    () => allConversations.filter((m) => m.targetType !== 'daily'),
    [allConversations]
  );
  const dailyConversationsCount = useMemo(
    () => allConversations.filter((m) => m.targetType === 'daily').length,
    [allConversations]
  );
  const teacherTurnCatchmind = useMemo(
    () =>
      allCatchmindRounds.find((r) => r.status === 'guessing' && r.drawer === 'student') ?? null,
    [allCatchmindRounds]
  );

  const inboxThreads = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        targetType: 'letter' | 'word';
        targetId: string;
        targetLabel: string;
        count: number;
        hasVoice: boolean;
        lastAt: string;
        lastPreview: string;
      }
    >();
    for (const m of studyConversations) {
      if (m.targetType === 'daily') continue;
      const key = `${m.targetType}:${m.targetId}`;
      const existing = map.get(key);
      const preview =
        (lang === 'ru' ? m.translations?.ru : m.translations?.ko) ||
        m.text ||
        '🎙 음성 편지';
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
  }, [studyConversations, lang]);

  const handleTeacherCatchmindSaved = async (saved: CatchmindRound) => {
    setGistState((prev) => {
      if (!prev) return prev;
      const merged = mergeCatchmindRounds(prev.catchmind?.rounds ?? [], [saved]);
      return {
        ...prev,
        catchmind: {
          updatedAt: new Date().toISOString(),
          rounds: merged,
        },
      };
    });

    if (settings.syncConfig?.gistId && settings.syncConfig?.token) {
      try {
        const merged = await syncCatchmindToGist(settings.syncConfig, [saved]);
        setGistState((prev) =>
          prev
            ? {
                ...prev,
                catchmind: { updatedAt: new Date().toISOString(), rounds: merged },
              }
            : prev
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '캐치마인드 동기화 오류');
      }
    }
  };

  const handleTeacherMessageSaved = async (saved: ThreadMessage) => {
    setGistState((prev) => {
      if (!prev) return prev;
      const exists = prev.conversations.messages.some((m) => m.id === saved.id);
      const nextMsgs = exists
        ? prev.conversations.messages.map((m) => (m.id === saved.id ? saved : m))
        : [...prev.conversations.messages, saved];
      return {
        ...prev,
        conversations: {
          updatedAt: new Date().toISOString(),
          messages: nextMsgs,
        },
      };
    });

    if (settings.syncConfig?.gistId && settings.syncConfig?.token) {
      try {
        const merged = await syncConversationsToGist(settings.syncConfig, [saved]);
        setGistState((prev) =>
          prev
            ? {
                ...prev,
                conversations: { updatedAt: new Date().toISOString(), messages: merged },
              }
            : prev
        );
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '편지 동기화 오류');
      }
    }
  };

  const topMasteredByInterval = useMemo(() => {
    return [...vocabProgress]
      .filter((v) => (v.intervalMs ?? 0) > 0)
      .sort((a, b) => (b.intervalMs ?? 0) - (a.intervalMs ?? 0))
      .slice(0, 12);
  }, [vocabProgress]);

  const currentAudioWord =
    teacherAudioQueue[audioCardIdx % Math.max(1, teacherAudioQueue.length)] ?? null;
  const currentAudioSaved = currentAudioWord
    ? gistState?.teacherPack.wordAudioOverrides[currentAudioWord.id]?.audioDataUrl ??
      gistState?.teacherPack.customWords.find((c) => c.id === currentAudioWord.id)?.teacherAudio
    : undefined;

  const last14Days = useMemo(() => {
    const actMap = new Map<string, DailyActivity>();
    for (const d of studentProg?.dailyActivity ?? []) actMap.set(d.date, d);
    const out: { label: string; total: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      const row = actMap.get(key);
      const total = row ? row.reviewsCount + row.lettersPracticed + row.grammarSolved : 0;
      out.push({ label: `${dt.getMonth() + 1}/${dt.getDate()}`, total });
    }
    return out;
  }, [studentProg]);

  const maxDayVal = Math.max(5, ...last14Days.map((d) => d.total));
  const submissions = gistState?.handwriting.submissions ?? [];
  const selectedSpecimenLetter =
    CYRILLIC_ALPHABET.find((l) => l.id === specimenLetterId) ?? CYRILLIC_ALPHABET[0];

  const renderThreadContext = (targetType: 'letter' | 'word', targetId: string) => {
    if (!gistState) return undefined;
    return (
      <ThreadContextCard
        targetType={targetType}
        targetId={targetId}
        lang={lang}
        gistState={gistState}
        recordingTarget={recordingTarget}
        onToggleRecordWordAudio={(wordId) =>
          void toggleRecording(`inbox-word-${wordId}`, (url) =>
            void handleSaveWordAudio(wordId, url)
          )
        }
        onToggleRecordLetterAudio={(letterId) =>
          void toggleRecording(`inbox-letter-${letterId}`, (url) =>
            void handleSaveLetterAudio(letterId, url)
          )
        }
        onJumpToLetterSpecimen={(letterId) => {
          setSpecimenLetterId(letterId);
          setSpecimenComment(gistState.teacherPack.letterSpecimens?.[letterId]?.comment ?? '');
          setActiveThread(null);
          setActiveTab('handwriting');
        }}
      />
    );
  };

  return (
    <div className="min-h-screen w-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      {/* Top Header */}
      <header className="surface border-x-0 border-t-0 px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-sm">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-sm lg:text-base">{t(lang, 'teacherPortalTitle')}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {settings.syncConfig?.gistId
                ? lang === 'ru'
                  ? 'Облако подключено'
                  : '클라우드 동기화 연결됨'
                : lang === 'ru'
                  ? 'Локальный просмотр'
                  : '현재 기기 미리보기'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => onUpdateSettings({ role: 'student' })}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-bold shadow-xs hover:opacity-95"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'В режим ученика' : '학생 모드로 돌아가기'}</span>
          </button>

          <button
            type="button"
            onClick={() => void refreshData()}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl surface-2 text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{lang === 'ru' ? 'Обновить' : '새로고침'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ language: lang === 'ko' ? 'ru' : 'ko' })}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl surface-2 text-xs font-semibold"
          >
            <Languages className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{lang === 'ko' ? '한국어 / RU' : 'RU / 한국어'}</span>
          </button>
        </div>
      </header>

      {/* Tabs */}
      <div className="px-4 lg:px-6 pt-3 pb-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'overview', label: t(lang, 'tNavOverview'), icon: BarChart3 },
            {
              id: 'lounge',
              label: `${lang === 'ru' ? 'Чат · Крокодил' : '일상대화 · 게임'}${
                teacherTurnCatchmind
                  ? ' 🔥'
                  : dailyConversationsCount > 0
                    ? ` (${dailyConversationsCount})`
                    : ''
              }`,
              icon: Palette,
            },
            {
              id: 'pronunciation',
              label: lang === 'ru' ? 'Озвучка слов (RU)' : '단어 발음 녹음',
              icon: Mic,
            },
            {
              id: 'handwriting',
              label: `${lang === 'ru' ? 'Прописи' : '필기체 본보기·첨삭'} (${submissions.length})`,
              icon: PenTool,
            },
            {
              id: 'letters',
              label: `${lang === 'ru' ? 'Письма' : '편지함'} (${studyConversations.length})`,
              icon: Mail,
            },
            { id: 'sync', label: t(lang, 'tNavSettings'), icon: Link2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                active
                  ? 'bg-emerald-500 text-white'
                  : 'surface-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {(statusMsg || errorMsg) && (
        <div className="px-4 lg:px-6 pt-3 max-w-5xl w-full mx-auto">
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

      <main className="flex-1 p-4 lg:p-6 max-w-5xl w-full mx-auto space-y-5">
        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {teacherTurnCatchmind && (
              <button
                type="button"
                onClick={() => setActiveTab('lounge')}
                className="w-full rounded-2xl p-4 bg-amber-500/15 border border-amber-500/40 flex items-center justify-between gap-3 text-left hover:bg-amber-500/20 transition"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                    <Palette className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="font-bold text-sm text-amber-300">
                      {lang === 'ru'
                        ? '🎨 Ученик нарисовал новое слово в игре Крокодил!'
                        : '🎨 학생이 캐치마인드 새 그림을 그렸어요!'}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {lang === 'ru'
                        ? 'Нажмите, чтобы угадать рисунок и нарисовать в ответ!'
                        : '탭해서 그림을 맞추고 다음 문제를 그려서 보내보세요!'}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-amber-400 shrink-0" />
              </button>
            )}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">{t(lang, 'alphabetProgress')}</div>
                <div className="text-2xl font-bold text-blue-400 mt-1">
                  {masteredLetters} / {CYRILLIC_ALPHABET.length}
                </div>
              </div>
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">
                  {lang === 'ru' ? 'Изучено слов (Anki)' : 'Anki 학습 단어'}
                </div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">{learnedWordsCount}</div>
              </div>
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">{t(lang, 'grammarProgress')}</div>
                <div className="text-2xl font-bold text-amber-400 mt-1">
                  {pct(
                    grammar.genderCorrect + grammar.casesCorrect + grammar.verbsCorrect,
                    grammar.genderTotal + grammar.casesTotal + grammar.verbsTotal
                  )}
                  %
                </div>
              </div>
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">
                  {lang === 'ru' ? 'Прислано прописей' : '제출된 필기'}
                </div>
                <div className="text-2xl font-bold text-rose-400 mt-1">{submissions.length}</div>
              </div>
            </div>

            {/* Anki Review-Interval Mastery Breakdown (Exact Retention Progress!) */}
            <AnkiMasteryBar
              intervalsMs={vocabProgress.map((v) => v.intervalMs ?? 0)}
              lang={lang}
            />

            {topMasteredByInterval.length > 0 && (
              <div className="surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm">
                  {lang === 'ru'
                    ? 'Лучше всего запомненные слова (по интервалу Anki)'
                    : 'Anki 복습 간격이 가장 긴 단어 TOP (학생이 가장 잘 외운 단어)'}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {topMasteredByInterval.map((w) => {
                    const tier = getMasteryTierFromIntervalMs(w.intervalMs ?? 0);
                    return (
                      <div
                        key={w.id}
                        className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-cyrillic font-bold text-sm truncate">{w.stressed}</div>
                          <div className="text-[11px] text-[var(--text-secondary)] truncate">
                            {w.meaning}
                          </div>
                        </div>
                        <span
                          className="px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0"
                          style={{ backgroundColor: tier.bg, color: tier.color }}
                        >
                          {formatIntervalDuration(w.intervalMs ?? 0, lang)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-bold text-sm">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <span>
                  {lang === 'ru'
                    ? 'Короткое сообщение ученику'
                    : '학생 홈 화면에 띄울 한 줄 응원·피드백'}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={generalNoteText}
                  onChange={(e) => setGeneralNoteText(e.target.value)}
                  placeholder={t(lang, 'leaveFeedbackPlaceholder')}
                  className="flex-1 px-4 py-2.5 rounded-xl surface-2 text-sm outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={handleSaveGeneralNote}
                  disabled={syncing || !generalNoteText.trim()}
                  className="flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold disabled:opacity-40 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Отправить' : '보내기'}</span>
                </button>
              </div>
            </div>

            <div className="surface rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-sm">{t(lang, 'recent14Days')}</h3>
              <div className="h-32 flex items-end gap-1.5 pt-4">
                {last14Days.map((d) => (
                  <div key={d.label} className="flex-1 flex flex-col items-center gap-1">
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {d.total > 0 ? d.total : ''}
                    </span>
                    <div
                      className="w-full rounded-t-md bg-emerald-500/75"
                      style={{
                        height: `${Math.max(4, Math.round((d.total / maxDayVal) * 80))}px`,
                        opacity: d.total > 0 ? 1 : 0.18,
                      }}
                    />
                    <span className="text-[9px] text-[var(--text-muted)]">{d.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {studentRecordings.length > 0 && (
              <div className="surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Mic className="w-4 h-4 text-blue-400" />
                  <span>
                    {lang === 'ru' ? 'Записи произношения ученика' : '학생이 녹음한 단어 발음 듣기'}
                  </span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {studentRecordings.map((w) => (
                    <div
                      key={w.id}
                      className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-cyrillic font-bold text-sm">{w.stressed}</div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {w.meaning}
                          {w.pronunciationScore !== undefined && ` · ${w.pronunciationScore}%`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void playAudioDataUrl(w.studentAudio!)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-500/15 text-blue-400 text-xs font-semibold"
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

        {/* TAB 2: 2-PERSON DAILY CHAT + RUSSIAN CATCHMIND MINI-GAME */}
        {activeTab === 'lounge' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-6">
              <LetterThreadPanel
                open
                inline
                targetType="daily"
                targetId="lounge"
                targetLabel={lang === 'ru' ? 'Свободный чат' : '일상 대화방'}
                authorRole="teacher"
                uiLang={lang}
                messages={allConversations}
                onMessageSaved={(m) => void handleTeacherMessageSaved(m)}
              />
            </div>

            <div className="xl:col-span-6">
              <CatchmindGame
                role="teacher"
                uiLang={lang}
                rounds={allCatchmindRounds}
                spenOnlyMode={false}
                onRoundSaved={(r) => void handleTeacherCatchmindSaved(r)}
              />
            </div>
          </div>
        )}

        {/* TAB 3: RUSSIAN-FIRST PRONUNCIATION RECORDER (1 clean card at a time!) */}
        {activeTab === 'pronunciation' && (
          <div className="max-w-2xl mx-auto space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-base">
                  {lang === 'ru'
                    ? 'Озвучка слов (сначала русское слово)'
                    : '단어 발음 녹음 (러시아어 먼저 보기)'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {lang === 'ru'
                    ? 'Показаны слова, которые ученик сейчас учит. Запишите только те, что хотите!'
                    : '학생이 현재 공부 중인 단어 위주로 1개씩 보여줍니다. 원하시는 단어만 편하게 녹음해 주세요!'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddWord((v) => !v)}
                className="flex items-center gap-1 px-3.5 py-2 rounded-xl surface-2 text-xs font-bold hover:border-emerald-400 shrink-0"
              >
                <Plus className="w-4 h-4 text-emerald-400" />
                <span>{lang === 'ru' ? 'Новое слово' : '새 단어 추가'}</span>
              </button>
            </div>

            {showAddWord && (
              <form onSubmit={handleAddTeacherWord} className="surface rounded-2xl p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    required
                    placeholder={lang === 'ru' ? 'Русское слово (напр. кот)' : '러시아어 단어'}
                    value={newWord.stressed}
                    onChange={(e) => setNewWord({ ...newWord, stressed: e.target.value })}
                    className="px-3 py-2 rounded-xl surface-2 text-sm outline-none font-cyrillic"
                  />
                  <input
                    required
                    placeholder={lang === 'ru' ? 'Значение (EN / KO)' : '뜻 (한국어 / 영어)'}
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
                      recordingTarget === 'new-word'
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'surface-2 text-[var(--accent)]'
                    }`}
                  >
                    {recordingTarget === 'new-word' ? (
                      <Square className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {recordingTarget === 'new-word'
                        ? t(lang, 'stopRecording')
                        : newWordAudio
                          ? '✓ 녹음됨 (다시 녹음)'
                          : lang === 'ru'
                            ? 'Записать голос'
                            : '발음 녹음 (선택)'}
                    </span>
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                  >
                    {lang === 'ru' ? 'Добавить' : '단어 추가'}
                  </button>
                </div>
              </form>
            )}

            {/* Single Focused Russian-First Card */}
            {currentAudioWord && (
              <div className="surface rounded-3xl p-7 text-center space-y-6">
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-[var(--text-secondary)]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span>
                      {(audioCardIdx % teacherAudioQueue.length) + 1} / {teacherAudioQueue.length}
                    </span>
                    {(currentAudioWord.intervalMs ?? 0) > 0 && (() => {
                      const iv = currentAudioWord.intervalMs ?? 0;
                      const tier = getMasteryTierFromIntervalMs(iv);
                      return (
                        <span
                          className="px-2.5 py-0.5 rounded-full font-bold"
                          style={{ backgroundColor: tier.bg, color: tier.color }}
                        >
                          {lang === 'ru' ? 'Интервал ученика' : '학생 기억 기간'}:{' '}
                          {formatIntervalDuration(iv, lang)} ★
                        </span>
                      );
                    })()}
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-semibold ${
                        currentAudioSaved
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'surface-2 text-[var(--text-muted)]'
                      }`}
                    >
                      {currentAudioSaved
                        ? lang === 'ru'
                          ? '✓ Озвучено вами'
                          : '✓ 녹음 완료'
                        : lang === 'ru'
                          ? 'Ещё не озвучено'
                          : '미녹음 (선택)'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveThread({
                          targetType: 'word',
                          targetId: currentAudioWord.id,
                          targetLabel: `${currentAudioWord.stressed} (${currentAudioWord.meaning})`,
                        })
                      }
                      className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-bold"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'ru' ? 'Письмо' : '편지'}
                        {(() => {
                          const cnt = allConversations.filter(
                            (m) => m.targetType === 'word' && m.targetId === currentAudioWord.id
                          ).length;
                          return cnt > 0 ? ` (${cnt})` : '';
                        })()}
                      </span>
                    </button>
                  </div>
                </div>

                {/* RUSSIAN WORD SHOWN FIRST & LARGEST */}
                <div className="py-4 space-y-2">
                  <div className="font-cyrillic text-5xl font-bold tracking-tight">
                    {currentAudioWord.stressed}
                  </div>
                  <div className="text-base text-[var(--text-secondary)]">
                    {currentAudioWord.meaning}
                  </div>
                </div>

                {/* Record & Listen Controls */}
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
                        : 'bg-emerald-500 text-white hover:opacity-95'
                    }`}
                  >
                    {recordingTarget === `card-${currentAudioWord.id}` ? (
                      <Square className="w-5 h-5" />
                    ) : (
                      <Mic className="w-5 h-5" />
                    )}
                    <span>
                      {recordingTarget === `card-${currentAudioWord.id}`
                        ? t(lang, 'stopRecording')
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
                      className="flex items-center gap-1.5 px-4 py-4 rounded-2xl bg-blue-500/15 text-blue-400 text-sm font-bold"
                    >
                      <Volume2 className="w-5 h-5" />
                      <span>{lang === 'ru' ? 'Слушать' : '내 녹음 듣기'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => speakRussian(currentAudioWord.stressed, 0.9)}
                      className="flex items-center gap-1.5 px-4 py-4 rounded-2xl surface-2 text-xs font-semibold text-[var(--text-secondary)]"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>TTS</span>
                    </button>
                  )}
                </div>

                {/* Prev / Next Word */}
                <div className="flex items-center justify-between pt-4 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() =>
                      setAudioCardIdx(
                        (i) => (i - 1 + teacherAudioQueue.length) % teacherAudioQueue.length
                      )
                    }
                    className="flex items-center gap-1 px-4 py-2.5 rounded-xl surface-2 text-xs font-bold"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>{lang === 'ru' ? 'Назад' : '이전 단어'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAudioCardIdx((i) => (i + 1) % teacherAudioQueue.length)}
                    className="flex items-center gap-1 px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs font-bold"
                  >
                    <span>{lang === 'ru' ? 'Следующее слово' : '다음 단어'}</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: TEACHER CURSIVE SPECIMEN COMPOSER + STUDENT HANDWRITING REVIEW */}
        {activeTab === 'handwriting' && (
          <div className="space-y-6">
            {/* A. Teacher writes their OWN cursive specimen + comment for any letter! */}
            <div className="surface rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="font-bold text-base">
                  ✍️{' '}
                  {lang === 'ru'
                    ? 'Написать свой образец прописи + комментарий для ученика'
                    : '선생님 실제 필기체 본보기 작성 + 코멘트 남기기'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {lang === 'ru'
                    ? 'Выберите букву, напишите её своим почерком (мышкой или пальцем) и оставьте совет — ученик увидит это прямо в Прописях!'
                    : '원하는 알파벳을 고르고 선생님 본인의 필기체로 직접 써주시면 학생 필기체 화면에 바로 표시됩니다.'}
                </p>
              </div>

              {/* Letter Picker */}
              <div className="flex flex-wrap gap-1.5">
                {[...CYRILLIC_ALPHABET]
                  .sort((a, b) => a.order - b.order)
                  .map((l) => {
                    const active = l.id === specimenLetterId;
                    const hasSpecimen = Boolean(gistState?.teacherPack.letterSpecimens?.[l.id]);
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          setSpecimenLetterId(l.id);
                          setSpecimenComment(
                            gistState?.teacherPack.letterSpecimens?.[l.id]?.comment ?? ''
                          );
                        }}
                        className={`w-9 h-9 rounded-lg font-cyrillic text-sm font-bold transition ${
                          active
                            ? 'bg-emerald-500 text-white'
                            : hasSpecimen
                              ? 'bg-emerald-500/18 text-emerald-400 border border-emerald-500/40'
                              : 'surface-2 text-[var(--text-primary)]'
                        }`}
                      >
                        {l.upper}
                      </button>
                    );
                  })}
              </div>

              {/* Teacher Drawing Canvas (Touch + Mouse + Pen all allowed!) */}
              <div className="h-[240px]">
                <SPenCanvas
                  ref={specimenCanvasRef}
                  ghostText={`${selectedSpecimenLetter.upper} ${selectedSpecimenLetter.lower}`}
                  ghostCursive
                  ghostFontSize={120}
                  spenOnlyMode={false}
                  showGuides
                  ghostOpacity={0.12}
                  resetKey={specimenLetterId}
                  compact
                  placeholderHint={
                    lang === 'ru'
                      ? `Напишите здесь «${selectedSpecimenLetter.upper} ${selectedSpecimenLetter.lower}» своим почерком`
                      : `여기에 「${selectedSpecimenLetter.upper} ${selectedSpecimenLetter.lower}」 선생님 필기체를 써주세요`
                  }
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={specimenComment}
                  onChange={(e) => setSpecimenComment(e.target.value)}
                  placeholder={
                    lang === 'ru'
                      ? 'Комментарий к этой букве (напр. как правильно соединять)...'
                      : '이 글자 필기 팁/코멘트 (선택)...'
                  }
                  className="flex-1 px-3.5 py-2.5 rounded-xl surface-2 text-xs outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() =>
                    setActiveThread({
                      targetType: 'letter',
                      targetId: selectedSpecimenLetter.id,
                      targetLabel: `${selectedSpecimenLetter.upper} ${selectedSpecimenLetter.lower}`,
                    })
                  }
                  className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold shrink-0"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{lang === 'ru' ? 'Письмо к букве' : '이 글자 편지 대화'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSpecimen()}
                  disabled={syncing}
                  className="px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold shrink-0"
                >
                  {lang === 'ru' ? 'Сохранить образец и комментарий' : '필기 본보기 · 코멘트 저장'}
                </button>
              </div>
            </div>

            {/* B. Student Submitted Handwriting Gallery */}
            <div className="space-y-3">
              <h3 className="font-bold text-base">{t(lang, 'handwritingQueue')}</h3>
              {submissions.length === 0 ? (
                <div className="surface rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
                  {t(lang, 'noHandwritingYet')}
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {submissions.map((sub) => {
                    const letter = CYRILLIC_ALPHABET.find((l) => l.id === sub.letterId);
                    const existingReview = gistState?.teacherPack.handwritingReviews[sub.id];
                    const draftComment =
                      commentDrafts[sub.id] ??
                      existingReview?.teacherComment ??
                      sub.teacherComment ??
                      '';
                    const draftRating =
                      ratingDrafts[sub.id] ??
                      existingReview?.teacherRating ??
                      sub.teacherRating ??
                      'good';

                    return (
                      <div key={sub.id} className="surface rounded-2xl p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-3 py-1 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] font-cyrillic font-bold text-base">
                            {letter ? `${letter.upper} ${letter.lower}` : sub.letterId}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            {new Date(sub.createdAt).toLocaleString(
                              lang === 'ru' ? 'ru-RU' : 'ko-KR'
                            )}
                          </span>
                        </div>

                        <img
                          src={sub.imageDataUrl}
                          alt={`Handwriting ${sub.letterId}`}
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
                                draftRating === r.id
                                  ? 'bg-emerald-500 text-white'
                                  : 'surface-2 text-[var(--text-secondary)]'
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
                            onChange={(e) =>
                              setCommentDrafts((d) => ({ ...d, [sub.id]: e.target.value }))
                            }
                            placeholder={t(lang, 'leaveFeedbackPlaceholder')}
                            className="flex-1 px-3 py-2 rounded-xl surface-2 text-xs outline-none focus:border-emerald-400"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveHandwritingFeedback(sub)}
                            disabled={syncing || !draftComment.trim()}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold disabled:opacity-40 shrink-0"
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

        {/* TAB 4: LETTER INBOX (All Word & Alphabet Threads in One Place!) */}
        {activeTab === 'letters' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-4 space-y-2">
              <h2 className="font-bold text-sm px-1">
                ✉️ {lang === 'ru' ? 'Все переписки (буквы и слова)' : '주고받은 편지 목록 (알파벳·단어)'}
              </h2>
              {inboxThreads.length === 0 ? (
                <div className="surface rounded-2xl p-6 text-center text-xs text-[var(--text-muted)]">
                  {lang === 'ru'
                    ? 'Пока нет писем. Вы можете открыть письмо прямо на любой букве или слове!'
                    : '아직 주고받은 편지가 없어요. 단어나 알파벳에서 편지 버튼을 눌러 첫 대화를 시작해 보세요!'}
                </div>
              ) : (
                inboxThreads.map((th) => {
                  const active = (selectedInboxKey ?? inboxThreads[0]?.key) === th.key;
                  const hasHw =
                    th.targetType === 'letter' &&
                    submissions.some((s) => s.letterId === th.targetId);
                  return (
                    <button
                      key={th.key}
                      type="button"
                      onClick={() => setSelectedInboxKey(th.key)}
                      className={`w-full text-left p-3.5 rounded-2xl border transition ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-500/45'
                          : 'surface hover:border-[var(--accent)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm truncate">
                          {th.targetType === 'letter' ? '🔤 ' : '📖 '}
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
                const current =
                  inboxThreads.find((x) => x.key === selectedInboxKey) ?? inboxThreads[0];
                if (!current) {
                  return (
                    <div className="surface rounded-2xl p-10 text-center text-sm text-[var(--text-muted)]">
                      {lang === 'ru'
                        ? 'Выберите переписку слева'
                        : '왼쪽에서 대화를 선택하거나 단어/알파벳에서 새 편지를 남겨보세요.'}
                    </div>
                  );
                }
                return (
                  <LetterThreadPanel
                    open
                    inline
                    contextSlot={renderThreadContext(current.targetType, current.targetId)}
                    targetType={current.targetType}
                    targetId={current.targetId}
                    targetLabel={current.targetLabel}
                    authorRole="teacher"
                    uiLang={lang}
                    messages={allConversations}
                    onMessageSaved={(m) => void handleTeacherMessageSaved(m)}
                  />
                );
              })()}
            </div>
          </div>
        )}

        {/* TAB 5: SYNC & MODE SWITCH */}
        {activeTab === 'sync' && (
          <div className="space-y-4 max-w-2xl mx-auto">
            <div className="surface rounded-2xl p-6 space-y-4">
              <h2 className="font-bold text-base">{t(lang, 'syncSectionTitle')}</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={inviteText}
                  onChange={(e) => setInviteText(e.target.value)}
                  placeholder="https://hanamara.github.io/russian-tab-s7fe/?invite=..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl surface-2 text-xs outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={handleConnectInvite}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold shrink-0"
                >
                  {lang === 'ru' ? 'Подключить' : '연결'}
                </button>
              </div>
              {settings.syncConfig?.gistId && (
                <div className="surface-2 rounded-xl p-3 text-xs text-emerald-400">
                  ✓ Connected Gist ID:{' '}
                  <span className="font-mono">{settings.syncConfig.gistId}</span>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <LetterThreadPanel
        open={activeThread !== null}
        onClose={() => setActiveThread(null)}
        contextSlot={
          activeThread ? renderThreadContext(activeThread.targetType, activeThread.targetId) : undefined
        }
        targetType={activeThread?.targetType ?? 'word'}
        targetId={activeThread?.targetId ?? ''}
        targetLabel={activeThread?.targetLabel ?? ''}
        authorRole="teacher"
        uiLang={lang}
        messages={allConversations}
        onMessageSaved={(m) => void handleTeacherMessageSaved(m)}
      />
    </div>
  );
};
