import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  List,
  Mail,
  Mic,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { PartOfSpeech } from '../data/vocabulary';
import {
  db,
  getTodayKey,
  recordKoreanActivity,
  type AppSettings,
  type KoreanVocabRecord,
  type ThreadMessage,
} from '../db/database';
import { playKoreanWordOrTeacherAudio } from '../lib/audio';
import { speakKorean } from '../lib/tts';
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
import { getHangulSyllableCount, sortKoreanVocabShortestFirst } from '../lib/wordOrder';
import { AnkiMasteryBar } from '../components/AnkiMasteryBar';
import { LetterThreadPanel } from '../components/LetterThreadPanel';

interface KoreanVocabStudyProps {
  vocab: KoreanVocabRecord[];
  threadMessages: ThreadMessage[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerSync?: () => void;
}

export const KoreanVocabStudy: React.FC<KoreanVocabStudyProps> = ({
  vocab,
  threadMessages,
  settings,
  onUpdateSettings,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const [viewMode, setViewMode] = useState<'anki' | 'browse'>('anki');
  const [revealed, setRevealed] = useState(false);
  const [sessionTick, setSessionTick] = useState(0);
  const [threadTarget, setThreadTarget] = useState<{ id: string; label: string } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newWord, setNewWord] = useState({
    korean: '',
    russianPron: '',
    meaningRu: '',
    pos: 'noun' as PartOfSpeech,
    exampleKo: '',
    exampleRu: '',
  });

  const todayKey = getTodayKey();
  const dailyLimit = settings.koDailyNewWordLimit ?? 10;
  const newStudiedToday =
    settings.koDailyNewWordsDate === todayKey ? (settings.koDailyNewWordsStudied ?? 0) : 0;
  const remainingNewBudget = Math.max(0, dailyLimit - newStudiedToday);

  const sortedVocab = useMemo(() => sortKoreanVocabShortestFirst(vocab), [vocab]);

  const queueBuckets = useMemo(() => {
    const now = new Date();
    const learning: KoreanVocabRecord[] = [];
    const review: KoreanVocabRecord[] = [];
    const newPool: KoreanVocabRecord[] = [];

    for (const v of sortedVocab) {
      if (v.card.state === State.New) {
        newPool.push(v);
      } else if (v.card.state === State.Learning || v.card.state === State.Relearning) {
        if (isCardDue(v.card, now)) learning.push(v);
      } else if (v.card.state === State.Review) {
        if (isCardDue(v.card, now)) review.push(v);
      }
    }

    learning.sort((a, b) => new Date(a.card.due).getTime() - new Date(b.card.due).getTime());
    review.sort((a, b) => new Date(a.card.due).getTime() - new Date(b.card.due).getTime());

    const todayNew = newPool.slice(0, remainingNewBudget);
    const activeQueue = [...learning, ...review, ...todayNew];
    const learnedTotal = vocab.filter((v) => v.card.state !== State.New).length;

    return {
      learning,
      review,
      todayNew,
      totalRemainingNew: newPool.length,
      activeQueue,
      learnedTotal,
    };
  }, [sortedVocab, remainingNewBudget, sessionTick, vocab]);

  const currentCard = queueBuckets.activeQueue[0] ?? null;

  const previews = useMemo(() => {
    if (!currentCard) return [];
    return getSchedulingPreview(currentCard.card, new Date());
  }, [currentCard, sessionTick]);

  const handleAnkiGrade = async (nextCard: Card) => {
    if (!currentCard) return;
    const wasNew = currentCard.card.state === State.New;

    await db.koVocab.update(currentCard.id, {
      card: nextCard,
      updatedAt: new Date().toISOString(),
    });
    await recordKoreanActivity({ reviewsCount: 1 });

    if (wasNew) {
      onUpdateSettings({
        koDailyNewWordsDate: todayKey,
        koDailyNewWordsStudied: newStudiedToday + 1,
      });
    }

    setRevealed(false);
    setSessionTick((n) => n + 1);
    onTriggerSync?.();
  };

  const filteredBrowseList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedVocab;
    return sortedVocab.filter(
      (v) =>
        v.korean.toLowerCase().includes(q) ||
        v.meaningRu.toLowerCase().includes(q) ||
        v.russianPron.toLowerCase().includes(q)
    );
  }, [sortedVocab, searchQuery]);

  const handleAddCustomWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.korean.trim() || !newWord.meaningRu.trim()) return;
    const record: KoreanVocabRecord = {
      id: `ko-custom-${Date.now()}`,
      deckId: 'basics',
      korean: newWord.korean.trim(),
      russianPron: newWord.russianPron.trim(),
      meaningRu: newWord.meaningRu.trim(),
      pos: newWord.pos,
      exampleKo: newWord.exampleKo.trim() || newWord.korean.trim(),
      exampleRu: newWord.exampleRu.trim() || newWord.meaningRu.trim(),
      isCustom: true,
      addedBy: 'student',
      card: createNewFsrsCard(new Date()),
    };
    await db.koVocab.add(record);
    setNewWord({
      korean: '',
      russianPron: '',
      meaningRu: '',
      pos: 'noun',
      exampleKo: '',
      exampleRu: '',
    });
    setShowAddForm(false);
    onTriggerSync?.();
  };

  const sylCount = currentCard ? getHangulSyllableCount(currentCard.korean) : 0;
  const currentIntervalMs = currentCard ? getCardIntervalMs(currentCard.card) : 0;
  const currentTier = getMasteryTierFromIntervalMs(currentIntervalMs);
  const msgCountByWord = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of threadMessages) {
      if (m.targetType === 'ko_word') {
        map.set(m.targetId, (map.get(m.targetId) ?? 0) + 1);
      }
    }
    return map;
  }, [threadMessages]);

  return (
    <div className="h-full flex flex-col p-4 lg:p-6 gap-4 overflow-hidden max-w-4xl mx-auto w-full">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="surface rounded-xl px-3.5 py-2 flex items-center gap-4 text-xs font-bold">
            <span className="text-blue-400">
              {lang === 'ru' ? 'Новые' : '새 단어'} {queueBuckets.todayNew.length}
            </span>
            <span className="text-rose-400">
              {lang === 'ru' ? 'Учу' : '학습 중'} {queueBuckets.learning.length}
            </span>
            <span className="text-emerald-400">
              {lang === 'ru' ? 'Повтор' : '복습'} {queueBuckets.review.length}
            </span>
          </div>

          <span className="text-xs font-semibold text-[var(--text-secondary)] px-2">
            {lang === 'ru'
              ? `Изучено всего: ${queueBuckets.learnedTotal} / ${vocab.length}`
              : `누적 학습: ${queueBuckets.learnedTotal} / ${vocab.length}단어`}
          </span>
        </div>

        <div className="flex items-center gap-1 surface p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setViewMode('anki')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              viewMode === 'anki'
                ? 'bg-emerald-500 text-white'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'Anki (Корейский)' : 'Anki 뜻 암기'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('browse')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              viewMode === 'browse'
                ? 'bg-emerald-500 text-white'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'Все слова' : '전체 단어'}</span>
          </button>
        </div>
      </div>

      {viewMode === 'anki' ? (
        currentCard ? (
          <div className="flex-1 min-h-0 flex flex-col justify-between surface rounded-3xl p-6 lg:p-10 overflow-y-auto">
            {/* Top Card Metadata */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-1 rounded-full surface-2 font-semibold text-[var(--text-secondary)]">
                  {sylCount}
                  {lang === 'ru' ? ' сл.' : '글자 단어'}
                </span>
                {currentCard.addedBy === 'teacher' && (
                  <span className="px-2.5 py-1 rounded-full bg-blue-500/15 text-blue-400 font-bold">
                    🇰🇷 {lang === 'ru' ? 'От Сонхуна' : '성훈 추천 단어'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {currentIntervalMs > 0 && (
                  <span
                    className="px-2.5 py-1 rounded-full text-[11px] font-bold"
                    style={{ backgroundColor: currentTier.bg, color: currentTier.color }}
                  >
                    {lang === 'ru' ? 'Интервал' : '기억 기간'}:{' '}
                    {formatIntervalDuration(currentIntervalMs, lang)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setThreadTarget({
                      id: currentCard.id,
                      label: `${currentCard.korean} (${currentCard.meaningRu})`,
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'ru' ? 'Письмо' : '질문·편지'}
                    {(msgCountByWord.get(currentCard.id) ?? 0) > 0
                      ? ` (${msgCountByWord.get(currentCard.id)})`
                      : ''}
                  </span>
                </button>
              </div>
            </div>

            {/* Center Card Face */}
            <div className="flex-1 flex flex-col items-center justify-center text-center py-6 space-y-5">
              <div className="space-y-3">
                <div className="text-5xl lg:text-6xl font-bold tracking-tight">
                  {currentCard.korean}
                </div>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      playKoreanWordOrTeacherAudio(
                        currentCard.korean,
                        currentCard.teacherAudio,
                        settings.ttsRate
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-bold"
                  >
                    {currentCard.teacherAudio ? (
                      <Mic className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                    <span>
                      {currentCard.teacherAudio
                        ? lang === 'ru'
                          ? 'Голос Сонхуна'
                          : '성훈 발음 듣기'
                        : lang === 'ru'
                          ? 'Послушать'
                          : '발음 듣기'}
                    </span>
                  </button>
                </div>
              </div>

              {revealed && (
                <div className="w-full max-w-lg space-y-3 pt-4 border-t border-[var(--border-subtle)]">
                  <div className="text-2xl lg:text-3xl font-bold text-emerald-400">
                    {currentCard.meaningRu}
                  </div>
                  <div className="flex items-center justify-center gap-2 text-sm text-[var(--text-secondary)]">
                    {currentCard.russianPron && <span>[{currentCard.russianPron}]</span>}
                    {currentCard.meaningEn && <span>· 🇬🇧 {currentCard.meaningEn}</span>}
                  </div>
                  {currentCard.note && (
                    <div className="text-xs px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-400">
                      💡 {currentCard.note}
                    </div>
                  )}
                  {(currentCard.exampleKo || currentCard.exampleRu) && (
                    <div className="rounded-2xl p-3.5 surface-2 text-left space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-[var(--text-primary)]">
                          {currentCard.exampleKo}
                        </span>
                        <button
                          type="button"
                          onClick={() => speakKorean(currentCard.exampleKo, settings.ttsRate)}
                          className="p-1.5 rounded-lg bg-[var(--bg-surface)] text-emerald-400 shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-[var(--text-secondary)]">{currentCard.exampleRu}</div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Action: Reveal OR 4 Anki Buttons */}
            <div className="pt-4 border-t border-[var(--border-subtle)]">
              {!revealed ? (
                <button
                  type="button"
                  onClick={() => {
                    setRevealed(true);
                    playKoreanWordOrTeacherAudio(
                      currentCard.korean,
                      currentCard.teacherAudio,
                      settings.ttsRate
                    );
                  }}
                  className="w-full py-4 rounded-2xl bg-emerald-500 text-white font-bold text-base hover:opacity-95 transition shadow-sm"
                >
                  {lang === 'ru' ? 'Показать перевод' : '뜻 확인하기'}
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
                        onClick={() => void handleAnkiGrade(p.nextCard)}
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
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <div className="surface rounded-3xl p-8 max-w-md w-full text-center space-y-4">
              <CheckCircle2 className="w-14 h-14 text-emerald-400 mx-auto" />
              <h2 className="text-xl font-bold">
                {lang === 'ru'
                  ? 'Все слова на сегодня пройдены! 🎉'
                  : '오늘 예정된 한국어 단어를 다 외웠어요! 🎉'}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru'
                  ? `Осталось новых слов: ${queueBuckets.totalRemainingNew}`
                  : `아직 남은 새 단어: ${queueBuckets.totalRemainingNew}개`}
              </p>
              {queueBuckets.totalRemainingNew > 0 && (
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ koDailyNewWordLimit: dailyLimit + 5 })}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-emerald-500 text-white font-bold text-sm"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{lang === 'ru' ? '+5 новых слов сегодня' : '+5단어 더 외우기'}</span>
                </button>
              )}
            </div>
          </div>
        )
      ) : (
        /* BROWSE & ADD */
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <AnkiMasteryBar intervalsMs={vocab.map((v) => getCardIntervalMs(v.card))} lang={lang} />

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex-1 relative">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'ru' ? 'Поиск корейских слов...' : '한국어·러시아어 검색...'}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl surface text-xs outline-none focus:border-emerald-400"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ru' ? 'Добавить слово' : '단어 추가'}</span>
            </button>
          </div>

          {showAddForm && (
            <form onSubmit={handleAddCustomWord} className="surface rounded-2xl p-4 space-y-2.5 shrink-0">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  required
                  placeholder={lang === 'ru' ? 'Корейское слово (напр. 우산)' : '한국어 단어'}
                  value={newWord.korean}
                  onChange={(e) => setNewWord({ ...newWord, korean: e.target.value })}
                  className="px-3 py-2 rounded-xl surface-2 text-xs outline-none"
                />
                <input
                  required
                  placeholder={lang === 'ru' ? 'Значение (по-русски)' : '러시아어 뜻'}
                  value={newWord.meaningRu}
                  onChange={(e) => setNewWord({ ...newWord, meaningRu: e.target.value })}
                  className="px-3 py-2 rounded-xl surface-2 text-xs outline-none"
                />
                <input
                  placeholder={lang === 'ru' ? 'Произношение (напр. усан)' : '발음 표기 (선택)'}
                  value={newWord.russianPron}
                  onChange={(e) => setNewWord({ ...newWord, russianPron: e.target.value })}
                  className="px-3 py-2 rounded-xl surface-2 text-xs outline-none"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                >
                  {lang === 'ru' ? 'Сохранить' : '저장'}
                </button>
              </div>
            </form>
          )}

          <div className="flex-1 overflow-y-auto space-y-2 pr-1">
            {filteredBrowseList.map((w) => {
              const iv = getCardIntervalMs(w.card);
              const tier = getMasteryTierFromIntervalMs(iv);
              const cnt = msgCountByWord.get(w.id) ?? 0;
              return (
                <div
                  key={w.id}
                  className="surface rounded-2xl px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-base">{w.korean}</span>
                      <span className="text-xs text-emerald-400 font-semibold">{w.meaningRu}</span>
                      {w.russianPron && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          [{w.russianPron}]
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      {w.exampleKo} — {w.exampleRu}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {iv > 0 && (
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold"
                        style={{ backgroundColor: tier.bg, color: tier.color }}
                      >
                        {formatIntervalDuration(iv, lang)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        playKoreanWordOrTeacherAudio(w.korean, w.teacherAudio, settings.ttsRate)
                      }
                      className="p-2 rounded-xl surface-2 text-emerald-400"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setThreadTarget({ id: w.id, label: `${w.korean} (${w.meaningRu})` })
                      }
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      {cnt > 0 && <span>{cnt}</span>}
                    </button>
                    {w.isCustom && (
                      <button
                        type="button"
                        onClick={() => void db.koVocab.delete(w.id)}
                        className="p-2 rounded-xl text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <LetterThreadPanel
        open={threadTarget !== null}
        onClose={() => setThreadTarget(null)}
        targetType="ko_word"
        targetId={threadTarget?.id ?? ''}
        targetLabel={threadTarget?.label ?? ''}
        authorRole="teacher"
        uiLang={lang}
        messages={threadMessages}
        onMessageSaved={() => onTriggerSync?.()}
      />
    </div>
  );
};
