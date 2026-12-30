import React, { useState } from 'react';
import { GraduationCap, Languages, Link2, Sparkles, UserCheck } from 'lucide-react';
import { t, type AppLanguage } from '../i18n/translations';
import { decodeTeacherInvite } from '../lib/gistSync';
import type { SyncConfig } from '../db/database';

interface RoleGateProps {
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  pendingInvite: { gistId: string; token: string } | null;
  onChooseStudent: () => void;
  onChooseTeacher: (syncConfig?: SyncConfig, preferredLang?: AppLanguage) => void;
}

export const RoleGate: React.FC<RoleGateProps> = ({
  language,
  onChangeLanguage,
  pendingInvite,
  onChooseStudent,
  onChooseTeacher,
}) => {
  const [inviteInput, setInviteInput] = useState('');
  const [inviteError, setInviteError] = useState<string | null>(null);

  const handleEnterTeacher = () => {
    if (pendingInvite) {
      onChooseTeacher(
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
      // Allow pasting either the full invite URL or just the encoded code
      let code = trimmed;
      try {
        if (trimmed.includes('invite=')) {
          const url = new URL(trimmed);
          code = url.searchParams.get('invite') ?? trimmed;
        }
      } catch {
        // treat as raw code
      }
      const decoded = decodeTeacherInvite(code);
      if (!decoded) {
        setInviteError(
          language === 'ru'
            ? 'Неверный код приглашения. Проверьте ссылку от ученика.'
            : '올바른 초대 코드(또는 링크)가 아닙니다. 다시 확인해 주세요.'
        );
        return;
      }
      onChooseTeacher(
        {
          gistId: decoded.gistId,
          token: decoded.token,
          autoSync: true,
        },
        'ru'
      );
      return;
    }

    onChooseTeacher(undefined, language);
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
            <div className="font-bold text-base">Кириллица Studio</div>
            <div className="text-xs text-[var(--text-secondary)]">
              {t(language, 'appSubtitle')}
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
            {t(language, 'welcomeTitle')}
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {t(language, 'welcomeDesc')}
          </p>
        </div>

        {pendingInvite && (
          <div className="rounded-2xl p-4 bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2.5 text-emerald-300">
              <Sparkles className="w-5 h-5 shrink-0" />
              <span>{t(language, 'inviteDetected')}</span>
            </div>
            <button
              type="button"
              onClick={handleEnterTeacher}
              className="px-4 py-2 rounded-xl bg-emerald-500 text-white font-semibold text-xs shrink-0"
            >
              {t(language, 'teacherModeBtn')} →
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Student Mode Card */}
          <div className="surface rounded-3xl p-6 lg:p-8 flex flex-col justify-between gap-6 hover:border-[var(--accent)] transition">
            <div className="space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-blue-500/15 text-blue-400 flex items-center justify-center">
                <GraduationCap className="w-8 h-8" />
              </div>
              <div>
                <h2 className="text-xl font-bold">{t(language, 'studentModeTitle')}</h2>
                <p className="text-xs text-[var(--accent)] font-medium mt-0.5">
                  Student Mode · Режим ученика
                </p>
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {t(language, 'studentModeSub')}
              </p>
            </div>

            <button
              type="button"
              onClick={onChooseStudent}
              className="w-full py-3.5 rounded-2xl bg-[var(--accent)] text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] transition"
            >
              {t(language, 'studentModeBtn')}
            </button>
          </div>

          {/* Teacher Mode Card */}
          <div className="surface rounded-3xl p-6 lg:p-8 flex flex-col justify-between gap-5 hover:border-emerald-400 transition">
            <div className="space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                <UserCheck className="w-8 h-8" />
              </div>
              <div>
                <h2 className="text-xl font-bold">{t(language, 'teacherModeTitle')}</h2>
                <p className="text-xs text-emerald-400 font-medium mt-0.5">
                  Teacher Mode · Режим учителя (RU / EN)
                </p>
              </div>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                {t(language, 'teacherModeSub')}
              </p>

              {!pendingInvite && (
                <div className="pt-1 space-y-1.5">
                  <label className="text-[11px] font-medium text-[var(--text-secondary)] flex items-center gap-1">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>
                      {language === 'ru'
                        ? 'Код или ссылка-приглашение от ученика (необязательно)'
                        : '학생 초대 링크/코드가 있다면 붙여넣기 (선택)'}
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
              onClick={handleEnterTeacher}
              className="w-full py-3.5 rounded-2xl bg-emerald-500 text-white font-bold text-sm hover:opacity-95 active:scale-[0.99] transition"
            >
              {t(language, 'teacherModeBtn')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
