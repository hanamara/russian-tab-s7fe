import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  CheckCircle2,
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

type TeacherTab = 'overview' | 'handwriting' | 'studio' | 'sync';

export const TeacherDashboard: React.FC<TeacherDashboardProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const lang = settings.language;
  const [activeTab, setActiveTab] = useState<TeacherTab>('overview');
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Remote or local student snapshot
  const [gistState, setGistState] = useState<FullGistState | null>(null);

  // Invite paste input (when not yet linked)
  const [inviteText, setInviteText] = useState('');

  // General feedback message
  const [generalNoteText, setGeneralNoteText] = useState('');

  // Per-handwriting comment drafts
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [ratingDrafts, setRatingDrafts] = useState<
    Record<string, 'great' | 'good' | 'practice'>
  >({});

  // New word form + native voice recorder
  const [newWord, setNewWord] = useState({
    stressed: '',
    meaning: '',
    pronunciation: '',
    gender: 'none' as Gender,
    pos: 'noun' as PartOfSpeech,
    exampleRu: '',
    exampleKo: '',
    note: '',
  });
  const [newWordAudio, setNewWordAudio] = useState<string | undefined>(undefined);
  const [recordingTarget, setRecordingTarget] = useState<string | null>(null);
  const recorderRef = useRef<ActiveRecorder | null>(null);

  // Word audio studio search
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
          lang === 'ru'
            ? 'Данные ученика обновлены из облака!'
            : '학생의 최신 진척도를 클라우드에서 불러왔습니다!'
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

  const commitTeacherPack = async (nextPack: TeacherPackPayload, successKo: string, successRu: string) => {
    setSyncing(true);
    setErrorMsg(null);
    try {
      if (settings.syncConfig?.gistId && settings.syncConfig?.token) {
        await pushTeacherPackToGist(settings.syncConfig, nextPack);
      } else {
        // Also persist locally when testing on same device without Gist
        if (nextPack.generalNote?.text) {
          await onUpdateSettings({
            teacherGeneralNote: nextPack.generalNote.text,
            teacherGeneralNoteAt: nextPack.generalNote.updatedAt,
          });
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
      '학생 대시보드로 피드백 메시지를 보냈습니다!',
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
      '필기 첨삭이 전송되었습니다! 학생 앱에 알림이 뜹니다.',
      'Комментарий к почерку отправлен ученику!'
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
      pronunciation: newWord.pronunciation.trim() || '원어민 녹음 참고',
      gender: newWord.gender,
      pos: newWord.pos,
      note: newWord.note.trim() || undefined,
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
      `새 단어 "${wordObj.stressed}"가 출제되었습니다! 학생에게 알림이 전송됩니다.`,
      `Слово «${wordObj.stressed}» добавлено ученику!`
    );

    setNewWord({
      stressed: '',
      meaning: '',
      pronunciation: '',
      gender: 'none',
      pos: 'noun',
      exampleRu: '',
      exampleKo: '',
      note: '',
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
      '알파벳 원어민 발음이 저장·전송되었습니다!',
      'Озвучка буквы сохранена и отправлена ученику!'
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
      '단어 원어민 발음이 저장·전송되었습니다!',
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
        lang === 'ru'
          ? 'Неверный код приглашения.'
          : '올바른 초대 코드(또는 링크)가 아닙니다.'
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

  // Derived stats
  const studentProg = gistState?.studentProgress;
  const letterMap = useMemo(() => {
    const m = new Map<string, LetterProgress>();
    for (const lp of studentProg?.letterProgress ?? []) m.set(lp.letterId, lp);
    return m;
  }, [studentProg]);

  const masteredLetters = (studentProg?.letterProgress ?? []).filter((l) => l.mastered).length;
  const vocabList: SyncedVocabSummary[] = studentProg?.vocabProgress ?? [];
  const mastered3Step = vocabList.filter((v) => (v.masteryStep ?? 1) >= 4).length;
  const step2And3 = vocabList.filter((v) => (v.masteryStep ?? 1) === 2 || (v.masteryStep ?? 1) === 3).length;
  const studentRecordings = vocabList.filter((v) => Boolean(v.studentAudio));
  const weakWords = [...vocabList]
    .filter((v) => v.lapses > 0)
    .sort((a, b) => b.lapses - a.lapses)
    .slice(0, 8);

  const grammar: GrammarSummary = studentProg?.grammarSummary ?? DEFAULT_GRAMMAR_SUMMARY;
  const pct = (ok: number, tot: number) => (tot > 0 ? Math.round((ok / tot) * 100) : 0);

  // Last 14 days chart data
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

  const searchableWords = useMemo(() => {
    const q = wordSearch.trim().toLowerCase();
    const list = INITIAL_VOCAB;
    if (!q) return list.slice(0, 24);
    return list
      .filter(
        (w) =>
          stripStress(w.stressed).toLowerCase().includes(q) ||
          w.meaning.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [wordSearch]);

  const submissions = gistState?.handwriting.submissions ?? [];

  return (
    <div className="min-h-screen w-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      {/* Top Teacher Header */}
      <header className="surface border-x-0 border-t-0 px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shadow-sm">
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-sm lg:text-base">{t(lang, 'teacherPortalTitle')}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              {settings.syncConfig?.gistId
                ? `Gist 연결됨 · ${
                    studentProg?.updatedAt
                      ? new Date(studentProg.updatedAt).toLocaleString(lang === 'ru' ? 'ru-RU' : 'ko-KR')
                      : ''
                  }`
                : lang === 'ru'
                  ? 'Локальный режим (подключите ссылку от ученика для облачной синхронизации)'
                  : '로컬 미리보기 모드 (초대 링크 연결 시 실시간 클라우드 연동)'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void refreshData()}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{t(lang, 'pullLatest')}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ language: lang === 'ko' ? 'ru' : 'ko' })}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl surface-2 text-xs font-semibold"
          >
            <Languages className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{lang === 'ko' ? '한국어 → Русский' : 'Русский → 한국어'}</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ role: 'student' })}
            className="px-3 py-1.5 rounded-xl surface-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {lang === 'ru' ? 'В режим ученика' : '학생 모드로'}
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <div className="px-4 lg:px-6 pt-3 pb-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center gap-2 overflow-x-auto">
        {(
          [
            { id: 'overview', label: t(lang, 'tNavOverview'), icon: BarChart3 },
            {
              id: 'handwriting',
              label: `${t(lang, 'tNavHandwriting')} (${submissions.length})`,
              icon: PenTool,
            },
            { id: 'studio', label: t(lang, 'tNavStudio'), icon: Mic },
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
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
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

      {/* Status / Error Banner */}
      {(statusMsg || errorMsg) && (
        <div className="px-4 lg:px-6 pt-3">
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
      <main className="flex-1 p-4 lg:p-6 max-w-6xl w-full mx-auto space-y-5">
        {/* TAB 1: STUDENT OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {/* KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">{t(lang, 'alphabetProgress')}</div>
                <div className="text-2xl font-bold text-blue-400 mt-1">
                  {masteredLetters} / {CYRILLIC_ALPHABET.length}
                </div>
              </div>
              <div className="surface rounded-2xl p-4">
                <div className="text-xs text-[var(--text-secondary)]">
                  {lang === 'ru' ? '3 шага освоено' : '3단계 마스터 단어'}
                </div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">
                  {mastered3Step}{' '}
                  <span className="text-xs font-normal text-[var(--text-muted)]">
                    (+{step2And3} {lang === 'ru' ? 'в процессе' : '진행중'})
                  </span>
                </div>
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
                  {lang === 'ru' ? 'Записи почерка' : '제출된 S펜 필기'}
                </div>
                <div className="text-2xl font-bold text-rose-400 mt-1">{submissions.length}</div>
              </div>
            </div>

            {/* General Feedback Box to Student */}
            <div className="surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2 font-bold text-sm">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <span>
                  {lang === 'ru'
                    ? 'Сообщение / совет на главный экран ученика'
                    : '학생 대시보드에 띄울 응원·피드백 메시지'}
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
                  <span>{t(lang, 'saveFeedback')}</span>
                </button>
              </div>
            </div>

            {/* 14-Day Activity Chart + Grammar Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm">{t(lang, 'recent14Days')}</h3>
                <div className="h-36 flex items-end gap-1.5 pt-4">
                  {last14Days.map((d) => (
                    <div key={d.label} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {d.total > 0 ? d.total : ''}
                      </span>
                      <div
                        className="w-full rounded-t-md bg-emerald-500/70 transition-all"
                        style={{
                          height: `${Math.max(4, Math.round((d.total / maxDayVal) * 90))}px`,
                          opacity: d.total > 0 ? 1 : 0.2,
                        }}
                      />
                      <span className="text-[9px] text-[var(--text-muted)]">{d.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-5 surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm">{t(lang, 'grammarProgress')}</h3>
                {[
                  {
                    label: lang === 'ru' ? 'Род существительных (성별)' : '명사 성별 판별',
                    ok: grammar.genderCorrect,
                    tot: grammar.genderTotal,
                    color: '#60a5fa',
                  },
                  {
                    label: lang === 'ru' ? '6 падежей (6격 변화)' : '6격 변화 드릴',
                    ok: grammar.casesCorrect,
                    tot: grammar.casesTotal,
                    color: '#34d399',
                  },
                  {
                    label: lang === 'ru' ? 'Спряжение глаголов (동사)' : '동사 현재변화',
                    ok: grammar.verbsCorrect,
                    tot: grammar.verbsTotal,
                    color: '#f59e0b',
                  },
                ].map((row) => (
                  <div key={row.label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span>{row.label}</span>
                      <span className="font-semibold">
                        {row.ok}/{row.tot} ({pct(row.ok, row.tot)}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${pct(row.ok, row.tot)}%`, backgroundColor: row.color }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 33-Letter Heatmap */}
            <div className="surface rounded-2xl p-5 space-y-3">
              <h3 className="font-bold text-sm">{t(lang, 'alphabetProgress')}</h3>
              <div className="flex flex-wrap gap-1.5">
                {[...CYRILLIC_ALPHABET]
                  .sort((a, b) => a.order - b.order)
                  .map((l) => {
                    const p = letterMap.get(l.id);
                    const cls = p?.mastered
                      ? 'bg-emerald-500/20 border-emerald-500/45 text-emerald-400'
                      : (p?.practicedCount ?? 0) > 0
                        ? 'bg-blue-500/15 border-blue-500/35 text-blue-400'
                        : 'surface-2 text-[var(--text-muted)]';
                    return (
                      <div
                        key={l.id}
                        className={`w-12 py-2 rounded-xl border text-center ${cls}`}
                        title={`${l.upper} ${l.lower} · ${p?.practicedCount ?? 0}x`}
                      >
                        <div className="font-cyrillic font-bold text-base">{l.upper}</div>
                        <div className="text-[10px]">{p?.practicedCount ?? 0}회</div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Student Step 2 Pronunciation Recordings & Weak Words */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Mic className="w-4 h-4 text-blue-400" />
                  <span>{t(lang, 'studentRecordings')}</span>
                </h3>
                {studentRecordings.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {lang === 'ru'
                      ? 'Ученик ещё не записывал произношение на Шаге 2.'
                      : '아직 학생이 Step 2에서 녹음한 발음이 없습니다.'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {studentRecordings.map((w) => (
                      <div
                        key={w.id}
                        className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-cyrillic font-bold text-sm">{w.stressed}</div>
                          <div className="text-xs text-[var(--text-secondary)]">
                            {w.meaning} · Step {w.masteryStep}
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
                )}
              </div>

              <div className="surface rounded-2xl p-5 space-y-3">
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Award className="w-4 h-4 text-rose-400" />
                  <span>
                    {lang === 'ru'
                      ? 'Сложные слова (частые ошибки FSRS)'
                      : '취약 단어 (FSRS 자주 틀린 단어)'}
                  </span>
                </h3>
                {weakWords.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {lang === 'ru' ? 'Пока нет сложных слов.' : '아직 반복 오답 단어가 없습니다.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {weakWords.map((w) => (
                      <div
                        key={w.id}
                        className="surface-2 rounded-xl p-3 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-cyrillic font-bold text-sm mr-2">{w.stressed}</span>
                          <span className="text-[var(--text-secondary)]">{w.meaning}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 font-semibold">
                          {w.lapses} {lang === 'ru' ? 'ошиб.' : '오답'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: HANDWRITING REVIEW */}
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

                  return (
                    <div key={sub.id} className="surface rounded-2xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="px-3 py-1 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] font-cyrillic font-bold text-base">
                            {letter ? `${letter.upper} ${letter.lower}` : sub.letterId}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            {new Date(sub.createdAt).toLocaleString(lang === 'ru' ? 'ru-RU' : 'ko-KR')}
                          </span>
                        </div>
                        {existingReview && (
                          <span className="text-[11px] font-semibold text-emerald-400">
                            ✓ {lang === 'ru' ? 'Проверено' : '첨삭 완료'}
                          </span>
                        )}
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
                            { id: 'practice', label: lang === 'ru' ? '✍️ Ещё чуть-чуть' : '✍️ 조금 더 연습' },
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

        {/* TAB 3: NATIVE VOICE RECORDING & NEW WORD STUDIO */}
        {activeTab === 'studio' && (
          <div className="space-y-6">
            {/* A. Add New Word with Native Voice Recording */}
            <form onSubmit={handleAddTeacherWord} className="surface rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2 font-bold text-base">
                <Plus className="w-5 h-5 text-emerald-400" />
                <span>{t(lang, 'addWordForStudent')}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <input
                  required
                  placeholder={lang === 'ru' ? 'Слово (напр. молоде́ц)' : '러시아어 단어 (예: молоде́ц)'}
                  value={newWord.stressed}
                  onChange={(e) => setNewWord({ ...newWord, stressed: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none font-cyrillic"
                />
                <input
                  required
                  placeholder={lang === 'ru' ? 'Значение (EN / KO)' : '뜻 (한국어 / 영어)'}
                  value={newWord.meaning}
                  onChange={(e) => setNewWord({ ...newWord, meaning: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none"
                />
                <select
                  value={newWord.gender}
                  onChange={(e) => setNewWord({ ...newWord, gender: e.target.value as Gender })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none"
                >
                  <option value="none">{lang === 'ru' ? 'Без рода (성별 없음)' : '성별 없음'}</option>
                  <option value="m">{lang === 'ru' ? 'Мужской (м.)' : '남성 (м.)'}</option>
                  <option value="f">{lang === 'ru' ? 'Женский (ж.)' : '여성 (ж.)'}</option>
                  <option value="n">{lang === 'ru' ? 'Средний (ср.)' : '중성 (ср.)'}</option>
                  <option value="pl">{lang === 'ru' ? 'Множ. (мн.)' : '복수 (мн.)'}</option>
                </select>
                <input
                  placeholder={lang === 'ru' ? 'Пример предложения (RU)' : '예문 (러시아어, 선택)'}
                  value={newWord.exampleRu}
                  onChange={(e) => setNewWord({ ...newWord, exampleRu: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none sm:col-span-2"
                />
                <input
                  placeholder={lang === 'ru' ? 'Перевод примера (EN / KO)' : '예문 해석 (선택)'}
                  value={newWord.exampleKo}
                  onChange={(e) => setNewWord({ ...newWord, exampleKo: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl surface-2 text-sm outline-none"
                />
              </div>

              {/* Record Native Voice right onto the word */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void toggleRecording('new-word', setNewWordAudio)}
                    className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition ${
                      recordingTarget === 'new-word'
                        ? 'bg-rose-500 text-white animate-pulse'
                        : 'bg-blue-500/15 border border-blue-500/35 text-blue-400'
                    }`}
                  >
                    {recordingTarget === 'new-word' ? (
                      <Square className="w-4 h-4" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                    <span>
                      {recordingTarget === 'new-word'
                        ? t(lang, 'stopRecording')
                        : t(lang, 'recordNativePronunciation')}
                    </span>
                  </button>

                  {newWordAudio && (
                    <button
                      type="button"
                      onClick={() => void playAudioDataUrl(newWordAudio)}
                      className="flex items-center gap-1 px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-semibold"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>{lang === 'ru' ? 'Прослушать запись' : '녹음 확인'}</span>
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={syncing}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Отправить ученику (Step 1→3)' : '학생 단어장에 출제 & 알림 보내기'}</span>
                </button>
              </div>
            </form>

            {/* B. 33-Letter Native Voice Recording Grid */}
            <div className="surface rounded-2xl p-5 space-y-3">
              <div>
                <h3 className="font-bold text-base">{t(lang, 'letterAudioStudio')}</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  {lang === 'ru'
                    ? 'Нажмите 🎤 на любой букве, чтобы записать живое произношение. Ученик получит уведомление и услышит ваш голос!'
                    : '각 알파벳의 🎤 버튼을 눌러 원어민 발음을 녹음하면 학생 앱에 알림이 뜨고 내 목소리가 바로 재생됩니다!'}
                </p>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-11 gap-2">
                {[...CYRILLIC_ALPHABET]
                  .sort((a, b) => a.order - b.order)
                  .map((l) => {
                    const recKey = `letter-${l.id}`;
                    const isRec = recordingTarget === recKey;
                    const savedAudio = gistState?.teacherPack.letterAudio[l.id]?.audioDataUrl;
                    return (
                      <div
                        key={l.id}
                        className={`rounded-xl p-2 border text-center space-y-1.5 ${
                          savedAudio
                            ? 'bg-emerald-500/12 border-emerald-500/40'
                            : 'surface-2'
                        }`}
                      >
                        <div className="font-cyrillic font-bold text-lg">
                          {l.upper} {l.lower}
                        </div>
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void toggleRecording(recKey, (url) => void handleSaveLetterAudio(l.id, url))
                            }
                            className={`p-1.5 rounded-lg transition ${
                              isRec
                                ? 'bg-rose-500 text-white animate-pulse'
                                : 'bg-[var(--bg-surface)] text-[var(--accent)]'
                            }`}
                            title="녹음"
                          >
                            {isRec ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                          </button>
                          {savedAudio && (
                            <button
                              type="button"
                              onClick={() => void playAudioDataUrl(savedAudio)}
                              className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-400"
                              title="재생"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* C. Existing Vocabulary Native Voice Studio */}
            <div className="surface rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-base">{t(lang, 'existingWordAudioStudio')}</h3>
                <div className="relative w-64">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={wordSearch}
                    onChange={(e) => setWordSearch(e.target.value)}
                    placeholder={lang === 'ru' ? 'Поиск слова...' : '단어 검색...'}
                    className="w-full pl-9 pr-3 py-1.5 rounded-xl surface-2 text-xs outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {searchableWords.map((w) => {
                  const recKey = `word-${w.id}`;
                  const isRec = recordingTarget === recKey;
                  const savedAudio = gistState?.teacherPack.wordAudioOverrides[w.id]?.audioDataUrl;
                  return (
                    <div
                      key={w.id}
                      className={`rounded-xl p-3 border flex items-center justify-between gap-2 ${
                        savedAudio ? 'bg-emerald-500/12 border-emerald-500/40' : 'surface-2'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-cyrillic font-bold text-sm truncate">{w.stressed}</div>
                        <div className="text-[11px] text-[var(--text-secondary)] truncate">
                          {w.meaning}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            savedAudio
                              ? void playAudioDataUrl(savedAudio)
                              : speakRussian(w.stressed, 0.9)
                          }
                          className={`p-1.5 rounded-lg ${
                            savedAudio
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                          }`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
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
                          {isRec ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: SYNC & CONNECTION */}
        {activeTab === 'sync' && (
          <div className="surface rounded-2xl p-6 max-w-2xl mx-auto space-y-4">
            <h2 className="font-bold text-base">{t(lang, 'syncSectionTitle')}</h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {lang === 'ru'
                ? 'Попросите ученика скопировать «Ссылку-приглашение для учителя» в настройках приложения и вставьте её ниже. После этого все данные будут синхронизироваться автоматически.'
                : '학생 기기의 설정에서 복사한 「선생님 초대 링크(또는 코드)」를 아래에 붙여넣으면 두 기기가 즉시 연동됩니다.'}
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
                {lang === 'ru' ? 'Подключить' : '연결하기'}
              </button>
            </div>
            {settings.syncConfig?.gistId && (
              <div className="surface-2 rounded-xl p-3 text-xs text-emerald-400">
                ✓ Connected Gist ID: <span className="font-mono">{settings.syncConfig.gistId}</span>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
