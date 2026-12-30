import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  DEFAULT_SETTINGS,
  initializeDatabase,
  type AppNotification,
  type AppSettings,
  type SyncConfig,
} from './db/database';
import { decodeTeacherInvite, syncAsStudent } from './lib/gistSync';
import {
  applyPwaUpdate,
  initPwaAutoUpdate,
  subscribePwaState,
  type PwaUpdateState,
} from './lib/pwa';
import { isCardDue } from './lib/fsrs';
import { Layout, type NavTab } from './components/Layout';
import { CheatSheetDrawer } from './components/CheatSheetDrawer';
import { NotificationDrawer } from './components/NotificationDrawer';
import { RoleGate } from './components/RoleGate';
import { Dashboard } from './pages/Dashboard';
import { AlphabetLab } from './pages/AlphabetLab';
import { VocabStudy } from './pages/VocabStudy';
import { GrammarDrill } from './pages/GrammarDrill';
import { Settings } from './pages/Settings';
import { TeacherDashboard } from './pages/TeacherDashboard';
import type { AppLanguage } from './i18n/translations';

const THEME_META_COLOR = {
  dark: '#171c26',
  sepia: '#faf6ec',
  light: '#ffffff',
};

export function App() {
  const [ready, setReady] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<{ gistId: string; token: string } | null>(
    null
  );
  const [pwaState, setPwaState] = useState<PwaUpdateState>({
    offlineReady: false,
    needRefresh: false,
    checking: false,
    lastCheckedAt: null,
  });

  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    // Detect 1-tap Teacher Invite URL (?invite=...)
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('invite');
    if (inviteCode) {
      const decoded = decodeTeacherInvite(inviteCode);
      if (decoded) {
        setPendingInvite(decoded);
      }
      // Clean sensitive invite token from URL bar immediately
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState({}, document.title, cleanUrl);
    }

    void initializeDatabase().then(() => setReady(true));
    initPwaAutoUpdate();
    return subscribePwaState(setPwaState);
  }, []);

  const settings = useLiveQuery(() => db.settings.get('default'), []) ?? DEFAULT_SETTINGS;
  const vocab = useLiveQuery(() => db.vocab.toArray(), []) ?? [];
  const letterProgress = useLiveQuery(() => db.letterProgress.toArray(), []) ?? [];
  const dailyActivities = useLiveQuery(() => db.dailyActivity.toArray(), []) ?? [];
  const handwritingSubmissions = useLiveQuery(() => db.handwritingSubmissions.toArray(), []) ?? [];
  const teacherLetterAudios = useLiveQuery(() => db.teacherLetterAudio.toArray(), []) ?? [];
  const notifications = useLiveQuery(() => db.notifications.toArray(), []) ?? [];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_META_COLOR[settings.theme]);
    }
  }, [settings.theme]);

  const handleUpdateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const latest = (await db.settings.get('default')) ?? DEFAULT_SETTINGS;
      await db.settings.put({ ...latest, ...patch, id: 'default' });
    },
    []
  );

  const runStudentSync = useCallback(async () => {
    const latest = await db.settings.get('default');
    if (!latest?.syncConfig?.gistId || !latest?.syncConfig?.token) return;
    setSyncing(true);
    try {
      await syncAsStudent(latest.syncConfig);
    } catch {
      // Offline or transient network error — will retry next sync
    } finally {
      setSyncing(false);
    }
  }, []);

  // Debounced auto-sync after student completes an action
  const scheduleStudentSync = useCallback(() => {
    if (!settings.syncConfig?.gistId || !settings.syncConfig?.autoSync) return;
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      void runStudentSync();
    }, 2500);
  }, [settings.syncConfig, runStudentSync]);

  // Auto-sync on launch & foreground resume in Student Mode to pick up new teacher words/audio/alerts
  useEffect(() => {
    if (!ready || settings.role !== 'student' || !settings.syncConfig?.gistId) return;
    void runStudentSync();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void runStudentSync();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [ready, settings.role, settings.syncConfig?.gistId, runStudentSync]);

  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const dueCount = vocab.filter((v) => isCardDue(v.card)).length;

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => db.notifications.update(n.id, { read: true })));
  };

  const handleClickNotification = async (notif: AppNotification) => {
    await db.notifications.update(notif.id, { read: true });
    setNotificationsOpen(false);
    setActiveTab(notif.targetTab);
  };

  if (!ready) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[var(--bg-app)] text-[var(--text-secondary)] text-sm">
        Кириллица Studio...
      </div>
    );
  }

  // First-visit Role Selector (OR when opening via a Teacher Invite Link)
  if (settings.role === 'unset' || pendingInvite) {
    return (
      <RoleGate
        language={settings.language}
        onChangeLanguage={(lang) => void handleUpdateSettings({ language: lang })}
        pendingInvite={pendingInvite}
        onChooseStudent={() => {
          setPendingInvite(null);
          void handleUpdateSettings({ role: 'student' });
        }}
        onChooseTeacher={(syncCfg?: SyncConfig, preferredLang?: AppLanguage) => {
          setPendingInvite(null);
          void handleUpdateSettings({
            role: 'teacher',
            ...(preferredLang ? { language: preferredLang } : {}),
            ...(syncCfg ? { syncConfig: syncCfg } : {}),
          });
        }}
      />
    );
  }

  // Teacher Mode Portal
  if (settings.role === 'teacher') {
    return (
      <TeacherDashboard
        settings={settings}
        onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
      />
    );
  }

  // Student Mode (Default remembered once chosen!)
  return (
    <>
      <Layout
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        settings={settings}
        onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
        onOpenCheatSheet={() => setCheatSheetOpen(true)}
        onOpenNotifications={() => setNotificationsOpen(true)}
        unreadNotifications={unreadNotifications}
        syncing={syncing}
        onSyncNow={() => void runStudentSync()}
        pwaState={pwaState}
        onApplyUpdate={() => void applyPwaUpdate()}
        dueCount={dueCount}
      >
        {activeTab === 'dashboard' && (
          <Dashboard
            vocab={vocab}
            letterProgress={letterProgress}
            dailyActivities={dailyActivities}
            settings={settings}
            unreadNotifications={unreadNotifications}
            onOpenNotifications={() => setNotificationsOpen(true)}
            onNavigate={setActiveTab}
          />
        )}
        {activeTab === 'alphabet' && (
          <AlphabetLab
            letterProgress={letterProgress}
            teacherLetterAudios={teacherLetterAudios}
            handwritingSubmissions={handwritingSubmissions}
            settings={settings}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
            onTriggerSync={scheduleStudentSync}
          />
        )}
        {activeTab === 'vocab' && (
          <VocabStudy
            vocab={vocab}
            settings={settings}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
            onTriggerSync={scheduleStudentSync}
          />
        )}
        {activeTab === 'grammar' && (
          <GrammarDrill
            settings={settings}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
            onOpenCheatSheet={() => setCheatSheetOpen(true)}
            onTriggerSync={scheduleStudentSync}
          />
        )}
        {activeTab === 'settings' && (
          <Settings
            settings={settings}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
            pwaState={pwaState}
            onApplyUpdate={() => void applyPwaUpdate()}
            syncing={syncing}
            onSyncNow={runStudentSync}
          />
        )}
      </Layout>

      <CheatSheetDrawer open={cheatSheetOpen} onClose={() => setCheatSheetOpen(false)} />
      <NotificationDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        language={settings.language}
        notifications={notifications}
        onMarkAllRead={() => void handleMarkAllRead()}
        onClickNotification={(n) => void handleClickNotification(n)}
      />
    </>
  );
}

export default App;
