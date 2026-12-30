import React from 'react';
import {
  ArrowRight,
  BookMarked,
  CheckCircle2,
  Flame,
  GraduationCap,
  PenTool,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { CYRILLIC_ALPHABET } from '../data/alphabet';
import type { DailyActivity, LetterProgress, VocabRecord } from '../db/database';
import { isCardDue, State } from '../lib/fsrs';
import { speakRussian } from '../lib/tts';
import { RussianText } from '../components/RussianText';
import type { NavTab } from '../components/Layout';

interface DashboardProps {
  vocab: VocabRecord[];
  letterProgress: LetterProgress[];
  dailyActivities: DailyActivity[];
  showStress: boolean;
  ttsRate: number;
  onNavigate: (tab: NavTab) => void;
}

function calculateStreak(activities: DailyActivity[]): number {
  const activeDates = new Set(
    activities
      .filter((a) => a.reviewsCount + a.lettersPracticed + a.grammarSolved > 0)
      .map((a) => a.date)
  );
  if (activeDates.size === 0) return 0;

  let streak = 0;
  const cursor = new Date();
  while (true) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    const key = `${y}-${m}-${d}`;
    if (activeDates.has(key)) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    } else if (streak === 0) {
      // Allow streak from yesterday if not studied yet today
      cursor.setDate(cursor.getDate() - 1);
      const y2 = cursor.getFullYear();
      const m2 = String(cursor.getMonth() + 1).padStart(2, '0');
      const d2 = String(cursor.getDate()).padStart(2, '0');
      if (activeDates.has(`${y2}-${m2}-${d2}`)) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    } else {
      break;
    }
  }
  return streak;
}

export const Dashboard: React.FC<DashboardProps> = ({
  vocab,
  letterProgress,
  dailyActivities,
  showStress,
  ttsRate,
  onNavigate,
}) => {
  const now = new Date();
  const dueCards = vocab.filter((v) => isCardDue(v.card, now));
  const learnedCards = vocab.filter((v) => v.card.state !== State.New);
  const masteredLetters = letterProgress.filter((l) => l.mastered).length;
  const streak = calculateStreak(dailyActivities);

  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const todayStats = dailyActivities.find((a) => a.date === todayKey) ?? {
    reviewsCount: 0,
    lettersPracticed: 0,
    grammarSolved: 0,
  };

  // Pick a daily featured beginner phrase deterministically by day-of-year
  const daySeed = Math.floor(now.getTime() / (1000 * 60 * 60 * 24));
  const wordOfDay = vocab.length > 0 ? vocab[daySeed % vocab.length] : null;

  return (
    <div className="p-5 lg:p-8 max-w-6xl mx-auto space-y-6">
      {/* Greeting Banner */}
      <div className="surface rounded-3xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Galaxy Tab S7 FE · S펜 러시아어 입문 학습실</span>
          </div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">
            Приве́т! 오늘도 러시아어 한 걸음 🇷🇺
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            완전 입문자를 위한 키릴 필기체 → FSRS 단어장 → 6격·동사 드릴 순서로 가볍게 시작해 보세요.
          </p>
        </div>

        {/* Today's Streak & Counters */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="surface-2 rounded-2xl px-4 py-3 text-center min-w-[92px]">
            <div className="flex items-center justify-center gap-1 text-amber-400 font-bold text-xl">
              <Flame className="w-5 h-5" />
              <span>{streak}일</span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">연속 학습</div>
          </div>
          <div className="surface-2 rounded-2xl px-4 py-3 text-center min-w-[92px]">
            <div className="font-bold text-xl text-[var(--accent)]">
              {todayStats.reviewsCount + todayStats.lettersPracticed + todayStats.grammarSolved}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">오늘 학습량</div>
          </div>
        </div>
      </div>

      {/* 3 Primary Action Modules (Optimized for 16:10 wide screen) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Alphabet & Cursive */}
        <button
          type="button"
          onClick={() => onNavigate('alphabet')}
          className="text-left surface rounded-2xl p-5 hover:border-[var(--accent)] transition group flex flex-col justify-between gap-4"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="w-11 h-11 rounded-2xl bg-blue-500/15 text-blue-400 flex items-center justify-center">
                <PenTool className="w-5 h-5" />
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full surface-2 text-[var(--text-secondary)]">
                {masteredLetters} / {CYRILLIC_ALPHABET.length} 글자
              </span>
            </div>
            <h2 className="text-lg font-bold group-hover:text-[var(--accent)] transition">
              1. 키릴 문자 & 필기체 S펜 랩
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              65° 기울기 가이드선 위에서 S펜으로 러시아어 필기체(Пропись)를 익히고 함정 글자를 구별합니다.
            </p>
          </div>
          <div>
            <div className="w-full h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden mb-3">
              <div
                className="h-full bg-blue-500 rounded-full transition-all"
                style={{ width: `${Math.round((masteredLetters / CYRILLIC_ALPHABET.length) * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--accent)]">
              <span>필기체 연습 시작</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 2: FSRS Vocab */}
        <button
          type="button"
          onClick={() => onNavigate('vocab')}
          className="text-left surface rounded-2xl p-5 hover:border-rose-400 transition group flex flex-col justify-between gap-4"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
                <BookMarked className="w-5 h-5" />
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-400">
                오늘 복습 {dueCards.length}장
              </span>
            </div>
            <h2 className="text-lg font-bold group-hover:text-rose-400 transition">
              2. FSRS 스마트 단어장
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              강세·성별 컬러·원어민 TTS와 함께 우측 S펜 연습장에 직접 써보며 망각곡선에 맞춰 복습합니다.
            </p>
          </div>
          <div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-1.5">
              <span>학습 시작 단어</span>
              <span>
                {learnedCards.length} / {vocab.length}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden mb-3">
              <div
                className="h-full bg-rose-500 rounded-full transition-all"
                style={{ width: `${vocab.length ? Math.round((learnedCards.length / vocab.length) * 100) : 0}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-semibold text-rose-400">
              <span>단어 복습하기</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 3: Grammar & Cases */}
        <button
          type="button"
          onClick={() => onNavigate('grammar')}
          className="text-left surface rounded-2xl p-5 hover:border-emerald-400 transition group flex flex-col justify-between gap-4"
        >
          <div>
            <div className="flex items-center justify-between mb-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                <GraduationCap className="w-5 h-5" />
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-full surface-2 text-emerald-400">
                오늘 {todayStats.grammarSolved}문제
              </span>
            </div>
            <h2 className="text-lg font-bold group-hover:text-emerald-400 transition">
              3. 성별 · 6격 · 동사 드릴
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              명사 성별 판별부터 전치격·대격·생격·여격·조격과 1·2변화 동사까지 실전 문장으로 훈련합니다.
            </p>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-400 pt-2">
            <span>문법 드릴 풀기</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </button>
      </div>

      {/* Bottom 2-column info row: Word of the day + Beginner Roadmap */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {wordOfDay && (
          <div className="surface rounded-2xl p-5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">오늘의 입문 표현</span>
              <button
                type="button"
                onClick={() => speakRussian(wordOfDay.stressed, ttsRate)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold hover:opacity-90"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>발음 듣기</span>
              </button>
            </div>
            <div className="flex items-baseline gap-4 flex-wrap">
              <RussianText
                text={wordOfDay.stressed}
                showStress={showStress}
                className="text-3xl font-bold"
              />
              <span className="font-cursive-ru text-3xl text-[var(--text-secondary)]">
                {wordOfDay.stressed.replace(/\u0301/g, '')}
              </span>
            </div>
            <div>
              <div className="text-base font-semibold">
                {wordOfDay.meaning}{' '}
                <span className="text-xs font-normal text-[var(--text-secondary)]">
                  [{wordOfDay.pronunciation}]
                </span>
              </div>
              <div className="mt-2 p-3 rounded-xl surface-2 text-xs space-y-0.5">
                <RussianText text={wordOfDay.exampleRu} showStress={showStress} className="text-sm block" />
                <div className="text-[var(--text-secondary)]">{wordOfDay.exampleKo}</div>
              </div>
            </div>
          </div>
        )}

        <div className="surface rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold">완전 입문 추천 루틴 (하루 15~20분)</h3>
          <ul className="space-y-2.5 text-xs text-[var(--text-secondary)]">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-[var(--text-primary)]">1주차 · 키릴 문자 & 필기체:</strong>{' '}
                1단계(친숙한 5글자) → 2단계(함정 7글자)를 S펜으로 3번씩 써보고 필기체 퀴즈로 확인하세요.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-[var(--text-primary)]">매일 · FSRS 단어장 10장:</strong>{' '}
                ‘인사·생존표현’ 덱부터 시작해 소리 내어 따라 읽고 우측 S펜 패드에 직접 써보세요.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-[var(--text-primary)]">2주차~ · 성별 판별 → 전치격/대격:</strong>{' '}
                성별 드릴을 먼저 익히고 우측 하단 <strong>문법표</strong>를 옆에 띄워두며 6격 드릴을 풀어보세요.
              </span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
};
