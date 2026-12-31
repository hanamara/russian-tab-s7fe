import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  DEFAULT_SETTINGS,
  initializeDatabase,
  readCachedLanguage,
  readCachedRole,
  writeCachedLanguage,
  writeCachedRole,
  type AppNotification,
  type AppSettings,
  type SyncConfig,
  type UserRole,
} from './db/database';
import { decodeTeacherInvite, syncAsMeline, syncAsStudent } from './lib/gistSync';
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
import { PronunciationStudy } from './pages/PronunciationStudy';
import { GrammarDrill } from './pages/GrammarDrill';
import { KoreanAlphabetLab } from './pages/KoreanAlphabetLab';
import { KoreanVocabStudy } from './pages/KoreanVocabStudy';
import { KoreanPronunciationStudy } from './pages/KoreanPronunciationStudy';
import { KoreanGrammarDrill } from './pages/KoreanGrammarDrill';
import { PartnerTeacherHub } from './pages/PartnerTeacherHub';
import { Settings } from './pages/Settings';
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

  // Instant React + localStorage mirror for profile (성훈/Meline) & language
  const [roleState, setRoleState] = useState<UserRole>(() => readCachedRole() ?? 'unset');
  const [langState, setLangState] = useState<AppLanguage>(() => readCachedLanguage() ?? 'ko');

  const [pwaState, setPwaState] = useState<PwaUpdateState>({
    offlineReady: false,
    needRefresh: false,
    checking: false,
    lastCheckedAt: null,
  });

  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('invite');
    if (inviteCode) {
      const decoded = decodeTeacherInvite(inviteCode);
      if (decoded) {
        setPendingInvite(decoded);
      }
      const cleanUrl = `${window.location.origin}${window.location.pathname}`;
      window.history.replaceState({}, document.title, cleanUrl);
    }

    void initializeDatabase().then(async () => {
      const stored = await db.settings.get('default');
      const cachedRole = readCachedRole();
      const cachedLang = readCachedLanguage();
      if (cachedRole) {
        setRoleState(cachedRole);
        if (stored && stored.role !== cachedRole) {
          await db.settings.update('default', { role: cachedRole });
        }
      } else if (stored?.role) {
        setRoleState(stored.role);
        writeCachedRole(stored.role);
      }

      if (cachedLang) {
        setLangState(cachedLang);
        if (stored && stored.language !== cachedLang) {
          await db.settings.update('default', { language: cachedLang });
        }
      } else if (stored?.language) {
        setLangState(stored.language);
        writeCachedLanguage(stored.language);
      }

      setReady(true);
    });

    initPwaAutoUpdate();
    return subscribePwaState(setPwaState);
  }, []);

  const dbSettings = useLiveQuery(() => db.settings.get('default'), []) ?? DEFAULT_SETTINGS;
  const settings: AppSettings = {
    ...dbSettings,
    role: roleState,
    language: langState,
  };
  const isMeline = roleState === 'teacher';

  // Russian learning data (Seonghun)
  const vocab = useLiveQuery(() => db.vocab.toArray(), []) ?? [];
  const letterProgress = useLiveQuery(() => db.letterProgress.toArray(), []) ?? [];
  const dailyActivities = useLiveQuery(() => db.dailyActivity.toArray(), []) ?? [];
  const handwritingSubmissions = useLiveQuery(() => db.handwritingSubmissions.toArray(), []) ?? [];
  const teacherLetterAudios = useLiveQuery(() => db.teacherLetterAudio.toArray(), []) ?? [];
  const teacherLetterSpecimens = useLiveQuery(() => db.teacherLetterSpecimens.toArray(), []) ?? [];

  // Korean learning data (Meline)
  const koVocab = useLiveQuery(() => db.koVocab.toArray(), []) ?? [];
  const koLetterProgress = useLiveQuery(() => db.koLetterProgress.toArray(), []) ?? [];
  const koDailyActivities = useLiveQuery(() => db.koDailyActivity.toArray(), []) ?? [];
  const koHandwritingSubmissions =
    useLiveQuery(() => db.koHandwritingSubmissions.toArray(), []) ?? [];
  const koTeacherLetterAudios = useLiveQuery(() => db.koTeacherLetterAudio.toArray(), []) ?? [];
  const koTeacherLetterSpecimens =
    useLiveQuery(() => db.koTeacherLetterSpecimens.toArray(), []) ?? [];

  // Shared 2-person data
  const threadMessages = useLiveQuery(() => db.threadMessages.toArray(), []) ?? [];
  const catchmindRounds = useLiveQuery(() => db.catchmindRounds.toArray(), []) ?? [];
  const notifications = useLiveQuery(() => db.notifications.toArray(), []) ?? [];

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', THEME_META_COLOR[settings.theme]);
    }
  }, [settings.theme]);

  const handleUpdateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    if (patch.role !== undefined) {
      setRoleState(patch.role);
      writeCachedRole(patch.role);
      setActiveTab('dashboard');
    }
    if (patch.language !== undefined) {
      setLangState(patch.language);
      writeCachedLanguage(patch.language);
    }

    try {
      const latest = (await db.settings.get('default')) ?? DEFAULT_SETTINGS;
      await db.settings.put({ ...latest, ...patch, id: 'default' });
    } catch {
      // localStorage + React state already switched cleanly
    }
  }, []);

  const runActiveSync = useCallback(async () => {
    const latest = await db.settings.get('default');
    if (!latest?.syncConfig?.gistId || !latest?.syncConfig?.token) return;
    setSyncing(true);
    try {
      if (roleState === 'teacher') {
        await syncAsMeline(latest.syncConfig);
      } else {
        await syncAsStudent(latest.syncConfig);
      }
    } catch {
      // Offline or transient network error
    } finally {
      setSyncing(false);
    }
  }, [roleState]);

  const scheduleActiveSync = useCallback(() => {
    if (!settings.syncConfig?.gistId || !settings.syncConfig?.autoSync) return;
    if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    syncTimerRef.current = window.setTimeout(() => {
      void runActiveSync();
    }, 2500);
  }, [settings.syncConfig, runActiveSync]);

  useEffect(() => {
    if (!ready || roleState === 'unset' || !settings.syncConfig?.gistId) return;
    void runActiveSync();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void runActiveSync();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [ready, roleState, settings.syncConfig?.gistId, runActiveSync]);

  const unreadNotifications = notifications.filter((n) => !n.read).length;
  const dueCount = isMeline
    ? koVocab.filter((v) => isCardDue(v.card)).length
    : vocab.filter((v) => isCardDue(v.card)).length;

  const teachBadgeCount = isMeline
    ? handwritingSubmissions.filter((h) => !h.teacherComment).length
    : koHandwritingSubmissions.filter((h) => !h.teacherComment).length;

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
        성훈 & Meline Studio...
      </div>
    );
  }

  // First-visit Profile Selector (only when role === 'unset' or opened via invite link)
  if (roleState === 'unset' || pendingInvite) {
    return (
      <RoleGate
        language={langState}
        onChangeLanguage={(lang) => void handleUpdateSettings({ language: lang })}
        pendingInvite={pendingInvite}
        onChooseSeonghun={() => {
          setPendingInvite(null);
          void handleUpdateSettings({ role: 'student' });
        }}
        onChooseMeline={(syncCfg?: SyncConfig, preferredLang?: AppLanguage) => {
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

  // Unified Cozy Left-Sidebar Studio for BOTH 성훈 and Meline!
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
        onSyncNow={() => void runActiveSync()}
        pwaState={pwaState}
        onApplyUpdate={() => void applyPwaUpdate()}
        dueCount={dueCount}
        teachBadgeCount={teachBadgeCount}
      >
        {activeTab === 'dashboard' && (
          <Dashboard
            vocab={vocab}
            letterProgress={letterProgress}
            dailyActivities={dailyActivities}
            handwritingSubmissions={handwritingSubmissions}
            koVocab={koVocab}
            koLetterProgress={koLetterProgress}
            koDailyActivities={koDailyActivities}
            koHandwritingSubmissions={koHandwritingSubmissions}
            threadMessages={threadMessages}
            catchmindRounds={catchmindRounds}
            settings={settings}
            unreadNotifications={unreadNotifications}
            onOpenNotifications={() => setNotificationsOpen(true)}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
            onNavigate={setActiveTab}
            onTriggerSync={scheduleActiveSync}
          />
        )}

        {activeTab === 'alphabet' &&
          (isMeline ? (
            <KoreanAlphabetLab
              letterProgress={koLetterProgress}
              teacherLetterAudios={koTeacherLetterAudios}
              teacherLetterSpecimens={koTeacherLetterSpecimens}
              handwritingSubmissions={koHandwritingSubmissions}
              threadMessages={threadMessages}
              settings={settings}
              onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
              onTriggerSync={scheduleActiveSync}
            />
          ) : (
            <AlphabetLab
              letterProgress={letterProgress}
              teacherLetterAudios={teacherLetterAudios}
              teacherLetterSpecimens={teacherLetterSpecimens}
              handwritingSubmissions={handwritingSubmissions}
              threadMessages={threadMessages}
              settings={settings}
              onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
              onTriggerSync={scheduleActiveSync}
            />
          ))}

        {activeTab === 'vocab' &&
          (isMeline ? (
            <KoreanVocabStudy
              vocab={koVocab}
              threadMessages={threadMessages}
              settings={settings}
              onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
              onTriggerSync={scheduleActiveSync}
            />
          ) : (
            <VocabStudy
              vocab={vocab}
              threadMessages={threadMessages}
              settings={settings}
              onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
              onTriggerSync={scheduleActiveSync}
            />
          ))}

        {activeTab === 'pronunciation' &&
          (isMeline ? (
            <KoreanPronunciationStudy
              vocab={koVocab}
              threadMessages={threadMessages}
              settings={settings}
              onGoToVocab={() => setActiveTab('vocab')}
              onTriggerSync={scheduleActiveSync}
            />
          ) : (
            <PronunciationStudy
              vocab={vocab}
              threadMessages={threadMessages}
              settings={settings}
              onGoToVocab={() => setActiveTab('vocab')}
              onTriggerSync={scheduleActiveSync}
            />
          ))}

        {activeTab === 'grammar' &&
          (isMeline ? (
            <KoreanGrammarDrill
              settings={settings}
              onTriggerSync={scheduleActiveSync}
            />
          ) : (
            <GrammarDrill
              settings={settings}
              onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
              onOpenCheatSheet={() => setCheatSheetOpen(true)}
              onTriggerSync={scheduleActiveSync}
            />
          ))}

        {activeTab === 'teach' && (
          <PartnerTeacherHub
            teachLang={isMeline ? 'ru' : 'ko'}
            settings={settings}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
          />
        )}

        {activeTab === 'settings' && (
          <Settings
            settings={settings}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
            pwaState={pwaState}
            onApplyUpdate={() => void applyPwaUpdate()}
            syncing={syncing}
            onSyncNow={runActiveSync}
          />
        )}
      </Layout>

      <CheatSheetDrawer open={cheatSheetOpen} onClose={() => setCheatSheetOpen(false)} />
      <NotificationDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        language={langState}
        notifications={notifications}
        onMarkAllRead={() => void handleMarkAllRead()}
        onClickNotification={(n) => void handleClickNotification(n)}
      />
    </>
  );
}

export default App;
