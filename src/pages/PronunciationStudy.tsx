import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Mail,
  Mic,
  Square,
  Volume2,
} from 'lucide-react';
import {
  db,
  recordActivity,
  type AppSettings,
  type ThreadMessage,
  type VocabRecord,
} from '../db/database';
import { t } from '../i18n/translations';
import {
  playAudioDataUrl,
  playRussianWordOrTeacherAudio,
  startRussianSpeechCheck,
  startVoiceRecording,
  type ActiveRecorder,
} from '../lib/audio';
import {
  createNewFsrsCard,
  getSchedulingPreview,
  isCardDue,
  State,
  type Card,
} from '../lib/fsrs';
import {
  formatIntervalDuration,
  getCardIntervalMs,
  getMasteryTierFromIntervalMs,
} from '../lib/mastery';
import { sortVocabByBestLearned, sortVocabShortestFirst } from '../lib/wordOrder';
import { LetterThreadPanel } from '../components/LetterThreadPanel';
import { RussianText } from '../components/RussianText';

interface PronunciationStudyProps {
  vocab: VocabRecord[];
  threadMessages: ThreadMessage[];
  settings: AppSettings;
  onGoToVocab: () => void;
  onTriggerSync?: () => void;
}

export const PronunciationStudy: React.FC<PronunciationStudyProps> = ({
  vocab,
  threadMessages,
  settings,
  onGoToVocab,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const [revealed, setRevealed] = useState(false);
  const [allowStarterPreview, setAllowStarterPreview] = useState(false);
  const [sessionTick, setSessionTick] = useState(0);
  const [threadOpen, setThreadOpen] = useState(false);

  // Voice recording & similarity state
  const recorderRef = useRef<ActiveRecorder | null>(null);
  const speechRef = useRef<{ stop: () => void; supported: boolean } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [heardText, setHeardText] = useState('');
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [recordErr, setRecordErr] = useState<string | null>(null);

  // Pool: Words the student has learned best in Anki meaning deck (highest FSRS stability / reps first!)
  const learnedWords = useMemo(
    () => sortVocabByBestLearned(vocab.filter((v) => v.card.reps > 0)),
    [vocab]
  );

  const candidatePool = useMemo(() => {
    if (learnedWords.length > 0) return learnedWords;
    if (allowStarterPreview) return sortVocabShortestFirst(vocab).slice(0, 10);
    return [];
  }, [learnedWords, allowStarterPreview, vocab]);

  const queue = useMemo(() => {
    const now = new Date();
    const due: VocabRecord[] = [];
    for (const w of candidatePool) {
      const pCard = w.pronunciationCard ?? createNewFsrsCard(now);
      if (pCard.state === State.New || isCardDue(pCard, now)) {
        due.push(w);
      }
    }
    return due;
  }, [candidatePool, sessionTick]);

  const currentWord = queue[0] ?? null;
  const currentPronCard: Card = useMemo(() => {
    if (!currentWord) return createNewFsrsCard(new Date());
    return currentWord.pronunciationCard ?? createNewFsrsCard(new Date());
  }, [currentWord, sessionTick]);

  const previews = useMemo(() => {
    if (!currentWord) return [];
    return getSchedulingPreview(currentPronCard, new Date());
  }, [currentWord, currentPronCard, sessionTick]);

  const handleToggleRecord = async () => {
    if (!currentWord) return;
    setRecordErr(null);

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
          setRecordErr(err instanceof Error ? err.message : '녹음 저장 실패');
        } finally {
          recorderRef.current = null;
        }
      }
      return;
    }

    try {
      setHeardText('');
      setLiveScore(null);
      const rec = await startVoiceRecording();
      recorderRef.current = rec;
      setIsRecording(true);

      speechRef.current = startRussianSpeechCheck(currentWord.stressed, (res) => {
        setHeardText(res.transcript);
        setLiveScore(res.similarity);
      });
    } catch (err) {
      setRecordErr(err instanceof Error ? err.message : '마이크 권한을 허용해 주세요.');
    }
  };

  const handleReveal = () => {
    setRevealed(true);
    if (currentWord) {
      playRussianWordOrTeacherAudio(
        currentWord.stressed,
        currentWord.teacherAudio,
        settings.ttsRate
      );
    }
  };

  const handleGrade = async (nextCard: Card) => {
    if (!currentWord) return;
    await db.vocab.update(currentWord.id, {
      pronunciationCard: nextCard,
      updatedAt: new Date().toISOString(),
    });
    await recordActivity({ reviewsCount: 1 });
    setRevealed(false);
    setHeardText('');
    setLiveScore(null);
    setRecordErr(null);
    setSessionTick((n) => n + 1);
    onTriggerSync?.();
  };

  return (
    <div className="h-full flex flex-col p-4 lg:p-6 gap-4 overflow-hidden max-w-4xl mx-auto w-full">
      {/* Top Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Mic className="w-5 h-5 text-emerald-400" />
            <span>
              {lang === 'ru'
                ? 'Произношение (Anki · по лучшим словам)'
                : '단어 발음 Anki (뜻을 잘 외운 단어 위주)'}
            </span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {lang === 'ru'
              ? 'Смотрите перевод → произносите по-русски → сверяйтесь с голосом учителя!'
              : '한국어 뜻을 보고 러시아어로 직접 발음한 뒤, 원어민 발음과 비교해 Anki로 복습합니다.'}
          </p>
        </div>

        <div className="surface rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-3">
          <span className="text-emerald-400">
            {lang === 'ru' ? 'Готово к озвучке' : '남은 발음 카드'}: {queue.length}
          </span>
          <span className="text-[var(--text-muted)]">
            ({lang === 'ru' ? 'Изучено слов' : '뜻 학습 완료'}: {learnedWords.length})
          </span>
        </div>
      </div>

      {/* Empty State: Encourage studying a few words in Vocab first */}
      {candidatePool.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="surface rounded-3xl p-8 max-w-md w-full text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center mx-auto">
              <Mic className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-bold">
              {lang === 'ru'
                ? 'Сначала выучите несколько слов в словаре!'
                : '먼저 단어장에서 뜻을 몇 개 외워볼까요?'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {lang === 'ru'
                ? 'Здесь автоматически появляются слова, которые вы лучше всего запомнили в Anki.'
                : '단어장(Anki)에서 뜻을 외운 단어 중 가장 잘 익힌 단어 순서대로 여기 발음 훈련에 자동으로 올라옵니다.'}
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={onGoToVocab}
                className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-sm flex items-center justify-center gap-1.5"
              >
                <span>{lang === 'ru' ? 'Перейти в словарь' : '단어장에서 뜻 외우기'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setAllowStarterPreview(true)}
                className="w-full py-2.5 rounded-xl surface-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {lang === 'ru'
                  ? 'Попробовать на 10 самых коротких словах сейчас'
                  : '먼저 가장 짧은 10단어로 발음 체험해 보기'}
              </button>
            </div>
          </div>
        </div>
      ) : currentWord ? (
        /* Pure Pronunciation Anki Card: Korean Front -> Speak -> Russian + Native Audio Back -> 4 Anki Buttons */
        <div className="flex-1 min-h-0 flex flex-col justify-between surface rounded-3xl p-6 lg:p-10 overflow-y-auto">
          {/* Card Header */}
          <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {(() => {
                const meaningIv = getCardIntervalMs(currentWord.card);
                const tier = getMasteryTierFromIntervalMs(meaningIv);
                return (
                  <span
                    className="px-2.5 py-1 rounded-full font-bold"
                    style={{ backgroundColor: tier.bg, color: tier.color }}
                  >
                    {lang === 'ru' ? 'Память значения' : '뜻 기억 기간'}:{' '}
                    {formatIntervalDuration(meaningIv, lang)}
                  </span>
                );
              })()}
              {currentWord.teacherAudio && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 font-bold">
                  <Mic className="w-3.5 h-3.5" />
                  <span>{t(lang, 'teacherVoiceBadge')}</span>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setThreadOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-bold"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>
                {lang === 'ru' ? 'Письмо' : '질문·편지'}
                {(() => {
                  const cnt = threadMessages.filter(
                    (m) => m.targetType === 'word' && m.targetId === currentWord.id
                  ).length;
                  return cnt > 0 ? ` (${cnt})` : '';
                })()}
              </span>
            </button>
          </div>

          {/* Center Face */}
          <div className="flex-1 flex flex-col items-center justify-center text-center py-6 space-y-5">
            {/* FRONT: Korean Meaning ONLY! */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--accent)]">
                {lang === 'ru'
                  ? 'Произнесите это слово по-русски вслух:'
                  : '이 뜻을 러시아어로 소리 내어 말해보세요!'}
              </div>
              <div className="text-4xl lg:text-5xl font-bold tracking-tight">
                {currentWord.meaning}
              </div>
            </div>

            {/* Student Mic Check (Optional, right on the card) */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleToggleRecord()}
                className={`flex items-center gap-2 px-5 py-3 rounded-2xl text-sm font-bold transition ${
                  isRecording
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'surface-2 text-[var(--text-primary)] hover:border-[var(--accent)]'
                }`}
              >
                {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4 text-rose-400" />}
                <span>
                  {isRecording
                    ? t(lang, 'stopRecording')
                    : lang === 'ru'
                      ? 'Записать мой голос (по желанию)'
                      : '내 발음 녹음 · 확인 (선택)'}
                </span>
              </button>

              {currentWord.studentAudio && (
                <button
                  type="button"
                  onClick={() => void playAudioDataUrl(currentWord.studentAudio!, 1.0)}
                  className="flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-blue-500/15 text-blue-400 text-xs font-bold"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>{t(lang, 'playMine')}</span>
                </button>
              )}
            </div>

            {recordErr && <p className="text-xs text-rose-400">{recordErr}</p>}

            {(liveScore !== null || heardText) && (
              <div className="w-full max-w-md surface-2 rounded-2xl p-3.5 text-left space-y-1.5">
                <div className="flex justify-between text-xs font-bold">
                  <span>{t(lang, 'pronunciationScore')}</span>
                  <span
                    className={
                      (liveScore ?? 0) >= 80
                        ? 'text-emerald-400'
                        : (liveScore ?? 0) >= 50
                          ? 'text-amber-400'
                          : 'text-rose-400'
                    }
                  >
                    {liveScore ?? 0}%
                  </span>
                </div>
                {heardText && (
                  <div className="text-xs text-[var(--text-secondary)]">
                    인식됨: <strong className="font-cyrillic text-[var(--text-primary)]">“{heardText}”</strong>
                  </div>
                )}
              </div>
            )}

            {/* BACK: Russian Word + Native Teacher Audio */}
            {revealed && (
              <div className="w-full max-w-xl pt-6 border-t border-[var(--border-subtle)] space-y-4">
                <div>
                  <RussianText
                    text={currentWord.stressed}
                    showStress={settings.showStress}
                    className="text-4xl lg:text-5xl font-bold block"
                  />
                  <div className="text-base text-[var(--text-secondary)] mt-1">
                    [{currentWord.pronunciation}]
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(
                        currentWord.stressed,
                        currentWord.teacherAudio,
                        settings.ttsRate
                      )
                    }
                    className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold ${
                      currentWord.teacherAudio
                        ? 'bg-emerald-500 text-white'
                        : 'bg-[var(--accent)] text-white'
                    }`}
                  >
                    <Volume2 className="w-4 h-4" />
                    <span>
                      {currentWord.teacherAudio
                        ? `🎙 ${t(lang, 'teacherVoiceBadge')} 다시 듣기`
                        : t(lang, 'playNative')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(
                        currentWord.stressed,
                        currentWord.teacherAudio,
                        0.7
                      )
                    }
                    className="px-3.5 py-2.5 rounded-xl surface-2 text-xs font-semibold"
                  >
                    0.7x 천천히
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Controls: Reveal OR Exact 4 Anki Buttons */}
          <div className="pt-3">
            {!revealed ? (
              <button
                type="button"
                onClick={handleReveal}
                className="w-full py-4 rounded-2xl bg-emerald-500 hover:opacity-95 active:scale-[0.99] text-white font-bold text-base shadow-sm transition"
              >
                {lang === 'ru' ? 'Показать и послушать' : '정답 · 원어민 발음 듣기'}
              </button>
            ) : (
              <div className="grid grid-cols-4 gap-2.5">
                {previews.map((p) => (
                  <button
                    key={p.rating}
                    type="button"
                    onClick={() => void handleGrade(p.nextCard)}
                    className="py-3.5 px-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:brightness-110 active:scale-95 transition flex flex-col items-center gap-1"
                  >
                    <span className="text-base font-bold" style={{ color: p.color }}>
                      {p.label}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)] font-medium">
                      {p.intervalLabel}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <div className="surface rounded-3xl p-8 max-w-md text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <h2 className="text-xl font-bold">
              {lang === 'ru' ? 'Все озвучки повторены! 🎉' : '오늘의 발음 복습 완료! 🎉'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              단어장에서 새 단어를 더 외우면 여기서 바로 발음 카드가 추가됩니다.
            </p>
            <button
              type="button"
              onClick={onGoToVocab}
              className="px-5 py-3 rounded-2xl bg-[var(--accent)] text-white text-sm font-bold"
            >
              단어장에서 새 단어 더 외우기
            </button>
          </div>
        </div>
      )}

      {currentWord && (
        <LetterThreadPanel
          open={threadOpen}
          onClose={() => setThreadOpen(false)}
          targetType="word"
          targetId={currentWord.id}
          targetLabel={`${currentWord.stressed} (${currentWord.meaning})`}
          authorRole="student"
          uiLang={lang}
          messages={threadMessages}
          onMessageSaved={() => onTriggerSync?.()}
        />
      )}
    </div>
  );
};
