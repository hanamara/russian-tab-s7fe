import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  Languages,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  UserCheck,
  Volume2,
} from 'lucide-react';
import {
  exportBackupJson,
  importBackupJson,
  type AppSettings,
  type ThemeMode,
} from '../db/database';
import { t } from '../i18n/translations';
import {
  buildTeacherInviteUrl,
  createNewSyncGist,
} from '../lib/gistSync';
import { useDeviceInputProfile } from '../lib/device';
import { checkForPwaUpdate, type PwaUpdateState } from '../lib/pwa';
import { getTtsStatus, speakRussian, type TtsStatus } from '../lib/tts';
import { SPenCanvas } from '../components/SPenCanvas';

interface SettingsProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  pwaState: PwaUpdateState;
  onApplyUpdate: () => void;
  syncing: boolean;
  onSyncNow: () => Promise<void>;
}

export const Settings: React.FC<SettingsProps> = ({
  settings,
  onUpdateSettings,
  pwaState,
  onApplyUpdate,
  syncing,
  onSyncNow,
}) => {
  const lang = settings.language;
  const { hasPenExperience } = useDeviceInputProfile();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ttsStatus, setTtsStatus] = useState<TtsStatus>(() => getTtsStatus());
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  // GitHub Gist 2-person sync state
  const [tokenInput, setTokenInput] = useState(settings.syncConfig?.token ?? '');
  const [gistIdInput, setGistIdInput] = useState(settings.syncConfig?.gistId ?? '');
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncErr, setSyncErr] = useState<string | null>(null);
  const [creatingGist, setCreatingGist] = useState(false);

  useEffect(() => {
    const refreshVoices = () => setTtsStatus(getTtsStatus());
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.onvoiceschanged = refreshVoices;
    }
  }, []);

  const handleManualUpdateCheck = async () => {
    setUpdateMsg(null);
    const res = await checkForPwaUpdate();
    if (res === 'updated') {
      setUpdateMsg(
        lang === 'ru'
          ? 'Найдена новая версия! Нажмите кнопку выше для обновления.'
          : '새 버전이 감지되었습니다! 위 버튼으로 즉시 적용하세요.'
      );
    } else if (res === 'latest') {
      setUpdateMsg(lang === 'ru' ? 'Установлена последняя версия.' : '이미 최신 버전입니다.');
    } else {
      setUpdateMsg(
        lang === 'ru'
          ? 'Автообновление работает в установленном PWA.'
          : '배포된 HTTPS 환경(PWA 설치 후)에서 자동 업데이트가 동작합니다.'
      );
    }
  };

  const handleCreateGist = async () => {
    setSyncMsg(null);
    setSyncErr(null);
    if (!tokenInput.trim()) {
      setSyncErr('먼저 GitHub Personal Access Token(gist 권한)을 입력해 주세요.');
      return;
    }
    setCreatingGist(true);
    try {
      const gistId = await createNewSyncGist(tokenInput.trim());
      setGistIdInput(gistId);
      onUpdateSettings({
        syncConfig: {
          gistId,
          token: tokenInput.trim(),
          autoSync: true,
        },
      });
      setSyncMsg(
        '2인 전용 비공개 GitHub Gist가 생성되었습니다! 아래 「선생님 초대 링크 복사」를 눌러 러시아 친구에게 보내주세요.'
      );
    } catch (err) {
      setSyncErr(err instanceof Error ? err.message : 'Gist 생성 오류');
    } finally {
      setCreatingGist(false);
    }
  };

  const handleSaveSyncConfig = () => {
    setSyncMsg(null);
    setSyncErr(null);
    if (!tokenInput.trim() || !gistIdInput.trim()) {
      setSyncErr('Gist ID와 토큰을 모두 입력해 주세요.');
      return;
    }
    onUpdateSettings({
      syncConfig: {
        gistId: gistIdInput.trim(),
        token: tokenInput.trim(),
        autoSync: true,
      },
    });
    setSyncMsg('동기화 설정이 저장되었습니다. 지금 동기화를 눌러 연동하세요!');
  };

  const handleCopyInviteLink = async () => {
    const cfg = settings.syncConfig;
    if (!cfg?.gistId || !cfg?.token) return;
    const url = buildTeacherInviteUrl(cfg.gistId, cfg.token);
    try {
      await navigator.clipboard.writeText(url);
      setSyncMsg(t(lang, 'inviteCopied'));
    } catch {
      setSyncMsg(url);
    }
  };

  const handleExport = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kirillitsa-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg('학습 기록 백업 파일(JSON)을 다운로드했습니다.');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importBackupJson(text);
      setBackupMsg(
        `복원 완료! 단어 ${res.vocabCount}개 · 학습일 ${res.daysCount}일 기록을 불러왔습니다.`
      );
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : '백업 파일 복원에 실패했습니다.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="p-5 lg:p-8 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{t(lang, 'settingsTitle')}</h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          {t(lang, 'switchModeHint')}
        </p>
      </div>

      {/* 0. Role & Bilingual Switcher */}
      <div className="surface rounded-2xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 font-bold text-sm">
            <UserCheck className="w-4 h-4 text-emerald-400" />
            <span>{lang === 'ru' ? 'Профиль (성훈 / Meline)' : '프로필 전환 (성훈 / Meline)'}</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onUpdateSettings({ role: 'student' })}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                settings.role === 'student'
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'surface-2 text-[var(--text-secondary)]'
              }`}
            >
              💙 성훈 (🇷🇺 공부 · 🇰🇷 선생님)
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ role: 'teacher' })}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                settings.role === 'teacher'
                  ? 'bg-emerald-500 text-white border-emerald-500'
                  : 'surface-2 text-[var(--text-secondary)]'
              }`}
            >
              🌸 Meline (🇰🇷 공부 · 🇷🇺 선생님)
            </button>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center gap-2 font-bold text-sm">
            <Languages className="w-4 h-4 text-[var(--accent)]" />
            <span>{lang === 'ru' ? 'Язык интерфейса' : '앱 표시 언어'}</span>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onUpdateSettings({ language: 'ko' })}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                lang === 'ko'
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'surface-2 text-[var(--text-secondary)]'
              }`}
            >
              🇰🇷 한국어
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ language: 'ru' })}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                lang === 'ru'
                  ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                  : 'surface-2 text-[var(--text-secondary)]'
              }`}
            >
              🇷🇺 Русский
            </button>
          </div>
        </div>
      </div>

      {/* 1. 2-Person GitHub Gist Cloud Sync */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cloud className="w-5 h-5 text-emerald-400" />
            <h2 className="font-bold text-base">{t(lang, 'syncSectionTitle')}</h2>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
              settings.syncConfig?.gistId
                ? 'bg-emerald-500/15 text-emerald-400'
                : 'surface-2 text-[var(--text-muted)]'
            }`}
          >
            {settings.syncConfig?.gistId
              ? `${t(lang, 'synced')} · ${
                  settings.syncConfig.lastSyncedAt
                    ? new Date(settings.syncConfig.lastSyncedAt).toLocaleTimeString()
                    : '연결됨'
                }`
              : t(lang, 'notConnected')}
          </span>
        </div>

        <div className="rounded-xl p-3.5 bg-[var(--accent-soft)] text-xs leading-relaxed space-y-1 text-[var(--text-secondary)]">
          <div className="font-bold text-[var(--accent)]">
            📌 1분 설정법 (나와 러시아 친구 2명 전용 비공개 연동)
          </div>
          <p>
            1) <a href="https://github.com/settings/tokens/new?scopes=gist&description=RussianTabSync" target="_blank" rel="noreferrer" className="underline text-[var(--accent)] font-semibold">GitHub 토큰 만들기(gist 체크됨)</a>에서 <strong>Generate token</strong> 클릭 후 복사해 아래에 붙여넣으세요.
          </p>
          <p>
            2) <strong>「{t(lang, 'createGistBtn')}」</strong>를 누르면 비공개 동기화 공간이 자동 생성됩니다.
          </p>
          <p>
            3) <strong>「{t(lang, 'copyInviteBtn')}」</strong>를 눌러 러시아 친구에게 보내면, 친구가 그 링크만 열어도 바로 선생님 모드로 연결됩니다!
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--text-secondary)]">
              GitHub Token (gist 권한)
            </label>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="ghp_..."
              className="w-full px-3.5 py-2 rounded-xl surface-2 text-xs outline-none font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-[var(--text-secondary)]">
              Private Gist ID (자동 생성됨)
            </label>
            <input
              type="text"
              value={gistIdInput}
              onChange={(e) => setGistIdInput(e.target.value)}
              placeholder="자동 생성 또는 기존 ID 입력"
              className="w-full px-3.5 py-2 rounded-xl surface-2 text-xs outline-none font-mono"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCreateGist()}
            disabled={creatingGist}
            className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
          >
            {creatingGist ? '생성 중...' : t(lang, 'createGistBtn')}
          </button>

          <button
            type="button"
            onClick={handleSaveSyncConfig}
            className="px-4 py-2 rounded-xl surface-2 text-xs font-semibold hover:border-[var(--accent)]"
          >
            설정 저장
          </button>

          {settings.syncConfig?.gistId && (
            <>
              <button
                type="button"
                onClick={() => void onSyncNow()}
                disabled={syncing}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-bold disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? t(lang, 'syncing') : t(lang, 'syncNow')}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyInviteLink()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500/18 border border-amber-500/40 text-amber-400 text-xs font-bold"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>{t(lang, 'copyInviteBtn')}</span>
              </button>
            </>
          )}
        </div>

        {syncMsg && <p className="text-xs text-emerald-400 font-medium break-all">{syncMsg}</p>}
        {syncErr && <p className="text-xs text-rose-400 font-medium">{syncErr}</p>}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 2. PWA Zero-APK Auto Update Card */}
        <div className="surface rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="font-bold text-base">APK 없는 자동 업데이트 (PWA)</h2>
            </div>
            <span className="px-2.5 py-0.5 rounded-full surface-2 text-xs font-mono">
              v{__APP_VERSION__}
            </span>
          </div>

          <div className="surface-2 rounded-xl p-3.5 text-xs space-y-1.5 text-[var(--text-secondary)]">
            <div className="flex items-center justify-between">
              <span>오프라인 캐시 상태</span>
              <span className="font-semibold text-emerald-400">
                {pwaState.offlineReady ? '준비됨 (오프라인 사용 가능)' : '활성'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>빌드 시각</span>
              <span className="font-mono text-[11px]">
                {new Date(__BUILD_TIME__).toLocaleString('ko-KR')}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleManualUpdateCheck}
              disabled={pwaState.checking}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pwaState.checking ? 'animate-spin' : ''}`} />
              <span>지금 업데이트 확인</span>
            </button>
            {pwaState.needRefresh && (
              <button
                type="button"
                onClick={onApplyUpdate}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-semibold"
              >
                새 버전 즉시 적용
              </button>
            )}
          </div>
          {updateMsg && <p className="text-xs text-[var(--accent)]">{updateMsg}</p>}
        </div>

        {/* 3. Display & Russian TTS Card */}
        <div className="surface rounded-2xl p-5 space-y-4">
          <h2 className="font-bold text-base">화면 테마 & 러시아어 발음 (TTS)</h2>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'dark', label: t(lang, 'themeDark') },
                { id: 'sepia', label: t(lang, 'themeSepia') },
                { id: 'light', label: t(lang, 'themeLight') },
              ] as { id: ThemeMode; label: string }[]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onUpdateSettings({ theme: item.id })}
                className={`py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                  settings.theme === item.id
                    ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                    : 'surface-2 text-[var(--text-secondary)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between py-2 border-y border-[var(--border-subtle)] text-sm">
            <div>
              <div className="font-medium">강세 기호(а́) 항상 표시</div>
              <div className="text-xs text-[var(--text-secondary)]">
                입문자는 강세를 켜두는 것을 권장합니다
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.showStress}
              onChange={(e) => onUpdateSettings({ showStress: e.target.checked })}
              className="w-5 h-5 accent-[var(--accent)]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                TTS 속도 ({settings.ttsRate.toFixed(2)}x)
              </span>
              <button
                type="button"
                onClick={() => speakRussian('Приве́т! Я изуча́ю ру́сский язы́к.', settings.ttsRate)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] font-semibold"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>발음 테스트</span>
              </button>
            </div>
            <input
              type="range"
              min={0.6}
              max={1.1}
              step={0.05}
              value={settings.ttsRate}
              onChange={(e) => onUpdateSettings({ ttsRate: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
            <div className="surface-2 rounded-xl p-2.5 text-xs text-[var(--text-secondary)] flex items-center gap-1.5">
              <CheckCircle2
                className={`w-4 h-4 ${ttsStatus.hasRussianVoice ? 'text-emerald-400' : 'text-amber-400'}`}
              />
              <span>
                {ttsStatus.hasRussianVoice
                  ? `러시아어 음성 감지됨: ${ttsStatus.voiceName}`
                  : '기기 러시아어(ru-RU) 음성 팩 미설치 (원어민 친구 녹음은 정상 재생됩니다)'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4. JSON Backup & Restore */}
      <div className="surface rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="font-bold text-base">로컬 데이터 백업 · 복원 (JSON)</h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            모든 학습 기록·필기·녹음을 JSON 파일로 안전하게 보관할 수 있습니다.
          </p>
          {backupMsg && <p className="text-xs text-emerald-400 font-medium pt-1">{backupMsg}</p>}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-semibold"
          >
            <Download className="w-4 h-4" />
            <span>JSON 백업</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl surface-2 text-xs font-semibold hover:border-[var(--accent)]"
          >
            <Upload className="w-4 h-4" />
            <span>백업 복원</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
      </div>

      {/* 5. Stylus Hardware Diagnostic Pad (Tab S7 FE S Pen & XPPen Deco mini7 — hidden on pen-less phones!) */}
      {hasPenExperience ? (
        <div className="surface rounded-2xl p-5 space-y-3">
          <div>
            <h2 className="font-bold text-base">
              ✍️{' '}
              {lang === 'ru'
                ? 'Тест стилуса (XPPen Deco mini7 / Galaxy Tab S Pen)'
                : '펜 테스트 패드 (갤럭시탭 S7 FE S펜 · XPPen Deco mini7)'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {lang === 'ru'
                ? 'Проверьте нажим пера, боковую кнопку ластика и горячие клавиши XPPen (Ctrl+Z — отмена, E — ластик, B — перо, [ / ] — размер).'
                : '필압 감지, 펜 측면 지우개 버튼(영역 원 표시), XPPen Deco mini7 단축키(Ctrl+Z 실행취소 · E 지우개 · B 펜 · [ / ] 크기)를 바로 테스트해 보세요.'}
            </p>
          </div>
          <div className="h-[260px]">
            <SPenCanvas
              ghostText="Привет · 안녕"
              ghostCursive={false}
              ghostFontSize={68}
              spenOnlyMode={settings.role === 'student' ? settings.spenOnlyMode : false}
              onToggleSpenOnly={(v) => onUpdateSettings({ spenOnlyMode: v })}
              showGuides={false}
              drawingMode
              ghostOpacity={0.18}
            />
          </div>
        </div>
      ) : (
        <div className="surface rounded-2xl p-4 text-xs text-[var(--text-secondary)]">
          📱{' '}
          {lang === 'ru'
            ? 'Обнаружен смартфон без пера (POCO C51 / Galaxy S21): поля рукописного ввода скрыты для удобства. При подключении XPPen Deco mini7 по OTG они откроются автоматически!'
            : '펜이 없는 스마트폰(Galaxy S21 · POCO C51)으로 감지되어 필기 패드를 자동으로 숨겼습니다. XPPen Deco mini7을 OTG로 연결하면 펜을 대는 순간 자동으로 열립니다!'}
        </div>
      )}
    </div>
  );
};
