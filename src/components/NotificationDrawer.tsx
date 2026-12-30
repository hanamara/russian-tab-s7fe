import React from 'react';
import { Bell, BookMarked, CheckCheck, MessageSquare, Mic, X } from 'lucide-react';
import type { AppNotification } from '../db/database';
import { t, type AppLanguage } from '../i18n/translations';
import type { NavTab } from './Layout';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  language: AppLanguage;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  onClickNotification: (notif: AppNotification) => void;
}

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  open,
  onClose,
  language,
  notifications,
  onMarkAllRead,
  onClickNotification,
}) => {
  if (!open) return null;

  const sorted = [...notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
      <div className="w-full max-w-md h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-[var(--accent)]" />
            <h2 className="font-bold text-base">{t(language, 'notifications')}</h2>
          </div>
          <div className="flex items-center gap-1.5">
            {sorted.some((n) => !n.read) && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg surface-2 text-xs text-[var(--accent)] font-semibold"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{t(language, 'markAllRead')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-[var(--bg-surface-2)] text-[var(--text-secondary)]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {sorted.length === 0 ? (
            <div className="text-center py-12 text-sm text-[var(--text-muted)]">
              {t(language, 'noNotifications')}
            </div>
          ) : (
            sorted.map((n) => {
              const Icon =
                n.type === 'word' ? BookMarked : n.type === 'audio' ? Mic : MessageSquare;
              const badgeColor =
                n.type === 'word'
                  ? 'bg-blue-500/15 text-blue-400'
                  : n.type === 'audio'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-amber-500/15 text-amber-400';

              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onClickNotification(n)}
                  className={`w-full text-left p-3.5 rounded-2xl border transition flex items-start gap-3 ${
                    n.read
                      ? 'surface opacity-75 hover:opacity-100'
                      : 'bg-[var(--accent-soft)] border-[var(--accent)]/40'
                  }`}
                >
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${badgeColor}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold truncate">
                        {language === 'ru' ? n.titleRu : n.titleKo}
                      </span>
                      {!n.read && <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 line-clamp-2">
                      {n.body}
                    </p>
                    <div className="text-[10px] text-[var(--text-muted)] mt-1">
                      {new Date(n.createdAt).toLocaleString(language === 'ru' ? 'ru-RU' : 'ko-KR')}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export type NotificationNavTarget = NavTab;
