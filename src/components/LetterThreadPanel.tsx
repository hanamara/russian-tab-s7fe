import React, { useMemo, useRef, useState } from 'react';
import {
  CornerDownRight,
  Loader2,
  Mail,
  Mic,
  RefreshCw,
  Reply,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { db, type ThreadMessage } from '../db/database';
import type { AppLanguage } from '../i18n/translations';
import {
  playAudioDataUrl,
  startVoiceRecording,
  startVoiceTranscription,
  type ActiveRecorder,
} from '../lib/audio';
import {
  translateToTriLanguages,
  type MessageLang,
} from '../lib/translate';

interface LetterThreadPanelProps {
  open: boolean;
  onClose?: () => void;
  /** If true, renders inline instead of a slide-over drawer */
  inline?: boolean;
  targetType: 'letter' | 'word';
  targetId: string;
  targetLabel: string;
  authorRole: 'student' | 'teacher';
  uiLang: AppLanguage;
  messages: ThreadMessage[];
  onMessageSaved?: (saved: ThreadMessage) => void;
}

const LANG_META: Record<MessageLang, { flag: string; label: string; stt: 'ko-KR' | 'ru-RU' | 'en-US' }> = {
  ko: { flag: '🇰🇷', label: '한국어', stt: 'ko-KR' },
  ru: { flag: '🇷🇺', label: 'Русский', stt: 'ru-RU' },
  en: { flag: '🇬🇧', label: 'English', stt: 'en-US' },
};

export const LetterThreadPanel: React.FC<LetterThreadPanelProps> = ({
  open,
  onClose,
  inline = false,
  targetType,
  targetId,
  targetLabel,
  authorRole,
  uiLang,
  messages,
  onMessageSaved,
}) => {
  const [draftText, setDraftText] = useState('');
  const [draftAudio, setDraftAudio] = useState<string | undefined>(undefined);
  const [replyingTo, setReplyingTo] = useState<ThreadMessage | null>(null);
  const [speakLang, setSpeakLang] = useState<MessageLang>(
    authorRole === 'teacher' ? 'ru' : 'ko'
  );
  const [isRecording, setIsRecording] = useState(false);
  const [sttUnsupportedNote, setSttUnsupportedNote] = useState(false);
  const [sending, setSending] = useState(false);
  const [retranslatingId, setRetranslatingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<ActiveRecorder | null>(null);
  const sttRef = useRef<{ stop: () => void; supported: boolean } | null>(null);

  const threadMessages = useMemo(
    () =>
      messages
        .filter((m) => m.targetType === targetType && m.targetId === targetId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [messages, targetType, targetId]
  );

  // Build parent -> replies tree ("코멘트의 코멘트"!)
  const { rootMessages, repliesByParent } = useMemo(() => {
    const idSet = new Set(threadMessages.map((m) => m.id));
    const roots: ThreadMessage[] = [];
    const byParent = new Map<string, ThreadMessage[]>();

    for (const m of threadMessages) {
      if (m.parentId && idSet.has(m.parentId)) {
        const list = byParent.get(m.parentId) ?? [];
        list.push(m);
        byParent.set(m.parentId, list);
      } else {
        roots.push(m);
      }
    }
    return { rootMessages: roots, repliesByParent: byParent };
  }, [threadMessages]);

  if (!open) return null;

  const handleToggleVoiceRecord = async () => {
    setErrorMsg(null);
    if (isRecording) {
      setIsRecording(false);
      sttRef.current?.stop();
      sttRef.current = null;
      if (recorderRef.current) {
        try {
          const url = await recorderRef.current.stop();
          setDraftAudio(url);
        } catch (err) {
          setErrorMsg(err instanceof Error ? err.message : '녹음 저장 실패');
        } finally {
          recorderRef.current = null;
        }
      }
      return;
    }

    try {
      const rec = await startVoiceRecording();
      recorderRef.current = rec;
      setIsRecording(true);

      const basePrefix = draftText.trim();
      const stt = startVoiceTranscription(LANG_META[speakLang].stt, (spoken) => {
        setDraftText(basePrefix ? `${basePrefix} ${spoken}` : spoken);
      });
      sttRef.current = stt;
      setSttUnsupportedNote(!stt.supported);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '마이크 권한을 허용해 주세요.');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draftText.trim();
    if (!cleaned && !draftAudio) return;

    setSending(true);
    setErrorMsg(null);
    try {
      const translations = cleaned
        ? await translateToTriLanguages(cleaned, speakLang)
        : undefined;

      const msg: ThreadMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        targetType,
        targetId,
        targetLabel,
        parentId: replyingTo?.id,
        author: authorRole,
        text: cleaned,
        audioDataUrl: draftAudio,
        detectedLang: translations?.detectedLang ?? speakLang,
        translations,
        createdAt: new Date().toISOString(),
      };

      await db.threadMessages.put(msg);
      onMessageSaved?.(msg);

      setDraftText('');
      setDraftAudio(undefined);
      setReplyingTo(null);
      setSttUnsupportedNote(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '전송 실패');
    } finally {
      setSending(false);
    }
  };

  const handleRetranslate = async (msg: ThreadMessage) => {
    if (!msg.text.trim()) return;
    setRetranslatingId(msg.id);
    try {
      const translations = await translateToTriLanguages(msg.text, msg.detectedLang);
      const updated: ThreadMessage = {
        ...msg,
        detectedLang: translations.detectedLang,
        translations,
      };
      await db.threadMessages.put(updated);
      onMessageSaved?.(updated);
    } finally {
      setRetranslatingId(null);
    }
  };

  const renderMessageCard = (msg: ThreadMessage, depth = 0) => {
    const isTeacher = msg.author === 'teacher';
    const childReplies = repliesByParent.get(msg.id) ?? [];
    const origLang = msg.translations?.detectedLang ?? msg.detectedLang;
    const tr = msg.translations;

    return (
      <div
        key={msg.id}
        className={depth > 0 ? 'ml-5 pl-3 border-l-2 border-[var(--border-subtle)] space-y-2' : 'space-y-2'}
      >
        <div
          className={`rounded-2xl p-3.5 border space-y-2.5 ${
            isTeacher
              ? 'bg-emerald-500/8 border-emerald-500/30'
              : 'bg-blue-500/8 border-blue-500/30'
          }`}
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
            <div className="flex items-center gap-1.5">
              {depth > 0 && <CornerDownRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />}
              <span
                className={`px-2 py-0.5 rounded-full font-bold ${
                  isTeacher
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-blue-500/20 text-blue-400'
                }`}
              >
                {isTeacher
                  ? uiLang === 'ru'
                    ? '👩‍🏫 Учитель'
                    : '👩‍🏫 선생님'
                  : uiLang === 'ru'
                    ? '🎓 Ученик'
                    : '🎓 학생'}
              </span>
              <span className="px-1.5 py-0.5 rounded surface-2 text-[10px] text-[var(--text-secondary)]">
                {LANG_META[origLang].flag} {uiLang === 'ru' ? 'Оригинал' : '원문'}
              </span>
            </div>

            <span className="text-[10px] text-[var(--text-muted)]">
              {new Date(msg.createdAt).toLocaleString(uiLang === 'ru' ? 'ru-RU' : 'ko-KR')}
            </span>
          </div>

          {/* Voice Message Player */}
          {msg.audioDataUrl && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void playAudioDataUrl(msg.audioDataUrl!)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  isTeacher
                    ? 'bg-emerald-500 text-white'
                    : 'bg-blue-500 text-white'
                }`}
              >
                <Volume2 className="w-4 h-4" />
                <span>{uiLang === 'ru' ? 'Слушать голосовое письмо' : '음성 편지 듣기'}</span>
              </button>
              {msg.text && (
                <span className="text-[11px] text-[var(--text-muted)]">
                  📝 {uiLang === 'ru' ? 'Расшифровка речи' : '음성 분석 텍스트'}
                </span>
              )}
            </div>
          )}

          {/* Tri-Language Text Display: Russian + English + Korean */}
          {msg.text && (
            <div className="space-y-1.5 text-xs">
              {(['ru', 'en', 'ko'] as MessageLang[]).map((code) => {
                const isOrig = code === origLang;
                const lineText = isOrig ? msg.text : tr?.[code] || '';
                if (!lineText && !isOrig) return null;
                return (
                  <div
                    key={code}
                    className={`rounded-xl px-3 py-2 flex items-start gap-2 ${
                      isOrig
                        ? 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-medium text-sm'
                        : 'bg-[var(--bg-surface-2)]/70 text-[var(--text-secondary)]'
                    }`}
                  >
                    <span className="shrink-0 text-xs mt-0.5" title={LANG_META[code].label}>
                      {LANG_META[code].flag}
                    </span>
                    <span className="leading-relaxed break-words flex-1">{lineText}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Reply & Retranslate Footer */}
          <div className="flex items-center justify-between pt-0.5">
            <button
              type="button"
              onClick={() => setReplyingTo(msg)}
              className="flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
            >
              <Reply className="w-3.5 h-3.5" />
              <span>{uiLang === 'ru' ? 'Ответить на письмо' : '답장 달기 (코멘트의 코멘트)'}</span>
            </button>

            {msg.text && (
              <button
                type="button"
                disabled={retranslatingId === msg.id}
                onClick={() => void handleRetranslate(msg)}
                className="flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <RefreshCw
                  className={`w-3 h-3 ${retranslatingId === msg.id ? 'animate-spin' : ''}`}
                />
                <span>{uiLang === 'ru' ? 'Обновить перевод' : '3개국어 재번역'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Nested Replies */}
        {childReplies.map((child) => renderMessageCard(child, depth + 1))}
      </div>
    );
  };

  const panelBody = (
    <div
      className={
        inline
          ? 'surface rounded-2xl flex flex-col overflow-hidden'
          : 'w-full max-w-xl h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col shadow-2xl'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-bold text-sm lg:text-base truncate">
              {uiLang === 'ru' ? `Письма и вопросы: ${targetLabel}` : `편지 · 질문 대화: ${targetLabel}`}
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {uiLang === 'ru'
                ? 'Текст или голос → авторасшифровка и перевод на 🇷🇺 / 🇬🇧 / 🇰🇷'
                : '글·음성 모두 가능 · 말하면 텍스트 분석 + 🇷🇺 / 🇬🇧 / 🇰🇷 자동 번역'}
            </p>
          </div>
        </div>
        {onClose && !inline && (
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[var(--bg-surface)] text-[var(--text-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Messages List */}
      <div
        className={`flex-1 overflow-y-auto p-4 space-y-3 ${
          inline ? 'max-h-[420px]' : ''
        }`}
      >
        {rootMessages.length === 0 ? (
          <div className="text-center py-10 space-y-2">
            <div className="text-3xl">✉️</div>
            <div className="text-sm font-semibold text-[var(--text-secondary)]">
              {uiLang === 'ru'
                ? 'Пока нет писем к этой карточке'
                : '아직 이 항목에 주고받은 편지가 없어요'}
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {uiLang === 'ru'
                ? 'Напишите вопрос, совет или запишите голосовое сообщение ниже!'
                : '궁금한 점이나 코멘트를 글이나 목소리로 남겨 서로 편지처럼 대화를 이어가 보세요.'}
            </p>
          </div>
        ) : (
          rootMessages.map((m) => renderMessageCard(m, 0))
        )}
      </div>

      {/* Composer Footer */}
      <form
        onSubmit={handleSend}
        className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] space-y-2.5"
      >
        {/* Reply Target Pill */}
        {replyingTo && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] text-xs">
            <span className="truncate">
              ↩️ {uiLang === 'ru' ? 'Ответ на:' : '답장 대상:'}{' '}
              <strong>{replyingTo.text.slice(0, 40) || '🎙 음성 편지'}</strong>
            </span>
            <button type="button" onClick={() => setReplyingTo(null)}>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Speaking Language Selector + Voice Record Button */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-[var(--text-muted)] mr-1">
              {uiLang === 'ru' ? 'Язык речи:' : '말할 언어:'}
            </span>
            {(['ko', 'ru', 'en'] as MessageLang[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setSpeakLang(code)}
                className={`px-2 py-1 rounded-lg text-[11px] font-semibold transition ${
                  speakLang === code
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                }`}
              >
                {LANG_META[code].flag} {LANG_META[code].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleToggleVoiceRecord()}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              isRecording
                ? 'bg-rose-500 text-white animate-pulse'
                : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)]'
            }`}
          >
            {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-rose-400" />}
            <span>
              {isRecording
                ? uiLang === 'ru'
                  ? 'Стоп (идёт запись + текст)'
                  : '녹음 중지 (음성 분석 중)'
                : uiLang === 'ru'
                  ? 'Голосовое письмо'
                  : '음성 녹음 + 글자 분석'}
            </span>
          </button>
        </div>

        {/* Attached Audio Preview */}
        {draftAudio && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-xs">
            <button
              type="button"
              onClick={() => void playAudioDataUrl(draftAudio)}
              className="flex items-center gap-1.5 text-emerald-400 font-bold"
            >
              <Volume2 className="w-4 h-4" />
              <span>{uiLang === 'ru' ? '🎙 Голос прикреплён (прослушать)' : '🎙 음성 녹음 첨부됨 (미리듣기)'}</span>
            </button>
            <button
              type="button"
              onClick={() => setDraftAudio(undefined)}
              className="text-rose-400 p-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {sttUnsupportedNote && (
          <p className="text-[11px] text-amber-400">
            이 브라우저는 자동 음성→글자 변환을 지원하지 않아 음성만 첨부됩니다. 아래 칸에 내용을 직접 적을 수 있어요.
          </p>
        )}

        {/* Text Input + Send */}
        <div className="flex gap-2">
          <input
            type="text"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            placeholder={
              uiLang === 'ru'
                ? 'Напишите на русском, английском или корейском (автоперевод на 3 языка)...'
                : '한국어·러시아어·영어 아무 언어로 질문/코멘트를 적으면 3개국어로 자동 번역돼요...'
            }
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={sending || (!draftText.trim() && !draftAudio)}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs font-bold disabled:opacity-40 shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{uiLang === 'ru' ? 'Отправить' : '보내기'}</span>
          </button>
        </div>

        {errorMsg && <p className="text-xs text-rose-400">{errorMsg}</p>}
      </form>
    </div>
  );

  if (inline) return panelBody;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
      {panelBody}
    </div>
  );
};
