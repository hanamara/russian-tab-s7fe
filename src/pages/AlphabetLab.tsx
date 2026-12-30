import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  MessageSquare,
  Mic,
  PenTool,
  Send,
  Volume2,
} from 'lucide-react';
import {
  ALPHABET_STAGES,
  CYRILLIC_ALPHABET,
  type AlphabetStage,
  type CyrillicLetter,
} from '../data/alphabet';
import { LETTER_STROKE_GUIDES } from '../data/strokePaths';
import type {
  AppSettings,
  HandwritingSubmission,
  LetterProgress,
  TeacherLetterAudio,
} from '../db/database';
import { db, recordActivity } from '../db/database';
import { t } from '../i18n/translations';
import { playAudioDataUrl } from '../lib/audio';
import { speakRussian } from '../lib/tts';
import { stripStress } from '../lib/stress';
import { RussianText } from '../components/RussianText';
import { SPenCanvas, type SPenCanvasHandle } from '../components/SPenCanvas';

interface AlphabetLabProps {
  letterProgress: LetterProgress[];
  teacherLetterAudios: TeacherLetterAudio[];
  handwritingSubmissions: HandwritingSubmission[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerSync?: () => void;
}

export const AlphabetLab: React.FC<AlphabetLabProps> = ({
  letterProgress,
  teacherLetterAudios,
  handwritingSubmissions,
  settings,
  onUpdateSettings,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const canvasRef = useRef<SPenCanvasHandle>(null);
  const [submitToast, setSubmitToast] = useState<string | null>(null);
  const [mode, setMode] = useState<'practice' | 'quiz'>('practice');
  const [stageFilter, setStageFilter] = useState<AlphabetStage | 'all'>('same');
  const [selectedId, setSelectedId] = useState<string>(CYRILLIC_ALPHABET[0].id);
  const [traceTarget, setTraceTarget] = useState<'letter' | 'word'>('letter');

  // Quiz state
  const [quizKind, setQuizKind] = useState<'cursive-to-print' | 'sound-to-letter'>('cursive-to-print');
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizPicked, setQuizPicked] = useState<string | null>(null);
  const [quizScore, setQuizScore] = useState({ correct: 0, total: 0 });

  const progressMap = useMemo(() => {
    const map = new Map<string, LetterProgress>();
    for (const p of letterProgress) map.set(p.letterId, p);
    return map;
  }, [letterProgress]);

  const visibleLetters = useMemo(() => {
    if (stageFilter === 'all') {
      return [...CYRILLIC_ALPHABET].sort((a, b) => a.order - b.order);
    }
    return CYRILLIC_ALPHABET.filter((l) => l.stage === stageFilter);
  }, [stageFilter]);

  const currentLetter: CyrillicLetter =
    visibleLetters.find((l) => l.id === selectedId) ?? visibleLetters[0] ?? CYRILLIC_ALPHABET[0];

  const currentIdx = visibleLetters.findIndex((l) => l.id === currentLetter.id);
  const currentProgress = progressMap.get(currentLetter.id);

  const teacherAudioForCurrent = useMemo(
    () => teacherLetterAudios.find((a) => a.letterId === currentLetter.id)?.audioDataUrl,
    [teacherLetterAudios, currentLetter.id]
  );

  const latestFeedbackForCurrent = useMemo(
    () =>
      [...handwritingSubmissions]
        .filter((s) => s.letterId === currentLetter.id && Boolean(s.teacherComment))
        .sort((a, b) => (b.reviewedAt ?? b.createdAt).localeCompare(a.reviewedAt ?? a.createdAt))[0],
    [handwritingSubmissions, currentLetter.id]
  );

  const handleSubmitHandwriting = async () => {
    const dataUrl = canvasRef.current?.exportSnapshot();
    if (!dataUrl) {
      setSubmitToast(
        lang === 'ru' ? 'Сначала напишите букву на холсте!' : '먼저 캔버스에 글자를 써주세요!'
      );
      window.setTimeout(() => setSubmitToast(null), 2500);
      return;
    }

    await db.handwritingSubmissions.put({
      id: `hw-${currentLetter.id}-${Date.now()}`,
      letterId: currentLetter.id,
      imageDataUrl: dataUrl,
      createdAt: new Date().toISOString(),
    });
    await recordActivity({ lettersPracticed: 1 });
    onTriggerSync?.();
    setSubmitToast(t(lang, 'handwritingSubmitted'));
    window.setTimeout(() => setSubmitToast(null), 3000);
  };

  const selectStage = (stage: AlphabetStage | 'all') => {
    setStageFilter(stage);
    const list =
      stage === 'all'
        ? [...CYRILLIC_ALPHABET].sort((a, b) => a.order - b.order)
        : CYRILLIC_ALPHABET.filter((l) => l.stage === stage);
    if (list.length > 0) setSelectedId(list[0].id);
  };

  const stepLetter = (delta: number) => {
    if (visibleLetters.length === 0) return;
    const nextIdx = (currentIdx + delta + visibleLetters.length) % visibleLetters.length;
    setSelectedId(visibleLetters[nextIdx].id);
  };

  const handleStrokeComplete = async (strokeCount: number) => {
    // Log a practice hit on the first stroke of each session on a letter
    if (strokeCount === 1) {
      const existing = progressMap.get(currentLetter.id);
      const nextCount = (existing?.practicedCount ?? 0) + 1;
      await db.letterProgress.put({
        letterId: currentLetter.id,
        practicedCount: nextCount,
        mastered: existing?.mastered ?? nextCount >= 3,
        lastPracticedAt: new Date().toISOString(),
      });
      await recordActivity({ lettersPracticed: 1 });
    }
  };

  const toggleMastered = async () => {
    const existing = progressMap.get(currentLetter.id);
    await db.letterProgress.put({
      letterId: currentLetter.id,
      practicedCount: existing?.practicedCount ?? 0,
      mastered: !existing?.mastered,
      lastPracticedAt: new Date().toISOString(),
    });
  };

  // Quiz question generator (stable per quizIdx)
  const quizData = useMemo(() => {
    const pool = visibleLetters.length >= 4 ? visibleLetters : CYRILLIC_ALPHABET;
    const target = pool[quizIdx % pool.length];
    const distractors: CyrillicLetter[] = [];
    let offset = 1;
    while (distractors.length < 3 && offset < CYRILLIC_ALPHABET.length) {
      const cand = CYRILLIC_ALPHABET[(target.order + offset * 7) % CYRILLIC_ALPHABET.length];
      if (cand.id !== target.id && !distractors.some((d) => d.id === cand.id)) {
        distractors.push(cand);
      }
      offset++;
    }
    const choices = [target, ...distractors].sort((a, b) =>
      ((a.order * 13 + quizIdx) % 37) - ((b.order * 13 + quizIdx) % 37)
    );
    return { target, choices };
  }, [quizIdx, visibleLetters]);

  const handleQuizPick = async (choiceId: string) => {
    if (quizPicked) return;
    setQuizPicked(choiceId);
    const isCorrect = choiceId === quizData.target.id;
    setQuizScore((s) => ({
      correct: s.correct + (isCorrect ? 1 : 0),
      total: s.total + 1,
    }));
    await recordActivity({ lettersPracticed: 1 });
  };

  const nextQuiz = () => {
    setQuizPicked(null);
    setQuizIdx((i) => i + 1);
  };

  const ghostText =
    traceTarget === 'letter'
      ? `${currentLetter.upper} ${currentLetter.lower}  ${currentLetter.lower}`
      : stripStress(currentLetter.example.stressed);

  return (
    <div className="h-full flex flex-col p-3 lg:p-5 gap-3 overflow-hidden">
      {/* Top Stage Selector & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {ALPHABET_STAGES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => selectStage(st.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                stageFilter === st.id
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {st.title}
            </button>
          ))}
          <button
            type="button"
            onClick={() => selectStage('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
              stageFilter === 'all'
                ? 'bg-[var(--accent)] text-white'
                : 'surface text-[var(--text-secondary)]'
            }`}
          >
            전체 33자 (А–Я)
          </button>
        </div>

        <div className="flex items-center gap-1 surface p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setMode('practice')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
              mode === 'practice' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>S펜 필기체 연습</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('quiz')}
            className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
              mode === 'quiz' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>해독 퀴즈</span>
          </button>
        </div>
      </div>

      {/* Practice Mode: Galaxy Tab S7 FE Split Pane (Left Info + Letter Grid | Right S Pen Canvas) */}
      {mode === 'practice' ? (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
          {/* LEFT PANE (5/12): Letter Selector + Card Details */}
          <div className="lg:col-span-5 flex flex-col gap-3 min-h-0 overflow-y-auto pr-0.5">
            {/* Compact Letter Strip */}
            <div className="surface rounded-2xl p-3">
              <div className="flex flex-wrap gap-1.5">
                {visibleLetters.map((l) => {
                  const active = l.id === currentLetter.id;
                  const mastered = progressMap.get(l.id)?.mastered;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setSelectedId(l.id)}
                      className={`relative w-11 h-11 rounded-xl font-cyrillic text-base font-bold transition flex items-center justify-center ${
                        active
                          ? 'bg-[var(--accent)] text-white shadow-sm scale-105'
                          : mastered
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'surface-2 text-[var(--text-primary)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {l.upper}
                      {l.cursiveAlert && !active && (
                        <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Letter Detail Card */}
            <div className="surface rounded-2xl p-4 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                {/* Print vs Cursive Showcase */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="surface-2 rounded-2xl px-4 py-2.5 text-center">
                      <div className="text-[10px] text-[var(--text-muted)] mb-0.5">인쇄체</div>
                      <div className="font-cyrillic text-4xl font-bold leading-none">
                        {currentLetter.upper} {currentLetter.lower}
                      </div>
                    </div>
                    <div className="surface-2 rounded-2xl px-4 py-2.5 text-center border-[var(--accent)]/40">
                      <div className="text-[10px] text-[var(--accent)] mb-0.5">필기체 (Пропись)</div>
                      <div className="font-cursive-ru text-4xl leading-none text-[var(--accent)]">
                        {currentLetter.upper} {currentLetter.lower}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (teacherAudioForCurrent) {
                        void playAudioDataUrl(teacherAudioForCurrent, 1.0);
                      } else {
                        speakRussian(currentLetter.example.stressed, settings.ttsRate);
                      }
                    }}
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center hover:opacity-90 active:scale-95 transition shrink-0 ${
                      teacherAudioForCurrent
                        ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                        : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    }`}
                    title={
                      teacherAudioForCurrent
                        ? t(lang, 'teacherVoiceBadge')
                        : '예시 단어 발음 듣기'
                    }
                  >
                    {teacherAudioForCurrent ? (
                      <Mic className="w-6 h-6" />
                    ) : (
                      <Volume2 className="w-6 h-6" />
                    )}
                  </button>
                </div>

                {teacherAudioForCurrent && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-semibold">
                    <Mic className="w-3.5 h-3.5" />
                    <span>{t(lang, 'teacherVoiceBadge')}</span>
                  </div>
                )}

                {latestFeedbackForCurrent?.teacherComment && (
                  <div className="rounded-xl p-3 bg-emerald-500/12 border border-emerald-500/35 flex items-start gap-2 text-xs">
                    <MessageSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold text-emerald-400">{t(lang, 'teacherCommentLabel')}</div>
                      <div className="text-[var(--text-primary)] mt-0.5">
                        {latestFeedbackForCurrent.teacherComment}
                      </div>
                    </div>
                  </div>
                )}

                {/* Pronunciation Box */}
                <div className="surface-2 rounded-xl p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold text-[var(--text-primary)]">
                      발음: {currentLetter.koreanSound}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-muted)]">
                      {currentLetter.ipa} · 이름 «{currentLetter.name}»
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {currentLetter.pronunciationTip}
                  </p>
                </div>

                {/* Cursive Trap Alert */}
                {currentLetter.cursiveAlert && (
                  <div className="rounded-xl p-3 bg-amber-500/12 border border-amber-500/35 flex items-start gap-2.5 text-xs">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span className="text-amber-200/95 leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                      {currentLetter.cursiveAlert}
                    </span>
                  </div>
                )}

                {/* S Pen Stroke Hint */}
                <div className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  <span className="font-semibold text-[var(--text-primary)]">✍️ 필기 팁: </span>
                  {currentLetter.strokeHint}
                </div>

                {/* Example Word */}
                <div className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <RussianText
                        text={currentLetter.example.stressed}
                        showStress={settings.showStress}
                        className="text-lg font-bold"
                      />
                      <span className="font-cursive-ru text-xl text-[var(--text-secondary)]">
                        {stripStress(currentLetter.example.stressed)}
                      </span>
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {currentLetter.example.meaning} [{currentLetter.example.pronunciation}]
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakRussian(currentLetter.example.stressed, 0.7)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-[var(--accent)]"
                  >
                    0.7x 느리게
                  </button>
                </div>
              </div>

              {/* Bottom Controls: Prev / Mastered / Next */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => stepLetter(-1)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl surface-2 text-xs font-semibold hover:border-[var(--accent)]"
                >
                  <ChevronLeft className="w-4 h-4" />
                  이전
                </button>

                <button
                  type="button"
                  onClick={toggleMastered}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition ${
                    currentProgress?.mastered
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                      : 'surface-2 text-[var(--text-secondary)]'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {currentProgress?.mastered
                      ? `익힘 완료 (${currentProgress.practicedCount}회)`
                      : `익힘 표시 (${currentProgress?.practicedCount ?? 0}회)`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => stepLetter(1)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold hover:opacity-95"
                >
                  다음
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT PANE (7/12): Full-size S Pen Propisi Canvas */}
          <div className="lg:col-span-7 flex flex-col gap-2 min-h-[340px]">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setTraceTarget('letter')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    traceTarget === 'letter'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  글자 연습 ({currentLetter.upper} {currentLetter.lower})
                </button>
                <button
                  type="button"
                  onClick={() => setTraceTarget('word')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                    traceTarget === 'word'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  단어 연결 쓰기 ({stripStress(currentLetter.example.stressed)})
                </button>
              </div>
              <div className="flex items-center gap-2">
                {submitToast && (
                  <span className="text-xs font-semibold text-emerald-400">{submitToast}</span>
                )}
                <button
                  type="button"
                  onClick={() => void handleSubmitHandwriting()}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/18 border border-emerald-500/40 text-emerald-400 text-xs font-semibold hover:bg-emerald-500/25 transition"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t(lang, 'submitHandwriting')}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0">
              <SPenCanvas
                ref={canvasRef}
                ghostText={traceTarget === 'word' ? ghostText : ''}
                ghostCursive
                ghostFontSize={traceTarget === 'letter' ? 148 : 96}
                strokeGuide={
                  traceTarget === 'letter' ? LETTER_STROKE_GUIDES[currentLetter.id] : undefined
                }
                spenOnlyMode={settings.spenOnlyMode}
                onToggleSpenOnly={(v) => onUpdateSettings({ spenOnlyMode: v })}
                showGuides={settings.showPropisiGuides}
                onToggleGuides={(v) => onUpdateSettings({ showPropisiGuides: v })}
                ghostOpacity={settings.ghostOpacity}
                resetKey={`${currentLetter.id}-${traceTarget}`}
                onStrokeComplete={handleStrokeComplete}
              />
            </div>
          </div>
        </div>
      ) : (
        /* Quiz Mode */
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center max-w-2xl mx-auto w-full gap-5">
          <div className="flex items-center justify-between w-full">
            <div className="flex gap-1.5 surface p-1 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setQuizKind('cursive-to-print');
                  setQuizPicked(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  quizKind === 'cursive-to-print'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                필기체 → 인쇄체 해독
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuizKind('sound-to-letter');
                  setQuizPicked(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  quizKind === 'sound-to-letter'
                    ? 'bg-[var(--accent)] text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                소리/발음 → 글자 찾기
              </button>
            </div>
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              정답률: {quizScore.correct} / {quizScore.total}
            </div>
          </div>

          <div className="surface rounded-3xl p-8 w-full text-center space-y-6">
            {quizKind === 'cursive-to-print' ? (
              <div>
                <div className="text-xs text-[var(--text-secondary)] mb-2">
                  아래 러시아어 필기체는 어떤 글자일까요?
                </div>
                <div className="font-cursive-ru text-8xl text-[var(--accent)] py-4">
                  {quizData.target.upper} {quizData.target.lower}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-[var(--text-secondary)]">
                  발음 힌트와 예시를 듣고 해당하는 키릴 문자를 고르세요
                </div>
                <div className="text-3xl font-bold text-[var(--accent)]">
                  “{quizData.target.koreanSound}” ({quizData.target.ipa})
                </div>
                <button
                  type="button"
                  onClick={() => speakRussian(quizData.target.example.stressed, 0.75)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-sm font-semibold"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>예시 단어 발음 듣기 ({quizData.target.example.meaning})</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {quizData.choices.map((ch) => {
                const isTarget = ch.id === quizData.target.id;
                const isChosen = quizPicked === ch.id;
                let style = 'surface-2 hover:border-[var(--accent)]';
                if (quizPicked) {
                  if (isTarget) style = 'bg-emerald-500/20 border-emerald-500 text-emerald-400';
                  else if (isChosen) style = 'bg-rose-500/20 border-rose-500 text-rose-400';
                  else style = 'surface-2 opacity-45';
                }
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => handleQuizPick(ch.id)}
                    className={`py-5 rounded-2xl border transition font-cyrillic text-3xl font-bold ${style}`}
                  >
                    {ch.upper} {ch.lower}
                  </button>
                );
              })}
            </div>

            {quizPicked && (
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-[var(--border-subtle)] text-left">
                <div className="text-xs text-[var(--text-secondary)]">
                  <strong className="text-[var(--text-primary)]">
                    {quizData.target.upper} {quizData.target.lower}
                  </strong>{' '}
                  — 발음: {quizData.target.koreanSound} · 예시:{' '}
                  <RussianText text={quizData.target.example.stressed} showStress /> (
                  {quizData.target.example.meaning})
                </div>
                <button
                  type="button"
                  onClick={nextQuiz}
                  className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold shrink-0"
                >
                  다음 문제 →
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
