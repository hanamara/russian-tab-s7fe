import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  exportBackupJson,
  importBackupJson,
  type AppSettings,
  type ThemeMode,
} from '../db/database';
import { checkForPwaUpdate, type PwaUpdateState } from '../lib/pwa';
import { getTtsStatus, speakRussian, type TtsStatus } from '../lib/tts';
import { SPenCanvas } from '../components/SPenCanvas';

interface SettingsProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  pwaState: PwaUpdateState;
  onApplyUpdate: () => void;
}

export const Settings: React.FC<SettingsProps> = ({
  settings,
  onUpdateSettings,
  pwaState,
  onApplyUpdate,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ttsStatus, setTtsStatus] = useState<TtsStatus>(() => getTtsStatus());
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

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
      setUpdateMsg('새 버전이 감지되었습니다! 위 버튼으로 즉시 적용하세요.');
    } else if (res === 'latest') {
      setUpdateMsg('이미 최신 버전입니다.');
    } else {
      setUpdateMsg('배포된 HTTPS 환경(PWA 설치 후)에서 자동 업데이트가 동작합니다.');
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
      setBackupMsg(`복원 완료! 단어 ${res.vocabCount}개 · 학습일 ${res.daysCount}일 기록을 불러왔습니다.`);
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : '백업 파일 복원에 실패했습니다.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="p-5 lg:p-8 max-w-5xl mx-auto space-y-5">
      <div>
        <h1 className="text-2xl font-bold">설정 · 자동 업데이트 · S펜 진단</h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          갤럭시탭 S7 FE 환경에 맞게 테마, 음성 속도, S펜 팜 리젝션 및 데이터 백업을 관리합니다.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. PWA Zero-APK Auto Update Card */}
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

          <div className="rounded-xl p-3 bg-[var(--accent-soft)] text-xs leading-relaxed space-y-1">
            <div className="font-semibold text-[var(--accent)]">📌 갤럭시탭 S7 FE 최초 1회 설치 방법</div>
            <p className="text-[var(--text-secondary)]">
              배포된 주소를 태블릿 <strong>Chrome</strong>에서 열고 우측 상단 메뉴(⋮) →{' '}
              <strong>「앱 설치」</strong>를 누르면 홈 화면에 네이티브 앱처럼 설치됩니다. 이후에는 코드를 배포하면 앱을 열 때마다 자동으로 최신 버전이 반영됩니다.
            </p>
          </div>
        </div>

        {/* 2. Display & Russian TTS Card */}
        <div className="surface rounded-2xl p-5 space-y-4">
          <h2 className="font-bold text-base">화면 테마 & 러시아어 발음 (TTS)</h2>

          {/* Theme */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-secondary)]">화면 테마</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'dark', label: '다크 (눈 편함)' },
                  { id: 'sepia', label: '따뜻한 종이' },
                  { id: 'light', label: '라이트' },
                ] as { id: ThemeMode; label: string }[]
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: t.id })}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                    settings.theme === t.id
                      ? 'bg-[var(--accent)] text-white border-[var(--accent)]'
                      : 'surface-2 text-[var(--text-secondary)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Toggles */}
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

          {/* TTS Speed & Diagnostics */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-secondary)]">
                기본 발음 재생 속도 ({settings.ttsRate.toFixed(2)}x)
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
            <div className="surface-2 rounded-xl p-3 text-xs text-[var(--text-secondary)] space-y-1">
              <div className="flex items-center gap-1.5">
                <CheckCircle2
                  className={`w-4 h-4 ${ttsStatus.hasRussianVoice ? 'text-emerald-400' : 'text-amber-400'}`}
                />
                <span>
                  {ttsStatus.hasRussianVoice
                    ? `러시아어 음성 감지됨: ${ttsStatus.voiceName}`
                    : '기기에 러시아어(ru-RU) 음성 팩이 아직 설치되지 않았습니다.'}
                </span>
              </div>
              {!ttsStatus.hasRussianVoice && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  갤럭시탭 설정 → 일반 → 글자 읽어주기 → 기본 엔진(Google 또는 Samsung) → 음성 데이터 설치에서 <strong>러시아어</strong>를 추가하면 오프라인에서도 또렷한 발음이 나옵니다.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Data Backup & Restore */}
      <div className="surface rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="font-bold text-base">학습 데이터 백업 · 복원 (IndexedDB)</h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            모든 FSRS 복습 기록과 직접 추가한 단어는 태블릿 내부에 저장됩니다. 기기 변경이나 브라우저 초기화에 대비해 JSON으로 백업하세요.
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

      {/* 4. S Pen Hardware Diagnostic Pad */}
      <div className="surface rounded-2xl p-5 space-y-3">
        <div>
          <h2 className="font-bold text-base">✍️ 갤럭시탭 S7 FE S펜 테스트 패드</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            손바닥을 화면에 올려둔 채 S펜으로 써보고, S펜 좌측 버튼을 누른 채 호버/드래그하여 지우개 전환과 지우개 영역 원 표시를 확인해 보세요.
          </p>
        </div>
        <div className="h-[260px]">
          <SPenCanvas
            ghostText="Привет, S Pen!"
            ghostCursive
            ghostFontSize={72}
            spenOnlyMode={settings.spenOnlyMode}
            onToggleSpenOnly={(v) => onUpdateSettings({ spenOnlyMode: v })}
            showGuides={settings.showPropisiGuides}
            onToggleGuides={(v) => onUpdateSettings({ showPropisiGuides: v })}
            ghostOpacity={0.18}
          />
        </div>
      </div>
    </div>
  );
};
