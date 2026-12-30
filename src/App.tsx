import React, { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  DEFAULT_SETTINGS,
  initializeDatabase,
  type AppSettings,
} from './db/database';
import {
  applyPwaUpdate,
  initPwaAutoUpdate,
  subscribePwaState,
  type PwaUpdateState,
} from './lib/pwa';
import { isCardDue } from './lib/fsrs';
import { Layout, type NavTab } from './components/Layout';
import { CheatSheetDrawer } from './components/CheatSheetDrawer';
import { Dashboard } from './pages/Dashboard';
import { AlphabetLab } from './pages/AlphabetLab';
import { VocabStudy } from './pages/VocabStudy';
import { GrammarDrill } from './pages/GrammarDrill';
import { Settings } from './pages/Settings';

const THEME_META_COLOR = {
  dark: '#171c26',
  sepia: '#faf6ec',
  light: '#ffffff',
};

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  const [pwaState, setPwaState] = useState<PwaUpdateState>({
    offlineReady: false,
    needRefresh: false,
    checking: false,
    lastCheckedAt: null,
  });

  useEffect(() => {
    void initializeDatabase().then(() => setReady(true));
    initPwaAutoUpdate();
    return subscribePwaState(setPwaState);
  }, []);

  const settings = useLiveQuery(() => db.settings.get('default'), []) ?? DEFAULT_SETTINGS;
  const vocab = useLiveQuery(() => db.vocab.toArray(), []) ?? [];
  const letterProgress = useLiveQuery(() => db.letterProgress.toArray(), []) ?? [];
  const dailyActivities = useLiveQuery(() => db.dailyActivity.toArray(), []) ?? [];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_META_COLOR[settings.theme]);
    }
  }, [settings.theme]);

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    await db.settings.put({ ...settings, ...patch, id: 'default' });
  };

  const dueCount = vocab.filter((v) => isCardDue(v.card)).length;

  if (!ready) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg-app)] text-[var(--text-secondary)] text-sm">
        Кириллица Studio 불러오는 중...
      </div>
    );
  }

  return (
    <>
      <Layout
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onOpenCheatSheet={() => setCheatSheetOpen(true)}
        pwaState={pwaState}
        onApplyUpdate={() => void applyPwaUpdate()}
        dueCount={dueCount}
      >
        {activeTab === 'dashboard' && (
          <Dashboard
            vocab={vocab}
            letterProgress={letterProgress}
            dailyActivities={dailyActivities}
            showStress={settings.showStress}
            ttsRate={settings.ttsRate}
            onNavigate={setActiveTab}
          />
        )}
        {activeTab === 'alphabet' && (
          <AlphabetLab
            letterProgress={letterProgress}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
          />
        )}
        {activeTab === 'vocab' && (
          <VocabStudy
            vocab={vocab}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
          />
        )}
        {activeTab === 'grammar' && (
          <GrammarDrill
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onOpenCheatSheet={() => setCheatSheetOpen(true)}
          />
        )}
        {activeTab === 'settings' && (
          <Settings
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            pwaState={pwaState}
            onApplyUpdate={() => void applyPwaUpdate()}
          />
        )}
      </Layout>

      <CheatSheetDrawer open={cheatSheetOpen} onClose={() => setCheatSheetOpen(false)} />
    </>
  );
}

export default App;
