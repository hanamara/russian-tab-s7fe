import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Mail,
  MessageSquare,
  Mic,
  PenTool,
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
  TeacherLetterSpecimen,
  ThreadMessage,
} from '../db/database';
import { db, recordActivity } from '../db/database';
import { t } from '../i18n/translations';
import { playAudioDataUrl } from '../lib/audio';
import { useDeviceInputProfile } from '../lib/device';
import { speakRussian } from '../lib/tts';
import { stripStress } from '../lib/stress';
import { LetterThreadPanel } from '../components/LetterThreadPanel';
import { RussianText } from '../components/RussianText';
import { SPenCanvas, type SPenCanvasHandle } from '../components/SPenCanvas';

interface AlphabetLabProps {
  letterProgress: LetterProgress[];
  teacherLetterAudios: TeacherLetterAudio[];
  teacherLetterSpecimens: TeacherLetterSpecimen[];
  handwritingSubmissions: HandwritingSubmission[];
  threadMessages: ThreadMessage[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerSync?: () => void;
}

export const AlphabetLab: React.FC<AlphabetLabProps> = ({
  letterProgress,
  teacherLetterAudios,
  teacherLetterSpecimens,
  handwritingSubmissions,
  threadMessages,
  settings,
  onUpdateSettings,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const canvasRef = useRef<SPenCanvasHandle>(null);
  const { hasPenExperience } = useDeviceInputProfile();

  const [mode, setMode] = useState<'practice' | 'quiz'>('practice');
  const [stageFilter, setStageFilter] = useState<AlphabetStage | 'all'>('same');
  const [selectedId, setSelectedId] = useState<string>(CYRILLIC_ALPHABET[0].id);
  const [traceTarget, setTraceTarget] = useState<'letter' | 'word'>('letter');
  const [currentStrokeCount, setCurrentStrokeCount] = useState(0);
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [letterThreadOpen, setLetterThreadOpen] = useState(false);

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
  const masteredCount = letterProgress.filter((l) => l.mastered).length;

  useEffect(() => {
    setCurrentStrokeCount(0);
  }, [currentLetter.id, traceTarget]);

  const teacherAudioForCurrent = useMemo(
    () => teacherLetterAudios.find((a) => a.letterId === currentLetter.id)?.audioDataUrl,
    [teacherLetterAudios, currentLetter.id]
  );

  const teacherSpecimenForCurrent = useMemo(
    () => teacherLetterSpecimens.find((s) => s.letterId === currentLetter.id),
    [teacherLetterSpecimens, currentLetter.id]
  );

  const latestSubmissionForCurrent = useMemo(
    () =>
      [...handwritingSubmissions]
        .filter((s) => s.letterId === currentLetter.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0],
    [handwritingSubmissions, currentLetter.id]
  );

  const currentLetterMsgCount = useMemo(
    () =>
      threadMessages.filter(
        (m) => m.targetType === 'letter' && m.targetId === currentLetter.id
      ).length,
    [threadMessages, currentLetter.id]
  );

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

  /**
   * Unified Single Action:
   * Saves handwriting snapshot (for Teacher Mode) + marks letter completed + auto-advances to next letter!
   */
  const handleCompleteAndSave = async () => {
    const now = new Date().toISOString();
    const snapshot = canvasRef.current?.exportSnapshot();
    const savedLetterLabel = `${currentLetter.upper} ${currentLetter.lower}`;

    if (snapshot) {
      await db.handwritingSubmissions.put({
        id: `hw-${currentLetter.id}-${Date.now()}`,
        letterId: currentLetter.id,
        imageDataUrl: snapshot,
        createdAt: now,
      });
    }

    const existing = progressMap.get(currentLetter.id);
    await db.letterProgress.put({
      letterId: currentLetter.id,
      practicedCount: (existing?.practicedCount ?? 0) + 1,
      mastered: true,
      lastPracticedAt: now,
    });

    await recordActivity({ lettersPracticed: 1 });
    onTriggerSync?.();

    setSavedToast(
      lang === 'ru'
        ? `✓ «${savedLetterLabel}» сохранено!`
        : `✓ 「${savedLetterLabel}」 저장 완료!`
    );
    window.setTimeout(() => setSavedToast(null), 2200);
    stepLetter(1);
  };

  // Quiz generator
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
    const choices = [target, ...distractors].sort(
      (a, b) => ((a.order * 13 + quizIdx) % 37) - ((b.order * 13 + quizIdx) % 37)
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
      ? `${currentLetter.upper} ${currentLetter.lower}`
      : stripStress(currentLetter.example.stressed);

  return (
    <div className="h-full flex flex-col p-3 lg:p-5 gap-3 overflow-hidden">
      {/* Top Bar: Stages + Progress + Mode */}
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
            {t(lang, 'all33Letters')}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400">
            {masteredCount} / {CYRILLIC_ALPHABET.length}{' '}
            {lang === 'ru' ? 'изучено' : '완료'}
          </span>
          <div className="flex items-center gap-1 surface p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('practice')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                mode === 'practice'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>{t(lang, 'practiceTab')}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('quiz')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                mode === 'quiz'
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{t(lang, 'quizTab')}</span>
            </button>
          </div>
        </div>
      </div>

      {mode === 'practice' ? (
        <div className={`flex-1 min-h-0 grid grid-cols-1 ${hasPenExperience ? 'lg:grid-cols-12' : ''} gap-3.5`}>
          {/* LEFT PANE: Clean Letter Strip + Essential Info (expands full width on phones without stylus!) */}
          <div className={`${hasPenExperience ? 'lg:col-span-5' : 'max-w-xl mx-auto w-full'} flex flex-col gap-3 min-h-0 overflow-y-auto pr-0.5`}>
            {/* Letter Strip with Clear Checkmarks */}
            <div className="surface rounded-2xl p-3">
              <div className="flex flex-wrap gap-1.5">
                {visibleLetters.map((l) => {
                  const active = l.id === currentLetter.id;
                  const done = progressMap.get(l.id)?.mastered;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setSelectedId(l.id)}
                      className={`relative w-11 h-11 rounded-xl font-cyrillic text-base font-bold transition flex items-center justify-center ${
                        active
                          ? 'bg-[var(--accent)] text-white shadow-sm scale-105'
                          : done
                            ? 'bg-emerald-500/18 text-emerald-400 border border-emerald-500/40'
                            : 'surface-2 text-[var(--text-primary)] hover:border-[var(--accent)]'
                      }`}
                    >
                      {l.upper}
                      {done && !active && (
                        <Check className="w-3 h-3 absolute top-1 right-1 text-emerald-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clean Letter Info Card */}
            <div className="surface rounded-2xl p-4 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                {/* Print + Cursive + Sound */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="surface-2 rounded-2xl px-4 py-2.5 text-center">
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {lang === 'ru' ? 'Печатная' : '인쇄체'}
                      </div>
                      <div className="font-cyrillic text-4xl font-bold leading-none mt-0.5">
                        {currentLetter.upper} {currentLetter.lower}
                      </div>
                    </div>
                    <div className="surface-2 rounded-2xl px-4 py-2.5 text-center border-[var(--accent)]/40">
                      <div className="text-[10px] text-[var(--accent)]">
                        {lang === 'ru' ? 'Пропись' : '필기체'}
                      </div>
                      <div className="font-cursive-ru text-4xl leading-none text-[var(--accent)] mt-0.5">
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
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center active:scale-95 transition shrink-0 ${
                      teacherAudioForCurrent
                        ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                        : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    }`}
                    title={t(lang, 'listenBtn')}
                  >
                    {teacherAudioForCurrent ? (
                      <Mic className="w-6 h-6" />
                    ) : (
                      <Volume2 className="w-6 h-6" />
                    )}
                  </button>
                </div>

                {/* Sound & Tip */}
                <div className="surface-2 rounded-xl p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold">{currentLetter.koreanSound}</span>
                    <span className="text-xs font-mono text-[var(--text-muted)]">
                      {currentLetter.ipa} · «{currentLetter.name}»
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {currentLetter.pronunciationTip}
                  </p>
                </div>

                {currentLetter.cursiveAlert && (
                  <div className="rounded-xl p-3 bg-amber-500/12 border border-amber-500/35 flex items-start gap-2 text-xs">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{currentLetter.cursiveAlert}</span>
                  </div>
                )}

                {/* Example Word */}
                <div className="surface-2 rounded-xl p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <RussianText
                        text={currentLetter.example.stressed}
                        showStress={settings.showStress}
                        className="text-lg font-bold"
                      />
                      <span className="text-xs text-[var(--text-secondary)]">
                        {currentLetter.example.meaning} [{currentLetter.example.pronunciation}]
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakRussian(currentLetter.example.stressed, 0.7)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]"
                  >
                    0.7x
                  </button>
                </div>

                {/* Teacher's Own Handwritten Cursive Specimen & Comment */}
                {teacherSpecimenForCurrent && (
                  <div className="rounded-xl p-2.5 bg-emerald-500/10 border border-emerald-500/35 space-y-1.5">
                    <div className="text-[11px] font-bold text-emerald-400">
                      👩‍🏫 {lang === 'ru' ? 'Образец почерка учителя' : '선생님 실제 필기 본보기'}
                    </div>
                    {teacherSpecimenForCurrent.imageDataUrl && (
                      <img
                        src={teacherSpecimenForCurrent.imageDataUrl}
                        alt="Teacher cursive specimen"
                        className="w-full h-24 object-contain rounded-lg bg-[#faf6ec] border border-[var(--border-subtle)]"
                      />
                    )}
                    {teacherSpecimenForCurrent.comment && (
                      <div className="text-xs text-[var(--text-primary)] leading-relaxed">
                        {teacherSpecimenForCurrent.comment}
                      </div>
                    )}
                  </div>
                )}

                {/* Saved Handwriting Confirmation Thumbnail + Teacher Comment */}
                {latestSubmissionForCurrent && (
                  <div className="surface-2 rounded-xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {lang === 'ru'
                          ? `Последний сохранённый почерк (${currentProgress?.practicedCount ?? 1}x)`
                          : `최근 저장된 내 필기 (${currentProgress?.practicedCount ?? 1}회 완료)`}
                      </span>
                    </div>
                    <img
                      src={latestSubmissionForCurrent.imageDataUrl}
                      alt="Saved handwriting"
                      className="w-full h-20 object-contain rounded-lg bg-[#faf6ec] border border-[var(--border-subtle)]"
                    />
                    {latestSubmissionForCurrent.teacherComment && (
                      <div className="rounded-lg p-2 bg-emerald-500/12 text-xs flex items-start gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-emerald-400">👩‍🏫 </strong>
                          {latestSubmissionForCurrent.teacherComment}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Simple Prev / Letter Thread / Next Navigation */}
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => stepLetter(-1)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl surface-2 text-xs font-semibold hover:border-[var(--accent)]"
                >
                  <ChevronLeft className="w-4 h-4" />
                  {lang === 'ru' ? 'Назад' : '이전'}
                </button>
                <button
                  type="button"
                  onClick={() => setLetterThreadOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold hover:opacity-90"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ru' ? 'Письма' : '질문·편지'}
                    {currentLetterMsgCount > 0 ? ` (${currentLetterMsgCount})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => stepLetter(1)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl surface-2 text-xs font-semibold hover:border-[var(--accent)]"
                >
                  {lang === 'ru' ? 'Далее' : '다음'}
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Pen Propisi Canvas (Hidden automatically on phones like S21 / POCO C51 without a stylus!) */}
          {hasPenExperience ? (
          <div className="lg:col-span-7 flex flex-col gap-2.5 min-h-[340px]">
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
                  {lang === 'ru' ? 'Буква' : '글자 쓰기'} ({currentLetter.upper} {currentLetter.lower})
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
                  {lang === 'ru' ? 'Слово' : '단어 쓰기'} ({stripStress(currentLetter.example.stressed)})
                </button>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">
                {currentStrokeCount > 0
                  ? lang === 'ru'
                    ? `Написано штрихов: ${currentStrokeCount}`
                    : `${currentStrokeCount}획 작성 중 · 다 쓰면 아래 완료 버튼!`
                  : lang === 'ru'
                    ? 'Обведите по образцу стилусом (S Pen / XPPen)'
                    : '애니메이션을 보고 펜으로 따라 써보세요'}
              </span>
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
                onStrokeComplete={(cnt) => {
                  setCurrentStrokeCount(cnt);
                }}
              />
            </div>

            {/* ONE UNIFIED SUBMIT -> AUTO NEXT LETTER BAR */}
            <div className="flex items-center gap-2.5 shrink-0">
              {savedToast && (
                <div className="px-3.5 py-3 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-xs font-bold shrink-0">
                  {savedToast}
                </div>
              )}
              <button
                type="button"
                onClick={() => void handleCompleteAndSave()}
                className="flex-1 py-3.5 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2 transition"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>
                  {lang === 'ru'
                    ? 'Готово · Сохранить и следующая буква →'
                    : '작성 완료 · 저장 후 다음 글자로 →'}
                </span>
              </button>
            </div>
          </div>
          ) : (
            <div className="max-w-xl mx-auto w-full space-y-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCompleteAndSave()}
                className="w-full py-3.5 px-5 rounded-2xl bg-emerald-500 text-white font-bold text-sm shadow-sm flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>
                  {lang === 'ru'
                    ? 'Изучено · Следующая буква →'
                    : '학습 완료 · 다음 글자로 →'}
                </span>
              </button>
              <p className="text-[11px] text-center text-[var(--text-muted)]">
                {lang === 'ru'
                  ? '📱 Режим смартфона: поле письма скрыто (подключите XPPen или откройте на планшете для письма)'
                  : '📱 스마트폰 모드: 펜이 없어 쓰기 패드를 숨겼어요 (탭 S7 FE · XPPen 연결 시 자동 표시)'}
              </p>
            </div>
          )}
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
                {lang === 'ru' ? 'Пропись → Печатная' : '필기체 → 인쇄체'}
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
                {lang === 'ru' ? 'Звук → Буква' : '발음 → 글자 찾기'}
              </button>
            </div>
            <div className="text-xs font-semibold text-[var(--text-secondary)]">
              {quizScore.correct} / {quizScore.total}
            </div>
          </div>

          <div className="surface rounded-3xl p-8 w-full text-center space-y-6">
            {quizKind === 'cursive-to-print' ? (
              <div>
                <div className="text-xs text-[var(--text-secondary)] mb-2">
                  {lang === 'ru' ? 'Какая это буква?' : '아래 필기체는 어떤 글자일까요?'}
                </div>
                <div className="font-cursive-ru text-8xl text-[var(--accent)] py-4">
                  {quizData.target.upper} {quizData.target.lower}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-3xl font-bold text-[var(--accent)]">
                  “{quizData.target.koreanSound}” ({quizData.target.ipa})
                </div>
                <button
                  type="button"
                  onClick={() => speakRussian(quizData.target.example.stressed, 0.75)}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-sm font-semibold"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>{t(lang, 'listenBtn')}</span>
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
                  — {quizData.target.koreanSound} ·{' '}
                  <RussianText text={quizData.target.example.stressed} showStress /> (
                  {quizData.target.example.meaning})
                </div>
                <button
                  type="button"
                  onClick={nextQuiz}
                  className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white text-sm font-semibold shrink-0"
                >
                  {lang === 'ru' ? 'Дальше →' : '다음 문제 →'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <LetterThreadPanel
        open={letterThreadOpen}
        onClose={() => setLetterThreadOpen(false)}
        targetType="letter"
        targetId={currentLetter.id}
        targetLabel={`${currentLetter.upper} ${currentLetter.lower}`}
        authorRole="student"
        uiLang={lang}
        messages={threadMessages}
        onMessageSaved={() => onTriggerSync?.()}
      />
    </div>
  );
};
