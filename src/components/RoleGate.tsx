import React, { useState } from 'react';
import { Languages, Link2, Sparkles } from 'lucide-react';
import { type AppLanguage } from '../i18n/translations';
import { decodeTeacherInvite } from '../lib/gistSync';
import type { SyncConfig } from '../db/database';

interface RoleGateProps {
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  pendingInvite: { gistId: string; token: string } | null;
  onChooseSeonghun: () => void;
  onChooseMeline: (syncConfig?: SyncConfig, preferredLang?: AppLanguage) => void;
}

export const RoleGate: React.FC<RoleGateProps> = ({
  language,
  onChangeLanguage,
  pendingInvite,
  onChooseSeonghun,
  onChooseMeline,
}) => {
  const [inviteInput, setInviteInput] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);

  const handleEnterMeline = () => {
    if (pendingInvite) {
      onChooseMeline(
        {
          gistId: pendingInvite.gistId,
          token: pendingInvite.token,
          autoSync: true,
        },
        'ru'
      );
      return;
    }

    const trimmed = inviteInput.trim();
    if (trimmed) {
      let code = trimmed;
      try {
        if (trimmed.includes('invite=')) {
          const url = new URL(trimmed);
          code = url.searchParams.get('invite') ?? trimmed;
        }
      } catch {
        // raw code
      }
      const decoded = decodeTeacherInvite(code);
      if (!decoded) {
        setInviteError(
          language === 'ru'
            ? 'Неверный код приглашения. Проверьте ссылку от Сонхуна.'
            : '올바른 초대 코드(또는 링크)가 아닙니다. 다시 확인해 주세요.'
        );
        return;
      }
      onChooseMeline(
        {
          gistId: decoded.gistId,
          token: decoded.token,
          autoSync: true,
        },
        'ru'
      );
      return;
    }

    onChooseMeline(undefined, language);
  };

  return (
    <div className="min-h-screen w-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col items-center justify-center p-5 lg:p-10">
      {/* Top Language Toggle */}
      <div className="w-full max-w-4xl flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[var(--accent)] text-white font-cursive-alt text-2xl font-bold flex items-center justify-center shadow-md">
            Я
          </div>
          <div>
            <div className="font-bold text-base">성훈 & Meline Studio</div>
            <div className="text-xs text-[var(--text-secondary)]">
              {language === 'ru'
                ? 'Русский 🇷🇺 ↔ Корейский 🇰🇷 · Студия для двоих'
                : '러시아어 🇷🇺 ↔ 한국어 🇰🇷 · 둘만의 언어 교환 스튜디오'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 surface p-1 rounded-xl">
          <Languages className="w-4 h-4 text-[var(--text-secondary)] ml-2 mr-1" />
          <button
            type="button"
            onClick={() => onChangeLanguage('ko')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              language === 'ko' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            한국어
          </button>
          <button
            type="button"
            onClick={() => onChangeLanguage('ru')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              language === 'ru' ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
            }`}
          >
            Русский
          </button>
        </div>
      </div>

      {/* Main Selection Panel */}
      <div className="w-full max-w-4xl space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">
            {language === 'ru'
              ? 'Привет! Кто сегодня заходит?'
              : '환영합니다! 누구로 시작할까요?'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {language === 'ru'
              ? 'Выбор запомнится автоматически — сменить профиль можно в любой момент в Настройках.'
              : '한 번 선택하면 다음부터 바로 열립니다. (설정에서 언제든 성훈 ↔ Meline 전환 가능)'}
          </p>
        </div>

        {pendingInvite && (
          <div className="rounded-2xl p-4 bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2.5 text-emerald-300">
              <Sparkles className="w-5 h-5 shrink-0" />
              <span>
                {language === 'ru'
                  ? 'Обнаружена ссылка-приглашение от Сонхуна! Нажмите, чтобы войти как Meline.'
                  : '초대 코드가 감지되었습니다! Meline 프로필로 바로 연결할 수 있어요.'}
              </span>
            </div>
            <button
              type="button"
              onClick={handleEnterMeline}
              className="px-4 py-2 rounded-xl bg-emerald-500 text-white font-semibold text-xs shrink-0"
            >
              Meline →
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Seonghun Card */}
          <div className="surface rounded-3xl p-6 lg:p-8 flex flex-col justify-between gap-6 hover:border-[var(--accent)] transition">
            <div className="space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-blue-500 text-white flex items-center justify-center text-2xl font-bold shadow-sm">
                성
              </div>
              <div>
                <h2 className="text-2xl font-bold">성훈</h2>
                <p className="text-xs text-[var(--accent)] font-semibold mt-0.5">
                  🇷🇺 러시아어 공부 · 🇰🇷 한국어 선생님
                </p>
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {language === 'ru'
                  ? 'Учить русский язык (прописи, Anki, произношение, падежи) и помогать Meline с корейским!'
                  : '키릴 필기체·Anki 단어·발음·문법으로 러시아어를 배우고, Meline의 한국어 공부도 도와줘요!'}
              </p>
            </div>

            <button
              type="button"
              onClick={onChooseSeonghun}
              className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] transition"
            >
              {language === 'ru' ? 'Войти как Сонхун (성훈)' : '성훈으로 시작하기'}
            </button>
          </div>

          {/* Meline Card */}
          <div className="surface rounded-3xl p-6 lg:p-8 flex flex-col justify-between gap-5 hover:border-emerald-400 transition">
            <div className="space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500 text-white flex items-center justify-center text-2xl font-bold shadow-sm">
                M
              </div>
              <div>
                <h2 className="text-2xl font-bold">Meline</h2>
                <p className="text-xs text-emerald-400 font-semibold mt-0.5">
                  🇰🇷 Корейский (ученик) · 🇷🇺 Русский (учитель)
                </p>
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {language === 'ru'
                  ? 'Учить корейский язык (хангыль, Anki, произношение, грамматика) и помогать Сонхуну с русским!'
                  : '한글·Anki 단어·발음·문법으로 한국어를 배우고, 성훈의 러시아어 공부도 도와줘요!'}
              </p>

              {!pendingInvite && (
                <div className="pt-1 space-y-1.5">
                  <label className="text-[11px] font-medium text-[var(--text-secondary)] flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>
                      {language === 'ru'
                        ? 'Ссылка-приглашение от Сонхуна (необязательно)'
                        : '초대 링크/코드가 있다면 붙여넣기 (선택)'}
                    </span>
                  </label>
                  <input
                    type="text"
                    value={inviteInput}
                    onChange={(e) => {
                      setInviteInput(e.target.value);
                      setInviteError(null);
                    }}
                    placeholder={
                      language === 'ru' ? 'Вставьте ссылку или код...' : 'https://.../?invite=...'
                    }
                    className="w-full px-3 py-2 rounded-xl surface-2 text-xs outline-none focus:border-emerald-400"
                  />
                  {inviteError && <p className="text-xs text-rose-400">{inviteError}</p>}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleEnterMeline}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] transition"
            >
              {language === 'ru' ? 'Войти как Meline' : 'Meline으로 시작하기'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
