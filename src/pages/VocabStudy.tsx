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

export const VocabStudy: React.FC<VocabStudyProps> = ({
  vocab,
  settings,
  onUpdateSettings,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');
  const [viewMode, setViewMode] = useState<'study' | '3step' | 'browse'>('study');
  const [direction, setDirection] = useState<'ru-ko' | 'ko-ru'>('ru-ko');
  const [revealed, setRevealed] = useState(false);
  const [showCursiveGhost, setShowCursiveGhost] = useState(true);
  const [sessionReviewed, setSessionReviewed] = useState(0);

  // Browse & Custom Word Form state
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

  const now = new Date();

  const deckStats = useMemo(() => {
    const map = new Map<string, { total: number; due: number }>();
    let allDue = 0;
    let teacherTotal = 0;
    let teacherDue = 0;
    for (const v of vocab) {
      const curr = map.get(v.deckId) ?? { total: 0, due: 0 };
      curr.total++;
      const due = isCardDue(v.card, now);
      if (due) {
        curr.due++;
        allDue++;
      }
      if (v.addedBy === 'teacher') {
        teacherTotal++;
        if (due) teacherDue++;
      }
      map.set(v.deckId, curr);
    }
    map.set('all', { total: vocab.length, due: allDue });
    map.set('teacher', { total: teacherTotal, due: teacherDue });
    return map;
  }, [vocab, sessionReviewed]);

  const deckWords = useMemo(() => {
    if (selectedDeckId === 'all') return vocab;
    if (selectedDeckId === 'teacher') return vocab.filter((v) => v.addedBy === 'teacher');
    return vocab.filter((v) => v.deckId === selectedDeckId);
  }, [vocab, selectedDeckId]);

  const studyQueue = useMemo(() => {
    const due = deckWords.filter((v) => isCardDue(v.card, new Date()));
    return due.sort((a, b) => {
      const aIsNew = a.card.state === State.New ? 1 : 0;
      const bIsNew = b.card.state === State.New ? 1 : 0;
      if (aIsNew !== bIsNew) return aIsNew - bIsNew;
      return new Date(a.card.due).getTime() - new Date(b.card.due).getTime();
    });
  }, [deckWords, sessionReviewed]);

  const currentCard = studyQueue[0] ?? null;

  const previews = useMemo(() => {
    if (!currentCard) return [];
    return getSchedulingPreview(currentCard.card, new Date());
  }, [currentCard]);

  const handleGrade = async (nextCard: Card) => {
    if (!currentCard) return;
    await db.vocab.update(currentCard.id, { card: nextCard });
    await recordActivity({ reviewsCount: 1 });
    setRevealed(false);
    setSessionReviewed((n) => n + 1);
    onTriggerSync?.();
  };

  const filteredBrowseList = useMemo(() => {
    const base = deckWords;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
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
      card: createNewFsrsCard(new Date()),
    };
    await db.vocab.add(record);
    setNewWord({
      deckId: selectedDeckId === 'all' ? 'greetings' : selectedDeckId,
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
  };

  const handleDeleteCustom = async (id: string) => {
    await db.vocab.delete(id);
  };

  // Ghost text for S Pen canvas: hide in ko->ru mode until revealed so you test memory!
  const canvasGhostText =
    currentCard && showCursiveGhost && (direction === 'ru-ko' || revealed)
      ? stripStress(currentCard.stressed)
      : '';

  return (
    <div className="h-full flex flex-col p-3 lg:p-5 gap-3 overflow-hidden">
      {/* Top Deck Bar + Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
          <button
            type="button"
            onClick={() => {
              setSelectedDeckId('all');
              setRevealed(false);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition ${
              selectedDeckId === 'all'
                ? 'bg-[var(--accent)] text-white'
                : 'surface text-[var(--text-secondary)]'
            }`}
          >
            <span>{lang === 'ru' ? 'Все' : '전체'}</span>
            <span className="opacity-80">({deckStats.get('all')?.due ?? 0})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedDeckId('teacher');
              setRevealed(false);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition ${
              selectedDeckId === 'teacher'
                ? 'bg-emerald-500 text-white'
                : 'surface border-emerald-500/35 text-emerald-400'
            }`}
          >
            <span>👩‍🏫 {t(lang, 'teacherDeckTitle')}</span>
            <span className="opacity-85">({deckStats.get('teacher')?.total ?? 0})</span>
          </button>

          {VOCAB_DECKS.map((deck) => {
            const st = deckStats.get(deck.id) ?? { total: 0, due: 0 };
            const active = selectedDeckId === deck.id;
            return (
              <button
                key={deck.id}
                type="button"
                onClick={() => {
                  setSelectedDeckId(deck.id);
                  setRevealed(false);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition ${
                  active
                    ? 'bg-[var(--accent)] text-white'
                    : 'surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{deck.title}</span>
                {st.due > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                      active ? 'bg-white/25 text-white' : 'bg-rose-500/15 text-rose-400'
                    }`}
                  >
                    {st.due}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {viewMode === 'study' && (
            <button
              type="button"
              onClick={() => {
                setDirection((d) => (d === 'ru-ko' ? 'ko-ru' : 'ru-ko'));
                setRevealed(false);
              }}
              className="px-3 py-1.5 rounded-xl surface text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--accent)]"
              title="학습 방향 전환"
            >
              {direction === 'ru-ko' ? '🇷🇺 → 🇰🇷 읽기' : '🇰🇷 → 🇷🇺 쓰기 암기'}
            </button>
          )}
          <div className="flex items-center gap-1 surface p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('study')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                viewMode === 'study' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{t(lang, 'vocabModeFsrs')}</span>
            </button>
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
          /* Tab S7 FE Split Pane: Left Flashcard | Right S Pen Writing Pad */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            {/* LEFT PANE (6/12): FSRS Flashcard */}
            <div className="lg:col-span-6 surface rounded-2xl p-5 lg:p-6 flex flex-col justify-between gap-4 overflow-y-auto">
              {/* Top Meta */}
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full surface-2 font-medium">
                    {VOCAB_DECKS.find((d) => d.id === currentCard.deckId)?.title ?? '단어'}
                  </span>
                  <GenderBadge gender={currentCard.gender} />
                  {currentCard.card.state === State.New && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-semibold">
                      새 단어
                    </span>
                  )}
                </div>
                <span className="font-medium">남은 복습: {studyQueue.length}장</span>
              </div>

              {/* Card Main Content */}
              <div className="flex-1 flex flex-col items-center justify-center text-center py-3 space-y-4">
                {direction === 'ru-ko' ? (
                  <>
                    <div className="space-y-1.5">
                      <RussianText
                        text={currentCard.stressed}
                        showStress={settings.showStress}
                        className="text-4xl lg:text-5xl font-bold tracking-tight block"
                      />
                      <div className="font-cursive-ru text-3xl text-[var(--text-secondary)]">
                        {stripStress(currentCard.stressed)}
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
                        className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold hover:opacity-90 active:scale-95 transition ${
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
                        className="px-3 py-2 rounded-xl surface-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        0.65x
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-xs text-[var(--text-secondary)]">
                      우측 S펜 패드에 러시아어로 써본 뒤 정답을 확인하세요
                    </div>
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
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl surface-2 text-xs text-[var(--text-secondary)] hover:text-[var(--accent)]"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>소리 힌트 듣기</span>
                      </button>
                    )}
                  </>
                )}

                {/* Revealed Back Side */}
                {revealed && (
                  <div className="w-full pt-4 mt-2 border-t border-[var(--border-subtle)] space-y-3 text-left">
                    {direction === 'ko-ru' ? (
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div>
                          <RussianText
                            text={currentCard.stressed}
                            showStress={settings.showStress}
                            className="text-3xl font-bold"
                          />
                          <span className="ml-3 text-sm text-[var(--text-secondary)]">
                            [{currentCard.pronunciation}]
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            playRussianWordOrTeacherAudio(
                              currentCard.stressed,
                              currentCard.teacherAudio,
                              settings.ttsRate
                            )
                          }
                          className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"
                        >
                          <Volume2 className="w-5 h-5" />
                        </button>
                      </div>
                    ) : (
                      <div className="text-center">
                        <div className="text-2xl font-bold text-[var(--text-primary)]">
                          {currentCard.meaning}
                        </div>
                        <div className="text-sm text-[var(--text-secondary)] mt-0.5">
                          발음: [{currentCard.pronunciation}]
                        </div>
                      </div>
                    )}

                    {currentCard.note && (
                      <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-xs leading-relaxed">
                        💡 {currentCard.note}
                      </div>
                    )}

                    <div className="surface-2 rounded-xl p-3.5 flex items-start justify-between gap-3">
                      <div className="space-y-1">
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
                          playRussianWordOrTeacherAudio(currentCard.exampleRu, undefined, settings.ttsRate)
                        }
                        className="p-2 rounded-lg bg-[var(--bg-surface)] text-[var(--accent)] shrink-0"
                        title="예문 듣기"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Bottom Action: Flip or FSRS Grade */}
              <div className="pt-2">
                {!revealed ? (
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-base shadow-sm hover:opacity-95 active:scale-[0.99] transition"
                  >
                    정답 및 예문 보기
                  </button>
                ) : (
                  <div className="grid grid-cols-4 gap-2">
                    {previews.map((p) => (
                      <button
                        key={p.rating}
                        type="button"
                        onClick={() => handleGrade(p.nextCard)}
                        className="py-3 px-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:brightness-110 active:scale-95 transition flex flex-col items-center gap-0.5"
                      >
                        <span className="text-sm font-bold" style={{ color: p.color }}>
                          {p.label}
                        </span>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {p.intervalLabel}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT PANE (6/12): S Pen Practice Scratchpad */}
            <div className="lg:col-span-6 flex flex-col gap-2 min-h-[300px]">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  ✍️ S펜 단어 필기 연습장
                </span>
                <button
                  type="button"
                  onClick={() => setShowCursiveGhost((g) => !g)}
                  className="flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--accent)]"
                >
                  {showCursiveGhost ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{showCursiveGhost ? '필기체 본보기 ON' : '필기체 본보기 OFF'}</span>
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
                  placeholderHint="단어를 소리 내어 읽으며 S펜으로 직접 써보세요!"
                />
              </div>
            </div>
          </div>
        ) : (
          /* All caught up! */
          <div className="flex-1 flex items-center justify-center">
            <div className="surface rounded-3xl p-8 max-w-md text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h2 className="text-xl font-bold">Молоде́ц! 오늘의 복습 완료 🎉</h2>
              <p className="text-sm text-[var(--text-secondary)]">
                선택한 덱의 복습 예정 카드를 모두 끝냈어요. FSRS 알고리즘이 기억이 흐려질 시점에 다시 띄워드립니다.
              </p>
              <div className="flex justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedDeckId('all')}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold"
                >
                  전체 덱 확인
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('browse')}
                  className="px-4 py-2 rounded-xl surface-2 text-xs font-semibold"
                >
                  새 단어 추가하기
                </button>
              </div>
            </div>
          </div>
        )
      ) : (
        /* Browse & Custom Word Manager */
        <div className="flex-1 min-h-0 flex flex-col gap-3 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="러시아어, 한국어 뜻, 발음 검색..."
                className="w-full pl-9 pr-3 py-2 rounded-xl surface text-sm outline-none focus:border-[var(--accent)]"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              <span>나만의 단어 추가</span>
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
              <div className="flex gap-2">
                <select
                  value={newWord.gender}
                  onChange={(e) => setNewWord({ ...newWord, gender: e.target.value as Gender })}
                  className="flex-1 px-2.5 py-2 rounded-xl surface-2 text-xs outline-none"
                >
                  <option value="none">성별 없음</option>
                  <option value="m">남성 (м.)</option>
                  <option value="f">여성 (ж.)</option>
                  <option value="n">중성 (ср.)</option>
                  <option value="pl">복수 (мн.)</option>
                </select>
                <select
                  value={newWord.deckId}
                  onChange={(e) => setNewWord({ ...newWord, deckId: e.target.value })}
                  className="flex-1 px-2.5 py-2 rounded-xl surface-2 text-xs outline-none"
                >
                  {VOCAB_DECKS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
              </div>
              <input
                placeholder="예문 (러시아어, 선택)"
                value={newWord.exampleRu}
                onChange={(e) => setNewWord({ ...newWord, exampleRu: e.target.value })}
                className="px-3 py-2 rounded-xl surface-2 text-sm outline-none sm:col-span-2"
              />
              <input
                placeholder="예문 해석 (선택)"
                value={newWord.exampleKo}
                onChange={(e) => setNewWord({ ...newWord, exampleKo: e.target.value })}
                className="px-3 py-2 rounded-xl surface-2 text-sm outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-500 text-white font-semibold text-sm flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" />
                <span>단어장에 저장</span>
              </button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pr-1">
            {filteredBrowseList.map((item) => (
              <div
                key={item.id}
                className="surface rounded-2xl p-3.5 flex flex-col justify-between gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <RussianText
                        text={item.stressed}
                        showStress={settings.showStress}
                        className="text-lg font-bold"
                      />
                      <GenderBadge gender={item.gender} showKorean={false} />
                    </div>
                    <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {item.meaning} · [{item.pronunciation}]
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        playRussianWordOrTeacherAudio(
                          item.stressed,
                          item.teacherAudio,
                          settings.ttsRate
                        )
                      }
                      className={`p-1.5 rounded-lg surface-2 ${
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
                        className="p-1.5 rounded-lg surface-2 text-rose-400"
                        title="삭제"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-[11px] text-[var(--text-muted)] line-clamp-1">
                  {stripStress(item.exampleRu)} — {item.exampleKo}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
