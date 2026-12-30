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
import { VOCAB_DECKS, type Gender, type PartOfSpeech } from '../data/vocabulary';
import {
  db,
  getTodayKey,
  recordActivity,
  type AppSettings,
  type ThreadMessage,
  type VocabRecord,
} from '../db/database';
import { t } from '../i18n/translations';
import { playRussianWordOrTeacherAudio } from '../lib/audio';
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
import { stripStress } from '../lib/stress';
import { getCyrillicLetterCount, sortVocabShortestFirst } from '../lib/wordOrder';
import { AnkiMasteryBar } from '../components/AnkiMasteryBar';
import { LetterThreadPanel } from '../components/LetterThreadPanel';
import { GenderBadge, RussianText } from '../components/RussianText';

interface VocabStudyProps {
  vocab: VocabRecord[];
  threadMessages: ThreadMessage[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerSync?: () => void;
}

export const VocabStudy: React.FC<VocabStudyProps> = ({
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

  // Browse & Custom Word Form
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newWord, setNewWord] = useState({
    stressed: '',
    pronunciation: '',
    meaning: '',
    gender: 'none' as Gender,
    pos: 'noun' as PartOfSpeech,
    exampleRu: '',
    exampleKo: '',
  });

  const todayKey = getTodayKey();
  const dailyLimit = settings.dailyNewWordLimit ?? 10;
  const newStudiedToday =
    settings.dailyNewWordsDate === todayKey ? (settings.dailyNewWordsStudied ?? 0) : 0;
  const remainingNewBudget = Math.max(0, dailyLimit - newStudiedToday);

  // Strictly shortest (fewest Cyrillic letters) words first!
  const sortedVocab = useMemo(() => sortVocabShortestFirst(vocab), [vocab]);

  // Classic Anki 3-bucket queue: Learning (red) -> Due Review (green) -> Today's New (blue)
  const queueBuckets = useMemo(() => {
    const now = new Date();
    const learning: VocabRecord[] = [];
    const review: VocabRecord[] = [];
    const newPool: VocabRecord[] = [];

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

    await db.vocab.update(currentCard.id, {
      card: nextCard,
      updatedAt: new Date().toISOString(),
    });
    await recordActivity({ reviewsCount: 1 });

    if (wasNew) {
      onUpdateSettings({
        dailyNewWordsDate: todayKey,
        dailyNewWordsStudied: newStudiedToday + 1,
      });
    }

    setRevealed(false);
    setSessionTick((n) => n + 1);
    onTriggerSync?.();
  };

  const handleIncreaseDailyLimit = () => {
    onUpdateSettings({
      dailyNewWordLimit: dailyLimit + 5,
    });
  };

  const filteredBrowseList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedVocab;
    return sortedVocab.filter(
      (v) =>
        stripStress(v.stressed).toLowerCase().includes(q) ||
        v.meaning.toLowerCase().includes(q) ||
        v.pronunciation.toLowerCase().includes(q)
    );
  }, [sortedVocab, searchQuery]);

  const handleAddCustomWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.stressed.trim() || !newWord.meaning.trim()) return;
    const record: VocabRecord = {
      id: `custom-${Date.now()}`,
      deckId: 'greetings',
      stressed: newWord.stressed.trim(),
      pronunciation: newWord.pronunciation.trim() || '직접 입력',
      meaning: newWord.meaning.trim(),
      gender: newWord.gender,
      pos: newWord.pos,
      exampleRu: newWord.exampleRu.trim() || newWord.stressed.trim(),
      exampleKo: newWord.exampleKo.trim() || newWord.meaning.trim(),
      isCustom: true,
      addedBy: 'student',
      card: createNewFsrsCard(new Date()),
    };
    await db.vocab.add(record);
    setNewWord({
      stressed: '',
      pronunciation: '',
      meaning: '',
      gender: 'none',
      pos: 'noun',
      exampleRu: '',
      exampleKo: '',
    });
    setShowAddForm(false);
    onTriggerSync?.();
  };

  const letterLen = currentCard ? getCyrillicLetterCount(currentCard.stressed) : 0;
  const currentIntervalMs = currentCard ? getCardIntervalMs(currentCard.card) : 0;
  const currentTier = getMasteryTierFromIntervalMs(currentIntervalMs);
  const msgCountByWord = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of threadMessages) {
      if (m.targetType === 'word') {
        map.set(m.targetId, (map.get(m.targetId) ?? 0) + 1);
      }
    }
    return map;
  }, [threadMessages]);

  return (
    <div className="h-full flex flex-col p-4 lg:p-6 gap-4 overflow-hidden max-w-4xl mx-auto w-full">
      {/* Top Anki Counter Bar + Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* Classic Anki 3-Color Counts */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="surface rounded-xl px-3.5 py-2 flex items-center gap-4 text-xs font-bold">
            <span className="text-blue-400" title="오늘 새로 외울 단어">
              {lang === 'ru' ? 'Новые' : '새 단어'} {queueBuckets.todayNew.length}
            </span>
            <span className="text-rose-400" title="방금 틀려서 다시 배우는 단어">
              {lang === 'ru' ? 'Учу' : '학습 중'} {queueBuckets.learning.length}
            </span>
            <span className="text-emerald-400" title="오늘 복습 예정 단어">
              {lang === 'ru' ? 'Повтор' : '복습'} {queueBuckets.review.length}
            </span>
          </div>

          <span className="text-xs font-semibold text-[var(--text-secondary)] px-2">
            {lang === 'ru'
              ? `Изучено всего: ${queueBuckets.learnedTotal} / ${vocab.length}`
              : `누적 학습: ${queueBuckets.learnedTotal} / ${vocab.length}단어`}
          </span>
        </div>

        {/* Clean 2-tab switch: Anki Study | Word List */}
        <div className="flex items-center gap-1 surface p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setViewMode('anki')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              viewMode === 'anki'
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'Anki (Значение)' : 'Anki 뜻 암기'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('browse')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
              viewMode === 'browse'
                ? 'bg-[var(--accent)] text-white'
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
          /* Pure Centered Anki Card (Meaning Mastery Only — No Writing Pad!) */
          <div className="flex-1 min-h-0 flex flex-col justify-between surface rounded-3xl p-6 lg:p-10 overflow-y-auto">
            {/* Top Card Metadata */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2.5 py-1 rounded-full surface-2 font-semibold text-[var(--text-secondary)]">
                  {letterLen}
                  {lang === 'ru' ? ' букв' : '글자 단어'}
                </span>
                <GenderBadge gender={currentCard.gender} />
                {currentCard.addedBy === 'teacher' && (
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 font-bold">
                    👩‍🏫 {t(lang, 'teacherDeckTitle')}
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
                      label: `${currentCard.stressed} (${currentCard.meaning})`,
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold hover:opacity-90"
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
              {/* FRONT: Big Russian Word + Audio */}
              <div className="space-y-3">
                <RussianText
                  text={currentCard.stressed}
                  showStress={settings.showStress}
                  className="text-5xl lg:text-6xl font-bold tracking-tight block"
                />

                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(
                        currentCard.stressed,
                        currentCard.teacherAudio,
                        settings.ttsRate
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold active:scale-95 transition ${
                      currentCard.teacherAudio
                        ? 'bg-emerald-500/18 text-emerald-400 border border-emerald-500/35'
                        : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    }`}
                  >
                    {currentCard.teacherAudio ? (
                      <Mic className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                    <span>
                      {currentCard.teacherAudio
                        ? t(lang, 'teacherVoiceBadge')
                        : t(lang, 'listenBtn')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      playRussianWordOrTeacherAudio(
                        currentCard.stressed,
                        currentCard.teacherAudio,
                        0.68
                      )
                    }
                    className="px-3 py-2 rounded-xl surface-2 text-xs font-semibold text-[var(--text-secondary)]"
                  >
                    0.7x
                  </button>
                </div>
              </div>

              {/* BACK: Korean Meaning + Reading Hint + Example */}
              {revealed && (
                <div className="w-full max-w-xl pt-6 border-t border-[var(--border-subtle)] space-y-4">
                  <div>
                    <div className="text-3xl lg:text-4xl font-bold text-[var(--text-primary)]">
                      {currentCard.meaning}
                    </div>
                    <div className="text-sm text-[var(--text-secondary)] mt-1">
                      [{currentCard.pronunciation}]
                    </div>
                  </div>

                  {currentCard.note && (
                    <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-xs text-left">
                      💡 {currentCard.note}
                    </div>
                  )}

                  <div className="surface-2 rounded-2xl p-4 flex items-center justify-between gap-3 text-left">
                    <div className="space-y-0.5">
                      <RussianText
                        text={currentCard.exampleRu}
                        showStress={settings.showStress}
                        className="text-base font-medium block"
                      />
                      <div className="text-xs text-[var(--text-secondary)]">
                        {currentCard.exampleKo}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        playRussianWordOrTeacherAudio(
                          currentCard.exampleRu,
                          undefined,
                          settings.ttsRate
                        )
                      }
                      className="p-2.5 rounded-xl bg-[var(--bg-surface)] text-[var(--accent)] shrink-0"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Controls: Show Answer OR Exact 4 Anki Buttons */}
            <div className="pt-3">
              {!revealed ? (
                <button
                  type="button"
                  onClick={() => setRevealed(true)}
                  className="w-full py-4 rounded-2xl bg-[var(--accent)] hover:opacity-95 active:scale-[0.99] text-white font-bold text-base shadow-sm transition"
                >
                  {lang === 'ru' ? 'Показать перевод' : '정답 보기 (한국어 뜻)'}
                </button>
              ) : (
                <div className="grid grid-cols-4 gap-2.5">
                  {previews.map((p) => (
                    <button
                      key={p.rating}
                      type="button"
                      onClick={() => void handleAnkiGrade(p.nextCard)}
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
          /* Today's Anki Queue Complete -> Offer "+5 New Words" to keep growing! */
          <div className="flex-1 flex items-center justify-center">
            <div className="surface rounded-3xl p-8 lg:p-10 max-w-md w-full text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h2 className="text-xl font-bold">
                {lang === 'ru' ? 'Отлично! План на сегодня выполнен 🎉' : '오늘의 단어 학습 완료! 🎉'}
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {lang === 'ru'
                  ? `Вы изучили ${queueBuckets.learnedTotal} слов. Хотите добавить ещё 5 новых слов?`
                  : `지금까지 총 ${queueBuckets.learnedTotal}단어를 학습했어요. Anki가 기억이 흐려질 때 자동으로 다시 꺼내줍니다.`}
              </p>

              {queueBuckets.totalRemainingNew > 0 && (
                <button
                  type="button"
                  onClick={handleIncreaseDailyLimit}
                  className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-sm hover:opacity-95 transition"
                >
                  + {lang === 'ru' ? 'Выучить ещё 5 новых слов' : '새 단어 5개 더 외우기'}
                </button>
              )}
            </div>
          </div>
        )
      ) : (
        /* Browse All Words (Sorted Shortest → Longest) + Interval Progress Bar + Add Word */
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="shrink-0">
            <AnkiMasteryBar
              intervalsMs={vocab.map((v) => getCardIntervalMs(v.card))}
              lang={lang}
              compact
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'ru' ? 'Поиск слов...' : '러시아어, 한국어 뜻 검색...'}
                className="w-full pl-9 pr-3 py-2 rounded-xl surface text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ru' ? 'Добавить слово' : '단어 추가'}</span>
            </button>
          </div>

          {showAddForm && (
            <form
              onSubmit={handleAddCustomWord}
              className="surface rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 shrink-0"
            >
              <input
                required
                placeholder="러시아어 단어 (예: кот)"
                value={newWord.stressed}
                onChange={(e) => setNewWord({ ...newWord, stressed: e.target.value })}
                className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
              />
              <input
                required
                placeholder="한국어 뜻 (예: 고양이)"
                value={newWord.meaning}
                onChange={(e) => setNewWord({ ...newWord, meaning: e.target.value })}
                className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
              />
              <input
                placeholder="발음 힌트 (예: 꼳)"
                value={newWord.pronunciation}
                onChange={(e) => setNewWord({ ...newWord, pronunciation: e.target.value })}
                className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-500 text-white font-semibold text-sm flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                <span>저장</span>
              </button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-2.5 pr-1">
            {filteredBrowseList.map((item) => {
              const len = getCyrillicLetterCount(item.stressed);
              const deckTitle = VOCAB_DECKS.find((d) => d.id === item.deckId)?.title;
              const ivMs = getCardIntervalMs(item.card);
              const ivTier = getMasteryTierFromIntervalMs(ivMs);
              const wMsgs = msgCountByWord.get(item.id) ?? 0;
              return (
                <div
                  key={item.id}
                  className="surface rounded-2xl p-3.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <RussianText
                        text={item.stressed}
                        showStress={settings.showStress}
                        className="text-lg font-bold"
                      />
                      <span className="text-[10px] px-1.5 py-0.5 rounded surface-2 text-[var(--text-muted)]">
                        {len}자
                      </span>
                      {ivMs > 0 && (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full font-bold"
                          style={{ backgroundColor: ivTier.bg, color: ivTier.color }}
                        >
                          {formatIntervalDuration(ivMs, lang)}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                      {item.meaning} · [{item.pronunciation}] {deckTitle ? `· ${deckTitle}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setThreadTarget({
                          id: item.id,
                          label: `${item.stressed} (${item.meaning})`,
                        })
                      }
                      className={`p-2 rounded-lg surface-2 relative ${
                        wMsgs > 0 ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                      }`}
                      title="질문·편지 대화"
                    >
                      <Mail className="w-4 h-4" />
                      {wMsgs > 0 && (
                        <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] rounded-full bg-[var(--accent)] text-white text-[9px] font-bold flex items-center justify-center">
                          {wMsgs}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        playRussianWordOrTeacherAudio(
                          item.stressed,
                          item.teacherAudio,
                          settings.ttsRate
                        )
                      }
                      className={`p-2 rounded-lg surface-2 ${
                        item.teacherAudio ? 'text-emerald-400' : 'text-[var(--accent)]'
                      }`}
                    >
                      {item.teacherAudio ? (
                        <Mic className="w-4 h-4" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                    {item.isCustom && (
                      <button
                        type="button"
                        onClick={() => void db.vocab.delete(item.id)}
                        className="p-2 rounded-lg surface-2 text-rose-400"
                      >
                        <Trash2 className="w-4 h-4" />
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
        targetType="word"
        targetId={threadTarget?.id ?? ''}
        targetLabel={threadTarget?.label ?? ''}
        authorRole="student"
        uiLang={lang}
        messages={threadMessages}
        onMessageSaved={() => onTriggerSync?.()}
      />
    </div>
  );
};
