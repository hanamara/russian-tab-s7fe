import React from 'react';
import {
  BookMarked,
  BookOpen,
  GraduationCap,
  Home,
  Moon,
  PenTool,
  RefreshCw,
  Settings,
  Sun,
  ScrollText,
} from 'lucide-react';
import type { AppSettings, ThemeMode } from '../db/database';
import type { PwaUpdateState } from '../lib/pwa';

export type NavTab = 'dashboard' | 'alphabet' | 'vocab' | 'grammar' | 'settings';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenCheatSheet: () => void;
  pwaState: PwaUpdateState;
  onApplyUpdate: () => void;
  dueCount: number;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: '홈', icon: Home },
  { id: 'alphabet', label: '필기체', icon: PenTool },
  { id: 'vocab', label: '단어장', icon: BookMarked },
  { id: 'grammar', label: '6격·동사', icon: GraduationCap },
  { id: 'settings', label: '설정', icon: Settings },
];

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  dark: 'sepia',
  sepia: 'light',
  light: 'dark',
};

const THEME_LABEL: Record<ThemeMode, string> = {
  dark: '다크',
  sepia: '종이',
  light: '라이트',
};

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  settings,
  onUpdateSettings,
  onOpenCheatSheet,
  pwaState,
  onApplyUpdate,
  dueCount,
  children,
}) => {
  const cycleTheme = () => {
    onUpdateSettings({ theme: NEXT_THEME[settings.theme] });
  };

  const ThemeIcon =
    settings.theme === 'dark' ? Moon : settings.theme === 'sepia' ? ScrollText : Sun;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col md:flex-row bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Desktop / Tab S7 FE Landscape Navigation Rail */}
      <aside className="hidden md:flex flex-col items-center justify-between w-[80px] shrink-0 py-4 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] select-none">
        <div className="flex flex-col items-center gap-3 w-full">
          {/* App Brand Mark */}
          <button
            type="button"
            onClick={() => onSelectTab('dashboard')}
            className="w-11 h-11 rounded-2xl bg-[var(--accent)] text-white font-cursive-alt text-2xl font-bold flex items-center justify-center shadow-md mb-1"
            title="Кириллица Studio"
          >
            Я
          </button>

          {/* Primary Navigation */}
          <nav className="flex flex-col items-center gap-1.5 w-full px-2">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`relative w-full py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 transition ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] leading-none">{item.label}</span>
                  {item.id === 'vocab' && dueCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center">
                      {dueCount > 99 ? '99+' : dueCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom quick tools: Cheat sheet, Stress toggle, Theme */}
        <div className="flex flex-col items-center gap-2 w-full px-2">
          <button
            type="button"
            onClick={onOpenCheatSheet}
            className="w-full py-2 rounded-xl flex flex-col items-center gap-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--accent)] transition"
            title="6격·성별·동사 치트시트"
          >
            <BookOpen className="w-4 h-4" />
            <span className="text-[10px]">문법표</span>
          </button>

          <button
            type="button"
            onClick={() => onUpdateSettings({ showStress: !settings.showStress })}
            className={`w-full py-2 rounded-xl flex flex-col items-center gap-0.5 transition ${
              settings.showStress
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)]'
            }`}
            title="강세 기호(а́) 표시 켜기/끄기"
          >
            <span className="text-sm font-cyrillic font-bold leading-none">а́</span>
            <span className="text-[10px]">{settings.showStress ? '강세 ON' : '강세 OFF'}</span>
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            className="w-full py-2 rounded-xl flex flex-col items-center gap-0.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface-2)] transition"
            title="테마 전환 (다크 / 종이 / 라이트)"
          >
            <ThemeIcon className="w-4 h-4" />
            <span className="text-[10px]">{THEME_LABEL[settings.theme]}</span>
          </button>
        </div>
      </aside>

      {/* Portrait / Narrow Top Bar */}
      <header className="flex md:hidden items-center justify-between px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[var(--accent)] text-white font-cursive-alt text-lg font-bold flex items-center justify-center">
            Я
          </div>
          <span className="font-bold text-sm">Кириллица Studio</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateSettings({ showStress: !settings.showStress })}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
              settings.showStress
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'surface-2 text-[var(--text-secondary)]'
            }`}
          >
            а́ {settings.showStress ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={onOpenCheatSheet}
            className="p-2 rounded-lg surface-2 text-[var(--text-secondary)]"
            title="문법 치트시트"
          >
            <BookOpen className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            className="p-2 rounded-lg surface-2 text-[var(--text-secondary)]"
            title="테마 변경"
          >
            <ThemeIcon className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="relative flex-1 min-w-0 min-h-0 overflow-hidden flex flex-col">
        {/* Zero-APK PWA Update Ready Notification */}
        {pwaState.needRefresh && (
          <div className="px-4 py-2 bg-[var(--accent)] text-white flex items-center justify-between gap-3 text-xs sm:text-sm shrink-0">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span>새 업데이트가 준비되었습니다! APK 없이 바로 최신 버전으로 전환할 수 있어요.</span>
            </div>
            <button
              type="button"
              onClick={onApplyUpdate}
              className="px-3 py-1 rounded-lg bg-white text-slate-900 font-semibold text-xs shrink-0 hover:bg-slate-100"
            >
              지금 적용
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
      </main>

      {/* Portrait Bottom Navigation */}
      <nav className="flex md:hidden items-center justify-around py-1.5 px-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-xl text-[11px] ${
                active ? 'text-[var(--accent)] font-semibold' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
              {item.id === 'vocab' && dueCount > 0 && (
                <span className="absolute top-0.5 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                  {dueCount > 99 ? '99+' : dueCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
