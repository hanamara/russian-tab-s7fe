import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  Mail,
  PenTool,
  Volume2,
} from 'lucide-react';
import {
  HANGUL_ALPHABET,
  HANGUL_STAGES,
  type HangulLetter,
  type HangulStage,
} from '../data/hangul';
import {
  db,
  recordKoreanActivity,
  type AppSettings,
  type HandwritingSubmission,
  type LetterProgress,
  type TeacherLetterAudio,
  type TeacherLetterSpecimen,
  type ThreadMessage,
} from '../db/database';
import { playAudioDataUrl } from '../lib/audio';
import { useDeviceInputProfile } from '../lib/device';
import { speakKorean } from '../lib/tts';
import { LetterThreadPanel } from '../components/LetterThreadPanel';
import { SPenCanvas, type SPenCanvasHandle } from '../components/SPenCanvas';

interface KoreanAlphabetLabProps {
  letterProgress: LetterProgress[];
  teacherLetterAudios: TeacherLetterAudio[];
  teacherLetterSpecimens: TeacherLetterSpecimen[];
  handwritingSubmissions: HandwritingSubmission[];
  threadMessages: ThreadMessage[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerSync?: () => void;
}

export const KoreanAlphabetLab: React.FC<KoreanAlphabetLabProps> = ({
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
  const [stageFilter, setStageFilter] = useState<HangulStage | 'all'>('basic-vowels');
  const [selectedId, setSelectedId] = useState<string>(HANGUL_ALPHABET[0].id);
  const [traceTarget, setTraceTarget] = useState<'letter' | 'word'>('letter');
  const [savedToast, setSavedToast] = useState<string | null>(null);
  const [letterThreadOpen, setLetterThreadOpen] = useState(false);

  // Quiz state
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
      return [...HANGUL_ALPHABET].sort((a, b) => a.order - b.order);
    }
    return HANGUL_ALPHABET.filter((l) => l.stage === stageFilter);
  }, [stageFilter]);

  const currentLetter: HangulLetter =
    visibleLetters.find((l) => l.id === selectedId) ?? visibleLetters[0] ?? HANGUL_ALPHABET[0];

  const currentIdx = visibleLetters.findIndex((l) => l.id === currentLetter.id);
  const masteredCount = letterProgress.filter((l) => l.mastered).length;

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
        (m) => m.targetType === 'ko_letter' && m.targetId === currentLetter.id
      ).length,
    [threadMessages, currentLetter.id]
  );

  const selectStage = (stage: HangulStage | 'all') => {
    setStageFilter(stage);
    const list =
      stage === 'all'
        ? [...HANGUL_ALPHABET].sort((a, b) => a.order - b.order)
        : HANGUL_ALPHABET.filter((l) => l.stage === stage);
    if (list.length > 0) setSelectedId(list[0].id);
  };

  const stepLetter = (delta: number) => {
    if (visibleLetters.length === 0) return;
    const nextIdx = (currentIdx + delta + visibleLetters.length) % visibleLetters.length;
    setSelectedId(visibleLetters[nextIdx].id);
  };

  const handleCompleteAndSave = async () => {
    const now = new Date().toISOString();
    const snapshot = canvasRef.current?.exportSnapshot();
    const label = `${currentLetter.char} (${currentLetter.syllableDemo})`;

    if (snapshot) {
      await db.koHandwritingSubmissions.put({
        id: `kohw-${currentLetter.id}-${Date.now()}`,
        letterId: currentLetter.id,
        imageDataUrl: snapshot,
        createdAt: now,
      });
    }

    const existing = progressMap.get(currentLetter.id);
    await db.koLetterProgress.put({
      letterId: currentLetter.id,
      practicedCount: (existing?.practicedCount ?? 0) + 1,
      mastered: true,
      lastPracticedAt: now,
    });

    await recordKoreanActivity({ lettersPracticed: 1 });
    onTriggerSync?.();

    setSavedToast(
      lang === 'ru' ? `✓ «${label}» сохранено!` : `✓ 「${label}」 저장 완료!`
    );
    window.setTimeout(() => setSavedToast(null), 2200);
    stepLetter(1);
  };

  // Quiz generator
  const quizData = useMemo(() => {
    const pool = visibleLetters.length >= 4 ? visibleLetters : HANGUL_ALPHABET;
    const target = pool[quizIdx % pool.length];
    const distractors: HangulLetter[] = [];
    let offset = 1;
    while (distractors.length < 3 && offset < HANGUL_ALPHABET.length) {
      const cand = HANGUL_ALPHABET[(target.order + offset * 7) % HANGUL_ALPHABET.length];
      if (cand.id !== target.id && !distractors.some((d) => d.id === cand.id)) {
        distractors.push(cand);
      }
      offset++;
    }
    const choices = [target, ...distractors].sort(
      (a, b) => ((a.order * 13 + quizIdx) % 41) - ((b.order * 13 + quizIdx) % 41)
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
    await recordKoreanActivity({ lettersPracticed: 1 });
  };

  const ghostText =
    traceTarget === 'letter'
      ? `${currentLetter.char}  ${currentLetter.syllableDemo}`
      : currentLetter.example.korean;

  return (
    <div className="h-full flex flex-col p-3 lg:p-5 gap-3 overflow-hidden">
      {/* Top Bar: Stages + Progress + Mode */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {HANGUL_STAGES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => selectStage(st.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                stageFilter === st.id
                  ? 'bg-emerald-500 text-white shadow-xs'
                  : 'surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {lang === 'ru' ? st.titleRu : st.titleKo}
            </button>
          ))}
          <button
            type="button"
            onClick={() => selectStage('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
              stageFilter === 'all'
                ? 'bg-emerald-500 text-white'
                : 'surface text-[var(--text-secondary)]'
            }`}
          >
            {lang === 'ru' ? 'Все 40 букв' : '전체 40자'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400">
            {masteredCount} / {HANGUL_ALPHABET.length}{' '}
            {lang === 'ru' ? 'изучено' : '완료'}
          </span>
          <div className="flex items-center gap-1 surface p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('practice')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                mode === 'practice'
                  ? 'bg-emerald-500 text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Пропись' : '한글 쓰기'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('quiz')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition ${
                mode === 'quiz'
                  ? 'bg-emerald-500 text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Тест' : '퀴즈'}</span>
            </button>
          </div>
        </div>
      </div>

      {mode === 'practice' ? (
        <div className={`flex-1 min-h-0 grid grid-cols-1 ${hasPenExperience ? 'lg:grid-cols-12' : ''} gap-3.5`}>
          {/* LEFT PANE */}
          <div className={`${hasPenExperience ? 'lg:col-span-5' : 'max-w-xl mx-auto w-full'} flex flex-col gap-3 min-h-0 overflow-y-auto pr-0.5`}>
            {/* Letter Strip */}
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
                      className={`relative w-11 h-11 rounded-xl text-lg font-bold transition flex items-center justify-center ${
                        active
                          ? 'bg-emerald-500 text-white shadow-sm scale-105'
                          : done
                            ? 'bg-emerald-500/18 text-emerald-400 border border-emerald-500/40'
                            : 'surface-2 text-[var(--text-primary)] hover:border-emerald-400'
                      }`}
                    >
                      {l.char}
                      {done && !active && (
                        <Check className="w-3 h-3 absolute top-1 right-1 text-emerald-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Letter Info Card */}
            <div className="surface rounded-2xl p-4 flex-1 flex flex-col justify-between gap-3">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-4xl font-bold">
                      {currentLetter.char}
                    </div>
                    <div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {lang === 'ru'
                          ? `Буква «${currentLetter.nameRu}» (${currentLetter.nameKo})`
                          : `${currentLetter.nameKo} (${currentLetter.nameRu})`}
                      </div>
                      <div className="text-xl font-bold text-[var(--text-primary)]">
                        [{currentLetter.russianSound}]{' '}
                        <span className="text-xs font-normal text-[var(--text-muted)]">
                          {currentLetter.ipa}
                        </span>
                      </div>
                      <div className="text-xs text-emerald-400 font-semibold mt-0.5">
                        {lang === 'ru' ? 'Слог:' : '음절 예:'} {currentLetter.syllableDemo}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5 items-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (teacherAudioForCurrent) {
                          void playAudioDataUrl(teacherAudioForCurrent);
                        } else {
                          speakKorean(
                            `${currentLetter.syllableDemo}. ${currentLetter.example.korean}`,
                            settings.ttsRate
                          );
                        }
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold shadow-xs"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>
                        {teacherAudioForCurrent
                          ? lang === 'ru'
                            ? 'Голос Сонхуна'
                            : '성훈 발음'
                          : lang === 'ru'
                            ? 'Слушать'
                            : '발음 듣기'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setLetterThreadOpen(true)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>
                        {lang === 'ru' ? 'Письмо' : '질문·편지'}
                        {currentLetterMsgCount > 0 ? ` (${currentLetterMsgCount})` : ''}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Pronunciation & Stroke Tip */}
                <div className="rounded-xl p-3 surface-2 text-xs space-y-1.5">
                  <div className="text-[var(--text-primary)] leading-relaxed">
                    💡 {lang === 'ru' ? currentLetter.pronunciationTipRu : currentLetter.pronunciationTipKo}
                  </div>
                  <div className="text-[var(--text-secondary)]">
                    ✍️ {lang === 'ru' ? currentLetter.strokeHintRu : currentLetter.strokeHintKo}
                  </div>
                </div>

                {/* Example Word */}
                <div className="rounded-xl p-3 surface-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">
                      {lang === 'ru' ? 'Пример слова' : '대표 단어'}
                    </div>
                    <div className="text-base font-bold">{currentLetter.example.korean}</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      [{currentLetter.example.russianPron}] · {currentLetter.example.meaningRu} (
                      {currentLetter.example.meaningEn})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakKorean(currentLetter.example.korean, settings.ttsRate)}
                    className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Seonghun's Handwritten Korean Specimen */}
                {teacherSpecimenForCurrent && (
                  <div className="rounded-xl p-3 bg-blue-500/8 border border-blue-500/30 space-y-2">
                    <div className="text-xs font-bold text-blue-400">
                      ✍️ {lang === 'ru' ? 'Образец почерка от Сонхуна' : '성훈이 직접 쓴 한글 본보기'}
                    </div>
                    {teacherSpecimenForCurrent.imageDataUrl && (
                      <img
                        src={teacherSpecimenForCurrent.imageDataUrl}
                        alt="Seonghun specimen"
                        className="w-full max-h-28 object-contain rounded-lg bg-[#faf6ec] border border-[var(--border-subtle)]"
                      />
                    )}
                    {teacherSpecimenForCurrent.comment && (
                      <p className="text-xs text-[var(--text-primary)]">
                        💬 {teacherSpecimenForCurrent.comment}
                      </p>
                    )}
                  </div>
                )}

                {latestSubmissionForCurrent?.teacherComment && (
                  <div className="rounded-xl p-3 bg-emerald-500/10 border border-emerald-500/30 text-xs">
                    <div className="font-bold text-emerald-400 mb-0.5">
                      💬 {lang === 'ru' ? 'Отзыв Сонхуна к вашей прописи' : '성훈의 필기 피드백'}
                    </div>
                    <div>{latestSubmissionForCurrent.teacherComment}</div>
                  </div>
                )}
              </div>

              {/* Prev / Next Navigation */}
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => stepLetter(-1)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl surface-2 text-xs font-bold"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Назад' : '이전'}</span>
                </button>
                <span className="text-xs text-[var(--text-muted)]">
                  {currentIdx + 1} / {visibleLetters.length}
                </span>
                <button
                  type="button"
                  onClick={() => stepLetter(1)}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl surface-2 text-xs font-bold"
                >
                  <span>{lang === 'ru' ? 'Далее' : '다음'}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT PANE: Writing Canvas (Hidden automatically on POCO C51 / S21 without pen; auto-opens on XPPen Deco mini7!) */}
          {hasPenExperience ? (
          <div className="lg:col-span-7 flex flex-col gap-3 min-h-0">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1 surface p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setTraceTarget('letter')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                    traceTarget === 'letter'
                      ? 'bg-emerald-500 text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {lang === 'ru' ? 'Буква и слог' : '글자 · 음절 쓰기'}
                </button>
                <button
                  type="button"
                  onClick={() => setTraceTarget('word')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                    traceTarget === 'word'
                      ? 'bg-emerald-500 text-white'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {lang === 'ru' ? `Слово: ${currentLetter.example.korean}` : `단어: ${currentLetter.example.korean}`}
                </button>
              </div>

              {savedToast && (
                <span className="flex items-center gap-1 text-xs font-bold text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{savedToast}</span>
                </span>
              )}
            </div>

            <div className="flex-1 min-h-[260px]">
              <SPenCanvas
                ref={canvasRef}
                ghostText={ghostText}
                ghostCursive={false}
                ghostFontSize={traceTarget === 'letter' ? 128 : 96}
                spenOnlyMode={false}
                onToggleSpenOnly={(next) => onUpdateSettings({ spenOnlyMode: next })}
                showGuides={false}
                drawingMode
                ghostOpacity={settings.ghostOpacity}
                resetKey={`${currentLetter.id}-${traceTarget}`}
                placeholderHint={
                  lang === 'ru'
                    ? `Напишите «${ghostText}» пером XPPen / мышкой`
                    : `여기에 「${ghostText}」를 써보세요`
                }
              />
            </div>

            <button
              type="button"
              onClick={() => void handleCompleteAndSave()}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 text-white font-bold text-sm hover:opacity-95 transition flex items-center justify-center gap-2 shadow-sm shrink-0"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>
                {lang === 'ru'
                  ? 'Готово · Сохранить и к следующей букве →'
                  : '작성 완료 · 저장 후 다음 글자로 →'}
              </span>
            </button>
          </div>
          ) : (
            <div className="max-w-xl mx-auto w-full space-y-2 shrink-0">
              {savedToast && (
                <div className="text-center text-xs font-bold text-emerald-400">{savedToast}</div>
              )}
              <button
                type="button"
                onClick={() => void handleCompleteAndSave()}
                className="w-full py-3.5 rounded-2xl bg-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm"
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
                  ? '📱 Смартфон без пера: поле прописи скрыто. Подключите XPPen Deco mini7 (OTG) — холст откроется автоматически!'
                  : '📱 스마트폰 모드: 쓰기 패드를 숨겼어요. XPPen Deco mini7을 연결하면 자동으로 열립니다!'}
              </p>
            </div>
          )}
        </div>
      ) : (
        /* QUIZ MODE */
        <div className="flex-1 flex items-center justify-center">
          <div className="surface rounded-3xl p-8 max-w-lg w-full text-center space-y-6">
            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>{lang === 'ru' ? 'Тест по Хангылю' : '한글 소리 퀴즈'}</span>
              <span className="font-bold text-emerald-400">
                {quizScore.correct} / {quizScore.total}
              </span>
            </div>

            <div className="py-4 space-y-2">
              <div className="text-7xl font-bold text-emerald-400">{quizData.target.char}</div>
              <button
                type="button"
                onClick={() => speakKorean(quizData.target.syllableDemo, settings.ttsRate)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl surface-2 text-xs font-semibold"
              >
                <Volume2 className="w-4 h-4 text-emerald-400" />
                <span>{lang === 'ru' ? 'Послушать звук' : '소리 듣기'}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {quizData.choices.map((ch) => {
                const picked = quizPicked === ch.id;
                const isAnswer = ch.id === quizData.target.id;
                let style = 'surface-2 hover:border-emerald-400';
                if (quizPicked) {
                  if (isAnswer) style = 'bg-emerald-500/20 border-emerald-500 text-emerald-300';
                  else if (picked) style = 'bg-rose-500/20 border-rose-500 text-rose-300';
                }
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => void handleQuizPick(ch.id)}
                    className={`p-3.5 rounded-2xl border text-center transition ${style}`}
                  >
                    <div className="text-lg font-bold">[{ch.russianSound}]</div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {ch.nameRu} ({ch.nameKo})
                    </div>
                  </button>
                );
              })}
            </div>

            {quizPicked && (
              <button
                type="button"
                onClick={() => {
                  setQuizPicked(null);
                  setQuizIdx((i) => i + 1);
                }}
                className="w-full py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm"
              >
                {lang === 'ru' ? 'Следующий вопрос →' : '다음 문제 →'}
              </button>
            )}
          </div>
        </div>
      )}

      <LetterThreadPanel
        open={letterThreadOpen}
        onClose={() => setLetterThreadOpen(false)}
        targetType="ko_letter"
        targetId={currentLetter.id}
        targetLabel={`${currentLetter.char} (${currentLetter.nameRu})`}
        authorRole="teacher"
        uiLang={lang}
        messages={threadMessages}
        onMessageSaved={() => onTriggerSync?.()}
      />
    </div>
  );
};
