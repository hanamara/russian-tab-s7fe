import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Maximize2,
  Mic,
  PenTool,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { CYRILLIC_ALPHABET } from '../data/alphabet';
import { INITIAL_VOCAB, type Gender, type PartOfSpeech } from '../data/vocabulary';
import type { AppLanguage } from '../i18n/translations';
import { playAudioDataUrl } from '../lib/audio';
import type { FullGistState } from '../lib/gistSync';
import {
  formatIntervalDuration,
  getMasteryTierFromIntervalMs,
} from '../lib/mastery';
import { speakRussian } from '../lib/tts';
import { GenderBadge, RussianText } from './RussianText';

interface ThreadContextCardProps {
  targetType: 'letter' | 'word';
  targetId: string;
  lang: AppLanguage;
  gistState: FullGistState;
  recordingTarget: string | null;
  onToggleRecordWordAudio?: (wordId: string) => void;
  onToggleRecordLetterAudio?: (letterId: string) => void;
  onJumpToLetterSpecimen?: (letterId: string) => void;
}

const POS_LABELS: Record<PartOfSpeech, { ko: string; ru: string }> = {
  noun: { ko: '명사', ru: 'сущ.' },
  verb: { ko: '동사', ru: 'глаг.' },
  adj: { ko: '형용사', ru: 'прил.' },
  adv: { ko: '부사', ru: 'нареч.' },
  phrase: { ko: '표현', ru: 'выражение' },
  pronoun: { ko: '대명사', ru: 'мест.' },
  num: { ko: '수사', ru: 'числ.' },
};

export const ThreadContextCard: React.FC<ThreadContextCardProps> = ({
  targetType,
  targetId,
  lang,
  gistState,
  recordingTarget,
  onToggleRecordWordAudio,
  onToggleRecordLetterAudio,
  onJumpToLetterSpecimen,
}) => {
  const [selectedSubIdx, setSelectedSubIdx] = useState(0);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  // ALPHABET CONTEXT DATA
  const letterObj = useMemo(
    () =>
      targetType === 'letter'
        ? CYRILLIC_ALPHABET.find((l) => l.id === targetId) ?? null
        : null,
    [targetType, targetId]
  );

  const letterSubmissions = useMemo(() => {
    if (targetType !== 'letter') return [];
    return [...gistState.handwriting.submissions]
      .filter((s) => s.letterId === targetId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [gistState.handwriting.submissions, targetType, targetId]);

  const teacherLetterAudio =
    targetType === 'letter'
      ? gistState.teacherPack.letterAudio?.[targetId]?.audioDataUrl
      : undefined;

  const teacherSpecimen =
    targetType === 'letter'
      ? gistState.teacherPack.letterSpecimens?.[targetId]
      : undefined;

  // VOCABULARY CONTEXT DATA (merges built-in 146 words + teacher custom words + synced student progress)
  const wordContext = useMemo(() => {
    if (targetType !== 'word') return null;
    const builtin = INITIAL_VOCAB.find((w) => w.id === targetId);
    const teacherCustom = gistState.teacherPack.customWords.find((w) => w.id === targetId);
    const studentProg = gistState.studentProgress.vocabProgress.find((w) => w.id === targetId);

    if (!builtin && !teacherCustom && !studentProg) return null;

    const stressed =
      teacherCustom?.stressed ?? builtin?.stressed ?? studentProg?.stressed ?? targetId;
    const meaning =
      teacherCustom?.meaning ?? builtin?.meaning ?? studentProg?.meaning ?? '';
    const pronunciation =
      teacherCustom?.pronunciation ?? builtin?.pronunciation ?? studentProg?.pronunciation ?? '';
    const gender: Gender =
      teacherCustom?.gender ?? builtin?.gender ?? studentProg?.gender ?? 'none';
    const pos: PartOfSpeech =
      teacherCustom?.pos ?? builtin?.pos ?? studentProg?.pos ?? 'noun';
    const exampleRu =
      teacherCustom?.exampleRu ?? builtin?.exampleRu ?? studentProg?.exampleRu ?? '';
    const exampleKo =
      teacherCustom?.exampleKo ?? builtin?.exampleKo ?? studentProg?.exampleKo ?? '';
    const note = teacherCustom?.note ?? builtin?.note ?? studentProg?.note ?? '';
    const teacherAudio =
      gistState.teacherPack.wordAudioOverrides?.[targetId]?.audioDataUrl ??
      teacherCustom?.teacherAudio;
    const studentAudio = studentProg?.studentAudio;
    const pronunciationScore = studentProg?.pronunciationScore;
    const intervalMs = studentProg?.intervalMs ?? 0;
    const reps = studentProg?.reps ?? 0;

    return {
      id: targetId,
      stressed,
      meaning,
      pronunciation,
      gender,
      pos,
      exampleRu,
      exampleKo,
      note,
      teacherAudio,
      studentAudio,
      pronunciationScore,
      intervalMs,
      reps,
    };
  }, [targetType, targetId, gistState]);

  // =========================================================================
  // RENDER: ALPHABET CONTEXT (Print + Cursive + Pronunciation + Handwriting!)
  // =========================================================================
  if (targetType === 'letter' && letterObj) {
    const activeSub = letterSubmissions[selectedSubIdx] ?? letterSubmissions[0] ?? null;
    const isRecLetter = recordingTarget === `inbox-letter-${letterObj.id}`;
    const letterReview = activeSub
      ? gistState.teacherPack.handwritingReviews?.[activeSub.id]
      : undefined;

    return (
      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3.5">
        {/* Top Summary Row: Print + Cursive + Sound + Audio */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* Print + Cursive Side-by-Side Badge */}
            <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
              <div className="text-center">
                <div className="text-[9px] text-[var(--text-muted)]">
                  {lang === 'ru' ? 'Печат.' : '인쇄체'}
                </div>
                <div className="font-cyrillic text-2xl font-bold leading-tight">
                  {letterObj.upper} {letterObj.lower}
                </div>
              </div>
              <div className="w-px h-8 bg-[var(--border-subtle)]" />
              <div className="text-center">
                <div className="text-[9px] text-[var(--text-muted)]">
                  {lang === 'ru' ? 'Пропись' : '필기체'}
                </div>
                <div className="font-cursive text-2xl text-[var(--accent)] leading-tight">
                  {letterObj.upper} {letterObj.lower}
                </div>
              </div>
            </div>

            {/* Letter Pronunciation & Example Word */}
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  {lang === 'ru' ? `Буква «${letterObj.name}»` : `글자 이름: ${letterObj.name}`}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-400 text-[11px] font-bold">
                  {letterObj.koreanSound} · {letterObj.ipa}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <span>{lang === 'ru' ? 'Пример:' : '대표 단어:'}</span>
                <button
                  type="button"
                  onClick={() => speakRussian(letterObj.example.stressed, 0.85)}
                  className="inline-flex items-center gap-1 font-cyrillic font-bold text-[var(--text-primary)] hover:text-[var(--accent)]"
                >
                  <span>{letterObj.example.stressed}</span>
                  <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                </button>
                <span className="text-[11px] text-[var(--text-muted)]">
                  [{letterObj.example.pronunciation}] · {letterObj.example.meaning}
                </span>
              </div>
            </div>
          </div>

          {/* Audio Controls for Letter */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => speakRussian(`${letterObj.lower}. ${letterObj.example.stressed}`, 0.8)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl surface-2 text-xs font-semibold"
            >
              <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>TTS</span>
            </button>

            {teacherLetterAudio && (
              <button
                type="button"
                onClick={() => void playAudioDataUrl(teacherLetterAudio)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-bold"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>{lang === 'ru' ? 'Мой голос' : '선생님 발음'}</span>
              </button>
            )}

            {onToggleRecordLetterAudio && (
              <button
                type="button"
                onClick={() => onToggleRecordLetterAudio(letterObj.id)}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition ${
                  isRecLetter
                    ? 'bg-rose-500 text-white animate-pulse'
                    : 'bg-emerald-500 text-white hover:opacity-95'
                }`}
              >
                {isRecLetter ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>
                  {isRecLetter
                    ? lang === 'ru'
                      ? 'Стоп'
                      : '녹음 중지'
                    : teacherLetterAudio
                      ? lang === 'ru'
                        ? 'Перезаписать'
                        : '발음 재녹음'
                      : lang === 'ru'
                        ? 'Озвучить букву'
                        : '발음 녹음'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Pronunciation Tip & Cursive Trap Alert (exact info shown to student!) */}
        <div className="space-y-1.5 text-[11px]">
          <div className="px-3 py-1.5 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-secondary)]">
            💡 <span className="font-semibold">{lang === 'ru' ? 'Подсказка ученику:' : '학생 카드 발음 설명:'}</span>{' '}
            {letterObj.pronunciationTip}
          </div>
          {letterObj.cursiveAlert && (
            <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-400 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{letterObj.cursiveAlert}</span>
            </div>
          )}
        </div>

        {/* Student's Submitted Handwriting + Teacher Specimen Comparison */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Student Handwriting Box */}
          <div className="rounded-xl p-3 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-blue-400">
                🎓 {lang === 'ru' ? 'Пропись ученика' : '학생이 쓴 필기체'}
                {letterSubmissions.length > 0 ? ` (${letterSubmissions.length})` : ''}
              </span>
              {letterSubmissions.length > 1 && (
                <div className="flex items-center gap-1">
                  {letterSubmissions.slice(0, 4).map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSubIdx(idx)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        (selectedSubIdx < letterSubmissions.length ? selectedSubIdx : 0) === idx
                          ? 'bg-blue-500 text-white'
                          : 'bg-[var(--bg-surface)] text-[var(--text-muted)]'
                      }`}
                    >
                      #{idx + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {activeSub ? (
              <div className="space-y-1.5">
                <div className="relative group">
                  <img
                    src={activeSub.imageDataUrl}
                    alt={`Student handwriting ${letterObj.upper}`}
                    onClick={() => setZoomImageUrl(activeSub.imageDataUrl)}
                    className="w-full max-h-40 object-contain rounded-lg border border-[var(--border-subtle)] bg-[#faf6ec] cursor-zoom-in"
                  />
                  <button
                    type="button"
                    onClick={() => setZoomImageUrl(activeSub.imageDataUrl)}
                    className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-black/60 text-white opacity-80 hover:opacity-100"
                    title={lang === 'ru' ? 'Увеличить' : '크게 보기'}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                  <span>
                    {new Date(activeSub.createdAt).toLocaleString(
                      lang === 'ru' ? 'ru-RU' : 'ko-KR'
                    )}
                  </span>
                  {(letterReview?.teacherComment || activeSub.teacherComment) && (
                    <span className="text-emerald-400 truncate max-w-[180px]">
                      ✓ {letterReview?.teacherComment || activeSub.teacherComment}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                {lang === 'ru'
                  ? 'Ученик ещё не отправил пропись этой буквы.'
                  : '아직 이 알파벳으로 제출된 학생 필기가 없어요.'}
              </div>
            )}
          </div>

          {/* Teacher Specimen Box */}
          <div className="rounded-xl p-3 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-400">
                👩‍🏫 {lang === 'ru' ? 'Ваш образец прописи' : '선생님 필기 본보기'}
              </span>
              {onJumpToLetterSpecimen && (
                <button
                  type="button"
                  onClick={() => onJumpToLetterSpecimen(letterObj.id)}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 text-[10px] font-bold hover:bg-emerald-500/25"
                >
                  <PenTool className="w-3 h-3" />
                  <span>{lang === 'ru' ? 'Написать / изменить' : '본보기 쓰기·수정'}</span>
                </button>
              )}
            </div>

            {teacherSpecimen?.imageDataUrl ? (
              <div className="space-y-1.5">
                <img
                  src={teacherSpecimen.imageDataUrl}
                  alt={`Teacher specimen ${letterObj.upper}`}
                  onClick={() => setZoomImageUrl(teacherSpecimen.imageDataUrl)}
                  className="w-full max-h-40 object-contain rounded-lg border border-emerald-500/30 bg-[#faf6ec] cursor-zoom-in"
                />
                {teacherSpecimen.comment && (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    💬 {teacherSpecimen.comment}
                  </p>
                )}
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-[var(--text-muted)]">
                {lang === 'ru'
                  ? 'Вы можете написать свой образец этой буквы для ученика!'
                  : '아직 선생님 본보기 필기체가 없어요. 위 버튼으로 직접 써줄 수 있어요.'}
              </div>
            )}
          </div>
        </div>

        {/* Lightbox Zoom Modal */}
        {zoomImageUrl && (
          <div
            onClick={() => setZoomImageUrl(null)}
            className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative max-w-3xl w-full bg-[#faf6ec] rounded-2xl p-3 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => setZoomImageUrl(null)}
                className="absolute top-3 right-3 p-2 rounded-xl bg-black/70 text-white"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={zoomImageUrl}
                alt="Zoomed handwriting"
                className="w-full max-h-[80vh] object-contain rounded-xl"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // RENDER: VOCABULARY WORD CONTEXT (Word + Meaning + Pronunciation + Example!)
  // =========================================================================
  if (targetType === 'word' && wordContext) {
    const tier = getMasteryTierFromIntervalMs(wordContext.intervalMs);
    const isRecWord = recordingTarget === `inbox-word-${wordContext.id}`;
    const posLabel = POS_LABELS[wordContext.pos]?.[lang] ?? '';

    return (
      <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3">
        {/* Top Row: Stressed Word + Meaning + Pronunciation Guide + Anki Progress */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <RussianText
                text={wordContext.stressed}
                showStress
                className="text-2xl font-bold text-[var(--text-primary)]"
              />
              <GenderBadge gender={wordContext.gender} />
              {posLabel && (
                <span className="px-2 py-0.5 rounded-full surface-2 text-[10px] font-semibold text-[var(--text-secondary)]">
                  {posLabel}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap text-sm">
              <span className="font-bold text-emerald-400">{wordContext.meaning}</span>
              {wordContext.pronunciation && (
                <span className="px-2 py-0.5 rounded-lg bg-[var(--bg-surface-2)] text-xs text-[var(--text-secondary)]">
                  [{wordContext.pronunciation}]
                </span>
              )}
            </div>
          </div>

          {/* Student Anki Mastery Pill */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {wordContext.intervalMs > 0 ? (
              <span
                className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                style={{ backgroundColor: tier.bg, color: tier.color }}
              >
                {lang === 'ru' ? 'Интервал Anki' : '학생 기억 기간'}:{' '}
                {formatIntervalDuration(wordContext.intervalMs, lang)} ({wordContext.reps}
                {lang === 'ru' ? ' повт.' : '회'})
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full surface-2 text-[11px] text-[var(--text-muted)]">
                {lang === 'ru' ? 'Новое слово' : '미학습 단어'}
              </span>
            )}
          </div>
        </div>

        {/* Pronunciation Audio Controls: Word TTS + Teacher Voice (Play/Record) + Student Recording */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => speakRussian(wordContext.stressed, 0.85)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl surface-2 text-xs font-semibold hover:border-[var(--accent)]"
          >
            <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>{lang === 'ru' ? 'TTS слова' : '단어 TTS 듣기'}</span>
          </button>

          {wordContext.teacherAudio && (
            <button
              type="button"
              onClick={() => void playAudioDataUrl(wordContext.teacherAudio!)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-bold"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Моя озвучка' : '선생님 발음 듣기'}</span>
            </button>
          )}

          {onToggleRecordWordAudio && (
            <button
              type="button"
              onClick={() => onToggleRecordWordAudio(wordContext.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                isRecWord
                  ? 'bg-rose-500 text-white animate-pulse'
                  : 'bg-emerald-500 text-white hover:opacity-95'
              }`}
            >
              {isRecWord ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              <span>
                {isRecWord
                  ? lang === 'ru'
                    ? 'Стоп записи'
                    : '녹음 중지'
                  : wordContext.teacherAudio
                    ? lang === 'ru'
                      ? 'Перезаписать'
                      : '발음 재녹음'
                    : lang === 'ru'
                      ? 'Озвучить это слово'
                      : '이 단어 발음 녹음'}
              </span>
            </button>
          )}

          {wordContext.studentAudio && (
            <button
              type="button"
              onClick={() => void playAudioDataUrl(wordContext.studentAudio!)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-500/15 text-blue-400 text-xs font-bold"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>
                {lang === 'ru' ? 'Голос ученика' : '학생 발음 듣기'}
                {wordContext.pronunciationScore !== undefined
                  ? ` (${wordContext.pronunciationScore}%)`
                  : ''}
              </span>
            </button>
          )}
        </div>

        {/* Example Sentence Box (Crucial so Teacher sees the EXACT example sentence!) */}
        {(wordContext.exampleRu || wordContext.exampleKo) && (
          <div className="rounded-xl p-3 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)] flex items-center gap-1">
                <BookOpen className="w-3 h-3 text-[var(--accent)]" />
                <span>
                  {lang === 'ru' ? 'Пример предложения на карточке' : '단어 카드 예시 문장'}
                </span>
              </span>
              {wordContext.exampleRu && (
                <button
                  type="button"
                  onClick={() => speakRussian(wordContext.exampleRu, 0.85)}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--accent)]"
                >
                  <Volume2 className="w-3 h-3" />
                  <span>{lang === 'ru' ? 'Слушать пример' : '예문 듣기'}</span>
                </button>
              )}
            </div>

            {wordContext.exampleRu && (
              <div className="font-cyrillic text-sm font-semibold text-[var(--text-primary)]">
                <RussianText text={wordContext.exampleRu} showStress />
              </div>
            )}
            {wordContext.exampleKo && (
              <div className="text-xs text-[var(--text-secondary)]">{wordContext.exampleKo}</div>
            )}
          </div>
        )}

        {/* Grammar / Pronunciation Note shown on the student card */}
        {wordContext.note && (
          <div className="text-[11px] px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-400">
            💡 <span className="font-semibold">{lang === 'ru' ? 'Заметка на карточке:' : '카드 참고 설명:'}</span>{' '}
            {wordContext.note}
          </div>
        )}
      </div>
    );
  }

  return null;
};
