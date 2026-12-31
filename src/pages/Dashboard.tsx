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
  UserCheck,
  Volume2,
} from 'lucide-react';
import { CYRILLIC_ALPHABET } from '../data/alphabet';
import { HANGUL_ALPHABET } from '../data/hangul';
import type {
  AppSettings,
  CatchmindRound,
  DailyActivity,
  HandwritingSubmission,
  KoreanVocabRecord,
  LetterProgress,
  ThreadMessage,
  VocabRecord,
} from '../db/database';
import { t } from '../i18n/translations';
import { playKoreanWordOrTeacherAudio, playRussianWordOrTeacherAudio } from '../lib/audio';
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
  handwritingSubmissions: HandwritingSubmission[];
  koVocab: KoreanVocabRecord[];
  koLetterProgress: LetterProgress[];
  koDailyActivities: DailyActivity[];
  koHandwritingSubmissions: HandwritingSubmission[];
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
  handwritingSubmissions,
  koVocab,
  koLetterProgress,
  koDailyActivities,
  koHandwritingSubmissions,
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
  const isMeline = settings.role === 'teacher';
  const now = new Date();

  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;

  // MY learning metrics (Russian for 성훈, Korean for Meline!)
  const myActivities = isMeline ? koDailyActivities : dailyActivities;
  const myStreak = calculateStreak(myActivities);
  const myTodayStats = myActivities.find((a) => a.date === todayKey) ?? {
    reviewsCount: 0,
    lettersPracticed: 0,
    grammarSolved: 0,
  };

  const myTotalLetters = isMeline ? HANGUL_ALPHABET.length : CYRILLIC_ALPHABET.length;
  const myMasteredLetters = isMeline
    ? koLetterProgress.filter((l) => l.mastered).length
    : letterProgress.filter((l) => l.mastered).length;

  const myDueCount = isMeline
    ? koVocab.filter((v) => isCardDue(v.card, now)).length
    : vocab.filter((v) => isCardDue(v.card, now)).length;
  const myLearnedCount = isMeline
    ? koVocab.filter((v) => v.card.state !== State.New).length
    : vocab.filter((v) => v.card.state !== State.New).length;
  const myTotalVocabCount = isMeline ? koVocab.length : vocab.length;
  const myTeacherWordsCount = isMeline
    ? koVocab.filter((v) => v.addedBy === 'teacher').length
    : vocab.filter((v) => v.addedBy === 'teacher').length;
  const myIntervalsMs = isMeline
    ? koVocab.map((v) => getCardIntervalMs(v.card))
    : vocab.map((v) => getCardIntervalMs(v.card));

  // PARTNER metrics (so both 성훈 and Meline see their friend's progress right on Home!)
  const partnerMasteredLetters = isMeline
    ? letterProgress.filter((l) => l.mastered).length
    : koLetterProgress.filter((l) => l.mastered).length;
  const partnerTotalLetters = isMeline ? CYRILLIC_ALPHABET.length : HANGUL_ALPHABET.length;
  const partnerLearnedWords = isMeline
    ? vocab.filter((v) => v.card.reps > 0).length
    : koVocab.filter((v) => v.card.reps > 0).length;
  const partnerHandwritingCount = isMeline
    ? handwritingSubmissions.length
    : koHandwritingSubmissions.length;
  const partnerQuestionCount = threadMessages.filter((m) =>
    isMeline
      ? m.targetType === 'letter' || m.targetType === 'word'
      : m.targetType === 'ko_letter' || m.targetType === 'ko_word'
  ).length;

  const partnerCheerNote = isMeline ? settings.seonghunGeneralNote : settings.teacherGeneralNote;

  const daySeed = Math.floor(now.getTime() / (1000 * 60 * 60 * 24));
  const ruWordOfDay = vocab.length > 0 ? vocab[daySeed % vocab.length] : null;
  const koWordOfDay = koVocab.length > 0 ? koVocab[daySeed % koVocab.length] : null;

  return (
    <div className="p-5 lg:p-8 max-w-6xl mx-auto space-y-5">
      {/* Unread Notification Alert Banner */}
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
                  ? `У вас ${unreadNotifications} новых уведомлений!`
                  : `${isMeline ? '성훈' : 'Meline'}에게서 새 알림 ${unreadNotifications}건이 도착했어요!`}
              </div>
              <div className="text-xs text-[var(--text-secondary)]">
                {lang === 'ru' ? 'Нажмите, чтобы посмотреть' : '탭해서 바로 확인하기'}
              </div>
            </div>
          </div>
          <ArrowRight className="w-5 h-5 text-amber-400 shrink-0" />
        </button>
      )}

      {/* Partner Cheer Note Banner */}
      {partnerCheerNote && (
        <div
          className={`surface rounded-2xl p-4 flex items-start gap-3 ${
            isMeline
              ? 'border-blue-500/35 bg-blue-500/8'
              : 'border-emerald-500/35 bg-emerald-500/8'
          }`}
        >
          <MessageSquare
            className={`w-5 h-5 shrink-0 mt-0.5 ${isMeline ? 'text-blue-400' : 'text-emerald-400'}`}
          />
          <div className="text-xs space-y-0.5">
            <div className={`font-bold ${isMeline ? 'text-blue-400' : 'text-emerald-400'}`}>
              {isMeline
                ? lang === 'ru'
                  ? '💙 Сообщение от Сонхуна'
                  : '💙 성훈의 한 줄 응원'
                : lang === 'ru'
                  ? '🌸 Сообщение от Meline'
                  : '🌸 Meline의 한 줄 응원'}
            </div>
            <div className="text-sm text-[var(--text-primary)]">{partnerCheerNote}</div>
          </div>
        </div>
      )}

      {/* Personalized Greeting Banner */}
      <div className="surface rounded-3xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div>
          <div
            className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold mb-2 ${
              isMeline
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'bg-[var(--accent-soft)] text-[var(--accent)]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {isMeline
                ? lang === 'ru'
                  ? '🌸 Meline · Учу корейский 🇰🇷 · Помогаю с русским 🇷🇺'
                  : '🌸 Meline · 🇰🇷 한국어 공부 & 🇷🇺 러시아어 선생님'
                : lang === 'ru'
                  ? '💙 Сонхун · Учу русский 🇷🇺 · Помогаю с корейским 🇰🇷'
                  : '💙 성훈 · 🇷🇺 러시아어 공부 & 🇰🇷 한국어 선생님'}
            </span>
          </div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">
            {isMeline
              ? lang === 'ru'
                ? '안녕하세요, Meline! Ещё один шаг в корейском 🇰🇷'
                : '안녕하세요, Meline! 오늘도 한국어 한 걸음 🇰🇷'
              : lang === 'ru'
                ? 'Приве́т, Сонхун! Ещё один шаг в русском 🇷🇺'
                : 'Приве́т, 성훈! 오늘도 러시아어 한 걸음 🇷🇺'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            {isMeline
              ? lang === 'ru'
                ? 'Учите хангыль и корейские слова по Anki, общайтесь с Сонхуном в чате и играйте в Крокодила!'
                : '한글·Anki 한국어 단어장·발음 연습은 물론, 성훈과 일상 대화·캐치마인드도 함께 즐겨보세요.'
              : lang === 'ru'
                ? 'Учите слова по Anki, тренируйте прописи и общайтесь с Meline в чате и игре Крокодил!'
                : '필기체·Anki 단어장·발음 연습은 물론, Meline과 일상 대화·캐치마인드 게임도 즐겨보세요.'}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="surface-2 rounded-2xl px-4 py-3 text-center min-w-[92px]">
            <div className="flex items-center justify-center gap-1 text-amber-400 font-bold text-xl">
              <Flame className="w-5 h-5" />
              <span>
                {myStreak}
                {t(lang, 'daysUnit')}
              </span>
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {t(lang, 'streakLabel')}
            </div>
          </div>
          <div className="surface-2 rounded-2xl px-4 py-3 text-center min-w-[92px]">
            <div className={`font-bold text-xl ${isMeline ? 'text-emerald-400' : 'text-[var(--accent)]'}`}>
              {myTodayStats.reviewsCount + myTodayStats.lettersPracticed + myTodayStats.grammarSolved}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {t(lang, 'todayAmount')}
            </div>
          </div>
        </div>
      </div>

      {/* Cozy Partner Snapshot Bar (1-Tap jump to Partner Teaching Studio!) */}
      <button
        type="button"
        onClick={() => onNavigate('teach')}
        className="w-full text-left surface rounded-2xl p-4 hover:border-amber-400 transition flex flex-wrap items-center justify-between gap-3 group"
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-2xl flex items-center justify-center text-white shrink-0 ${
              isMeline ? 'bg-[var(--accent)]' : 'bg-emerald-500'
            }`}
          >
            <UserCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-sm flex items-center gap-2 flex-wrap">
              <span>
                {isMeline
                  ? lang === 'ru'
                    ? '💙 Как дела у Сонхуна с русским?'
                    : '💙 성훈의 러시아어 공부 현황 보기'
                  : lang === 'ru'
                    ? '🌸 Как дела у Meline с корейским?'
                    : '🌸 Meline의 한국어 공부 현황 보기'}
              </span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full surface-2 text-[var(--text-secondary)]">
                {isMeline ? '🇷🇺' : '🇰🇷'} {partnerMasteredLetters}/{partnerTotalLetters} ·{' '}
                {lang === 'ru' ? 'слов' : '단어'} {partnerLearnedWords} ·{' '}
                {lang === 'ru' ? 'прописи' : '필기'} {partnerHandwritingCount} ·{' '}
                {lang === 'ru' ? 'писем' : '편지'} {partnerQuestionCount}
              </span>
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              {isMeline
                ? lang === 'ru'
                  ? 'Озвучить слова, проверить прописи и ответить на вопросы Сонхуна'
                  : '러시아어 발음 녹음 · 필기체 첨삭 · 질문 편지 답장하러 가기'
                : lang === 'ru'
                  ? 'Озвучить корейские слова, проверить хангыль и ответить на вопросы Meline'
                  : '한국어 발음 녹음 · 한글 본보기/첨삭 · 질문 편지 답장하러 가기'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 text-xs font-bold text-amber-400">
          <span>
            {isMeline
              ? lang === 'ru'
                ? 'Учить Сонхуна'
                : '성훈 관리 열기'
              : lang === 'ru'
                ? 'Учить Meline'
                : 'Meline 관리 열기'}
          </span>
          <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
        </div>
      </button>

      {/* My Anki Review-Interval Mastery Progress */}
      <AnkiMasteryBar intervalsMs={myIntervalsMs} lang={lang} />

      {/* Shared 2-Person Lounge: Daily Free Chat + Turn-Based Catchmind! */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-6">
          <LetterThreadPanel
            open
            inline
            targetType="daily"
            targetId="lounge"
            targetLabel={lang === 'ru' ? 'Чат Сонхун & Meline' : '성훈 & Meline 일상 대화방'}
            authorRole={isMeline ? 'teacher' : 'student'}
            uiLang={lang}
            messages={threadMessages}
            onMessageSaved={() => onTriggerSync?.()}
          />
        </div>

        <div className="xl:col-span-6">
          <CatchmindGame
            role={isMeline ? 'teacher' : 'student'}
            uiLang={lang}
            rounds={catchmindRounds}
            spenOnlyMode={isMeline ? false : settings.spenOnlyMode}
            onToggleSpenOnly={
              isMeline ? undefined : (next) => onUpdateSettings({ spenOnlyMode: next })
            }
            onRoundSaved={() => onTriggerSync?.()}
          />
        </div>
      </div>

      {/* 3 Cozy Study Modules (My Target Language!) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Card 1: Alphabet / Hangul */}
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
                {myMasteredLetters} / {myTotalLetters} {t(lang, 'lettersUnit')}
              </span>
            </div>
            <h2 className="text-lg font-bold group-hover:text-[var(--accent)] transition">
              {isMeline
                ? lang === 'ru'
                  ? '1. Хангыль (40 букв и прописи)'
                  : '1. 한글 40자 쓰기 랩'
                : t(lang, 'cardAlphaTitle')}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {isMeline
                ? lang === 'ru'
                  ? 'Изучайте гласные и согласные хангыля по этапам, пишите и получайте образцы от Сонхуна!'
                  : '기본 모음·자음부터 쌍자음·복합 모음까지 직접 써보고 성훈의 본보기를 확인하세요.'
                : t(lang, 'cardAlphaDesc')}
            </p>
          </div>
          <div>
            <div className="w-full h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden mb-3">
              <div
                className="h-full bg-blue-500 rounded-full transition-all"
                style={{ width: `${Math.round((myMasteredLetters / myTotalLetters) * 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--accent)]">
              <span>{isMeline ? (lang === 'ru' ? 'Учить хангыль' : '한글 연습 시작') : t(lang, 'cardAlphaCta')}</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 2: Anki Vocab */}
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
                {myTeacherWordsCount > 0 && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400">
                    {isMeline ? '💙' : '🌸'} {myTeacherWordsCount}
                  </span>
                )}
                <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-400">
                  {t(lang, 'dueReviewBadge')} {myDueCount}
                </span>
              </div>
            </div>
            <h2 className="text-lg font-bold group-hover:text-rose-400 transition">
              {isMeline
                ? lang === 'ru'
                  ? '2. Словарь Anki (Корейский)'
                  : '2. Anki 기초 한국어 단어장'
                : lang === 'ru'
                  ? '2. Словарь Anki (Русский)'
                  : '2. Anki 기초 러시아어 단어장'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {isMeline
                ? lang === 'ru'
                  ? 'Начинайте с самых коротких корейских слов (나, 물, 집...) по системе Anki!'
                  : '1글자 쉬운 한국어 단어부터 Anki 4단계 간격 반복으로 탄탄히 외워요.'
                : lang === 'ru'
                  ? 'Сначала короткие русские слова по системе Anki (4 кнопки), затем озвучка!'
                  : '글자 수가 가장 적은 쉬운 러시아어 단어부터 Anki 4단계로 뜻을 먼저 외워요.'}
            </p>
          </div>
          <div>
            <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] mb-1.5">
              <span>{lang === 'ru' ? 'Изучено слов' : '학습 단어'}</span>
              <span>
                {myLearnedCount} / {myTotalVocabCount}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden mb-3">
              <div
                className="h-full bg-rose-500 rounded-full transition-all"
                style={{
                  width: `${myTotalVocabCount ? Math.round((myLearnedCount / myTotalVocabCount) * 100) : 0}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between text-xs font-semibold text-rose-400">
              <span>{t(lang, 'cardVocabCta')}</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
            </div>
          </div>
        </button>

        {/* Card 3: Grammar */}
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
                {t(lang, 'todaySolvedBadge')} {myTodayStats.grammarSolved} {t(lang, 'problemsUnit')}
              </span>
            </div>
            <h2 className="text-lg font-bold group-hover:text-emerald-400 transition">
              {isMeline
                ? lang === 'ru'
                  ? '3. Корейская грамматика (Частицы · 해요)'
                  : '3. 한국어 기초 문법 (조사 · 해요체)'
                : t(lang, 'cardGrammarTitle')}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {isMeline
                ? lang === 'ru'
                  ? 'Тренируйте частицы 은/는·이/가·을/를, вежливую форму -아요/-어요 и 에/에서!'
                  : '받침에 따른 기본 조사, 해요체 활용, 에/에서 장소 표현을 쉽게 연습해요.'
                : t(lang, 'cardGrammarDesc')}
            </p>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-400 pt-2">
            <span>{t(lang, 'cardGrammarCta')}</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
        </button>
      </div>

      {/* Word of the Day (Compact Strip for MY target language!) */}
      {isMeline && koWordOfDay && (
        <div className="surface rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {lang === 'ru' ? '🇰🇷 Корейское слово дня' : '🇰🇷 오늘의 한국어 표현'}
            </span>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-2xl font-bold">{koWordOfDay.korean}</span>
              <span className="text-sm font-semibold text-emerald-400">{koWordOfDay.meaningRu}</span>
              {koWordOfDay.russianPron && (
                <span className="text-xs text-[var(--text-muted)]">[{koWordOfDay.russianPron}]</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="px-3.5 py-2 rounded-xl surface-2 text-xs">
              <span className="font-semibold block">{koWordOfDay.exampleKo}</span>
              <span className="text-[var(--text-secondary)]">{koWordOfDay.exampleRu}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                playKoreanWordOrTeacherAudio(
                  koWordOfDay.korean,
                  koWordOfDay.teacherAudio,
                  settings.ttsRate
                )
              }
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/15 text-emerald-400 text-xs font-bold shrink-0"
            >
              <Volume2 className="w-4 h-4" />
              <span>{t(lang, 'listenBtn')}</span>
            </button>
          </div>
        </div>
      )}

      {!isMeline && ruWordOfDay && (
        <div className="surface rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {t(lang, 'wordOfDay')}
            </span>
            <div className="flex items-baseline gap-3 flex-wrap">
              <RussianText
                text={ruWordOfDay.stressed}
                showStress={settings.showStress}
                className="text-2xl font-bold"
              />
              <span className="font-cursive-ru text-2xl text-[var(--text-secondary)]">
                {ruWordOfDay.stressed.replace(/\u0301/g, '')}
              </span>
              <span className="text-sm font-semibold text-emerald-400">{ruWordOfDay.meaning}</span>
              <span className="text-xs text-[var(--text-muted)]">[{ruWordOfDay.pronunciation}]</span>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="px-3.5 py-2 rounded-xl surface-2 text-xs">
              <RussianText
                text={ruWordOfDay.exampleRu}
                showStress={settings.showStress}
                className="font-semibold block"
              />
              <span className="text-[var(--text-secondary)]">{ruWordOfDay.exampleKo}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                playRussianWordOrTeacherAudio(
                  ruWordOfDay.stressed,
                  ruWordOfDay.teacherAudio,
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
