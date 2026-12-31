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
  recordKoreanActivity,
  type AppSettings,
  type KoreanVocabRecord,
  type ThreadMessage,
} from '../db/database';
import {
  playAudioDataUrl,
  playKoreanWordOrTeacherAudio,
  startKoreanSpeechCheck,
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
import { sortKoreanVocabByBestLearned, sortKoreanVocabShortestFirst } from '../lib/wordOrder';
import { LetterThreadPanel } from '../components/LetterThreadPanel';

interface KoreanPronunciationStudyProps {
  vocab: KoreanVocabRecord[];
  threadMessages: ThreadMessage[];
  settings: AppSettings;
  onGoToVocab: () => void;
  onTriggerSync?: () => void;
}

export const KoreanPronunciationStudy: React.FC<KoreanPronunciationStudyProps> = ({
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

  const recorderRef = useRef<ActiveRecorder | null>(null);
  const speechRef = useRef<{ stop: () => void; supported: boolean } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [heardText, setHeardText] = useState('');
  const [liveScore, setLiveScore] = useState<number | null>(null);
  const [recordErr, setRecordErr] = useState<string | null>(null);

  const learnedWords = useMemo(
    () => sortKoreanVocabByBestLearned(vocab.filter((v) => v.card.reps > 0)),
    [vocab]
  );

  const candidatePool = useMemo(() => {
    if (learnedWords.length > 0) return learnedWords;
    if (allowStarterPreview) return sortKoreanVocabShortestFirst(vocab).slice(0, 10);
    return [];
  }, [learnedWords, allowStarterPreview, vocab]);

  const queue = useMemo(() => {
    const now = new Date();
    const due: KoreanVocabRecord[] = [];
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
          await db.koVocab.update(currentWord.id, {
            studentAudio: dataUrl,
            pronunciationScore: liveScore ?? currentWord.pronunciationScore,
            updatedAt: new Date().toISOString(),
          });
          onTriggerSync?.();
        } catch (err) {
          setRecordErr(err instanceof Error ? err.message : 'Ошибка записи');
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

      speechRef.current = startKoreanSpeechCheck(currentWord.korean, (res) => {
        setHeardText(res.transcript);
        setLiveScore(res.similarity);
      });
    } catch (err) {
      setRecordErr(err instanceof Error ? err.message : 'Разрешите доступ к микрофону.');
    }
  };

  const handleReveal = () => {
    setRevealed(true);
    if (currentWord) {
      playKoreanWordOrTeacherAudio(
        currentWord.korean,
        currentWord.teacherAudio,
        settings.ttsRate
      );
    }
  };

  const handleGrade = async (nextCard: Card) => {
    if (!currentWord) return;
    await db.koVocab.update(currentWord.id, {
      pronunciationCard: nextCard,
      updatedAt: new Date().toISOString(),
    });
    await recordKoreanActivity({ reviewsCount: 1 });
    setRevealed(false);
    setHeardText('');
    setLiveScore(null);
    setRecordErr(null);
    setSessionTick((n) => n + 1);
    onTriggerSync?.();
  };

  return (
    <div className="h-full flex flex-col p-4 lg:p-6 gap-4 overflow-hidden max-w-4xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <Mic className="w-5 h-5 text-emerald-400" />
            <span>
              {lang === 'ru'
                ? 'Корейское произношение (Anki · по лучшим словам)'
                : '한국어 발음 Anki (뜻을 잘 외운 단어 위주)'}
            </span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {lang === 'ru'
              ? 'Смотрите русское значение → произносите по-корейски → сверяйтесь с голосом Сонхуна!'
              : '러시아어 뜻을 보고 한국어로 직접 발음한 뒤, 성훈의 발음과 비교해 복습합니다.'}
          </p>
        </div>

        <div className="surface rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-3">
          <span className="text-emerald-400">
            {lang === 'ru' ? 'Карточек' : '남은 카드'}: {queue.length}
          </span>
          <span className="text-[var(--text-muted)]">
            ({lang === 'ru' ? 'Изучено' : '뜻 학습'}: {learnedWords.length})
          </span>
        </div>
      </div>

      {candidatePool.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="surface rounded-3xl p-8 max-w-md w-full text-center space-y-4">
            <div className="text-4xl">🎙️🇰🇷</div>
            <h2 className="text-lg font-bold">
              {lang === 'ru'
                ? 'Сначала выучите пару слов в Словаре!'
                : '먼저 한국어 단어장에서 뜻을 몇 개 외워보세요!'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'ru'
                ? 'Слова с самым длинным интервалом Anki автоматически появятся здесь для тренировки речи.'
                : 'Anki에서 뜻을 잘 외운 단어부터 자동으로 이곳에 우선 추천됩니다.'}
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onGoToVocab}
                className="w-full py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-1.5"
              >
                <span>{lang === 'ru' ? 'Открыть словарь Anki' : '단어장 열기'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setAllowStarterPreview(true)}
                className="w-full py-2.5 rounded-xl surface-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                {lang === 'ru'
                  ? 'Попробовать на 10 самых коротких словах'
                  : '가장 쉬운 10단어로 먼저 체험하기'}
              </button>
            </div>
          </div>
        </div>
      ) : !currentWord ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="surface rounded-3xl p-8 max-w-md w-full text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <h2 className="text-lg font-bold">
              {lang === 'ru'
                ? 'Отлично! Вся озвучка на сегодня выполнена!'
                : '오늘의 한국어 발음 복습을 모두 마쳤어요!'}
            </h2>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col justify-between surface rounded-3xl p-6 lg:p-10 overflow-y-auto">
          <div className="flex items-center justify-between gap-2 text-xs">
            {(() => {
              const iv = getCardIntervalMs(currentWord.card);
              const tier = getMasteryTierFromIntervalMs(iv);
              return iv > 0 ? (
                <span
                  className="px-2.5 py-1 rounded-full font-bold"
                  style={{ backgroundColor: tier.bg, color: tier.color }}
                >
                  {lang === 'ru' ? 'Интервал значения' : '뜻 기억 기간'}:{' '}
                  {formatIntervalDuration(iv, lang)}
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-full surface-2 text-[var(--text-muted)]">
                  {lang === 'ru' ? 'Стартовый набор' : '입문 단어'}
                </span>
              );
            })()}

            <button
              type="button"
              onClick={() => setThreadOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-bold"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Письмо' : '질문·편지'}</span>
            </button>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center text-center py-6 space-y-5">
            {/* FRONT: Russian meaning first! */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text-muted)]">
                {lang === 'ru'
                  ? 'Произнесите это слово по-корейски:'
                  : '이 뜻을 한국어로 말해 보세요:'}
              </div>
              <div className="font-cyrillic text-4xl lg:text-5xl font-bold">
                {currentWord.meaningRu}
              </div>
              {currentWord.meaningEn && (
                <div className="text-sm text-[var(--text-secondary)]">({currentWord.meaningEn})</div>
              )}
            </div>

            {/* Record Speaking Button */}
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleToggleRecord()}
                className={`flex items-center gap-2 px-5 py-3 rounded-2xl text-sm font-bold transition ${
                  isRecording
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'surface-2 text-[var(--text-primary)] hover:border-emerald-400'
                }`}
              >
                {isRecording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4 text-rose-400" />}
                <span>
                  {isRecording
                    ? lang === 'ru'
                      ? 'Остановить запись'
                      : '녹음 중지'
                    : lang === 'ru'
                      ? 'Записать моё произношение'
                      : '내 한국어 발음 녹음'}
                </span>
              </button>

              {currentWord.studentAudio && !isRecording && (
                <button
                  type="button"
                  onClick={() => void playAudioDataUrl(currentWord.studentAudio!)}
                  className="flex items-center gap-1.5 px-3.5 py-3 rounded-2xl bg-blue-500/15 text-blue-400 text-xs font-bold"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>{lang === 'ru' ? 'Моя запись' : '내 녹음 듣기'}</span>
                </button>
              )}
            </div>

            {(heardText || liveScore !== null) && (
              <div className="text-xs px-3.5 py-2 rounded-xl bg-blue-500/10 text-blue-300">
                {heardText && <span>🎙 «{heardText}»</span>}
                {liveScore !== null && <span className="ml-2 font-bold">· {liveScore}%</span>}
              </div>
            )}
            {recordErr && <p className="text-xs text-rose-400">{recordErr}</p>}

            {/* BACK: Korean Answer + Seonghun's Native Audio / TTS */}
            {revealed && (
              <div className="w-full max-w-md pt-4 border-t border-[var(--border-subtle)] space-y-3">
                <div className="text-4xl font-bold text-emerald-400">{currentWord.korean}</div>
                {currentWord.russianPron && (
                  <div className="text-sm text-[var(--text-secondary)]">
                    [{currentWord.russianPron}]
                  </div>
                )}
                <button
                  type="button"
                  onClick={() =>
                    playKoreanWordOrTeacherAudio(
                      currentWord.korean,
                      currentWord.teacherAudio,
                      settings.ttsRate
                    )
                  }
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>
                    {currentWord.teacherAudio
                      ? lang === 'ru'
                        ? 'Слушать голос Сонхуна'
                        : '성훈 발음 듣기'
                      : lang === 'ru'
                        ? 'Слушать образец (TTS)'
                        : '한국어 TTS 듣기'}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[var(--border-subtle)]">
            {!revealed ? (
              <button
                type="button"
                onClick={handleReveal}
                className="w-full py-4 rounded-2xl bg-emerald-500 text-white font-bold text-base"
              >
                {lang === 'ru' ? 'Проверить произношение' : '정답 발음 확인하기'}
              </button>
            ) : (
              <div className="grid grid-cols-4 gap-2.5">
                {previews.map((p) => {
                  const labelsRu = ['Снова', 'Трудно', 'Хорошо', 'Легко'];
                  const labelsKo = ['다시', '어려움', '알맞음', '쉬움'];
                  const idx = p.rating - 1;
                  const colors = [
                    'bg-rose-500/15 border-rose-500/40 text-rose-400 hover:bg-rose-500 hover:text-white',
                    'bg-amber-500/15 border-amber-500/40 text-amber-400 hover:bg-amber-500 hover:text-white',
                    'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500 hover:text-white',
                    'bg-blue-500/15 border-blue-500/40 text-blue-400 hover:bg-blue-500 hover:text-white',
                  ];
                  return (
                    <button
                      key={p.rating}
                      type="button"
                      onClick={() => void handleGrade(p.nextCard)}
                      className={`py-3.5 px-2 rounded-2xl border font-bold transition flex flex-col items-center gap-0.5 ${colors[idx]}`}
                    >
                      <span className="text-sm">{lang === 'ru' ? labelsRu[idx] : labelsKo[idx]}</span>
                      <span className="text-[11px] opacity-80">{p.intervalLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {currentWord && (
        <LetterThreadPanel
          open={threadOpen}
          onClose={() => setThreadOpen(false)}
          targetType="ko_word"
          targetId={currentWord.id}
          targetLabel={`${currentWord.korean} (${currentWord.meaningRu})`}
          authorRole="teacher"
          uiLang={lang}
          messages={threadMessages}
          onMessageSaved={() => onTriggerSync?.()}
        />
      )}
    </div>
  );
};
