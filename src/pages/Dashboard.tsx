import React from 'react';
import {
  ArrowRight,
  Bell,
  BookMarked,
  Flame,
  GraduationCap,
  MessageSquare,
  PenTool,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { CYRILLIC_ALPHABET } from '../data/alphabet';
import type {
  AppSettings,
  CatchmindRound,
  DailyActivity,
  LetterProgress,
  ThreadMessage,
  VocabRecord,
} from '../db/database';
import { t } from '../i18n/translations';
import { playRussianWordOrTeacherAudio } from '../lib/audio';
import { isCardDue, State } from '../lib/fsrs';
import { getCardIntervalMs } from '../lib/mastery';
import { AnkiMasteryBar } from '../components/AnkiMasteryBar';
import { CatchmindGame } from '../components/CatchmindGame';
import { LetterThreadPanel } from '../components/LetterThreadPanel';
import { RussianText } from '../components/RussianText';
import type { NavTab } from '../components/Layout';

interface DashboardProps {
  vocab: VocabRecord[];
  letterProgress: LetterProgress[];
  dailyActivities: DailyActivity[];
  threadMessages: ThreadMessage[];
  catchmindRounds: CatchmindRound[];
  settings: AppSettings;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onNavigate: (tab: NavTab) => void;
  onTriggerSync?: () => void;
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
  threadMessages,
  catchmindRounds,
  settings,
  unreadNotifications,
  onOpenNotifications,
  onUpdateSettings,
  onNavigate,
  onTriggerSync,
}) => {
  const lang = settings.language;
  const now = new Date();
  const dueCards = vocab.filter((v) => isCardDue(v.card, now));
  const learnedCards = vocab.filter((v) => v.card.state !== State.New || (v.masteryStep ?? 1) > 1);
  const teacherWords = vocab.filter((v) => v.addedBy === 'teacher');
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

  const daySeed = Math.floor(now.getTime() / (1000 * 60 * 60 * 24));
  const wordOfDay = vocab.length > 0 ? vocab[daySeed % vocab.length] : null;

  return (
    <div className="p-5 lg:p-8 max-w-6xl mx-auto space-y-5">
      {/* Unread Teacher Notification Alert Banner */}
      {unreadNotifications > 0 && (
        <button
          type="button"
          onClick={onOpenNotifications}
          className="w-full rounded-2xl p-4 bg-amber-500/15 border border-amber-500/40 flex items-center justify-between gap-3 text-left hover:bg-amber-500/20 transition"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm text-amber-300">
                {lang === 'ru'
                  ? `У вас ${unreadNotifications} новых уведомлений от учителя!`
                  : `선생님이 새 발음·단어·피드백 알림 ${unreadNotifications}건을 보냈어요!`}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru' ? 'Нажмите, чтобы посмотреть' : '탭해서 바로 확인하기'}
              </div>
            </div>
          </div>
          <ArrowRight className="w-5 h-5 text-amber-400 shrink-0" />
        </button>
      )}

      {/* Teacher General Feedback Banner */}
      {settings.teacherGeneralNote && (
        <div className="surface rounded-2xl p-4 border-emerald-500/35 bg-emerald-500/8 flex items-start gap-3">
          <MessageSquare className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <div className="font-bold text-emerald-400">👩‍🏫 {t(lang, 'teacherFeedbackBox')}</div>
            <div className="text-sm text-[var(--text-primary)]">{settings.teacherGeneralNote}</div>
          </div>
        </div>
      )}

      {/* Greeting Banner */}
      <div className="surface rounded-3xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-semibold mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t(lang, 'appSubtitle')}</span>
          </div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">
            {t(lang, 'dashGreeting')}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {lang === 'ru'
              ? 'Учите слова по Anki, тренируйте прописи и общайтесь с другом в чате и игре Крокодил!'
              : '필기체·Anki 단어장·발음 연습은 물론, 아래에서 원어민 친구와 일상 대화와 캐치마인드 게임도 즐겨보세요.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="surface-2 rounded-2xl px-4 py-3 text-center min-w-[92px]">
            <div className="flex items-center justify-center gap-1 text-amber-400 font-bold text-xl">
              <Flame className="w-5 h-5" />
              <span>
                {streak}
                {t(lang, 'daysUnit')}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {t(lang, 'streakLabel')}
            </div>
          </div>
          <div className="surface-2 rounded-2xl px-4 py-3 text-center min-w-[92px]">
            <div className="font-bold text-xl text-[var(--accent)]">
              {todayStats.reviewsCount + todayStats.lettersPracticed + todayStats.grammarSolved}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {t(lang, 'todayAmount')}
            </div>
          </div>
        </div>
      </div>

      {/* Anki Review-Interval Mastery Progress */}
      <AnkiMasteryBar
        intervalsMs={vocab.map((v) => getCardIntervalMs(v.card))}
        lang={lang}
      />

      {/* 2-Person Lounge: Daily Free Chat (Voice + 3-Lang Translation) + Russian Catchmind Mini-Game! */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-6">
          <LetterThreadPanel
            open
            inline
            targetType="daily"
            targetId="lounge"
            targetLabel={lang === 'ru' ? 'Свободный чат' : '일상 대화방'}
            authorRole="student"
            uiLang={lang}
            messages={threadMessages}
            onMessageSaved={() => onTriggerSync?.()}
          />
        </div>

        <div className="xl:col-span-6">
          <CatchmindGame
            role="student"
            uiLang={lang}
            rounds={catchmindRounds}
            spenOnlyMode={settings.spenOnlyMode}
            onToggleSpenOnly={(next) => onUpdateSettings({ spenOnlyMode: next })}
            onRoundSaved={() => onTriggerSync?.()}
          />
        </div>
      </div>

      {/* 3 Primary Study Modules */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1 */}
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
                {masteredLetters} / {CYRILLIC_ALPHABET.length} {t(lang, 'lettersUnit')}
              </span>
            </div>
            <h2 className="text-lg font-bold group-hover:text-[var(--accent)] transition">
              {t(lang, 'cardAlphaTitle')}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {t(lang, 'cardAlphaDesc')}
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
              <span>{t(lang, 'cardAlphaCta')}</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 2 */}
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
              <div className="flex items-center gap-1.5">
                {teacherWords.length > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400">
                    👩‍🏫 {teacherWords.length}
                  </span>
                )}
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-400">
                  {t(lang, 'dueReviewBadge')} {dueCards.length}
                </span>
              </div>
            </div>
            <h2 className="text-lg font-bold group-hover:text-rose-400 transition">
              {lang === 'ru' ? '2. Словарь Anki (с коротких слов)' : '2. Anki 기초 단어장'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {lang === 'ru'
                ? 'Сначала короткие слова по системе Anki (4 кнопки), затем отдельная практика озвучки!'
                : '글자 수가 가장 적은 쉬운 단어부터 Anki 4단계 간격 반복으로 뜻을 먼저 탄탄히 외워요.'}
            </p>
          </div>
          <div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-1.5">
              <span>{lang === 'ru' ? 'Изучено слов' : '학습 단어'}</span>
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
              <span>{t(lang, 'cardVocabCta')}</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 3 */}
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
                {t(lang, 'todaySolvedBadge')} {todayStats.grammarSolved} {t(lang, 'problemsUnit')}
              </span>
            </div>
            <h2 className="text-lg font-bold group-hover:text-emerald-400 transition">
              {t(lang, 'cardGrammarTitle')}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {t(lang, 'cardGrammarDesc')}
            </p>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-400 pt-2">
            <span>{t(lang, 'cardGrammarCta')}</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </button>
      </div>

      {/* Word of the Day (Compact Strip) */}
      {wordOfDay && (
        <div className="surface rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {t(lang, 'wordOfDay')}
            </span>
            <div className="flex items-baseline gap-3 flex-wrap">
              <RussianText
                text={wordOfDay.stressed}
                showStress={settings.showStress}
                className="text-2xl font-bold"
              />
              <span className="font-cursive-ru text-2xl text-[var(--text-secondary)]">
                {wordOfDay.stressed.replace(/\u0301/g, '')}
              </span>
              <span className="text-sm font-semibold text-emerald-400">{wordOfDay.meaning}</span>
              <span className="text-xs text-[var(--text-muted)]">[{wordOfDay.pronunciation}]</span>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="px-3.5 py-2 rounded-xl surface-2 text-xs">
              <RussianText
                text={wordOfDay.exampleRu}
                showStress={settings.showStress}
                className="font-semibold block"
              />
              <span className="text-[var(--text-secondary)]">{wordOfDay.exampleKo}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                playRussianWordOrTeacherAudio(
                  wordOfDay.stressed,
                  wordOfDay.teacherAudio,
                  settings.ttsRate
                )
              }
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs font-bold shrink-0"
            >
              <Volume2 className="w-4 h-4" />
              <span>{t(lang, 'listenBtn')}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
