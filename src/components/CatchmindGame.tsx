import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  HelpCircle,
  Lightbulb,
  Loader2,
  Palette,
  RefreshCw,
  Send,
  Sparkles,
  Trophy,
  Volume2,
} from 'lucide-react';
import {
  CATCHMIND_CATEGORY_LABELS,
  CATCHMIND_WORDS,
  isCatchmindGuessCorrect,
  type CatchmindPrompt,
} from '../data/catchmindWords';
import { db, recordActivity, type CatchmindRound } from '../db/database';
import type { AppLanguage } from '../i18n/translations';
import { useDeviceInputProfile } from '../lib/device';
import { stripStress } from '../lib/stress';
import { translateToTriLanguages } from '../lib/translate';
import { speakRussian } from '../lib/tts';
import { RussianText } from './RussianText';
import { SPenCanvas, type SPenCanvasHandle } from './SPenCanvas';

interface CatchmindGameProps {
  role: 'student' | 'teacher';
  uiLang: AppLanguage;
  rounds: CatchmindRound[];
  spenOnlyMode: boolean;
  onToggleSpenOnly?: (next: boolean) => void;
  onRoundSaved: (round: CatchmindRound) => void;
}

function pickRandomPrompts(excludeIds: Set<string>, count = 3): CatchmindPrompt[] {
  const fresh = CATCHMIND_WORDS.filter((w) => !excludeIds.has(w.id));
  const pool = fresh.length >= count ? [...fresh] : [...CATCHMIND_WORDS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

function maskFirstLetter(word: string): string {
  const clean = stripStress(word).trim();
  if (clean.length <= 1) return clean;
  return `${clean[0]}${' _'.repeat(Math.min(6, clean.length - 1))}`;
}

export const CatchmindGame: React.FC<CatchmindGameProps> = ({
  role,
  uiLang,
  rounds,
  spenOnlyMode,
  onToggleSpenOnly,
  onRoundSaved,
}) => {
  const canvasRef = useRef<SPenCanvasHandle>(null);
  const { hasPenExperience } = useDeviceInputProfile();

  const sortedRounds = useMemo(
    () => [...rounds].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [rounds]
  );

  const activeGuessingRound = useMemo(
    () => sortedRounds.find((r) => r.status === 'guessing') ?? null,
    [sortedRounds]
  );

  const completedRounds = useMemo(
    () => sortedRounds.filter((r) => r.status !== 'guessing'),
    [sortedRounds]
  );

  const solvedCount = useMemo(
    () => sortedRounds.filter((r) => r.status === 'solved').length,
    [sortedRounds]
  );

  const usedPromptIds = useMemo(() => new Set(rounds.map((r) => r.promptId)), [rounds]);

  // UI View State
  const [drawOpen, setDrawOpen] = useState(false);
  const [justFinishedRoundId, setJustFinishedRoundId] = useState<string | null>(null);
  const [showDrawerSecret, setShowDrawerSecret] = useState(false);

  // Guessing State
  const [guessInput, setGuessInput] = useState('');
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [showChoices, setShowChoices] = useState(false);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  // Drawing Composer State
  const [promptSource, setPromptSource] = useState<'random' | 'custom'>('random');
  const [promptOptions, setPromptOptions] = useState<CatchmindPrompt[]>(() =>
    pickRandomPrompts(usedPromptIds, 3)
  );
  const [selectedPrompt, setSelectedPrompt] = useState<CatchmindPrompt>(
    () => promptOptions[0] ?? CATCHMIND_WORDS[0]
  );
  const [customRu, setCustomRu] = useState('');
  const [customKo, setCustomKo] = useState('');
  const [customEn, setCustomEn] = useState('');
  const [translatingCustom, setTranslatingCustom] = useState(false);
  const [drawNonce, setDrawNonce] = useState(0);
  const [drawError, setDrawError] = useState<string | null>(null);

  const justFinishedRound = useMemo(
    () =>
      justFinishedRoundId
        ? sortedRounds.find((r) => r.id === justFinishedRoundId) ?? null
        : null,
    [justFinishedRoundId, sortedRounds]
  );

  // Determine whose turn it is to draw next when no round is active
  const nextDrawer: 'student' | 'teacher' = useMemo(() => {
    const latest = sortedRounds[0];
    if (!latest) return role;
    return latest.drawer === 'student' ? 'teacher' : 'student';
  }, [sortedRounds, role]);

  // Build deterministic 4-choice options for the active guessing round
  const fourChoices = useMemo(() => {
    if (!activeGuessingRound) return [];
    const targetClean = stripStress(activeGuessingRound.stressed).toLowerCase();
    const distractors = CATCHMIND_WORDS.filter(
      (w) => stripStress(w.stressed).toLowerCase() !== targetClean
    );
    // Deterministic shuffle from round id
    let hash = 0;
    for (let i = 0; i < activeGuessingRound.id.length; i++) {
      hash = (hash * 31 + activeGuessingRound.id.charCodeAt(i)) % 997;
    }
    const picked: { stressed: string; korean: string }[] = [
      { stressed: activeGuessingRound.stressed, korean: activeGuessingRound.korean },
    ];
    for (let k = 0; k < 3 && distractors.length > 0; k++) {
      const idx = (hash + k * 13) % distractors.length;
      const cand = distractors[idx];
      if (!picked.some((p) => p.stressed === cand.stressed)) {
        picked.push({ stressed: cand.stressed, korean: cand.korean });
      }
    }
    return picked.sort(
      (a, b) =>
        ((a.korean.charCodeAt(0) + hash) % 29) - ((b.korean.charCodeAt(0) + hash) % 29)
    );
  }, [activeGuessingRound]);

  const handleRerollPrompts = () => {
    const next = pickRandomPrompts(usedPromptIds, 3);
    setPromptOptions(next);
    setSelectedPrompt(next[0] ?? CATCHMIND_WORDS[0]);
  };

  const handleAutoFillCustom = async () => {
    const seed = customKo.trim() || customRu.trim() || customEn.trim();
    if (!seed) return;
    setTranslatingCustom(true);
    setDrawError(null);
    try {
      const tr = await translateToTriLanguages(seed);
      if (tr.ru && !customRu.trim()) setCustomRu(tr.ru);
      if (tr.ko && !customKo.trim()) setCustomKo(tr.ko);
      if (tr.en && !customEn.trim()) setCustomEn(tr.en);
    } catch {
      setDrawError(
        uiLang === 'ru' ? 'Не удалось перевести автоматически' : '자동 번역에 실패했어요. 직접 입력해 주세요.'
      );
    } finally {
      setTranslatingCustom(false);
    }
  };

  const handlePublishDrawing = async () => {
    setDrawError(null);
    const snapshot = canvasRef.current?.exportSnapshot();
    if (!snapshot) {
      setDrawError(
        uiLang === 'ru' ? 'Сначала нарисуйте картинку!' : '먼저 캔버스에 그림을 그려주세요!'
      );
      return;
    }

    let stressed = selectedPrompt.stressed;
    let korean = selectedPrompt.korean;
    let english: string | undefined = selectedPrompt.english;
    let pronunciation: string | undefined = selectedPrompt.pronunciation;
    let emoji: string | undefined = selectedPrompt.emoji;
    let promptId = selectedPrompt.id;
    let koreanAliases: string[] | undefined = selectedPrompt.koreanAliases;
    let russianAliases: string[] | undefined = selectedPrompt.russianAliases;
    let englishAliases: string[] | undefined = selectedPrompt.englishAliases;
    let exampleRu: string | undefined = selectedPrompt.exampleRu;
    let exampleKo: string | undefined = selectedPrompt.exampleKo;

    if (promptSource === 'custom') {
      let ruVal = customRu.trim();
      let koVal = customKo.trim();
      let enVal = customEn.trim();
      if (!ruVal && !koVal) {
        setDrawError(
          uiLang === 'ru'
            ? 'Введите слово на русском или корейском!'
            : '직접 출제할 러시아어 또는 한국어 단어를 입력해 주세요!'
        );
        return;
      }
      if (!ruVal || !koVal) {
        setTranslatingCustom(true);
        try {
          const tr = await translateToTriLanguages(koVal || ruVal);
          ruVal = ruVal || tr.ru;
          koVal = koVal || tr.ko;
          enVal = enVal || tr.en;
        } finally {
          setTranslatingCustom(false);
        }
      }
      stressed = ruVal || koVal;
      korean = koVal || ruVal;
      english = enVal || undefined;
      pronunciation = undefined;
      emoji = '🎨';
      promptId = `custom-${Date.now()}`;
      koreanAliases = undefined;
      russianAliases = undefined;
      englishAliases = undefined;
      exampleRu = undefined;
      exampleKo = undefined;
    }

    const now = new Date().toISOString();
    const round: CatchmindRound = {
      id: `cm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      drawer: role,
      promptId,
      emoji,
      stressed,
      pronunciation,
      korean,
      english,
      koreanAliases,
      russianAliases,
      englishAliases,
      exampleRu,
      exampleKo,
      drawingDataUrl: snapshot,
      status: 'guessing',
      guesses: [],
      createdAt: now,
      updatedAt: now,
    };

    await db.catchmindRounds.put(round);
    onRoundSaved(round);

    setDrawOpen(false);
    setJustFinishedRoundId(null);
    setShowDrawerSecret(false);
    setCustomRu('');
    setCustomKo('');
    setCustomEn('');
    setDrawNonce((n) => n + 1);
    handleRerollPrompts();
  };

  const handleSubmitGuess = async (rawGuess: string) => {
    if (!activeGuessingRound) return;
    const text = rawGuess.trim();
    if (!text) return;

    const correct = isCatchmindGuessCorrect(text, activeGuessingRound);
    const now = new Date().toISOString();

    const updated: CatchmindRound = {
      ...activeGuessingRound,
      guesses: [
        ...activeGuessingRound.guesses,
        { author: role, text, correct, createdAt: now },
      ],
      status: correct ? 'solved' : 'guessing',
      solvedBy: correct ? role : activeGuessingRound.solvedBy,
      updatedAt: now,
    };

    await db.catchmindRounds.put(updated);
    onRoundSaved(updated);
    setGuessInput('');

    if (correct) {
      await recordActivity({ reviewsCount: 1 });
      setJustFinishedRoundId(updated.id);
      setHintLevel(0);
      setShowChoices(false);
      setFeedbackToast(null);
      speakRussian(updated.stressed, 0.85);
    } else {
      setFeedbackToast(
        uiLang === 'ru'
          ? `«${text}» — не совсем! Попробуйте ещё раз 😉`
          : `「${text}」는 아쉽지만 오답이에요! 다시 맞춰보세요 😉`
      );
    }
  };

  const handleRevealAnswer = async () => {
    if (!activeGuessingRound) return;
    const now = new Date().toISOString();
    const updated: CatchmindRound = {
      ...activeGuessingRound,
      status: 'revealed',
      updatedAt: now,
    };
    await db.catchmindRounds.put(updated);
    onRoundSaved(updated);
    setJustFinishedRoundId(updated.id);
    setHintLevel(0);
    setShowChoices(false);
    setFeedbackToast(null);
    speakRussian(updated.stressed, 0.85);
  };

  const startDrawingMode = () => {
    setDrawOpen(true);
    setJustFinishedRoundId(null);
    setDrawError(null);
    setDrawNonce((n) => n + 1);
    handleRerollPrompts();
  };

  const isMyTurnToGuess = Boolean(activeGuessingRound && activeGuessingRound.drawer !== role);
  const isWaitingForPartner = Boolean(activeGuessingRound && activeGuessingRound.drawer === role);
  const showStudyReveal = !drawOpen && !activeGuessingRound && Boolean(justFinishedRound);

  return (
    <div className="surface rounded-2xl flex flex-col overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
            <Palette className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-bold text-sm lg:text-base truncate">
              {uiLang === 'ru'
                ? '🎨 Крокодил (Рисуй и угадывай!)'
                : '🎨 러시아어 캐치마인드 (그리기 · 맞추기)'}
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {uiLang === 'ru'
                ? 'Сонхун и Meline по очереди рисуют слово — после отгадки покажем 🇷🇺 и 🇰🇷 с озвучкой!'
                : '성훈과 Meline이 번갈아 그림을 그리고 맞추며 러시아어·한국어를 함께 익혀요!'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-400 text-xs font-bold">
            <Trophy className="w-3.5 h-3.5" />
            <span>
              {solvedCount}
              {uiLang === 'ru' ? ' отг.' : '문제'}
            </span>
          </span>

          {isMyTurnToGuess && !drawOpen && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-500 text-white text-[11px] font-bold animate-pulse">
              {uiLang === 'ru' ? '🔥 Угадай!' : '🔥 맞출 차례!'}
            </span>
          )}
        </div>
      </div>

      {/* Main Game Body */}
      <div className="p-4 space-y-4">
        {/* =============================================================== */}
        {/* VIEW 1: DRAW STUDIO (Picking word + S Pen full-color drawing!)  */}
        {/* =============================================================== */}
        {drawOpen ? (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPromptSource('random')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    promptSource === 'random'
                      ? 'bg-amber-500 text-white'
                      : 'surface-2 text-[var(--text-secondary)]'
                  }`}
                >
                  🎲 {uiLang === 'ru' ? 'Выбрать слово' : '추천 제시어'}
                </button>
                <button
                  type="button"
                  onClick={() => setPromptSource('custom')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    promptSource === 'custom'
                      ? 'bg-amber-500 text-white'
                      : 'surface-2 text-[var(--text-secondary)]'
                  }`}
                >
                  ✏️ {uiLang === 'ru' ? 'Своё слово' : '직접 단어 정하기'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDrawOpen(false)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] px-2 py-1"
              >
                {uiLang === 'ru' ? 'Отмена' : '취소'}
              </button>
            </div>

            {promptSource === 'random' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>
                    {uiLang === 'ru'
                      ? 'Выберите слово, которое нарисуете:'
                      : '그릴 러시아어 단어를 하나 골라주세요:'}
                  </span>
                  <button
                    type="button"
                    onClick={handleRerollPrompts}
                    className="flex items-center gap-1 text-[var(--accent)] font-bold hover:underline"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{uiLang === 'ru' ? 'Другие 3 слова' : '다른 단어 뽑기'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {promptOptions.map((opt) => {
                    const active = selectedPrompt.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedPrompt(opt)}
                        className={`p-2.5 rounded-xl border text-left transition ${
                          active
                            ? 'bg-amber-500/15 border-amber-500 shadow-xs'
                            : 'surface-2 border-[var(--border-subtle)] hover:border-amber-400'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-lg">{opt.emoji}</span>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {CATCHMIND_CATEGORY_LABELS[opt.category][uiLang]}
                          </span>
                        </div>
                        <div className="font-cyrillic font-bold text-sm mt-1 truncate">
                          {opt.stressed}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] truncate">
                          {opt.korean}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="surface-2 rounded-xl p-3 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={customRu}
                    onChange={(e) => setCustomRu(e.target.value)}
                    placeholder={uiLang === 'ru' ? '🇷🇺 Русское слово (напр. арбуз)' : '🇷🇺 러시아어 단어'}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-cyrillic outline-none focus:border-amber-400"
                  />
                  <input
                    type="text"
                    value={customKo}
                    onChange={(e) => setCustomKo(e.target.value)}
                    placeholder={uiLang === 'ru' ? '🇰🇷 Перевод (корейский)' : '🇰🇷 한국어 뜻 (예: 수박)'}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs outline-none focus:border-amber-400"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {uiLang === 'ru'
                      ? 'Введите одно слово и нажмите автоперевод!'
                      : '한 언어만 적고 자동 번역을 누르면 나머지가 채워져요!'}
                  </span>
                  <button
                    type="button"
                    disabled={translatingCustom || (!customRu.trim() && !customKo.trim())}
                    onClick={() => void handleAutoFillCustom()}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-bold disabled:opacity-40 shrink-0"
                  >
                    {translatingCustom ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    <span>{uiLang === 'ru' ? 'Автоперевод' : '자동 번역 채우기'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Full-Color S Pen Drawing Canvas */}
            <div className="h-[300px]">
              <SPenCanvas
                ref={canvasRef}
                drawingMode
                showGuides={false}
                spenOnlyMode={role === 'student' ? spenOnlyMode : false}
                onToggleSpenOnly={role === 'student' ? onToggleSpenOnly : undefined}
                resetKey={drawNonce}
                compact
                placeholderHint={
                  promptSource === 'random'
                    ? uiLang === 'ru'
                      ? `Нарисуйте «${selectedPrompt.stressed}» (${selectedPrompt.korean})!`
                      : `「${selectedPrompt.korean} (${selectedPrompt.stressed})」 그림을 그려보세요!`
                    : uiLang === 'ru'
                      ? 'Нарисуйте загаданное слово!'
                      : '정답 단어를 S펜이나 손가락으로 자유롭게 그려보세요!'
                }
              />
            </div>

            {drawError && <p className="text-xs text-rose-400 font-semibold">{drawError}</p>}

            <button
              type="button"
              onClick={() => void handlePublishDrawing()}
              disabled={translatingCustom}
              className="w-full py-3 rounded-xl bg-amber-500 text-white font-bold text-sm hover:opacity-95 transition flex items-center justify-center gap-2 shadow-sm"
            >
              <Send className="w-4 h-4" />
              <span>
                {role === 'student'
                  ? uiLang === 'ru'
                    ? 'Отправить рисунок для Meline!'
                    : '🚀 그림 출제하기 (Meline에게 보내기!)'
                  : uiLang === 'ru'
                    ? 'Отправить рисунок Сонхуну!'
                    : '🚀 그림 출제하기 (성훈에게 보내기!)'}
              </span>
            </button>
          </div>
        ) : isMyTurnToGuess && activeGuessingRound ? (
          /* =============================================================== */
          /* VIEW 2: PARTNER DREW A PICTURE -> MY TURN TO GUESS!             */
          /* =============================================================== */
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-emerald-400">
                {activeGuessingRound.drawer === 'teacher'
                  ? uiLang === 'ru'
                    ? '🌸 Meline нарисовала слово! Что это?'
                    : '🌸 Meline이 그린 그림이에요! 무엇일까요?'
                  : uiLang === 'ru'
                    ? '💙 Сонхун нарисовал слово! Что это?'
                    : '💙 성훈이 그린 그림이에요! 무엇일까요?'}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {new Date(activeGuessingRound.createdAt).toLocaleTimeString(
                  uiLang === 'ru' ? 'ru-RU' : 'ko-KR',
                  { hour: '2-digit', minute: '2-digit' }
                )}
              </span>
            </div>

            {/* Crisp Full-Color Drawing Image */}
            <div className="rounded-2xl overflow-hidden border-2 border-amber-500/35 bg-[#faf6ec] p-2">
              <img
                src={activeGuessingRound.drawingDataUrl}
                alt="Catchmind puzzle drawing"
                className="w-full max-h-[260px] object-contain mx-auto rounded-xl"
              />
            </div>

            {/* Hints Strip */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setHintLevel((h) => (h < 2 ? ((h + 1) as 1 | 2) : 2))}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl surface-2 text-xs font-semibold text-amber-400 hover:border-amber-400"
              >
                <Lightbulb className="w-3.5 h-3.5" />
                <span>
                  {hintLevel === 0
                    ? uiLang === 'ru'
                      ? 'Подсказка (длина)'
                      : '💡 글자 수 힌트'
                    : uiLang === 'ru'
                      ? 'Первая буква'
                      : '💡 첫 글자 힌트'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowChoices((v) => !v)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl surface-2 text-xs font-semibold text-[var(--accent)]"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>
                  {showChoices
                    ? uiLang === 'ru'
                      ? 'Скрыть варианты'
                      : '4지선다 닫기'
                    : uiLang === 'ru'
                      ? '4 варианта ответа'
                      : '4지선다 힌트'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleRevealAnswer()}
                className="ml-auto text-[11px] text-[var(--text-muted)] hover:text-rose-400 px-2 py-1"
              >
                {uiLang === 'ru' ? 'Сдаться (показать ответ)' : '정답 보기 (포기)'}
              </button>
            </div>

            {hintLevel > 0 && (
              <div className="rounded-xl px-3.5 py-2 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex flex-wrap items-center gap-3">
                <span>
                  🇷🇺{' '}
                  {hintLevel === 1
                    ? `${stripStress(activeGuessingRound.stressed).length}${uiLang === 'ru' ? ' букв' : '글자'}`
                    : maskFirstLetter(activeGuessingRound.stressed)}
                </span>
                <span>
                  🇰🇷{' '}
                  {hintLevel === 1
                    ? `${activeGuessingRound.korean.length}${uiLang === 'ru' ? ' симв.' : '글자'}`
                    : maskFirstLetter(activeGuessingRound.korean)}
                </span>
              </div>
            )}

            {/* Optional 4-Choice Beginner Helper */}
            {showChoices && fourChoices.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {fourChoices.map((ch) => (
                  <button
                    key={ch.stressed}
                    type="button"
                    onClick={() => void handleSubmitGuess(ch.stressed)}
                    className="p-2.5 rounded-xl surface-2 border border-[var(--border-subtle)] hover:border-emerald-400 text-left transition"
                  >
                    <div className="font-cyrillic font-bold text-sm">{ch.stressed}</div>
                    <div className="text-xs text-[var(--text-secondary)]">{ch.korean}</div>
                  </button>
                ))}
              </div>
            )}

            {/* Free Guess Input (Korean, Russian, OR English accepted!) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSubmitGuess(guessInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={guessInput}
                onChange={(e) => setGuessInput(e.target.value)}
                placeholder={
                  uiLang === 'ru'
                    ? 'Введите ответ (по-русски, по-корейски или по-английски)...'
                    : '정답 입력 (한국어 · 러시아어 · 영어 모두 정답 인정!)'
                }
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm outline-none focus:border-emerald-400"
              />
              <button
                type="submit"
                disabled={!guessInput.trim()}
                className="px-4 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold disabled:opacity-40 shrink-0"
              >
                {uiLang === 'ru' ? 'Ответить' : '정답 확인'}
              </button>
            </form>

            {feedbackToast && (
              <p className="text-xs text-rose-400 font-semibold">{feedbackToast}</p>
            )}

            {activeGuessingRound.guesses.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-[var(--text-muted)]">
                  {uiLang === 'ru' ? 'Попытки:' : '시도한 답:'}
                </span>
                {activeGuessingRound.guesses.map((g, i) => (
                  <span
                    key={`${g.createdAt}-${i}`}
                    className="px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-400 line-through"
                  >
                    {g.text}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : isWaitingForPartner && activeGuessingRound ? (
          /* =============================================================== */
          /* VIEW 3: I DREW THIS ROUND -> WAITING FOR PARTNER TO GUESS       */
          /* =============================================================== */
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
              <span className="px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-400 font-bold">
                ⏳{' '}
                {role === 'student'
                  ? uiLang === 'ru'
                    ? 'Ждём, пока Meline угадает ваш рисунок!'
                    : 'Meline이 내 그림을 맞추기를 기다리는 중이에요!'
                  : uiLang === 'ru'
                    ? 'Ждём, пока Сонхун угадает ваш рисунок!'
                    : '성훈이 내 그림을 맞추기를 기다리는 중이에요!'}
              </span>

              <button
                type="button"
                onClick={() => setShowDrawerSecret((v) => !v)}
                className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {showDrawerSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>
                  {showDrawerSecret
                    ? uiLang === 'ru'
                      ? 'Скрыть слово'
                      : '정답 숨기기'
                    : uiLang === 'ru'
                      ? 'Показать загаданное слово'
                      : '내가 낸 정답 보기'}
                </span>
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden border border-[var(--border-subtle)] bg-[#faf6ec] p-2">
              <img
                src={activeGuessingRound.drawingDataUrl}
                alt="My Catchmind drawing"
                className="w-full max-h-[220px] object-contain mx-auto rounded-xl"
              />
            </div>

            {showDrawerSecret && (
              <div className="rounded-xl p-3 surface-2 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-lg">{activeGuessingRound.emoji ?? '🎨'}</span>
                  <span className="font-cyrillic font-bold text-sm">
                    {activeGuessingRound.stressed}
                  </span>
                  <span className="text-emerald-400 font-bold">{activeGuessingRound.korean}</span>
                  {activeGuessingRound.english && (
                    <span className="text-[var(--text-muted)]">({activeGuessingRound.english})</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => speakRussian(activeGuessingRound.stressed, 0.85)}
                  className="p-1.5 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeGuessingRound.guesses.length > 0 && (
              <div className="text-xs text-[var(--text-secondary)]">
                {uiLang === 'ru' ? 'Попытки партнёра:' : '상대방이 시도한 추측:'}{' '}
                {activeGuessingRound.guesses.map((g) => g.text).join(', ')}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={startDrawingMode}
                className="px-3.5 py-2 rounded-xl surface-2 text-xs font-bold hover:border-amber-400"
              >
                🎨 {uiLang === 'ru' ? 'Нарисовать ещё одно слово' : '새 문제 추가로 그리기'}
              </button>
              <button
                type="button"
                onClick={() => void handleRevealAnswer()}
                className="text-xs text-[var(--text-muted)] hover:text-rose-400"
              >
                {uiLang === 'ru' ? 'Открыть ответ' : '문제 종료하고 정답 공개'}
              </button>
            </div>
          </div>
        ) : showStudyReveal && justFinishedRound ? (
          /* =============================================================== */
          /* VIEW 4: SOLVED / REVEALED -> RUSSIAN + KOREAN STUDY CARD!       */
          /* =============================================================== */
          <div className="space-y-4">
            <div className="rounded-2xl p-4 bg-emerald-500/12 border border-emerald-500/35 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-400 text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>
                    {justFinishedRound.status === 'solved'
                      ? uiLang === 'ru'
                        ? '🎉 Правильно! Запомним это слово!'
                        : '🎉 정답입니다! 오늘의 캐치마인드 단어 복습!'
                      : uiLang === 'ru'
                        ? '💡 Вот правильный ответ!'
                        : '💡 정답을 확인하고 러시아어로 익혀봐요!'}
                  </span>
                </div>
                <span className="text-2xl">{justFinishedRound.emoji ?? '🎨'}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                <img
                  src={justFinishedRound.drawingDataUrl}
                  alt={justFinishedRound.stressed}
                  className="sm:col-span-5 w-full max-h-32 object-contain rounded-xl bg-[#faf6ec] border border-[var(--border-subtle)] p-1"
                />
                <div className="sm:col-span-7 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs">🇷🇺</span>
                    <RussianText
                      text={justFinishedRound.stressed}
                      showStress
                      className="text-2xl font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => speakRussian(justFinishedRound.stressed, 0.85)}
                      className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-[11px] font-bold"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>{uiLang === 'ru' ? 'Слушать' : '발음 듣기'}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap text-sm">
                    <span>🇰🇷</span>
                    <span className="font-bold text-emerald-400">{justFinishedRound.korean}</span>
                    {justFinishedRound.pronunciation && (
                      <span className="text-xs text-[var(--text-secondary)]">
                        [{justFinishedRound.pronunciation}]
                      </span>
                    )}
                    {justFinishedRound.english && (
                      <span className="text-xs text-[var(--text-muted)]">
                        · 🇬🇧 {justFinishedRound.english}
                      </span>
                    )}
                  </div>

                  {justFinishedRound.exampleRu && (
                    <div className="rounded-xl p-2.5 bg-[var(--bg-surface)] text-xs space-y-0.5 mt-1">
                      <div className="flex items-center justify-between gap-2">
                        <RussianText
                          text={justFinishedRound.exampleRu}
                          showStress
                          className="font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => speakRussian(justFinishedRound.exampleRu!, 0.85)}
                          className="text-[var(--accent)] shrink-0"
                          title="예문 듣기"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {justFinishedRound.exampleKo && (
                        <div className="text-[var(--text-secondary)]">
                          {justFinishedRound.exampleKo}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {hasPenExperience ? (
              <button
                type="button"
                onClick={startDrawingMode}
                className="w-full py-3 rounded-xl bg-amber-500 text-white font-bold text-sm hover:opacity-95 transition flex items-center justify-center gap-2"
              >
                <Palette className="w-4 h-4" />
                <span>
                  {uiLang === 'ru'
                    ? '🎨 Теперь моя очередь! Нарисовать следующее слово →'
                    : '🎨 이제 내 차례! 다음 문제 그려서 출제하기 →'}
                </span>
              </button>
            ) : (
              <div className="rounded-xl p-3 surface-2 text-center text-xs text-[var(--text-secondary)]">
                🖊️{' '}
                {uiLang === 'ru'
                  ? 'Рисование доступно на планшете, ПК или при подключении XPPen Deco mini7 (OTG)!'
                  : '그림 그리기는 태블릿(S펜) 또는 XPPen Deco mini7 연결 시 자동으로 열립니다!'}
              </div>
            )}
          </div>
        ) : (
          /* =============================================================== */
          /* VIEW 5: IDLE / READY FOR NEXT TURN                              */
          /* =============================================================== */
          <div className="text-center py-6 space-y-3.5">
            <div className="text-4xl">🎨🇷🇺</div>
            <div className="space-y-1">
              <div className="font-bold text-sm">
                {!hasPenExperience
                  ? uiLang === 'ru'
                    ? 'Ждём рисунок от партнёра!'
                    : '상대방이 그려줄 그림을 기다리고 있어요!'
                  : nextDrawer === role
                    ? uiLang === 'ru'
                      ? 'Ваша очередь рисовать слово!'
                      : '이번에는 내가 그림을 그릴 차례예요!'
                    : uiLang === 'ru'
                      ? 'Можно нарисовать новое слово в любое время!'
                      : '아직 진행 중인 문제가 없어요 — 먼저 그려서 내볼까요?'}
              </div>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
                {!hasPenExperience
                  ? uiLang === 'ru'
                    ? 'На смартфоне без пера можно угадывать рисунки и повторять слова. Подключите XPPen Deco mini7 (OTG) или откройте на ПК/планшете, чтобы рисовать!'
                    : '펜 없는 폰에서는 상대방 그림 맞추기와 단어 복습이 깔끔하게 동작해요. 태블릿(S펜)이나 XPPen Deco mini7을 연결하면 그리기 버튼이 자동으로 나타납니다!'
                  : uiLang === 'ru'
                    ? 'Нарисуйте русское слово на холсте — партнёр угадает, а затем оба увидят перевод на 🇷🇺 и 🇰🇷 с произношением!'
                    : '펜으로 러시아어 단어를 그려 보내면 상대방이 맞추고, 풀고 나면 러시아어·한국어·발음·예문까지 함께 배워요!'}
              </p>
            </div>
            {hasPenExperience && (
              <button
                type="button"
                onClick={startDrawingMode}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-amber-500 text-white text-sm font-bold hover:opacity-95 transition shadow-sm"
              >
                <Palette className="w-4 h-4" />
                <span>
                  {uiLang === 'ru' ? 'Нарисовать новое слово' : '새 문제 그리기 시작!'}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Recent Completed Drawings Mini-Vocab Album */}
        {completedRounds.length > 0 && !drawOpen && (
          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[var(--text-secondary)]">
                🖼️{' '}
                {uiLang === 'ru'
                  ? 'Недавние рисунки (повторить слова)'
                  : '우리가 풀었던 캐치마인드 그림 단어장'}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">
                {completedRounds.length}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {completedRounds.slice(0, 6).map((r) => (
                <div
                  key={r.id}
                  onClick={() => setJustFinishedRoundId(r.id)}
                  className="surface-2 rounded-xl p-2 cursor-pointer hover:border-amber-400 border border-transparent transition space-y-1.5"
                >
                  <img
                    src={r.drawingDataUrl}
                    alt={r.stressed}
                    className="w-full h-16 object-contain rounded-lg bg-[#faf6ec]"
                  />
                  <div className="flex items-center justify-between gap-1">
                    <div className="min-w-0">
                      <div className="font-cyrillic font-bold text-xs truncate">
                        {r.emoji ? `${r.emoji} ` : ''}
                        {r.stressed}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {r.korean}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        speakRussian(r.stressed, 0.85);
                      }}
                      className="p-1.5 rounded-lg bg-[var(--bg-surface)] text-[var(--accent)] shrink-0"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
