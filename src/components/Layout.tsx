import React from 'react';
import {
  Bell,
  BookMarked,
  BookOpen,
  GraduationCap,
  Home,
  Languages,
  Mic,
  Moon,
  PenTool,
  RefreshCw,
  ScrollText,
  Settings,
  Sun,
  UserCheck,
} from 'lucide-react';
import type { AppSettings, ThemeMode } from '../db/database';
import { t } from '../i18n/translations';
import type { PwaUpdateState } from '../lib/pwa';

export type NavTab =
  | 'dashboard'
  | 'alphabet'
  | 'vocab'
  | 'pronunciation'
  | 'grammar'
  | 'teach'
  | 'settings';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenCheatSheet: () => void;
  onOpenNotifications: () => void;
  unreadNotifications: number;
  syncing: boolean;
  onSyncNow: () => void;
  pwaState: PwaUpdateState;
  onApplyUpdate: () => void;
  dueCount: number;
  teachBadgeCount?: number;
  children: React.ReactNode;
}

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  dark: 'sepia',
  sepia: 'light',
  light: 'dark',
};

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  settings,
  onUpdateSettings,
  onOpenCheatSheet,
  onOpenNotifications,
  unreadNotifications,
  syncing,
  onSyncNow,
  pwaState,
  onApplyUpdate,
  dueCount,
  teachBadgeCount = 0,
  children,
}) => {
  const lang = settings.language;
  const isMeline = settings.role === 'teacher';

  const navItems: {
    id: NavTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    highlight?: boolean;
  }[] = isMeline
    ? [
        { id: 'dashboard', label: lang === 'ru' ? 'Главная' : '홈', mobileLabel: lang === 'ru' ? 'Дом' : '홈', icon: Home },
        { id: 'alphabet', label: lang === 'ru' ? 'Хангыль' : '한글', mobileLabel: lang === 'ru' ? 'Ханг.' : '한글', icon: PenTool },
        { id: 'vocab', label: lang === 'ru' ? 'Слова KO' : '한국어', mobileLabel: lang === 'ru' ? 'Слова' : '단어', icon: BookMarked },
        { id: 'pronunciation', label: lang === 'ru' ? 'Озвучка' : '발음', mobileLabel: lang === 'ru' ? 'Голос' : '발음', icon: Mic },
        { id: 'grammar', label: lang === 'ru' ? 'Грамм.' : '문법', mobileLabel: lang === 'ru' ? 'Грам.' : '문법', icon: GraduationCap },
        {
          id: 'teach',
          label: lang === 'ru' ? 'Сонхун' : '성훈 관리',
          mobileLabel: lang === 'ru' ? 'Сонх.' : '성훈',
          icon: UserCheck,
          highlight: true,
        },
        { id: 'settings', label: lang === 'ru' ? 'Настр.' : '설정', mobileLabel: lang === 'ru' ? 'Настр' : '설정', icon: Settings },
      ]
    : [
        { id: 'dashboard', label: t(lang, 'navHome'), mobileLabel: lang === 'ru' ? 'Дом' : '홈', icon: Home },
        { id: 'alphabet', label: t(lang, 'navAlphabet'), mobileLabel: lang === 'ru' ? 'АБВ' : '글자', icon: PenTool },
        { id: 'vocab', label: t(lang, 'navVocab'), mobileLabel: lang === 'ru' ? 'Слова' : '단어', icon: BookMarked },
        { id: 'pronunciation', label: t(lang, 'navPronunciation'), mobileLabel: lang === 'ru' ? 'Голос' : '발음', icon: Mic },
        { id: 'grammar', label: t(lang, 'navGrammar'), mobileLabel: lang === 'ru' ? 'Грам.' : '문법', icon: GraduationCap },
        {
          id: 'teach',
          label: 'Meline',
          mobileLabel: 'Meline',
          icon: UserCheck,
          highlight: true,
        },
        { id: 'settings', label: t(lang, 'navSettings'), mobileLabel: lang === 'ru' ? 'Настр' : '설정', icon: Settings },
      ];

  const themeLabel =
    settings.theme === 'dark'
      ? t(lang, 'themeDark')
      : settings.theme === 'sepia'
        ? t(lang, 'themeSepia')
        : t(lang, 'themeLight');

  const cycleTheme = () => {
    onUpdateSettings({ theme: NEXT_THEME[settings.theme] });
  };

  const toggleLanguage = () => {
    onUpdateSettings({ language: lang === 'ko' ? 'ru' : 'ko' });
  };

  const ThemeIcon =
    settings.theme === 'dark' ? Moon : settings.theme === 'sepia' ? ScrollText : Sun;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col md:flex-row bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Desktop / Tab S7 FE Landscape Navigation Rail (Unified for BOTH 성훈 & Meline!) */}
      <aside className="hidden md:flex flex-col items-center justify-between w-[86px] shrink-0 py-3 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] select-none">
        <div className="flex flex-col items-center gap-2 w-full">
          {/* Active Profile Avatar Badge */}
          <button
            type="button"
            onClick={() => onSelectTab('dashboard')}
            className="flex flex-col items-center gap-1 group"
            title={isMeline ? 'Meline (🇰🇷 공부 · 🇷🇺 선생님)' : '성훈 (🇷🇺 공부 · 🇰🇷 선생님)'}
          >
            <div
              className={`w-11 h-11 rounded-2xl text-white font-bold flex items-center justify-center shadow-md text-lg transition group-hover:scale-105 ${
                isMeline ? 'bg-emerald-500' : 'bg-[var(--accent)]'
              }`}
            >
              {isMeline ? 'M' : '성'}
            </div>
            <span
              className={`text-[10px] font-bold leading-none ${
                isMeline ? 'text-emerald-400' : 'text-[var(--accent)]'
              }`}
            >
              {isMeline ? 'Meline' : '성훈'}
            </span>
          </button>

          {/* Primary Navigation */}
          <nav className="flex flex-col items-center gap-1 w-full px-2 mt-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative w-full py-2 rounded-xl flex flex-col items-center justify-center gap-1 transition ${
                    active
                      ? isMeline
                        ? 'bg-emerald-500/18 text-emerald-400 font-semibold'
                        : 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : item.highlight
                        ? 'text-amber-400 hover:bg-amber-500/12'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] leading-none truncate max-w-full px-0.5">
                    {item.label}
                  </span>
                  {item.id === 'vocab' && dueCount > 0 && (
                    <span className="absolute top-1 right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                      {dueCount > 99 ? '99+' : dueCount}
                    </span>
                  )}
                  {item.id === 'teach' && teachBadgeCount > 0 && (
                    <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center">
                      {teachBadgeCount > 9 ? '9+' : teachBadgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom quick tools */}
        <div className="flex flex-col items-center gap-1 w-full px-2">
          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative w-full py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--accent)] transition"
            title={t(lang, 'notifications')}
          >
            <Bell className={`w-4 h-4 ${unreadNotifications > 0 ? 'text-amber-400' : ''}`} />
            <span className="text-[9px]">{lang === 'ru' ? 'Увед.' : '알림'}</span>
            {unreadNotifications > 0 && (
              <span className="absolute top-0.5 right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center animate-bounce">
                {unreadNotifications}
              </span>
            )}
          </button>

          {settings.syncConfig?.gistId && (
            <button
              type="button"
              onClick={onSyncNow}
              disabled={syncing}
              className="w-full py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-emerald-400 hover:bg-[var(--bg-surface-2)] transition disabled:opacity-50"
              title={t(lang, 'syncNow')}
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span className="text-[9px]">{lang === 'ru' ? 'Синхр.' : '동기화'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleLanguage}
            className="w-full py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--accent)] transition"
            title="한국어 / Русский"
          >
            <Languages className="w-4 h-4" />
            <span className="text-[9px] font-bold">{lang === 'ko' ? '한/RU' : 'RU/한'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenCheatSheet}
            className="w-full py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--accent)] transition"
            title={t(lang, 'navCheatSheet')}
          >
            <BookOpen className="w-4 h-4" />
            <span className="text-[9px]">{t(lang, 'navCheatSheet')}</span>
          </button>

          {!isMeline && (
            <button
              type="button"
              onClick={() => onUpdateSettings({ showStress: !settings.showStress })}
              className={`w-full py-1.5 rounded-xl flex flex-col items-center gap-0.5 transition ${
                settings.showStress
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              <span className="text-xs font-cyrillic font-bold leading-none">а́</span>
              <span className="text-[9px]">
                {settings.showStress ? t(lang, 'stressOn') : t(lang, 'stressOff')}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={cycleTheme}
            className="w-full py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] transition"
          >
            <ThemeIcon className="w-4 h-4" />
            <span className="text-[9px]">{themeLabel}</span>
          </button>
        </div>
      </aside>

      {/* Portrait / Narrow Top Bar */}
      <header className="flex md:hidden items-center justify-between px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        <div className="flex items-center gap-2">
          <div
            className={`w-8 h-8 rounded-xl text-white text-sm font-bold flex items-center justify-center ${
              isMeline ? 'bg-emerald-500' : 'bg-[var(--accent)]'
            }`}
          >
            {isMeline ? 'M' : '성'}
          </div>
          <span className="font-bold text-sm">{isMeline ? 'Meline' : '성훈'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenNotifications}
            className="relative p-2 rounded-lg surface-2 text-[var(--text-secondary)]"
          >
            <Bell className={`w-4 h-4 ${unreadNotifications > 0 ? 'text-amber-400' : ''}`} />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                {unreadNotifications}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={toggleLanguage}
            className="px-2 py-1 rounded-lg surface-2 text-xs font-bold"
          >
            {lang === 'ko' ? '한/RU' : 'RU/한'}
          </button>
          <button
            type="button"
            onClick={onOpenCheatSheet}
            className="p-2 rounded-lg surface-2 text-[var(--text-secondary)]"
          >
            <BookOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            className="p-2 rounded-lg surface-2 text-[var(--text-secondary)]"
          >
            <ThemeIcon className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col">
        {pwaState.needRefresh && (
          <div className="px-4 py-2 bg-[var(--accent)] text-white flex items-center justify-between gap-3 text-xs sm:text-sm shrink-0">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>{t(lang, 'newUpdateBanner')}</span>
            </div>
            <button
              type="button"
              onClick={onApplyUpdate}
              className="px-3 py-1 rounded-lg bg-white text-slate-900 font-semibold text-xs shrink-0 hover:bg-slate-100"
            >
              {t(lang, 'applyNow')}
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
      </main>

      {/* Portrait Bottom Navigation (Grid-7 tuned for 360px phones like POCO C51 & Galaxy S21) */}
      <nav className="grid grid-cols-7 md:hidden py-1.5 px-1 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-[9.5px] min-w-0 ${
                active
                  ? isMeline
                    ? 'text-emerald-400 font-bold bg-emerald-500/10'
                    : 'text-[var(--accent)] font-bold bg-[var(--accent-soft)]'
                  : item.highlight
                    ? 'text-amber-400'
                    : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full px-0.5 leading-tight">{item.mobileLabel}</span>
              {item.id === 'vocab' && dueCount > 0 && (
                <span className="absolute top-0 right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-rose-500 text-white text-[8px] font-bold flex items-center justify-center">
                  {dueCount > 99 ? '99' : dueCount}
                </span>
              )}
              {item.id === 'teach' && teachBadgeCount > 0 && (
                <span className="absolute top-0 right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-amber-500 text-white text-[8px] font-bold flex items-center justify-center">
                  {teachBadgeCount > 9 ? '9+' : teachBadgeCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
