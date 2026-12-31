import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  GraduationCap,
  Lightbulb,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  KOREAN_GRAMMAR_BANNERS,
  KOREAN_GRAMMAR_QUESTIONS,
  type KoreanGrammarCategory,
} from '../data/koreanGrammar';
import {
  recordKoreanActivity,
  recordKoreanGrammarAttempt,
  type AppSettings,
} from '../db/database';
import { speakKorean } from '../lib/tts';

interface KoreanGrammarDrillProps {
  settings: AppSettings;
  onTriggerSync?: () => void;
}

export const KoreanGrammarDrill: React.FC<KoreanGrammarDrillProps> = ({
  settings,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const [category, setCategory] = useState<KoreanGrammarCategory>('particles');
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [score, setScore] = useState({ correct: 0, total: 0 });

  const pool = useMemo(
    () => KOREAN_GRAMMAR_QUESTIONS.filter((q) => q.category === category),
    [category]
  );

  const current = pool[idx % pool.length] ?? KOREAN_GRAMMAR_QUESTIONS[0];
  const banner = KOREAN_GRAMMAR_BANNERS[category];

  const handleSelectCategory = (cat: KoreanGrammarCategory) => {
    setCategory(cat);
    setIdx(0);
    setPicked(null);
    setShowHint(false);
  };

  const handlePick = async (choice: string) => {
    if (picked) return;
    setPicked(choice);
    const ok = choice === current.answer;
    setScore((s) => ({ correct: s.correct + (ok ? 1 : 0), total: s.total + 1 }));
    await recordKoreanGrammarAttempt(category, ok);
    await recordKoreanActivity({ grammarSolved: 1 });
    speakKorean(current.fullKorean, settings.ttsRate);
    onTriggerSync?.();
  };

  const handleNext = () => {
    setPicked(null);
    setShowHint(false);
    setIdx((i) => i + 1);
  };

  return (
    <div className="h-full flex flex-col p-4 lg:p-6 gap-4 overflow-y-auto max-w-4xl mx-auto w-full">
      {/* Header & Category Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(['particles', 'polite', 'sentences'] as KoreanGrammarCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => handleSelectCategory(cat)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                category === cat
                  ? 'bg-emerald-500 text-white shadow-xs'
                  : 'surface text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {lang === 'ru'
                ? KOREAN_GRAMMAR_BANNERS[cat].titleRu
                : KOREAN_GRAMMAR_BANNERS[cat].titleKo}
            </button>
          ))}
        </div>

        <div className="surface rounded-xl px-3.5 py-2 text-xs font-bold text-emerald-400 flex items-center gap-1.5">
          <GraduationCap className="w-4 h-4" />
          <span>
            {score.correct} / {score.total}
          </span>
        </div>
      </div>

      {/* 10-Second Rule Formula Banner */}
      <div className="rounded-2xl p-4 bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1">
        <div className="font-bold text-emerald-400">
          ⚡ {lang === 'ru' ? 'Правило за 10 секунд:' : '10초 핵심 공식:'}
        </div>
        <div className="text-[var(--text-primary)] font-medium">
          {lang === 'ru' ? banner.formulaRu : banner.formulaKo}
        </div>
      </div>

      {/* Question Card */}
      <div className="surface rounded-3xl p-6 lg:p-10 space-y-6">
        <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>
            {(idx % pool.length) + 1} / {pool.length}
          </span>
          <button
            type="button"
            onClick={() => setShowHint((v) => !v)}
            className="flex items-center gap-1 px-3 py-1 rounded-xl surface-2 text-amber-400 font-bold"
          >
            <Lightbulb className="w-3.5 h-3.5" />
            <span>{lang === 'ru' ? 'Подсказка' : '힌트'}</span>
          </button>
        </div>

        <div className="text-center space-y-2 py-3">
          <div className="text-2xl lg:text-3xl font-bold tracking-tight">{current.promptKo}</div>
          <div className="text-sm text-[var(--text-secondary)]">{current.promptRu}</div>
        </div>

        {showHint && (
          <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 text-center">
            💡 {lang === 'ru' ? current.hintRu : current.hintKo}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 max-w-md mx-auto">
          {current.choices.map((choice) => {
            const isPicked = picked === choice;
            const isAnswer = choice === current.answer;
            let cls = 'surface-2 border-[var(--border-subtle)] hover:border-emerald-400';
            if (picked) {
              if (isAnswer) cls = 'bg-emerald-500/20 border-emerald-500 text-emerald-300';
              else if (isPicked) cls = 'bg-rose-500/20 border-rose-500 text-rose-300';
            }
            return (
              <button
                key={choice}
                type="button"
                onClick={() => void handlePick(choice)}
                className={`py-4 rounded-2xl border font-bold text-lg transition ${cls}`}
              >
                {choice}
              </button>
            );
          })}
        </div>

        {picked && (
          <div className="rounded-2xl p-4 surface-2 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                {picked === current.answer ? (
                  <>
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <span className="text-emerald-400">
                      {lang === 'ru' ? 'Правильно!' : '정답입니다!'}
                    </span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-5 h-5 text-rose-400" />
                    <span className="text-rose-400">
                      {lang === 'ru' ? `Ответ: ${current.answer}` : `정답: ${current.answer}`}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => speakKorean(current.fullKorean, settings.ttsRate)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-bold"
              >
                <Volume2 className="w-4 h-4" />
                <span>{current.fullKorean}</span>
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'ru' ? current.explanationRu : current.explanationKo}
            </p>
            <button
              type="button"
              onClick={handleNext}
              className="w-full py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm"
            >
              {lang === 'ru' ? 'Следующий вопрос →' : '다음 문제 →'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
