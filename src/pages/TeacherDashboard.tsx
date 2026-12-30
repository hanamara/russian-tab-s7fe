import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Languages,
  Link2,
  MessageSquare,
  Mic,
  PenTool,
  Plus,
  RefreshCw,
  Search,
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
  type DailyActivity,
  type GrammarSummary,
  type HandwritingSubmission,
  type LetterProgress,
  type SyncConfig,
} from '../db/database';
import { t } from '../i18n/translations';
import { playAudioDataUrl, startVoiceRecording, type ActiveRecorder } from '../lib/audio';
import {
  decodeTeacherInvite,
  fetchFullGistState,
  pushTeacherPackToGist,
  type FullGistState,
  type SyncedVocabSummary,
  type TeacherCustomWord,
  type TeacherPackPayload,
} from '../lib/gistSync';
import { speakRussian } from '../lib/tts';
import { stripStress } from '../lib/stress';

interface TeacherDashboardProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

type TeacherTab = 'overview' | 'handwriting' | 'words' | 'sync';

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

  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [ratingDrafts, setRatingDrafts] = useState<
    Record<string, 'great' | 'good' | 'practice'>
  >({});

  // Single clean Add-Word form
  const [newWord, setNewWord] = useState({
    stressed: '',
    meaning: '',
    gender: 'none' as Gender,
    pos: 'noun' as PartOfSpeech,
    exampleRu: '',
    exampleKo: '',
  });
  const [newWordAudio, setNewWordAudio] = useState<string | undefined>(undefined);
  const [recordingTarget, setRecordingTarget] = useState<string | null>(null);
  const recorderRef = useRef<ActiveRecorder | null>(null);

  // Optional collapsed extra voice picker (never shown by default!)
  const [showOptionalAudio, setShowOptionalAudio] = useState(false);
  const [wordSearch, setWordSearch] = useState('');

  const loadLocalFallback = async (): Promise<FullGistState> => {
    const [vocab, letterProgress, dailyActivity, grammarSummary, submissions, letterAudios] =
      await Promise.all([
        db.vocab.toArray(),
        db.letterProgress.toArray(),
        db.dailyActivity.toArray(),
        db.grammarSummary.get('summary'),
        db.handwritingSubmissions.orderBy('createdAt').reverse().toArray(),
        db.teacherLetterAudio.toArray(),
      ]);

    const letterAudioMap: Record<string, { audioDataUrl: string; updatedAt: string }> = {};
    for (const a of letterAudios) {
      letterAudioMap[a.letterId] = { audioDataUrl: a.audioDataUrl, updatedAt: a.updatedAt };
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
          addedBy: v.addedBy,
          masteryStep: v.masteryStep ?? 1,
          state: v.card.state,
          reps: v.card.reps,
          lapses: v.card.lapses,
          due: v.card.due instanceof Date ? v.card.due.toISOString() : String(v.card.due),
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
        handwritingReviews,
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
        // Persist locally too when testing solo without Gist connected
        if (nextPack.generalNote?.text) {
          onUpdateSettings({
            teacherGeneralNote: nextPack.generalNote.text,
            teacherGeneralNoteAt: nextPack.generalNote.updatedAt,
          });
        }
        for (const tw of nextPack.customWords) {
          const exists = await db.vocab.get(tw.id);
          if (!exists) {
            const { createNewFsrsCard } = await import('../lib/fsrs');
            await db.vocab.put({
              ...tw,
              isCustom: true,
              addedBy: 'teacher',
              masteryStep: 1,
              updatedAt: tw.createdAt,
              card: createNewFsrsCard(new Date()),
            });
          }
        }
        for (const [letterId, a] of Object.entries(nextPack.letterAudio)) {
          await db.teacherLetterAudio.put({
            letterId,
            audioDataUrl: a.audioDataUrl,
            updatedAt: a.updatedAt,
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
      exampleKo: newWord.exampleKo.trim() || newWord.meaning.trim(),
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
      `단어 "${wordObj.stressed}"를 학생에게 보냈습니다!`,
      `Слово «${wordObj.stressed}» отправлено ученику!`
    );

    setNewWord({
      stressed: '',
      meaning: '',
      gender: 'none',
      pos: 'noun',
      exampleRu: '',
      exampleKo: '',
    });
    setNewWordAudio(undefined);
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
      '알파벳 원어민 발음을 보냈습니다!',
      'Озвучка буквы отправлена ученику!'
    );
  };

  const handleSaveExistingWordAudio = async (wordId: string, audioDataUrl: string) => {
    if (!gistState) return;
    const now = new Date().toISOString();
    const nextPack: TeacherPackPayload = {
      ...gistState.teacherPack,
      wordAudioOverrides: {
        ...gistState.teacherPack.wordAudioOverrides,
        [wordId]: { audioDataUrl, updatedAt: now },
      },
      updatedAt: now,
    };
    await commitTeacherPack(
      nextPack,
      '단어 원어민 발음을 보냈습니다!',
      'Озвучка слова отправлена ученику!'
    );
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

  const studentProg = gistState?.studentProgress;
  const letterMap = useMemo(() => {
    const m = new Map<string, LetterProgress>();
    for (const lp of studentProg?.letterProgress ?? []) m.set(lp.letterId, lp);
    return m;
  }, [studentProg]);

  const masteredLetters = (studentProg?.letterProgress ?? []).filter((l) => l.mastered).length;
  const vocabList: SyncedVocabSummary[] = studentProg?.vocabProgress ?? [];
  const mastered3Step = vocabList.filter((v) => (v.masteryStep ?? 1) >= 4).length;
  const studentRecordings = vocabList.filter((v) => Boolean(v.studentAudio));
  const grammar: GrammarSummary = studentProg?.grammarSummary ?? DEFAULT_GRAMMAR_SUMMARY;
  const pct = (ok: number, tot: number) => (tot > 0 ? Math.round((ok / tot) * 100) : 0);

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
  const teacherWords = gistState?.teacherPack.customWords ?? [];

  const optionalSearchWords = useMemo(() => {
    const q = wordSearch.trim().toLowerCase();
    if (!q) return [];
    return INITIAL_VOCAB.filter(
      (w) =>
        stripStress(w.stressed).toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q)
    ).slice(0, 12);
  }, [wordSearch]);

  return (
    <div className="min-h-screen w-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      {/* Clean Top Header with Prominent Student Mode Switch */}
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
                  ? 'Локальный просмотр (это устройство)'
                  : '현재 기기 데이터 미리보기'}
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

      {/* Clean Navigation Tabs */}
      <div className="px-4 lg:px-6 pt-3 pb-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'overview', label: t(lang, 'tNavOverview'), icon: BarChart3 },
            {
              id: 'handwriting',
              label: `${t(lang, 'tNavHandwriting')} (${submissions.length})`,
              icon: PenTool,
            },
            {
              id: 'words',
              label: lang === 'ru' ? `Слова (${teacherWords.length})` : `단어 출제 (${teacherWords.length})`,
              icon: Plus,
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

      {/* Feedback Banner */}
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

      {/* Main Content */}
      <main className="flex-1 p-4 lg:p-6 max-w-5xl w-full mx-auto space-y-5">
        {/* TAB 1: CLEAN OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">{t(lang, 'alphabetProgress')}</div>
                <div className="text-2xl font-bold text-blue-400 mt-1">
                  {masteredLetters} / {CYRILLIC_ALPHABET.length}
                </div>
              </div>
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">
                  {lang === 'ru' ? 'Освоено слов (3 шага)' : '3단계 마스터 단어'}
                </div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">{mastered3Step}</div>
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
                  {lang === 'ru' ? 'Прислано прописей' : '제출된 S펜 필기'}
                </div>
                <div className="text-2xl font-bold text-rose-400 mt-1">{submissions.length}</div>
              </div>
            </div>

            {/* 1-Line Encouragement / Note */}
            <div className="surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-bold text-sm">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <span>
                  {lang === 'ru'
                    ? 'Короткое сообщение ученику (появится на главном экране)'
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

            {/* 14-Day Activity Chart */}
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

            {/* Compact 33-Letter Progress Pills */}
            <div className="surface rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-sm">{t(lang, 'alphabetProgress')}</h3>
              <div className="flex flex-wrap gap-1.5">
                {[...CYRILLIC_ALPHABET]
                  .sort((a, b) => a.order - b.order)
                  .map((l) => {
                    const p = letterMap.get(l.id);
                    const cls = p?.mastered
                      ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-400'
                      : 'surface-2 text-[var(--text-muted)]';
                    return (
                      <div
                        key={l.id}
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center font-cyrillic font-bold text-sm ${cls}`}
                      >
                        {l.upper}
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Student Voice Recordings (shown only if student recorded any) */}
            {studentRecordings.length > 0 && (
              <div className="surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Mic className="w-4 h-4 text-blue-400" />
                  <span>{t(lang, 'studentRecordings')}</span>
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

        {/* TAB 2: HANDWRITING GALLERY (with optional per-letter voice recording!) */}
        {activeTab === 'handwriting' && (
          <div className="space-y-4">
            <h2 className="font-bold text-lg">{t(lang, 'handwritingQueue')}</h2>
            {submissions.length === 0 ? (
              <div className="surface rounded-2xl p-10 text-center text-sm text-[var(--text-muted)]">
                {t(lang, 'noHandwritingYet')}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {submissions.map((sub) => {
                  const letter = CYRILLIC_ALPHABET.find((l) => l.id === sub.letterId);
                  const existingReview = gistState?.teacherPack.handwritingReviews[sub.id];
                  const draftComment =
                    commentDrafts[sub.id] ?? existingReview?.teacherComment ?? sub.teacherComment ?? '';
                  const draftRating =
                    ratingDrafts[sub.id] ?? existingReview?.teacherRating ?? sub.teacherRating ?? 'good';
                  const savedAudio = gistState?.teacherPack.letterAudio[sub.letterId]?.audioDataUrl;
                  const recKey = `hw-letter-${sub.letterId}`;
                  const isRec = recordingTarget === recKey;

                  return (
                    <div key={sub.id} className="surface rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="px-3 py-1 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] font-cyrillic font-bold text-base">
                            {letter ? `${letter.upper} ${letter.lower}` : sub.letterId}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            {new Date(sub.createdAt).toLocaleString(lang === 'ru' ? 'ru-RU' : 'ko-KR')}
                          </span>
                        </div>

                        {/* Optional 1-tap voice recording ONLY for this practiced letter */}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void toggleRecording(recKey, (url) =>
                                void handleSaveLetterAudio(sub.letterId, url)
                              )
                            }
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                              isRec
                                ? 'bg-rose-500 text-white animate-pulse'
                                : 'surface-2 text-[var(--text-secondary)] hover:text-[var(--accent)]'
                            }`}
                            title="선택 사항: 이 글자 원어민 발음 녹음"
                          >
                            {isRec ? <Square className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                            <span>
                              {isRec
                                ? lang === 'ru'
                                  ? 'Стоп'
                                  : '중지'
                                : lang === 'ru'
                                  ? 'Озвучить (по желанию)'
                                  : '발음 녹음(선택)'}
                            </span>
                          </button>
                          {savedAudio && (
                            <button
                              type="button"
                              onClick={() => void playAudioDataUrl(savedAudio)}
                              className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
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
        )}

        {/* TAB 3: SIMPLE & ZERO-PRESSURE WORD CREATOR */}
        {activeTab === 'words' && (
          <div className="space-y-5">
            <form onSubmit={handleAddTeacherWord} className="surface rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="font-bold text-base flex items-center gap-2">
                  <Plus className="w-5 h-5 text-emerald-400" />
                  <span>{t(lang, 'addWordForStudent')}</span>
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  {lang === 'ru'
                    ? 'Добавьте 1 слово, которое хотите дать другу. Озвучка — только по желанию!'
                    : '친구에게 알려주고 싶은 단어 1개를 가볍게 올려주세요. 음성 녹음은 원할 때만 선택하시면 됩니다.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder={lang === 'ru' ? 'Русское слово (напр. молоде́ц)' : '러시아어 단어 (예: молоде́ц)'}
                  value={newWord.stressed}
                  onChange={(e) => setNewWord({ ...newWord, stressed: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none font-cyrillic"
                />
                <input
                  required
                  placeholder={lang === 'ru' ? 'Перевод (EN или KO)' : '뜻 (한국어 또는 영어)'}
                  value={newWord.meaning}
                  onChange={(e) => setNewWord({ ...newWord, meaning: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none"
                />
                <input
                  placeholder={lang === 'ru' ? 'Короткий пример (необязательно)' : '짧은 예문 (선택)'}
                  value={newWord.exampleRu}
                  onChange={(e) => setNewWord({ ...newWord, exampleRu: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none"
                />
                <select
                  value={newWord.gender}
                  onChange={(e) => setNewWord({ ...newWord, gender: e.target.value as Gender })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none"
                >
                  <option value="none">{lang === 'ru' ? 'Род (необязательно)' : '성별 (선택)'}</option>
                  <option value="m">남성 (м.)</option>
                  <option value="f">여성 (ж.)</option>
                  <option value="n">중성 (ср.)</option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleRecording('new-word', setNewWordAudio)}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${
                      recordingTarget === 'new-word'
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'surface-2 text-[var(--text-primary)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {recordingTarget === 'new-word' ? (
                      <Square className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4 text-[var(--accent)]" />
                    )}
                    <span>
                      {recordingTarget === 'new-word'
                        ? t(lang, 'stopRecording')
                        : lang === 'ru'
                          ? 'Записать голос (необязательно)'
                          : '내 목소리 녹음 (선택)'}
                    </span>
                  </button>

                  {newWordAudio && (
                    <button
                      type="button"
                      onClick={() => void playAudioDataUrl(newWordAudio)}
                      className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-semibold"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>{lang === 'ru' ? 'Слушать' : '들어보기'}</span>
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={syncing}
                  className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Отправить слово' : '단어 보내기'}</span>
                </button>
              </div>
            </form>

            {/* List of words personally added by Teacher */}
            {teacherWords.length > 0 && (
              <div className="surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm">
                  {lang === 'ru' ? 'Слова, добавленные вами' : '내가 출제한 단어 목록'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {teacherWords.map((w) => (
                    <div
                      key={w.id}
                      className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-cyrillic font-bold text-sm">{w.stressed}</div>
                        <div className="text-xs text-[var(--text-secondary)]">{w.meaning}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          w.teacherAudio
                            ? void playAudioDataUrl(w.teacherAudio)
                            : speakRussian(w.stressed, 0.9)
                        }
                        className={`p-2 rounded-lg ${
                          w.teacherAudio
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Collapsible Optional Search-to-Record (Hidden by default so zero pressure!) */}
            <div className="surface rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowOptionalAudio((v) => !v)}
                className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span>
                  {lang === 'ru'
                    ? '🎤 Дополнительно: найти конкретное слово из базы и озвучить его (по желанию)'
                    : '🎤 선택 사항: 기존 기본 단어 중 원하는 단어만 검색해서 내 발음 입히기'}
                </span>
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${showOptionalAudio ? 'rotate-180' : ''}`}
                />
              </button>

              {showOptionalAudio && (
                <div className="px-5 pb-5 space-y-3 border-t border-[var(--border-subtle)] pt-3">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={wordSearch}
                      onChange={(e) => setWordSearch(e.target.value)}
                      placeholder={
                        lang === 'ru'
                          ? 'Введите слово для поиска (напр. привет)...'
                          : '원하는 단어를 검색하세요 (예: привет, 엄마)...'
                      }
                      className="w-full pl-9 pr-3 py-2 rounded-xl surface-2 text-xs outline-none"
                    />
                  </div>

                  {optionalSearchWords.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {optionalSearchWords.map((w) => {
                        const recKey = `opt-word-${w.id}`;
                        const isRec = recordingTarget === recKey;
                        const savedAudio =
                          gistState?.teacherPack.wordAudioOverrides[w.id]?.audioDataUrl;
                        return (
                          <div
                            key={w.id}
                            className="surface-2 rounded-xl p-2.5 flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="font-cyrillic font-bold text-sm">{w.stressed}</div>
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {w.meaning}
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              {savedAudio && (
                                <button
                                  type="button"
                                  onClick={() => void playAudioDataUrl(savedAudio)}
                                  className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void toggleRecording(recKey, (url) =>
                                    void handleSaveExistingWordAudio(w.id, url)
                                  )
                                }
                                className={`p-1.5 rounded-lg ${
                                  isRec
                                    ? 'bg-rose-500 text-white animate-pulse'
                                    : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                }`}
                              >
                                {isRec ? (
                                  <Square className="w-3.5 h-3.5" />
                                ) : (
                                  <Mic className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: SYNC & MODE SWITCH */}
        {activeTab === 'sync' && (
          <div className="space-y-4 max-w-2xl mx-auto">
            <div className="surface rounded-2xl p-6 space-y-4">
              <h2 className="font-bold text-base">{t(lang, 'syncSectionTitle')}</h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                {lang === 'ru'
                  ? 'Вставьте ссылку-приглашение от ученика, чтобы синхронизировать прогресс между двумя устройствами.'
                  : '학생 기기 설정에서 복사한 「선생님 초대 링크」를 붙여넣으면 두 기기가 실시간 연동됩니다.'}
              </p>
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
                  ✓ Connected Gist ID: <span className="font-mono">{settings.syncConfig.gistId}</span>
                </div>
              )}
            </div>

            <div className="surface rounded-2xl p-5 flex items-center justify-between gap-3">
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru'
                  ? 'Вернуться обратно в режим ученика на этом устройстве'
                  : '이 기기에서 다시 학생 학습 화면으로 돌아가기'}
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ role: 'student' })}
                className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-bold shrink-0"
              >
                {lang === 'ru' ? 'В режим ученика' : '학생 모드로 전환'}
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
