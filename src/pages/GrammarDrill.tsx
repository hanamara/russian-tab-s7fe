import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Lightbulb,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  CASE_DRILLS,
  GENDER_DRILLS,
  VERB_DRILLS,
  type DrillCategory,
} from '../data/grammar';
import { recordActivity, recordGrammarAttempt, type AppSettings } from '../db/database';
import { useDeviceInputProfile } from '../lib/device';
import { normalizeRussianInput, stripStress } from '../lib/stress';
import { speakRussian } from '../lib/tts';
import { GenderBadge, RussianText } from '../components/RussianText';
import { SPenCanvas } from '../components/SPenCanvas';

interface GrammarDrillProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenCheatSheet: () => void;
  onTriggerSync?: () => void;
}

export const GrammarDrill: React.FC<GrammarDrillProps> = ({
  settings,
  onUpdateSettings,
  onOpenCheatSheet,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const { hasPenExperience } = useDeviceInputProfile();
  const [category, setCategory] = useState<DrillCategory>('gender');
  const [levelFilter, setLevelFilter] = useState<'basic' | 'advanced'>('basic');
  const [index, setIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [score, setScore] = useState({ correct: 0, total: 0 });

  // Easy-first filtering!
  const filteredVerbs = useMemo(() => {
    if (levelFilter === 'basic') {
      return VERB_DRILLS.filter((v) => v.group === '1변화');
    }
    return VERB_DRILLS.filter((v) => v.group !== '1변화');
  }, [levelFilter]);

  const filteredCases = useMemo(() => {
    if (levelFilter === 'basic') {
      return CASE_DRILLS.filter(
        (c) => c.caseType === 'prepositional' || c.caseType === 'accusative'
      );
    }
    return CASE_DRILLS.filter(
      (c) => c.caseType !== 'prepositional' && c.caseType !== 'accusative'
    );
  }, [levelFilter]);

  const currentGender = GENDER_DRILLS[index % GENDER_DRILLS.length];
  const currentVerb = filteredVerbs[index % filteredVerbs.length] ?? VERB_DRILLS[0];
  const currentCase = filteredCases[index % filteredCases.length] ?? CASE_DRILLS[0];

  const expectedAnswer =
    category === 'gender'
      ? currentGender.answer
      : category === 'verbs'
        ? currentVerb.answer
        : currentCase.answer;

  const isCorrect =
    selectedAnswer !== null &&
    (category === 'gender'
      ? selectedAnswer === expectedAnswer
      : normalizeRussianInput(selectedAnswer) === normalizeRussianInput(expectedAnswer));

  const switchCategory = (next: DrillCategory) => {
    setCategory(next);
    setLevelFilter('basic');
    setIndex(0);
    setSelectedAnswer(null);
    setShowHint(false);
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
    setShowHint(false);
    setIndex((i) => i + 1);
  };

  const fullSentenceForAudio =
    category === 'gender'
      ? currentGender.word
      : category === 'verbs'
        ? `${currentVerb.pronoun} ${currentVerb.answer}${currentVerb.sentenceAfter}`
        : `${currentCase.sentenceBefore}${currentCase.answer}${currentCase.sentenceAfter}`;

  const canvasGhost =
    selectedAnswer !== null
      ? category === 'gender'
        ? stripStress(currentGender.word)
        : stripStress(expectedAnswer)
      : '';

  return (
    <div className="h-full flex flex-col p-3 lg:p-5 gap-3 overflow-hidden">
      {/* Top Category Tabs: Easy → Intermediate Order */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {[
            { id: 'gender', label: lang === 'ru' ? '1. Род (성별)' : '1단계 · 명사 성별 (쉬움)' },
            { id: 'verbs', label: lang === 'ru' ? '2. Глаголы (동사)' : '2단계 · 기초 동사' },
            { id: 'cases', label: lang === 'ru' ? '3. Падежи (6격)' : '3단계 · 6격 입문' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => switchCategory(tab.id as DrillCategory)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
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
                onClick={() => {
                  setLevelFilter('basic');
                  setIndex(0);
                  setSelectedAnswer(null);
                  setShowHint(false);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  levelFilter === 'basic'
                    ? 'bg-emerald-500 text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {category === 'verbs' ? '기초 (1변화)' : '기초 (전치격·대격)'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLevelFilter('advanced');
                  setIndex(0);
                  setSelectedAnswer(null);
                  setShowHint(false);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                  levelFilter === 'advanced'
                    ? 'bg-amber-500 text-white'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {category === 'verbs' ? '심화 (2변화·불규칙)' : '심화 (생격·여격·조격)'}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenCheatSheet}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'Шпаргалка' : '전체 문법표'}</span>
          </button>

          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            {score.correct} / {score.total}
          </span>
        </div>
      </div>

      {/* Always-Visible 10-Second Visual Formula Banner (Prevents Beginner Overwhelm!) */}
      <div className="surface rounded-2xl px-4 py-2.5 shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs">
        {category === 'gender' && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-[var(--accent)]">📌 3초 성별 공식:</span>
            <span>
              끝이 <strong className="text-blue-400">자음 / -й</strong> → 남성
            </span>
            <span>
              끝이 <strong className="text-rose-400">-а / -я</strong> → 여성
            </span>
            <span>
              끝이 <strong className="text-emerald-400">-о / -е</strong> → 중성
            </span>
          </div>
        )}

        {category === 'verbs' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-bold text-[var(--accent)]">
              📌 {levelFilter === 'basic' ? '1변화 (-ать) 어미 공식:' : '2변화 (-ить) 어미 공식:'}
            </span>
            {levelFilter === 'basic' ? (
              <>
                <span className="px-2 py-0.5 rounded-md surface-2">Я(나) → <strong className="text-[var(--accent)]">-ю</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Ты(너) → <strong className="text-[var(--accent)]">-ешь</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Он/Она → <strong className="text-[var(--accent)]">-ет</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Мы → <strong className="text-[var(--accent)]">-ем</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Вы → <strong className="text-[var(--accent)]">-ете</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Они → <strong className="text-[var(--accent)]">-ют</strong></span>
              </>
            ) : (
              <>
                <span className="px-2 py-0.5 rounded-md surface-2">Я → <strong className="text-emerald-400">-ю/-у</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Ты → <strong className="text-emerald-400">-ишь</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Он/Она → <strong className="text-emerald-400">-ит</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Мы → <strong className="text-emerald-400">-им</strong></span>
                <span className="px-2 py-0.5 rounded-md surface-2">Они → <strong className="text-emerald-400">-ят/-ат</strong></span>
              </>
            )}
          </div>
        )}

        {category === 'cases' && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-[var(--accent)]">📌 핵심 공식:</span>
            {levelFilter === 'basic' ? (
              <>
                <span>
                  <strong className="text-emerald-400">전치격 (어디에? в/на)</strong> → 끝에 <strong>-е</strong> (단, -ия → -ии)
                </span>
                <span>
                  <strong className="text-rose-400">대격 (~을/를)</strong> → 여성 <strong>-а → -у, -я → -ю</strong> (남성 사물은 그대로!)
                </span>
              </>
            ) : (
              <>
                <span>
                  <strong className="text-amber-400">생격 (нет/без)</strong> → 남/중 <strong>-а</strong>, 여 <strong>-ы/-и</strong>
                </span>
                <span>
                  <strong className="text-blue-400">여격 (~에게)</strong> → 남 <strong>-у</strong>, 여 <strong>-е</strong>
                </span>
                <span>
                  <strong className="text-purple-400">조격 (с ~와)</strong> → 남/중 <strong>-ом</strong>, 여 <strong>-ой</strong>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* LEFT PANE (6/12): Question + Formula Hint + Choices */}
        <div className="lg:col-span-6 surface rounded-2xl p-5 flex flex-col justify-between gap-4 overflow-y-auto">
          <div className="space-y-4">
            {category === 'gender' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full surface-2 text-[var(--text-secondary)]">
                    성별 판별 #{(index % GENDER_DRILLS.length) + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakRussian(currentGender.word, settings.ttsRate)}
                    className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="text-center py-4 space-y-2">
                  <div className="text-xs text-[var(--text-secondary)]">
                    단어의 <strong>맨 끝 글자</strong>를 보고 성별을 골라보세요!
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
                      { id: 'n', title: '중성 (ср.)', hint: '-о / -е', color: '#34d399' },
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

            {category === 'verbs' && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-400">
                      {currentVerb.group}
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      동사 원형:{' '}
                      <strong className="font-cyrillic text-[var(--text-primary)]">
                        {currentVerb.infinitive}
                      </strong>{' '}
                      ({currentVerb.meaning})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowHint((h) => !h)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-400 text-xs font-semibold"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      <span>힌트</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => speakRussian(fullSentenceForAudio, settings.ttsRate)}
                      className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {showHint && !selectedAnswer && (
                  <div className="rounded-xl p-3 bg-amber-500/12 border border-amber-500/35 text-xs text-amber-300">
                    💡 {currentVerb.explanation}
                  </div>
                )}

                <div className="surface-2 rounded-2xl p-5 text-center space-y-2">
                  <div className="text-2xl lg:text-3xl font-cyrillic font-bold leading-snug">
                    <span className="text-[var(--accent)]">{currentVerb.pronoun} </span>
                    <span className="inline-block min-w-[110px] mx-1 px-3 py-0.5 rounded-xl border-b-2 border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]">
                      {selectedAnswer
                        ? settings.showStress
                          ? currentVerb.answer
                          : stripStress(currentVerb.answer)
                        : '____'}
                    </span>
                    <RussianText text={currentVerb.sentenceAfter} showStress={settings.showStress} />
                  </div>
                  <div className="text-sm text-[var(--text-secondary)]">{currentVerb.translation}</div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {currentVerb.options.map((opt) => {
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
                      원형:{' '}
                      <strong className="font-cyrillic text-[var(--text-primary)]">
                        {currentCase.baseWord}
                      </strong>
                    </span>
                    <GenderBadge gender={currentCase.baseGender} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowHint((h) => !h)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500/15 text-amber-400 text-xs font-semibold"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      <span>힌트</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => speakRussian(fullSentenceForAudio, settings.ttsRate)}
                      className="p-2 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {showHint && !selectedAnswer && (
                  <div className="rounded-xl p-3 bg-amber-500/12 border border-amber-500/35 text-xs text-amber-300">
                    💡 {currentCase.explanation}
                  </div>
                )}

                <div className="surface-2 rounded-2xl p-5 text-center space-y-2">
                  <div className="text-2xl lg:text-3xl font-cyrillic font-bold leading-snug">
                    <RussianText text={currentCase.sentenceBefore} showStress={settings.showStress} />
                    <span className="inline-block min-w-[110px] mx-1 px-3 py-0.5 rounded-xl border-b-2 border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]">
                      {selectedAnswer
                        ? settings.showStress
                          ? currentCase.answer
                          : stripStress(currentCase.answer)
                        : '____'}
                    </span>
                    <RussianText text={currentCase.sentenceAfter} showStress={settings.showStress} />
                  </div>
                  <div className="text-sm text-[var(--text-secondary)]">{currentCase.translation}</div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {currentCase.options.map((opt) => {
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
              </>
            )}
          </div>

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
                      : category === 'verbs'
                        ? currentVerb.explanation
                        : currentCase.explanation}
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

        {/* RIGHT PANE: Pen Scratchpad (Hidden automatically on phones without a stylus!) */}
        {hasPenExperience && (
          <div className="lg:col-span-6 flex flex-col gap-2 min-h-[260px]">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">
                ✍️ 펜 필기장 (정답 확인 후 따라 써보세요)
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
                resetKey={`${category}-${levelFilter}-${index}`}
                compact
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
