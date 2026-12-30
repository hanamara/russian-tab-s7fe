import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  List,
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
  recordActivity,
  type AppSettings,
  type VocabRecord,
} from '../db/database';
import { t } from '../i18n/translations';
import { playRussianWordOrTeacherAudio } from '../lib/audio';
import {
  createNewFsrsCard,
  getSchedulingPreview,
  isCardDue,
  Rating,
  State,
  type Card,
} from '../lib/fsrs';
import { stripStress } from '../lib/stress';
import { GenderBadge, RussianText } from '../components/RussianText';
import { SPenCanvas } from '../components/SPenCanvas';
import { ThreeStepWordStudio } from '../components/ThreeStepWordStudio';

interface VocabStudyProps {
  vocab: VocabRecord[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTriggerSync?: () => void;
}

// Ultra-friendly first 10 words for total beginners (short, high-frequency, easy to read)
const STARTER_10_IDS = [
  'gr-12', // да (네)
  'gr-13', // нет (아니요)
  'gr-1',  // приве́т (안녕)
  'gr-11', // пока́ (잘 가)
  'gr-7',  // спаси́бо (고마워)
  'pf-10', // ма́ма (엄마)
  'pf-11', // па́па (아빠)
  'pc-1',  // дом (집)
  'fc-2',  // чай (차)
  'fc-1',  // вода́ (물)
];

const DECK_DIFFICULTY_ORDER: Record<string, number> = {
  teacher: 0,
  greetings: 1,
  people_family: 2,
  food_cafe: 3,
  numbers_time: 4,
  places_city: 5,
  verbs_basic: 6,
  adjectives_basic: 7,
};

export const VocabStudy: React.FC<VocabStudyProps> = ({
  vocab,
  settings,
  onUpdateSettings,
  onTriggerSync,
}) => {
  const lang = settings.language;
  // Default to the beginner-friendly Starter 10 deck (or Teacher deck if teacher added words!)
  const hasTeacherWords = vocab.some((v) => v.addedBy === 'teacher');
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    hasTeacherWords ? 'teacher' : 'starter10'
  );
  const [viewMode, setViewMode] = useState<'3step' | 'study' | 'browse'>('3step');
  const [direction, setDirection] = useState<'ru-ko' | 'ko-ru'>('ru-ko');
  const [revealed, setRevealed] = useState(false);
  const [showCursiveGhost, setShowCursiveGhost] = useState(true);
  const [sessionReviewed, setSessionReviewed] = useState(0);

  // Browse & Custom Word Form
  const [searchQuery, setSearchQuery] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);
  const [newWord, setNewWord] = useState({
    deckId: 'greetings',
    stressed: '',
    pronunciation: '',
    meaning: '',
    gender: 'none' as Gender,
    pos: 'noun' as PartOfSpeech,
    exampleRu: '',
    exampleKo: '',
    note: '',
  });

  const sortedVocab = useMemo(() => {
    return [...vocab].sort((a, b) => {
      const aOrder = DECK_DIFFICULTY_ORDER[a.deckId] ?? 9;
      const bOrder = DECK_DIFFICULTY_ORDER[b.deckId] ?? 9;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return a.id.localeCompare(b.id, undefined, { numeric: true });
    });
  }, [vocab]);

  const deckWords = useMemo(() => {
    if (selectedDeckId === 'starter10') {
      const byId = new Map(vocab.map((v) => [v.id, v]));
      return STARTER_10_IDS.map((id) => byId.get(id)).filter((x): x is VocabRecord => Boolean(x));
    }
    if (selectedDeckId === 'teacher') {
      return sortedVocab.filter((v) => v.addedBy === 'teacher');
    }
    if (selectedDeckId === 'all') return sortedVocab;
    return sortedVocab.filter((v) => v.deckId === selectedDeckId);
  }, [vocab, sortedVocab, selectedDeckId]);

  const teacherWordCount = vocab.filter((v) => v.addedBy === 'teacher').length;

  // Keep daily flashcards bite-sized (max 10 due cards at a time so it never feels overwhelming!)
  const studyQueue = useMemo(() => {
    const due = deckWords.filter((v) => isCardDue(v.card, new Date()));
    return due
      .sort((a, b) => {
        const aIsNew = a.card.state === State.New ? 1 : 0;
        const bIsNew = b.card.state === State.New ? 1 : 0;
        if (aIsNew !== bIsNew) return aIsNew - bIsNew;
        return 0;
      })
      .slice(0, 10);
  }, [deckWords, sessionReviewed]);

  const currentCard = studyQueue[0] ?? null;

  const previews = useMemo(() => {
    if (!currentCard) return [];
    return getSchedulingPreview(currentCard.card, new Date());
  }, [currentCard]);

  // Simplified 3 beginner-friendly buttons backed by FSRS!
  const simpleButtons = useMemo(() => {
    const again = previews.find((p) => p.rating === Rating.Again);
    const hard = previews.find((p) => p.rating === Rating.Hard);
    const good = previews.find((p) => p.rating === Rating.Good);
    return [
      again && {
        ...again,
        title: lang === 'ru' ? 'Ещё раз' : '잘 모르겠어요',
        color: '#ef4444',
      },
      hard && {
        ...hard,
        title: lang === 'ru' ? 'Сомневаюсь' : '조금 헷갈려요',
        color: '#f59e0b',
      },
      good && {
        ...good,
        title: lang === 'ru' ? 'Знаю!' : '외웠어요!',
        color: '#22c55e',
      },
    ].filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [previews, lang]);

  const handleGrade = async (nextCard: Card) => {
    if (!currentCard) return;
    await db.vocab.update(currentCard.id, { card: nextCard });
    await recordActivity({ reviewsCount: 1 });
    setRevealed(false);
    setSessionReviewed((n) => n + 1);
    onTriggerSync?.();
  };

  const filteredBrowseList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return deckWords;
    return deckWords.filter(
      (v) =>
        stripStress(v.stressed).toLowerCase().includes(q) ||
        v.meaning.toLowerCase().includes(q) ||
        v.pronunciation.toLowerCase().includes(q)
    );
  }, [deckWords, searchQuery]);

  const handleAddCustomWord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWord.stressed.trim() || !newWord.meaning.trim()) return;
    const record: VocabRecord = {
      id: `custom-${Date.now()}`,
      deckId: newWord.deckId,
      stressed: newWord.stressed.trim(),
      pronunciation: newWord.pronunciation.trim() || '직접 입력',
      meaning: newWord.meaning.trim(),
      gender: newWord.gender,
      pos: newWord.pos,
      note: newWord.note.trim() || undefined,
      exampleRu: newWord.exampleRu.trim() || newWord.stressed.trim(),
      exampleKo: newWord.exampleKo.trim() || newWord.meaning.trim(),
      isCustom: true,
      addedBy: 'student',
      masteryStep: 1,
      card: createNewFsrsCard(new Date()),
    };
    await db.vocab.add(record);
    setNewWord({
      deckId: 'greetings',
      stressed: '',
      pronunciation: '',
      meaning: '',
      gender: 'none',
      pos: 'noun',
      exampleRu: '',
      exampleKo: '',
      note: '',
    });
    setShowAddForm(false);
    onTriggerSync?.();
  };

  const handleDeleteCustom = async (id: string) => {
    await db.vocab.delete(id);
  };

  const canvasGhostText =
    currentCard && showCursiveGhost && (direction === 'ru-ko' || revealed)
      ? stripStress(currentCard.stressed)
      : '';

  return (
    <div className="h-full flex flex-col p-3 lg:p-5 gap-3 overflow-hidden">
      {/* Clean Top Bar: Compact Deck Selector + 3 Simple Mode Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setSelectedDeckId('starter10');
              setRevealed(false);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              selectedDeckId === 'starter10'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'surface text-amber-400 border-amber-500/35'
            }`}
          >
            ⭐ {lang === 'ru' ? 'Первые 10 слов' : '왕초보 10단어'}
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedDeckId('teacher');
              setRevealed(false);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              selectedDeckId === 'teacher'
                ? 'bg-emerald-500 text-white shadow-xs'
                : 'surface text-emerald-400 border-emerald-500/35'
            }`}
          >
            👩‍🏫 {t(lang, 'teacherDeckTitle')} ({teacherWordCount})
          </button>

          {/* Theme Deck Dropdown so the top bar stays clean and uncluttered */}
          <select
            value={
              selectedDeckId === 'starter10' || selectedDeckId === 'teacher'
                ? ''
                : selectedDeckId
            }
            onChange={(e) => {
              if (e.target.value) {
                setSelectedDeckId(e.target.value);
                setRevealed(false);
              }
            }}
            className="px-3 py-1.5 rounded-xl surface text-xs font-semibold outline-none cursor-pointer"
          >
            <option value="">{lang === 'ru' ? '📚 Другие темы...' : '📚 주제별 덱 선택...'}</option>
            {VOCAB_DECKS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title} ({d.russianTitle})
              </option>
            ))}
            <option value="all">{lang === 'ru' ? 'Все слова' : '전체 단어 보기'}</option>
          </select>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center gap-1.5">
          {viewMode === 'study' && (
            <button
              type="button"
              onClick={() => {
                setDirection((d) => (d === 'ru-ko' ? 'ko-ru' : 'ru-ko'));
                setRevealed(false);
              }}
              className="px-2.5 py-1.5 rounded-xl surface text-xs font-semibold text-[var(--text-secondary)]"
            >
              {direction === 'ru-ko' ? '🇷🇺 → 🇰🇷' : '🇰🇷 → 🇷🇺'}
            </button>
          )}
          <div className="flex items-center gap-1 surface p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('3step')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                viewMode === '3step' ? 'bg-emerald-500 text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              <span>{t(lang, 'vocabMode3Step')}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('study')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                viewMode === 'study' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{lang === 'ru' ? 'Карточки' : '빠른 카드'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('browse')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                viewMode === 'browse' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>{t(lang, 'vocabModeBrowse')}</span>
            </button>
          </div>
        </div>
      </div>

      {viewMode === '3step' ? (
        <ThreeStepWordStudio
          words={deckWords}
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onTriggerSync={onTriggerSync}
        />
      ) : viewMode === 'study' ? (
        currentCard ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            {/* LEFT PANE (6/12): Simple Friendly Flashcard */}
            <div className="lg:col-span-6 surface rounded-2xl p-5 lg:p-6 flex flex-col justify-between gap-4 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2">
                  <GenderBadge gender={currentCard.gender} />
                  {currentCard.addedBy === 'teacher' && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold">
                      👩‍🏫 {t(lang, 'teacherDeckTitle')}
                    </span>
                  )}
                </div>
                <span className="font-semibold">
                  {lang === 'ru'
                    ? `В этой сессии: ${studyQueue.length}`
                    : `이번 묶음 남은 카드: ${studyQueue.length}장`}
                </span>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center text-center py-3 space-y-4">
                {direction === 'ru-ko' ? (
                  <>
                    <div className="space-y-1.5">
                      <RussianText
                        text={currentCard.stressed}
                        showStress={settings.showStress}
                        className="text-4xl lg:text-5xl font-bold tracking-tight block"
                      />
                      <div className="text-base text-[var(--accent)] font-medium">
                        [{currentCard.pronunciation}]
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          playRussianWordOrTeacherAudio(
                            currentCard.stressed,
                            currentCard.teacherAudio,
                            settings.ttsRate
                          )
                        }
                        className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold active:scale-95 transition ${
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
                            0.65
                          )
                        }
                        className="px-3 py-2 rounded-xl surface-2 text-xs font-medium text-[var(--text-secondary)]"
                      >
                        0.65x
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-3xl lg:text-4xl font-bold">{currentCard.meaning}</div>
                    {!revealed && (
                      <button
                        type="button"
                        onClick={() =>
                          playRussianWordOrTeacherAudio(
                            currentCard.stressed,
                            currentCard.teacherAudio,
                            settings.ttsRate
                          )
                        }
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl surface-2 text-xs text-[var(--text-secondary)]"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>{lang === 'ru' ? 'Подсказка (звук)' : '소리 힌트 듣기'}</span>
                      </button>
                    )}
                  </>
                )}

                {revealed && (
                  <div className="w-full pt-4 mt-2 border-t border-[var(--border-subtle)] space-y-3 text-left">
                    <div className="text-center">
                      <div className="text-2xl font-bold">
                        {direction === 'ko-ru' ? (
                          <RussianText text={currentCard.stressed} showStress={settings.showStress} />
                        ) : (
                          currentCard.meaning
                        )}
                      </div>
                      <div className="font-cursive-ru text-2xl text-[var(--text-secondary)] mt-0.5">
                        {stripStress(currentCard.stressed)}
                      </div>
                    </div>

                    {currentCard.note && (
                      <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-xs">
                        💡 {currentCard.note}
                      </div>
                    )}

                    <div className="surface-2 rounded-xl p-3.5 flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <RussianText
                          text={currentCard.exampleRu}
                          showStress={settings.showStress}
                          className="text-sm font-medium block"
                        />
                        <div className="text-xs text-[var(--text-secondary)]">
                          {currentCard.exampleKo}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          playRussianWordOrTeacherAudio(currentCard.exampleRu, undefined, settings.ttsRate)
                        }
                        className="p-2 rounded-lg bg-[var(--bg-surface)] text-[var(--accent)] shrink-0"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2">
                {!revealed ? (
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-base shadow-sm"
                  >
                    {lang === 'ru' ? 'Показать ответ' : '뜻 · 예문 확인하기'}
                  </button>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5">
                    {simpleButtons.map((btn) => (
                      <button
                        key={btn.rating}
                        type="button"
                        onClick={() => handleGrade(btn.nextCard)}
                        className="py-3 px-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:brightness-110 active:scale-95 transition flex flex-col items-center gap-0.5"
                      >
                        <span className="text-sm font-bold" style={{ color: btn.color }}>
                          {btn.title}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {btn.intervalLabel}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT PANE (6/12): S Pen Scratchpad */}
            <div className="lg:col-span-6 flex flex-col gap-2 min-h-[280px]">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  ✍️ {lang === 'ru' ? 'Поле S Pen' : 'S펜 단어 연습장'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCursiveGhost((g) => !g)}
                  className="flex items-center gap-1 text-xs text-[var(--text-secondary)]"
                >
                  {showCursiveGhost ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{showCursiveGhost ? '본보기 ON' : '본보기 OFF'}</span>
                </button>
              </div>
              <div className="flex-1 min-h-0">
                <SPenCanvas
                  ghostText={canvasGhostText}
                  ghostCursive
                  ghostFontSize={76}
                  spenOnlyMode={settings.spenOnlyMode}
                  onToggleSpenOnly={(v) => onUpdateSettings({ spenOnlyMode: v })}
                  showGuides={settings.showPropisiGuides}
                  onToggleGuides={(v) => onUpdateSettings({ showPropisiGuides: v })}
                  ghostOpacity={0.18}
                  resetKey={currentCard.id}
                  compact
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center">
            <div className="surface rounded-3xl p-8 max-w-md text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h2 className="text-xl font-bold">
                {lang === 'ru' ? 'Молоде́ц! Всё повторено 🎉' : 'Молоде́ц! 이 덱 복습 완료 🎉'}
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                {selectedDeckId === 'teacher' && teacherWordCount === 0
                  ? '아직 선생님이 추가한 단어가 없어요. 왕초보 10단어부터 가볍게 시작해 보세요!'
                  : '다른 주제 덱을 고르거나 3단계 마스터에서 발음·철자까지 정복해 보세요!'}
              </p>
              <div className="flex justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedDeckId('starter10')}
                  className="px-4 py-2 rounded-xl bg-amber-500 text-white text-xs font-bold"
                >
                  ⭐ 왕초보 10단어
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('3step')}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                >
                  3단계 마스터
                </button>
              </div>
            </div>
          </div>
        )
      ) : (
        /* Browse & Add Word */
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'ru' ? 'Поиск слов...' : '러시아어, 뜻, 발음 검색...'}
                className="w-full pl-9 pr-3 py-2 rounded-xl surface text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold"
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
                placeholder="러시아어 단어 (예: кни́га)"
                value={newWord.stressed}
                onChange={(e) => setNewWord({ ...newWord, stressed: e.target.value })}
                className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
              />
              <input
                required
                placeholder="한국어 뜻 (예: 책)"
                value={newWord.meaning}
                onChange={(e) => setNewWord({ ...newWord, meaning: e.target.value })}
                className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
              />
              <input
                placeholder="발음 힌트 (예: 끄니가)"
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

          <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pr-1">
            {filteredBrowseList.map((item) => (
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
                    <GenderBadge gender={item.gender} showKorean={false} />
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                    {item.meaning} · [{item.pronunciation}]
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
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
                      onClick={() => handleDeleteCustom(item.id)}
                      className="p-2 rounded-lg surface-2 text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
