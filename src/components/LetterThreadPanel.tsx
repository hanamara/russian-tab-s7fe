import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CornerDownRight,
  Edit3,
  Loader2,
  Mail,
  Mic,
  RefreshCw,
  Reply,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { db, type ThreadMessage } from '../db/database';
import type { AppLanguage } from '../i18n/translations';
import {
  isAndroidDevice,
  playAudioDataUrl,
  startVoiceRecording,
  startVoiceTranscription,
  type ActiveRecorder,
  type VoiceTranscriptionSession,
} from '../lib/audio';
import {
  hasCompleteTriTranslation,
  translateToTriLanguages,
  type MessageLang,
  type TriTranslation,
} from '../lib/translate';
import {
  transcribeAudioDataUrl,
  type WhisperProgress,
} from '../lib/whisperTranscriber';

interface LetterThreadPanelProps {
  open: boolean;
  onClose?: () => void;
  /** If true, renders inline instead of a slide-over drawer */
  inline?: boolean;
  /** Optional rich context card (alphabet handwriting / word example & audio) rendered above messages */
  contextSlot?: React.ReactNode;
  targetType: 'letter' | 'word' | 'daily';
  targetId: string;
  targetLabel: string;
  authorRole: 'student' | 'teacher';
  uiLang: AppLanguage;
  messages: ThreadMessage[];
  onMessageSaved?: (saved: ThreadMessage) => void;
}

const LANG_META: Record<
  MessageLang,
  { flag: string; label: string; stt: 'ko-KR' | 'ru-RU' | 'en-US' }
> = {
  ko: { flag: '🇰🇷', label: '한국어', stt: 'ko-KR' },
  ru: { flag: '🇷🇺', label: 'Русский', stt: 'ru-RU' },
  en: { flag: '🇬🇧', label: 'English', stt: 'en-US' },
};

export const LetterThreadPanel: React.FC<LetterThreadPanelProps> = ({
  open,
  onClose,
  inline = false,
  contextSlot,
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
  const [draftPreviewTr, setDraftPreviewTr] = useState<TriTranslation | null>(null);
  const [replyingTo, setReplyingTo] = useState<ThreadMessage | null>(null);
  const [speakLang, setSpeakLang] = useState<MessageLang>(
    authorRole === 'teacher' ? 'ru' : 'ko'
  );

  // Voice recording & dictation states
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [isDictating, setIsDictating] = useState(false);
  const [analyzingDraft, setAnalyzingDraft] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<WhisperProgress | null>(null);

  // Per-message action states (analyze existing voice letter / edit / retranslate)
  const [analyzingMsgId, setAnalyzingMsgId] = useState<string | null>(null);
  const [msgAnalysisProgress, setMsgAnalysisProgress] = useState<WhisperProgress | null>(null);
  const [retranslatingId, setRetranslatingId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraftText, setEditDraftText] = useState('');

  const [sending, setSending] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<ActiveRecorder | null>(null);
  const sttRef = useRef<VoiceTranscriptionSession | null>(null);
  const sttErroredRef = useRef(false);
  const activeAnalysisPromiseRef = useRef<Promise<string> | null>(null);

  const threadMessages = useMemo(
    () =>
      messages
        .filter((m) => m.targetType === targetType && m.targetId === targetId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [messages, targetType, targetId]
  );

  // Build parent -> replies tree ("코멘트의 코멘트")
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

  const formatProgressLabel = (p: WhisperProgress | null) => {
    if (!p) {
      return uiLang === 'ru' ? 'Анализ голоса...' : '녹음본 분석 준비 중...';
    }
    if (p.phase === 'decoding') {
      return uiLang === 'ru' ? 'Чтение аудио...' : '녹음 파일 읽는 중...';
    }
    if (p.phase === 'downloading') {
      return uiLang === 'ru'
        ? `Загрузка AI-модели речи (1 раз)... ${p.progress}%`
        : `AI 음성인식 모델 준비 중 (최초 1회만 다운로드)... ${p.progress}%`;
    }
    return uiLang === 'ru'
      ? 'AI переводит речь в текст...'
      : 'AI가 녹음본을 글자로 분석하고 있어요...';
  };

  /**
   * Runs on-device Whisper speech-to-text on a recorded audio clip,
   * populates draftText, and generates an instant 3-language preview.
   */
  const runDraftWhisperAnalysis = (
    audioUrl: string,
    langCode: MessageLang,
    basePrefix: string
  ): Promise<string> => {
    setAnalyzingDraft(true);
    setAnalysisProgress({ phase: 'decoding', progress: 0 });
    setErrorMsg(null);

    const job = (async () => {
      try {
        const recognized = await transcribeAudioDataUrl(audioUrl, langCode, (p) => {
          setAnalysisProgress(p);
        });
        const merged = recognized
          ? basePrefix
            ? `${basePrefix} ${recognized}`
            : recognized
          : basePrefix;

        if (recognized) {
          setDraftText(merged);
          setStatusNotice(
            uiLang === 'ru'
              ? '✓ Речь распознана! Проверьте текст и нажмите «Отправить».'
              : '✓ 음성 글자 인식 완료! 아래 3개국어 번역을 확인하고 보내기를 눌러주세요.'
          );
          const preview = await translateToTriLanguages(merged, langCode);
          setDraftPreviewTr(preview);
        } else {
          setStatusNotice(
            uiLang === 'ru'
              ? 'Речь не распознана (слишком тихо). Можно нажать «Диктовка» или ввести текст вручную.'
              : '녹음 소리가 작아 글자를 찾지 못했어요. 「말로 글쓰기」나 직접 입력으로 내용을 추가할 수 있어요.'
          );
        }
        return merged;
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? `음성 글자 분석 오류: ${err.message}`
            : '음성 글자 분석에 실패했습니다. 말로 글쓰기나 직접 입력을 이용해 주세요.'
        );
        return basePrefix;
      } finally {
        setAnalyzingDraft(false);
        setAnalysisProgress(null);
        activeAnalysisPromiseRef.current = null;
      }
    })();

    activeAnalysisPromiseRef.current = job;
    return job;
  };

  /**
   * Record Voice Letter (MediaRecorder).
   * - On Android (Galaxy Tab S7 FE): avoids OS mic lock conflict with webkitSpeechRecognition,
   *   then automatically runs on-device Whisper AI on the recorded clip right after stopping!
   * - On Desktop: runs live STT while recording and automatically falls back to Whisper if STT yields nothing.
   */
  const handleToggleVoiceRecord = async () => {
    setErrorMsg(null);
    setStatusNotice(null);

    // Stop dictation first if active
    if (isDictating) {
      setIsDictating(false);
      await sttRef.current?.stop();
      sttRef.current = null;
    }

    if (isRecordingVoice) {
      setIsRecordingVoice(false);
      const basePrefix = draftText.trim();
      let liveTranscript = '';

      if (sttRef.current) {
        const session = sttRef.current;
        sttRef.current = null;
        liveTranscript = (await session.stop()).trim();
      }

      if (recorderRef.current) {
        try {
          const url = await recorderRef.current.stop();
          setDraftAudio(url);

          if (liveTranscript && !sttErroredRef.current) {
            const finalMerged =
              basePrefix && !liveTranscript.startsWith(basePrefix)
                ? basePrefix.includes(liveTranscript)
                  ? basePrefix
                  : `${basePrefix} ${liveTranscript}`
                : liveTranscript || basePrefix;
            setDraftText(finalMerged);
            const preview = await translateToTriLanguages(finalMerged, speakLang);
            setDraftPreviewTr(preview);
          } else {
            // Android OR desktop STT unavailable/empty -> analyze the actual recorded audio clip!
            void runDraftWhisperAnalysis(url, speakLang, basePrefix);
          }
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
      setIsRecordingVoice(true);
      setDraftPreviewTr(null);
      sttErroredRef.current = false;

      // On Android Chrome (Galaxy Tab S7 FE), running SpeechRecognition while MediaRecorder holds the mic
      // triggers OS audio-capture conflict. Record cleanly first, then run Whisper AI on the audio clip!
      if (!isAndroidDevice()) {
        const basePrefix = draftText.trim();
        const stt = startVoiceTranscription(
          LANG_META[speakLang].stt,
          (spoken) => {
            setDraftText(basePrefix ? `${basePrefix} ${spoken}` : spoken);
          },
          () => {
            sttErroredRef.current = true;
          }
        );
        sttRef.current = stt;
        if (!stt.supported) {
          sttErroredRef.current = true;
        }
      } else {
        setStatusNotice(
          uiLang === 'ru'
            ? '🎙 Идёт запись голоса... После нажатия «Стоп» AI автоматически расшифрует текст и переведёт на 3 языка.'
            : '🎙 음성 편지 녹음 중! 「녹음 중지」를 누르면 녹음본을 자동 글자 분석 + 3개국어 번역합니다.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '마이크 권한을 허용해 주세요.');
    }
  };

  /**
   * Instant Speech-to-Text Dictation (uses native Android/Chrome SpeechRecognition ALONE with zero mic lock!).
   */
  const handleToggleDictation = async () => {
    setErrorMsg(null);
    setStatusNotice(null);

    if (isRecordingVoice) {
      await handleToggleVoiceRecord();
    }

    if (isDictating) {
      setIsDictating(false);
      if (sttRef.current) {
        const session = sttRef.current;
        sttRef.current = null;
        const finalSpoken = (await session.stop()).trim();
        const merged = draftText.trim() || finalSpoken;
        if (merged) {
          const preview = await translateToTriLanguages(merged, speakLang);
          setDraftPreviewTr(preview);
        }
      }
      return;
    }

    const basePrefix = draftText.trim();
    const stt = startVoiceTranscription(
      LANG_META[speakLang].stt,
      (spoken) => {
        setDraftText(basePrefix ? `${basePrefix} ${spoken}` : spoken);
      },
      (code) => {
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setErrorMsg('마이크/음성인식 권한이 차단되어 있어요. 브라우저 설정에서 허용해 주세요.');
          setIsDictating(false);
        } else if (code === 'network') {
          setErrorMsg('네트워크 연결이 필요합니다 (음성인식).');
          setIsDictating(false);
        } else if (code !== 'no-speech' && code !== 'aborted') {
          setErrorMsg(`음성 인식 오류 (${code}). 녹음 후 AI 분석을 이용해 보세요.`);
          setIsDictating(false);
        }
      }
    );

    if (!stt.supported) {
      setErrorMsg(
        uiLang === 'ru'
          ? 'Этот браузер не поддерживает мгновенную диктовку. Используйте «Голосовое письмо» (AI расшифрует запись).'
          : '이 브라우저는 즉시 받아쓰기를 지원하지 않아요. 「음성 편지 녹음」을 누르면 AI가 녹음본을 분석해 드립니다.'
      );
      return;
    }

    sttRef.current = stt;
    setIsDictating(true);
    setStatusNotice(
      uiLang === 'ru'
        ? `🗣 Говорите (${LANG_META[speakLang].label}) — текст появится сразу!`
        : `🗣 지금 ${LANG_META[speakLang].label}로 말씀해 보세요 — 실시간으로 글자가 입력됩니다!`
    );
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    // If user hits Send while still dictating, stop and collect text
    if (isDictating && sttRef.current) {
      setIsDictating(false);
      await sttRef.current.stop();
      sttRef.current = null;
    }

    // If AI transcription is currently running on the draft audio, wait for it so transcript & translation are included!
    let finalText = draftText.trim();
    if (activeAnalysisPromiseRef.current) {
      setSending(true);
      const analyzed = await activeAnalysisPromiseRef.current;
      finalText = (analyzed || draftText).trim();
    }

    if (!finalText && !draftAudio) {
      setSending(false);
      return;
    }

    setSending(true);
    try {
      const translations = finalText
        ? await translateToTriLanguages(finalText, speakLang)
        : undefined;

      const now = new Date().toISOString();
      const msg: ThreadMessage = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        targetType,
        targetId,
        targetLabel,
        parentId: replyingTo?.id,
        author: authorRole,
        text: finalText,
        audioDataUrl: draftAudio,
        detectedLang: translations?.detectedLang ?? speakLang,
        translations,
        createdAt: now,
        updatedAt: now,
      };

      await db.threadMessages.put(msg);
      onMessageSaved?.(msg);

      setDraftText('');
      setDraftAudio(undefined);
      setDraftPreviewTr(null);
      setReplyingTo(null);
      setStatusNotice(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '전송 실패');
    } finally {
      setSending(false);
    }
  };

  const handleRetranslate = async (msg: ThreadMessage) => {
    if (!msg.text.trim()) return;
    setRetranslatingId(msg.id);
    setErrorMsg(null);
    try {
      const translations = await translateToTriLanguages(msg.text, msg.detectedLang);
      const updated: ThreadMessage = {
        ...msg,
        detectedLang: translations.detectedLang,
        translations,
        updatedAt: new Date().toISOString(),
      };
      await db.threadMessages.put(updated);
      onMessageSaved?.(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '번역 실패');
    } finally {
      setRetranslatingId(null);
    }
  };

  /**
   * Analyzes an ALREADY-SAVED voice letter into text via Whisper AI and immediately translates into 🇷🇺/🇬🇧/🇰🇷!
   */
  const handleAnalyzeSavedAudio = async (msg: ThreadMessage, langOverride?: MessageLang) => {
    if (!msg.audioDataUrl) return;
    const chosenLang = langOverride ?? msg.detectedLang ?? speakLang;
    setAnalyzingMsgId(msg.id);
    setMsgAnalysisProgress({ phase: 'decoding', progress: 0 });
    setErrorMsg(null);

    try {
      const transcript = await transcribeAudioDataUrl(msg.audioDataUrl, chosenLang, (p) => {
        setMsgAnalysisProgress(p);
      });
      if (!transcript) {
        setErrorMsg(
          uiLang === 'ru'
            ? 'Не удалось разобрать речь в записи. Вы можете ввести текст вручную кнопкой «Изменить».'
            : '녹음 소리가 작거나 인식이 어려웠어요. 「직접 텍스트 입력」으로 적으시면 바로 3개국어 번역해 드립니다.'
        );
        return;
      }
      const translations = await translateToTriLanguages(transcript, chosenLang);
      const updated: ThreadMessage = {
        ...msg,
        text: transcript,
        detectedLang: translations.detectedLang,
        translations,
        updatedAt: new Date().toISOString(),
      };
      await db.threadMessages.put(updated);
      onMessageSaved?.(updated);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '녹음 분석 실패');
    } finally {
      setAnalyzingMsgId(null);
      setMsgAnalysisProgress(null);
    }
  };

  const handleSaveEditedText = async (msg: ThreadMessage) => {
    const cleaned = editDraftText.trim();
    if (!cleaned) {
      setEditingMsgId(null);
      return;
    }
    setRetranslatingId(msg.id);
    setErrorMsg(null);
    try {
      const translations = await translateToTriLanguages(cleaned, msg.detectedLang);
      const updated: ThreadMessage = {
        ...msg,
        text: cleaned,
        detectedLang: translations.detectedLang,
        translations,
        updatedAt: new Date().toISOString(),
      };
      await db.threadMessages.put(updated);
      onMessageSaved?.(updated);
      setEditingMsgId(null);
      setEditDraftText('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '저장 및 번역 실패');
    } finally {
      setRetranslatingId(null);
    }
  };

  const renderMessageCard = (msg: ThreadMessage, depth = 0) => {
    const isTeacher = msg.author === 'teacher';
    const childReplies = repliesByParent.get(msg.id) ?? [];
    const origLang = msg.translations?.detectedLang ?? msg.detectedLang;
    const tr = msg.translations;
    const isAnalyzingThis = analyzingMsgId === msg.id;
    const isEditingThis = editingMsgId === msg.id;
    const missingAnyTranslation = Boolean(msg.text.trim()) && !hasCompleteTriTranslation(tr);

    return (
      <div
        key={msg.id}
        className={
          depth > 0
            ? 'ml-4 sm:ml-5 pl-3 border-l-2 border-[var(--border-subtle)] space-y-2'
            : 'space-y-2'
        }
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
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void playAudioDataUrl(msg.audioDataUrl!)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition ${
                  isTeacher ? 'bg-emerald-500 text-white' : 'bg-blue-500 text-white'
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

          {/* Missing Transcript Banner for Voice-Only Messages (fixes already-saved voice letters too!) */}
          {msg.audioDataUrl && !msg.text && !isEditingThis && (
            <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 space-y-2">
              <div className="text-[11px] font-semibold text-amber-400">
                {isAnalyzingThis
                  ? formatProgressLabel(msgAnalysisProgress)
                  : uiLang === 'ru'
                    ? 'Текст ещё не расшифрован. Расшифровать запись и перевести на 🇷🇺/🇬🇧/🇰🇷?'
                    : '아직 글자 인식·3개국어 번역이 안 되어 있어요. 지금 녹음본을 분석할까요?'}
              </div>

              {isAnalyzingThis && msgAnalysisProgress?.phase === 'downloading' && (
                <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all"
                    style={{ width: `${Math.max(5, msgAnalysisProgress.progress)}%` }}
                  />
                </div>
              )}

              {!isAnalyzingThis && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['ko', 'ru', 'en'] as MessageLang[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => void handleAnalyzeSavedAudio(msg, code)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-[11px] font-bold hover:opacity-90"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>
                        {LANG_META[code].flag}{' '}
                        {uiLang === 'ru' ? 'AI-анализ' : 'AI 글자분석+번역'}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMsgId(msg.id);
                      setEditDraftText('');
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg surface-2 text-[11px] font-semibold text-[var(--text-primary)]"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{uiLang === 'ru' ? 'Ввести текст' : '직접 입력'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Inline Text Editor (for adding or fixing transcript + auto 3-language translation) */}
          {isEditingThis && (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={editDraftText}
                onChange={(e) => setEditDraftText(e.target.value)}
                placeholder={
                  uiLang === 'ru'
                    ? 'Введите текст — переведётся на 3 языка...'
                    : '내용을 입력하면 🇷🇺/🇬🇧/🇰🇷 3개국어로 자동 번역됩니다...'
                }
                className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent)] text-xs outline-none"
                autoFocus
              />
              <button
                type="button"
                disabled={retranslatingId === msg.id || !editDraftText.trim()}
                onClick={() => void handleSaveEditedText(msg)}
                className="p-2 rounded-xl bg-emerald-500 text-white disabled:opacity-40"
                title="저장 및 3개국어 번역"
              >
                {retranslatingId === msg.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingMsgId(null);
                  setEditDraftText('');
                }}
                className="p-2 rounded-xl surface-2 text-[var(--text-secondary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Tri-Language Text Display: Russian + English + Korean */}
          {msg.text && !isEditingThis && (
            <div className="space-y-1.5 text-xs">
              {(['ru', 'en', 'ko'] as MessageLang[]).map((code) => {
                const isOrig = code === origLang;
                const lineText = isOrig ? msg.text : tr?.[code] || '';
                if (!lineText && !isOrig) {
                  return (
                    <div
                      key={code}
                      className="rounded-xl px-3 py-1.5 flex items-center justify-between gap-2 bg-[var(--bg-surface-2)]/50 text-[var(--text-muted)] text-[11px]"
                    >
                      <span>
                        {LANG_META[code].flag}{' '}
                        {uiLang === 'ru' ? 'Перевод не загружен' : '번역이 아직 불러와지지 않았어요'}
                      </span>
                      <button
                        type="button"
                        disabled={retranslatingId === msg.id}
                        onClick={() => void handleRetranslate(msg)}
                        className="text-[var(--accent)] font-bold hover:underline"
                      >
                        {uiLang === 'ru' ? 'Перевести' : '지금 번역'}
                      </button>
                    </div>
                  );
                }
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

          {/* Footer: Reply + Edit + Re-analyze + Retranslate */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => setReplyingTo(msg)}
              className="flex items-center gap-1 text-[11px] font-semibold text-[var(--accent)] hover:underline"
            >
              <Reply className="w-3.5 h-3.5" />
              <span>{uiLang === 'ru' ? 'Ответить на письмо' : '답장 달기 (코멘트의 코멘트)'}</span>
            </button>

            <div className="flex items-center gap-2.5">
              {msg.audioDataUrl && msg.text && !isAnalyzingThis && (
                <button
                  type="button"
                  onClick={() => void handleAnalyzeSavedAudio(msg, speakLang)}
                  className="flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--accent)]"
                  title="선택한 언어로 녹음본 다시 분석"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{uiLang === 'ru' ? 'Перераспознать' : '음성 재분석'}</span>
                </button>
              )}

              {!isEditingThis && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingMsgId(msg.id);
                    setEditDraftText(msg.text);
                  }}
                  className="flex items-center gap-1 text-[10px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>{uiLang === 'ru' ? 'Изменить' : '수정'}</span>
                </button>
              )}

              {msg.text && (
                <button
                  type="button"
                  disabled={retranslatingId === msg.id}
                  onClick={() => void handleRetranslate(msg)}
                  className={`flex items-center gap-1 text-[10px] ${
                    missingAnyTranslation
                      ? 'text-amber-400 font-bold'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <RefreshCw
                    className={`w-3 h-3 ${retranslatingId === msg.id ? 'animate-spin' : ''}`}
                  />
                  <span>{uiLang === 'ru' ? 'Обновить перевод' : '3개국어 재번역'}</span>
                </button>
              )}
            </div>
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
              {targetType === 'daily'
                ? uiLang === 'ru'
                  ? '☕ Наш свободный чат (повседневное общение)'
                  : '☕ 우리 둘의 일상 대화방'
                : uiLang === 'ru'
                  ? `Письма и вопросы: ${targetLabel}`
                  : `편지 · 질문 대화: ${targetLabel}`}
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {uiLang === 'ru'
                ? 'Текст или голос → AI-расшифровка и перевод на 🇷🇺 / 🇬🇧 / 🇰🇷'
                : '글·음성 모두 가능 · 녹음본 자동 AI 글자분석 + 🇷🇺 / 🇬🇧 / 🇰🇷 번역'}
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

      {/* Optional Rich Context Card (Alphabet Handwriting / Word Example Sentence & Pronunciation) */}
      {contextSlot && (
        <div className="p-4 pb-2 border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/40">
          {contextSlot}
        </div>
      )}

      {/* Messages List */}
      <div className={`flex-1 overflow-y-auto p-4 space-y-3 ${inline ? 'max-h-[480px]' : ''}`}>
        {rootMessages.length === 0 ? (
          <div className="text-center py-8 space-y-2">
            <div className="text-3xl">{targetType === 'daily' ? '☕' : '✉️'}</div>
            <div className="text-sm font-semibold text-[var(--text-secondary)]">
              {targetType === 'daily'
                ? uiLang === 'ru'
                  ? 'Начните свободный разговор!'
                  : '오늘 있었던 일이나 아무 이야기를 편하게 올려보세요!'
                : uiLang === 'ru'
                  ? 'Пока нет писем к этой карточке'
                  : '아직 이 항목에 주고받은 편지가 없어요'}
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {targetType === 'daily'
                ? uiLang === 'ru'
                  ? 'Пишите или записывайте голос на любом языке — всё переведётся на 🇷🇺 / 🇬🇧 / 🇰🇷.'
                  : '한국어·러시아어·영어 어떤 언어로 말하거나 적어도 3개국어로 자동 번역돼요.'
                : uiLang === 'ru'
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

        {/* Speaking Language Selector + Voice Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-[var(--text-muted)] mr-1">
              {uiLang === 'ru' ? 'Язык:' : '말할 언어:'}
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

          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Instant Dictation (Zero mic conflict on Android Chrome!) */}
            <button
              type="button"
              onClick={() => void handleToggleDictation()}
              disabled={analyzingDraft}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition ${
                isDictating
                  ? 'bg-amber-500 text-white animate-pulse'
                  : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-amber-400'
              }`}
              title={
                uiLang === 'ru'
                  ? 'Мгновенный ввод текста голосом (без записи аудио)'
                  : '녹음 없이 말로 바로 글자 입력 (안드로이드 즉시 인식)'
              }
            >
              {isDictating ? (
                <Square className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>
                {isDictating
                  ? uiLang === 'ru'
                    ? 'Стоп диктовки'
                    : '말하기 중지'
                  : uiLang === 'ru'
                    ? 'Диктовка'
                    : '말로 글쓰기'}
              </span>
            </button>

            {/* Full Voice Letter Recording + Auto Whisper AI Analysis */}
            <button
              type="button"
              onClick={() => void handleToggleVoiceRecord()}
              disabled={analyzingDraft}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                isRecordingVoice
                  ? 'bg-rose-500 text-white animate-pulse'
                  : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] hover:border-[var(--accent)]'
              }`}
            >
              {isRecordingVoice ? (
                <Square className="w-3.5 h-3.5" />
              ) : (
                <Mic className="w-3.5 h-3.5 text-rose-400" />
              )}
              <span>
                {isRecordingVoice
                  ? uiLang === 'ru'
                    ? 'Стоп (запись голоса)'
                    : '녹음 중지'
                  : uiLang === 'ru'
                    ? 'Голосовое письмо'
                    : '음성 편지 녹음'}
              </span>
            </button>
          </div>
        </div>

        {/* AI Audio-to-Text Progress Banner */}
        {analyzingDraft && (
          <div className="rounded-xl p-3 bg-[var(--accent-soft)] border border-[var(--accent)]/35 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--accent)]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{formatProgressLabel(analysisProgress)}</span>
            </div>
            {analysisProgress?.phase === 'downloading' && (
              <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent)] transition-all"
                  style={{ width: `${Math.max(5, analysisProgress.progress)}%` }}
                />
              </div>
            )}
          </div>
        )}

        {/* Attached Audio Preview + Manual Re-Analyze Button */}
        {draftAudio && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-xs">
            <button
              type="button"
              onClick={() => void playAudioDataUrl(draftAudio)}
              className="flex items-center gap-1.5 text-emerald-400 font-bold"
            >
              <Volume2 className="w-4 h-4" />
              <span>
                {uiLang === 'ru' ? '🎙 Голос прикреплён (прослушать)' : '🎙 음성 녹음 첨부됨 (미리듣기)'}
              </span>
            </button>
            <div className="flex items-center gap-1.5">
              {!analyzingDraft && (
                <button
                  type="button"
                  onClick={() => void runDraftWhisperAnalysis(draftAudio, speakLang, '')}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--accent)]"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{uiLang === 'ru' ? 'AI-текст' : '글자 다시 분석'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setDraftAudio(undefined);
                  setDraftPreviewTr(null);
                }}
                className="text-rose-400 p-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Live 3-Language Preview (shown after AI analysis or dictation) */}
        {draftPreviewTr && draftText.trim() && (
          <div className="rounded-xl p-2.5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1 text-[11px]">
            <div className="text-[10px] font-bold text-[var(--text-muted)]">
              {uiLang === 'ru' ? 'Предпросмотр перевода (🇷🇺 / 🇬🇧 / 🇰🇷):' : '3개국어 번역 미리보기:'}
            </div>
            {(['ru', 'en', 'ko'] as MessageLang[]).map((code) => {
              const txt = draftPreviewTr[code];
              if (!txt) return null;
              return (
                <div key={code} className="flex items-start gap-1.5 text-[var(--text-secondary)]">
                  <span>{LANG_META[code].flag}</span>
                  <span className="flex-1 break-words">{txt}</span>
                </div>
              );
            })}
          </div>
        )}

        {statusNotice && !analyzingDraft && (
          <p className="text-[11px] text-[var(--accent)] font-medium">{statusNotice}</p>
        )}

        {/* Text Input + Send */}
        <div className="flex gap-2">
          <input
            type="text"
            value={draftText}
            onChange={(e) => {
              setDraftText(e.target.value);
              if (draftPreviewTr) setDraftPreviewTr(null);
            }}
            placeholder={
              uiLang === 'ru'
                ? 'Напишите на русском, английском или корейском (автоперевод на 3 языка)...'
                : '한국어·러시아어·영어 아무 언어로 질문/코멘트를 적으면 3개국어로 자동 번역돼요...'
            }
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-sm outline-none focus:border-[var(--accent)]"
          />
          <button
            type="submit"
            disabled={sending || isRecordingVoice || (!draftText.trim() && !draftAudio)}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--accent)] text-white text-xs font-bold disabled:opacity-40 shrink-0"
          >
            {sending || analyzingDraft ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-4 h-4" />
            )}
            <span>
              {analyzingDraft
                ? uiLang === 'ru'
                  ? 'Анализ...'
                  : '분석 후 전송'
                : uiLang === 'ru'
                  ? 'Отправить'
                  : '보내기'}
            </span>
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
