import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Mic,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';
import { db, recordActivity, type AppSettings, type MasteryStep, type VocabRecord } from '../db/database';
import { t } from '../i18n/translations';
import {
  playAudioDataUrl,
  playRussianWordOrTeacherAudio,
  startRussianSpeechCheck,
  startVoiceRecording,
  type ActiveRecorder,
} from '../lib/audio';
import { stripStress } from '../lib/stress';
import { GenderBadge, RussianText } from './RussianText';
import { SPenCanvas } from './SPenCanvas';

interface ThreeStepWordStudioProps {
  words: VocabRecord[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerSync?: () => void;
}

const DISTRACTOR_LETTERS = ['а', 'о', 'е', 'и', 'т', 'н', 'р', 'с', 'к', 'м', 'в', 'л', 'п', 'д'];

export const ThreeStepWordStudio: React.FC<ThreeStepWordStudioProps> = ({
  words,
  settings,
  onUpdateSettings,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const [wordIndex, setWordIndex] = useState(0);

  // Prioritize teacher-added words & unmastered words first
  const orderedWords = useMemo(() => {
    return [...words].sort((a, b) => {
      const aTeacher = a.addedBy === 'teacher' ? 0 : 1;
      const bTeacher = b.addedBy === 'teacher' ? 0 : 1;
      if (aTeacher !== bTeacher) return aTeacher - bTeacher;
      const aStep = a.masteryStep ?? 1;
      const bStep = b.masteryStep ?? 1;
      const aDone = aStep >= 4 ? 1 : 0;
      const bDone = bStep >= 4 ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return bStep - aStep;
    });
  }, [words]);

  const currentWord = orderedWords[wordIndex % Math.max(1, orderedWords.length)] ?? null;
  const currentStep: MasteryStep = currentWord?.masteryStep ?? 1;
  const [activeViewStep, setActiveViewStep] = useState<1 | 2 | 3>(
    currentStep >= 4 ? 1 : (currentStep as 1 | 2 | 3)
  );

  // Step 2: Voice Recording & Speech Recognition state
  const recorderRef = useRef<ActiveRecorder | null>(null);
  const speechRef = useRef<{ stop: () => void; supported: boolean } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [heardTranscript, setHeardTranscript] = useState<string>('');
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);

  // Step 3: Letter Scramble Spelling state
  const [pickedTileIndices, setPickedTileIndices] = useState<number[]>([]);

  useEffect(() => {
    if (!currentWord) return;
    const step = currentWord.masteryStep ?? 1;
    setActiveViewStep(step >= 4 ? 3 : (step as 1 | 2 | 3));
    setHeardTranscript('');
    setLiveScore(currentWord.pronunciationScore ?? null);
    setPickedTileIndices([]);
    setRecordError(null);
  }, [currentWord?.id]);

  // Build scrambled Cyrillic letters for Step 3
  const targetLetters = useMemo(() => {
    if (!currentWord) return [];
    // Keep only Cyrillic letters for clean spelling drill
    return Array.from(stripStress(currentWord.stressed).toLowerCase()).filter((ch) =>
      /[а-яё]/i.test(ch)
    );
  }, [currentWord]);

  const scrambledTiles = useMemo(() => {
    if (!currentWord || targetLetters.length === 0) return [];
    const extras: string[] = [];
    for (const d of DISTRACTOR_LETTERS) {
      if (extras.length >= 3) break;
      if (!targetLetters.includes(d)) extras.push(d);
    }
    const combined = [...targetLetters, ...extras];
    // Deterministic shuffle per word id
    const seed = currentWord.id.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
    return combined
      .map((char, idx) => ({
        char,
        sortKey: ((idx + 1) * 31 + seed * 17) % 97,
      }))
      .sort((a, b) => a.sortKey - b.sortKey)
      .map((x) => x.char);
  }, [currentWord, targetLetters]);

  const spelledSoFar = pickedTileIndices.map((i) => scrambledTiles[i]).join('');
  const expectedClean = targetLetters.join('');
  const isSpellComplete = expectedClean.length > 0 && spelledSoFar === expectedClean;

  const setWordMasteryStep = async (nextStep: MasteryStep) => {
    if (!currentWord) return;
    await db.vocab.update(currentWord.id, {
      masteryStep: nextStep,
      updatedAt: new Date().toISOString(),
    });
    await recordActivity({ reviewsCount: 1 });
    if (nextStep < 4) {
      setActiveViewStep(nextStep as 1 | 2 | 3);
    }
    onTriggerSync?.();
  };

  const handleToggleRecord = async () => {
    if (!currentWord) return;
    setRecordError(null);

    if (isRecording) {
      setIsRecording(false);
      speechRef.current?.stop();
      speechRef.current = null;
      if (recorderRef.current) {
        try {
          const dataUrl = await recorderRef.current.stop();
          await db.vocab.update(currentWord.id, {
            studentAudio: dataUrl,
            pronunciationScore: liveScore ?? currentWord.pronunciationScore,
            updatedAt: new Date().toISOString(),
          });
          onTriggerSync?.();
        } catch (err) {
          setRecordError(err instanceof Error ? err.message : '녹음 저장 실패');
        } finally {
          recorderRef.current = null;
        }
      }
      return;
    }

    try {
      setHeardTranscript('');
      setLiveScore(null);
      const rec = await startVoiceRecording();
      recorderRef.current = rec;
      setIsRecording(true);

      // Run simultaneous Russian Speech Recognition if supported
      speechRef.current = startRussianSpeechCheck(currentWord.stressed, (res) => {
        setHeardTranscript(res.transcript);
        setLiveScore(res.similarity);
        void db.vocab.update(currentWord.id, {
          pronunciationScore: Math.max(res.similarity, currentWord.pronunciationScore ?? 0),
        });
      });
    } catch (err) {
      setRecordError(err instanceof Error ? err.message : '마이크 권한을 허용해 주세요.');
    }
  };

  const handleTapTile = (tileIndex: number) => {
    if (pickedTileIndices.includes(tileIndex) || isSpellComplete) return;
    const expectedChar = targetLetters[pickedTileIndices.length];
    const tappedChar = scrambledTiles[tileIndex];
    if (tappedChar === expectedChar) {
      const next = [...pickedTileIndices, tileIndex];
      setPickedTileIndices(next);
      if (next.length === targetLetters.length) {
        void setWordMasteryStep(4);
      }
    }
  };

  if (!currentWord) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-[var(--text-muted)]">
        {lang === 'ru' ? 'Нет слов в этом разделе.' : '선택한 덱에 단어가 없습니다.'}
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
      {/* Top 3-Step Progress Stepper + Word Switcher */}
      <div className="surface rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWordIndex((i) => (i - 1 + orderedWords.length) % orderedWords.length)}
            className="p-1.5 rounded-xl surface-2 hover:border-[var(--accent)]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs font-semibold">
            {(wordIndex % orderedWords.length) + 1} / {orderedWords.length}
          </span>
          <button
            type="button"
            onClick={() => setWordIndex((i) => (i + 1) % orderedWords.length)}
            className="p-1.5 rounded-xl surface-2 hover:border-[var(--accent)]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          {currentWord.addedBy === 'teacher' && (
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-[11px] font-bold">
              👩‍🏫 {t(lang, 'teacherDeckTitle')}
            </span>
          )}
          {currentStep >= 4 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/18 text-amber-400 text-[11px] font-bold">
              <Award className="w-3.5 h-3.5" />
              {t(lang, 'stepMastered')}
            </span>
          )}
        </div>

        {/* Clickable 3-Step Pills */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { step: 1, label: t(lang, 'step1Label') },
              { step: 2, label: t(lang, 'step2Label') },
              { step: 3, label: t(lang, 'step3Label') },
            ] as const
          ).map((s) => {
            const done = currentStep > s.step;
            const active = activeViewStep === s.step;
            return (
              <button
                key={s.step}
                type="button"
                onClick={() => setActiveViewStep(s.step)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  active
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : done
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/35'
                      : 'surface-2 text-[var(--text-secondary)]'
                }`}
              >
                {done && <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* LEFT PANE (6/12): Active Step Learning Studio */}
        <div className="lg:col-span-6 surface rounded-2xl p-5 flex flex-col justify-between gap-4 overflow-y-auto">
          {/* STEP 1: Memorize Meaning & Audio */}
          {activeViewStep === 1 && (
            <>
              <div className="space-y-4 text-center flex-1 flex flex-col items-center justify-center">
                <div className="flex items-center gap-2">
                  <GenderBadge gender={currentWord.gender} />
                  {currentWord.teacherAudio && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 text-xs font-semibold">
                      <Mic className="w-3 h-3" />
                      {t(lang, 'teacherVoiceBadge')}
                    </span>
                  )}
                </div>

                <div>
                  <RussianText
                    text={currentWord.stressed}
                    showStress={settings.showStress}
                    className="text-4xl lg:text-5xl font-bold block"
                  />
                  <div className="font-cursive-ru text-3xl text-[var(--text-secondary)] mt-1">
                    {stripStress(currentWord.stressed)}
                  </div>
                </div>

                <div className="text-2xl font-bold">{currentWord.meaning}</div>
                <div className="text-sm text-[var(--text-secondary)]">
                  [{currentWord.pronunciation}]
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(
                        currentWord.stressed,
                        currentWord.teacherAudio,
                        settings.ttsRate
                      )
                    }
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-sm font-semibold"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>{t(lang, 'playNative')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(currentWord.stressed, currentWord.teacherAudio, 0.72)
                    }
                    className="px-3 py-2.5 rounded-xl surface-2 text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    0.7x
                  </button>
                </div>

                <div className="w-full surface-2 rounded-xl p-3.5 text-left space-y-1">
                  <RussianText
                    text={currentWord.exampleRu}
                    showStress={settings.showStress}
                    className="text-sm font-medium block"
                  />
                  <div className="text-xs text-[var(--text-secondary)]">{currentWord.exampleKo}</div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setWordMasteryStep(Math.max(2, currentStep) as MasteryStep)}
                className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-sm hover:opacity-95 transition"
              >
                {t(lang, 'goStep2')} →
              </button>
            </>
          )}

          {/* STEP 2: Native Pronunciation Shadowing & Similarity Match */}
          {activeViewStep === 2 && (
            <>
              <div className="space-y-4 flex-1 flex flex-col items-center justify-center text-center">
                <div className="text-xs font-semibold text-[var(--accent)]">
                  {lang === 'ru'
                    ? 'Послушайте оригинал, затем запишите свой голос и сравните произношение!'
                    : '원어민 발음을 듣고 똑같이 따라 읽어보세요! 내 녹음과 비교하고 선생님도 들을 수 있어요.'}
                </div>

                <div>
                  <RussianText
                    text={currentWord.stressed}
                    showStress={settings.showStress}
                    className="text-4xl font-bold block"
                  />
                  <div className="text-sm text-[var(--text-secondary)] mt-1">
                    {currentWord.meaning} · [{currentWord.pronunciation}]
                  </div>
                </div>

                {/* A/B Playback Buttons */}
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(
                        currentWord.stressed,
                        currentWord.teacherAudio,
                        0.9
                      )
                    }
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 text-sm font-semibold"
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>
                      {currentWord.teacherAudio
                        ? `🎙 ${t(lang, 'teacherVoiceBadge')}`
                        : t(lang, 'playNative')}
                    </span>
                  </button>

                  {currentWord.studentAudio && (
                    <button
                      type="button"
                      onClick={() => void playAudioDataUrl(currentWord.studentAudio!, 1.0)}
                      className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-500/15 border border-blue-500/35 text-blue-400 text-sm font-semibold"
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>{t(lang, 'playMine')}</span>
                    </button>
                  )}
                </div>

                {/* Big Mic Button */}
                <button
                  type="button"
                  onClick={handleToggleRecord}
                  className={`flex items-center gap-2.5 px-6 py-4 rounded-2xl font-bold text-sm shadow-md transition ${
                    isRecording
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'bg-[var(--accent)] text-white hover:opacity-95'
                  }`}
                >
                  {isRecording ? <Square className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  <span>{isRecording ? t(lang, 'stopRecording') : t(lang, 'recordMyVoice')}</span>
                </button>

                {recordError && <p className="text-xs text-rose-400">{recordError}</p>}

                {/* Live Pronunciation Similarity Meter */}
                {(liveScore !== null || heardTranscript) && (
                  <div className="w-full surface-2 rounded-2xl p-4 space-y-2 text-left">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span>{t(lang, 'pronunciationScore')}</span>
                      <span
                        className={
                          (liveScore ?? 0) >= 80
                            ? 'text-emerald-400 text-base font-bold'
                            : (liveScore ?? 0) >= 50
                              ? 'text-amber-400 text-base font-bold'
                              : 'text-rose-400 text-base font-bold'
                        }
                      >
                        {liveScore ?? 0}%
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${liveScore ?? 0}%`,
                          backgroundColor:
                            (liveScore ?? 0) >= 80
                              ? '#22c55e'
                              : (liveScore ?? 0) >= 50
                                ? '#f59e0b'
                                : '#ef4444',
                        }}
                      />
                    </div>
                    {heardTranscript && (
                      <div className="text-xs text-[var(--text-secondary)]">
                        {lang === 'ru' ? 'Распознано:' : '인식된 발음:'}{' '}
                        <strong className="font-cyrillic text-[var(--text-primary)]">
                          “{heardTranscript}”
                        </strong>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setWordMasteryStep(Math.max(3, currentStep) as MasteryStep)}
                className="w-full py-3.5 rounded-2xl bg-emerald-500 text-white font-bold text-sm hover:opacity-95 transition"
              >
                {t(lang, 'goStep3')} →
              </button>
            </>
          )}

          {/* STEP 3: Alphabet Letter-by-Letter Spelling */}
          {activeViewStep === 3 && (
            <>
              <div className="space-y-4 flex-1 flex flex-col items-center justify-center text-center">
                <div className="text-xs text-[var(--text-secondary)]">
                  {t(lang, 'spellPrompt')}
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-2xl font-bold">{currentWord.meaning}</div>
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(
                        currentWord.stressed,
                        currentWord.teacherAudio,
                        settings.ttsRate
                      )
                    }
                    className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Letter Slots */}
                <div className="flex flex-wrap justify-center gap-1.5 py-2">
                  {targetLetters.map((_, idx) => {
                    const filledChar =
                      idx < pickedTileIndices.length
                        ? scrambledTiles[pickedTileIndices[idx]]
                        : '';
                    return (
                      <div
                        key={idx}
                        className={`w-11 h-12 rounded-xl border-2 font-cyrillic text-2xl font-bold flex items-center justify-center transition ${
                          filledChar
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-400'
                            : idx === pickedTileIndices.length
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-subtle)] surface-2'
                        }`}
                      >
                        {filledChar}
                      </div>
                    );
                  })}
                </div>

                {/* Scrambled Cyrillic Tiles */}
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  {scrambledTiles.map((ch, idx) => {
                    const used = pickedTileIndices.includes(idx);
                    return (
                      <button
                        key={`${ch}-${idx}`}
                        type="button"
                        disabled={used}
                        onClick={() => handleTapTile(idx)}
                        className={`w-12 h-12 rounded-2xl border font-cyrillic text-xl font-bold transition ${
                          used
                            ? 'opacity-20 surface-2'
                            : 'surface-2 hover:border-[var(--accent)] active:scale-95'
                        }`}
                      >
                        {ch}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickedTileIndices([])}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl surface-2 text-xs text-[var(--text-secondary)]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t(lang, 'spellReset')}</span>
                  </button>
                </div>

                {isSpellComplete && (
                  <div className="w-full rounded-2xl p-3.5 bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-sm font-bold flex items-center justify-center gap-2">
                    <Award className="w-5 h-5" />
                    <span>{t(lang, 'spellCorrect')}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!isSpellComplete) {
                    void setWordMasteryStep(4);
                  } else {
                    setWordIndex((i) => (i + 1) % orderedWords.length);
                  }
                }}
                className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-sm"
              >
                {isSpellComplete
                  ? lang === 'ru'
                    ? 'Следующее слово →'
                    : '다음 단어로 넘어가기 →'
                  : t(lang, 'completeMastery')}
              </button>
            </>
          )}
        </div>

        {/* RIGHT PANE (6/12): S Pen Dictation & Handwriting Practice */}
        <div className="lg:col-span-6 flex flex-col gap-2 min-h-[280px]">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {activeViewStep === 3
                ? lang === 'ru'
                  ? '✍️ Диктант S Pen (напишите слово по памяти!)'
                  : '✍️ S펜 백지 받아쓰기 (보지 않고 직접 써보세요!)'
                : lang === 'ru'
                  ? '✍️ Тренировка написания слова (S Pen)'
                  : '✍️ S펜 단어 필기 연습장'}
            </span>
          </div>
          <div className="flex-1 min-h-0">
            <SPenCanvas
              ghostText={
                activeViewStep === 3 && !isSpellComplete ? '' : stripStress(currentWord.stressed)
              }
              ghostCursive
              ghostFontSize={76}
              spenOnlyMode={settings.spenOnlyMode}
              onToggleSpenOnly={(v) => onUpdateSettings({ spenOnlyMode: v })}
              showGuides={settings.showPropisiGuides}
              onToggleGuides={(v) => onUpdateSettings({ showPropisiGuides: v })}
              ghostOpacity={0.18}
              resetKey={`${currentWord.id}-step${activeViewStep}`}
              compact
            />
          </div>
        </div>
      </div>
    </div>
  );
};
