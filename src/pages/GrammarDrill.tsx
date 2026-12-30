import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Keyboard,
  ListChecks,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  CASE_DRILLS,
  GENDER_DRILLS,
  VERB_DRILLS,
  type CaseType,
  type DrillCategory,
} from '../data/grammar';
import { recordActivity, recordGrammarAttempt, type AppSettings } from '../db/database';
import { normalizeRussianInput, stripStress } from '../lib/stress';
import { speakRussian } from '../lib/tts';
import { GenderBadge, RussianText } from '../components/RussianText';
import { RussianKeyboard } from '../components/RussianKeyboard';
import { SPenCanvas } from '../components/SPenCanvas';

interface GrammarDrillProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenCheatSheet: () => void;
  onTriggerSync?: () => void;
}

const CASE_FILTERS: { id: CaseType | 'all'; label: string }[] = [
  { id: 'all', label: '전체 6격' },
  { id: 'prepositional', label: '전치격 (어디에)' },
  { id: 'accusative', label: '대격 (~을/를)' },
  { id: 'genitive', label: '생격 (нет ~)' },
  { id: 'dative', label: '여격 (~에게)' },
  { id: 'instrumental', label: '조격 (~와 함께)' },
];

export const GrammarDrill: React.FC<GrammarDrillProps> = ({
  settings,
  onUpdateSettings,
  onOpenCheatSheet,
  onTriggerSync,
}) => {
  const [category, setCategory] = useState<DrillCategory>('gender');
  const [caseFilter, setCaseFilter] = useState<CaseType | 'all'>('all');
  const [inputMode, setInputMode] = useState<'choices' | 'typing'>('choices');

  const [index, setIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [typedAnswer, setTypedAnswer] = useState('');
  const [score, setScore] = useState({ correct: 0, total: 0 });

  const filteredCases = useMemo(() => {
    if (caseFilter === 'all') return CASE_DRILLS;
    return CASE_DRILLS.filter((c) => c.caseType === caseFilter);
  }, [caseFilter]);

  const currentGender = GENDER_DRILLS[index % GENDER_DRILLS.length];
  const currentCase = filteredCases[index % filteredCases.length] ?? CASE_DRILLS[0];
  const currentVerb = VERB_DRILLS[index % VERB_DRILLS.length];

  const expectedAnswer =
    category === 'gender'
      ? currentGender.answer
      : category === 'cases'
        ? currentCase.answer
        : currentVerb.answer;

  const isCorrect =
    selectedAnswer !== null &&
    (category === 'gender'
      ? selectedAnswer === expectedAnswer
      : normalizeRussianInput(selectedAnswer) === normalizeRussianInput(expectedAnswer));

  const switchCategory = (next: DrillCategory) => {
    setCategory(next);
    setIndex(0);
    setSelectedAnswer(null);
    setTypedAnswer('');
  };

  const submitAnswer = async (val: string) => {
    if (selectedAnswer !== null) return;
    setSelectedAnswer(val);
    const ok =
      category === 'gender'
        ? val === expectedAnswer
        : normalizeRussianInput(val) === normalizeRussianInput(expectedAnswer);

    setScore((s) => ({
      correct: s.correct + (ok ? 1 : 0),
      total: s.total + 1,
    }));
    await recordActivity({ grammarSolved: 1 });
    await recordGrammarAttempt(category, ok);
    onTriggerSync?.();
  };

  const nextQuestion = () => {
    setSelectedAnswer(null);
    setTypedAnswer('');
    setIndex((i) => i + 1);
  };

  const fullSentenceForAudio =
    category === 'gender'
      ? currentGender.word
      : category === 'cases'
        ? `${currentCase.sentenceBefore}${currentCase.answer}${currentCase.sentenceAfter}`
        : `${currentVerb.pronoun} ${currentVerb.answer}${currentVerb.sentenceAfter}`;

  const canvasGhost =
    selectedAnswer !== null
      ? category === 'gender'
        ? stripStress(currentGender.word)
        : stripStress(expectedAnswer)
      : '';

  return (
    <div className="h-full flex flex-col p-3 lg:p-5 gap-3 overflow-hidden">
      {/* Top Category Tabs + Score + Cheat Sheet button */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'gender', label: 'Step 0 · 명사 성별 판별' },
            { id: 'cases', label: 'Step 1 · 6격 변화 드릴' },
            { id: 'verbs', label: 'Step 2 · 동사 현재변화' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchCategory(tab.id as DrillCategory)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                category === tab.id
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {category !== 'gender' && (
            <div className="flex items-center gap-1 surface p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setInputMode('choices')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  inputMode === 'choices' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>객관식</span>
              </button>
              <button
                type="button"
                onClick={() => setInputMode('typing')}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  inputMode === 'typing' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>직접 입력</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenCheatSheet}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>문법표 펼치기</span>
          </button>

          <span className="text-xs font-semibold text-[var(--text-secondary)] px-2">
            {score.correct} / {score.total}
          </span>
        </div>
      </div>

      {/* Case Sub-filter */}
      {category === 'cases' && (
        <div className="flex items-center gap-1.5 overflow-x-auto shrink-0 pb-0.5">
          {CASE_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setCaseFilter(f.id);
                setIndex(0);
                setSelectedAnswer(null);
                setTypedAnswer('');
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                caseFilter === f.id
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                  : 'surface-2 text-[var(--text-secondary)]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Split Workspace (Left Drill | Right S Pen Scratchpad) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* LEFT PANE (6/12) */}
        <div className="lg:col-span-6 surface rounded-2xl p-5 flex flex-col justify-between gap-4 overflow-y-auto">
          {/* Prompt Block */}
          <div className="space-y-4">
            {category === 'gender' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full surface-2 text-[var(--text-secondary)]">
                    명사 성별 판별 #{(index % GENDER_DRILLS.length) + 1} / {GENDER_DRILLS.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakRussian(currentGender.word, settings.ttsRate)}
                    className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="text-center py-5 space-y-2">
                  <div className="text-xs text-[var(--text-secondary)]">
                    이 명사의 성별(남성 · 여성 · 중성)은 무엇일까요?
                  </div>
                  <RussianText
                    text={currentGender.word}
                    showStress={settings.showStress}
                    className="text-5xl font-bold block"
                  />
                  <div className="text-base text-[var(--text-secondary)]">{currentGender.meaning}</div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'm', title: '남성 (м.)', hint: '자음 / -й', color: '#60a5fa' },
                      { id: 'f', title: '여성 (ж.)', hint: '-а / -я', color: '#fb7185' },
                      { id: 'n', title: '중성 (ср.)', hint: '-о / -е / -мя', color: '#34d399' },
                    ] as const
                  ).map((opt) => {
                    const isAns = opt.id === currentGender.answer;
                    const isPicked = selectedAnswer === opt.id;
                    let cls = 'surface-2 hover:border-[var(--accent)]';
                    if (selectedAnswer) {
                      if (isAns) cls = 'bg-emerald-500/20 border-emerald-500';
                      else if (isPicked) cls = 'bg-rose-500/20 border-rose-500';
                      else cls = 'surface-2 opacity-40';
                    }
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => submitAnswer(opt.id)}
                        className={`py-4 px-3 rounded-2xl border transition flex flex-col items-center gap-1 ${cls}`}
                      >
                        <span className="text-base font-bold" style={{ color: opt.color }}>
                          {opt.title}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)]">{opt.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {category === 'cases' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400">
                      {currentCase.caseNameKo}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      원형: <strong className="font-cyrillic text-[var(--text-primary)]">{currentCase.baseWord}</strong>
                    </span>
                    <GenderBadge gender={currentCase.baseGender} />
                  </div>
                  <button
                    type="button"
                    onClick={() => speakRussian(fullSentenceForAudio, settings.ttsRate)}
                    className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] shrink-0"
                    title="완성 문장 발음 듣기"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="surface-2 rounded-2xl p-5 text-center space-y-2">
                  <div className="text-2xl lg:text-3xl font-cyrillic font-bold leading-snug">
                    <RussianText text={currentCase.sentenceBefore} showStress={settings.showStress} />
                    <span className="inline-block min-w-[110px] mx-1 px-3 py-0.5 rounded-xl border-b-2 border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]">
                      {selectedAnswer
                        ? settings.showStress
                          ? currentCase.answer
                          : stripStress(currentCase.answer)
                        : typedAnswer || '____'}
                    </span>
                    <RussianText text={currentCase.sentenceAfter} showStress={settings.showStress} />
                  </div>
                  <div className="text-sm text-[var(--text-secondary)]">{currentCase.translation}</div>
                </div>
              </>
            )}

            {category === 'verbs' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-400">
                      {currentVerb.group}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      원형:{' '}
                      <strong className="font-cyrillic text-[var(--text-primary)]">
                        {currentVerb.infinitive}
                      </strong>{' '}
                      ({currentVerb.meaning})
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakRussian(fullSentenceForAudio, settings.ttsRate)}
                    className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] shrink-0"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="surface-2 rounded-2xl p-5 text-center space-y-2">
                  <div className="text-2xl lg:text-3xl font-cyrillic font-bold leading-snug">
                    <span className="text-[var(--text-primary)]">{currentVerb.pronoun} </span>
                    <span className="inline-block min-w-[110px] mx-1 px-3 py-0.5 rounded-xl border-b-2 border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]">
                      {selectedAnswer
                        ? settings.showStress
                          ? currentVerb.answer
                          : stripStress(currentVerb.answer)
                        : typedAnswer || '____'}
                    </span>
                    <RussianText text={currentVerb.sentenceAfter} showStress={settings.showStress} />
                  </div>
                  <div className="text-sm text-[var(--text-secondary)]">{currentVerb.translation}</div>
                </div>
              </>
            )}

            {/* Answer Controls for Cases & Verbs */}
            {category !== 'gender' && (
              inputMode === 'choices' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  {(category === 'cases' ? currentCase.options : currentVerb.options).map((opt) => {
                    const isAns = normalizeRussianInput(opt) === normalizeRussianInput(expectedAnswer);
                    const isPicked = selectedAnswer === opt;
                    let cls = 'surface-2 hover:border-[var(--accent)]';
                    if (selectedAnswer) {
                      if (isAns) cls = 'bg-emerald-500/20 border-emerald-500 text-emerald-400';
                      else if (isPicked) cls = 'bg-rose-500/20 border-rose-500 text-rose-400';
                      else cls = 'surface-2 opacity-40';
                    }
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => submitAnswer(opt)}
                        className={`py-3.5 px-4 rounded-2xl border font-cyrillic text-lg font-semibold transition ${cls}`}
                      >
                        <RussianText text={opt} showStress={settings.showStress} highlightStress={false} />
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={typedAnswer}
                      onChange={(e) => setTypedAnswer(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && typedAnswer.trim()) {
                          void submitAnswer(typedAnswer);
                        }
                      }}
                      placeholder="러시아어 변화형을 입력하세요..."
                      className="flex-1 px-4 py-2.5 rounded-xl surface-2 font-cyrillic text-base outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      type="button"
                      disabled={!typedAnswer.trim() || selectedAnswer !== null}
                      onClick={() => submitAnswer(typedAnswer)}
                      className="px-5 py-2.5 rounded-xl bg-[var(--accent)] text-white font-semibold text-sm disabled:opacity-40"
                    >
                      확인
                    </button>
                  </div>
                  <RussianKeyboard
                    onKey={(ch) => setTypedAnswer((t) => t + ch)}
                    onBackspace={() => setTypedAnswer((t) => t.slice(0, -1))}
                    onClear={() => setTypedAnswer('')}
                  />
                </div>
              )
            )}
          </div>

          {/* Feedback & Explanation Footer */}
          {selectedAnswer !== null && (
            <div
              className={`rounded-2xl p-4 border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                isCorrect
                  ? 'bg-emerald-500/12 border-emerald-500/35'
                  : 'bg-rose-500/12 border-rose-500/35'
              }`}
            >
              <div className="flex items-start gap-2.5 text-xs leading-relaxed">
                {isCorrect ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <div className="font-bold text-sm mb-0.5">
                    {isCorrect ? '정답입니다! Отли́чно!' : `정답: ${expectedAnswer === 'm' ? '남성 (м.)' : expectedAnswer === 'f' ? '여성 (ж.)' : expectedAnswer === 'n' ? '중성 (ср.)' : expectedAnswer}`}
                  </div>
                  <div className="text-[var(--text-secondary)]">
                    {category === 'gender'
                      ? currentGender.rule
                      : category === 'cases'
                        ? currentCase.explanation
                        : currentVerb.explanation}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={nextQuestion}
                className="flex items-center gap-1 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs font-bold shrink-0"
              >
                <span>다음 문제</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* RIGHT PANE (6/12): S Pen Scratchpad */}
        <div className="lg:col-span-6 flex flex-col gap-2 min-h-[280px]">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              ✍️ S펜 문법 필기장 (직접 어미를 써보며 암기!)
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              정답 확인 후 본보기가 자동 표시됩니다
            </span>
          </div>
          <div className="flex-1 min-h-0">
            <SPenCanvas
              ghostText={canvasGhost}
              ghostCursive
              ghostFontSize={76}
              spenOnlyMode={settings.spenOnlyMode}
              onToggleSpenOnly={(v) => onUpdateSettings({ spenOnlyMode: v })}
              showGuides={settings.showPropisiGuides}
              onToggleGuides={(v) => onUpdateSettings({ showPropisiGuides: v })}
              ghostOpacity={0.2}
              resetKey={`${category}-${caseFilter}-${index}`}
              compact
              placeholderHint="문장의 변화된 어미를 S펜으로 직접 써보세요!"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
