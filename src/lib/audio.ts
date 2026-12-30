import { normalizeRussianInput } from './stress';
import { speakRussian } from './tts';

/**
 * Compact browser microphone recorder for native Russian voice clips & student shadowing.
 * Uses low-bitrate opus/webm (or mp4 fallback) so 2-3s clips are ~8-20KB as base64 data URLs.
 */
export interface ActiveRecorder {
  stop: () => Promise<string>;
  cancel: () => void;
}

export async function startVoiceRecording(): Promise<ActiveRecorder> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('이 브라우저에서는 마이크 녹음을 지원하지 않습니다.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const preferredTypes = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  const mimeType = preferredTypes.find((m) => MediaRecorder.isTypeSupported(m));

  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    audioBitsPerSecond: 24000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (evt) => {
    if (evt.data.size > 0) chunks.push(evt.data);
  };

  recorder.start();

  const cleanup = () => {
    stream.getTracks().forEach((tr) => tr.stop());
  };

  return {
    stop: () =>
      new Promise<string>((resolve, reject) => {
        recorder.onstop = () => {
          cleanup();
          const blob = new Blob(chunks, { type: mimeType || 'audio/webm' });
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('오디오 변환에 실패했습니다.'));
          reader.readAsDataURL(blob);
        };
        recorder.onerror = () => {
          cleanup();
          reject(new Error('녹음 중 오류가 발생했습니다.'));
        };
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }),
    cancel: () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      cleanup();
    },
  };
}

let activeAudioElement: HTMLAudioElement | null = null;

export function playAudioDataUrl(dataUrl: string, rate = 1.0): Promise<void> {
  return new Promise((resolve) => {
    if (activeAudioElement) {
      activeAudioElement.pause();
      activeAudioElement = null;
    }
    const audio = new Audio(dataUrl);
    audio.playbackRate = rate;
    activeAudioElement = audio;
    audio.onended = () => resolve();
    audio.onerror = () => resolve();
    void audio.play().catch(() => resolve());
  });
}

/**
 * Plays teacher's recorded native Russian voice if available, otherwise falls back to Russian TTS.
 */
export function playRussianWordOrTeacherAudio(
  text: string,
  teacherAudio?: string,
  rate = 0.9
): void {
  if (teacherAudio) {
    void playAudioDataUrl(teacherAudio, rate);
  } else {
    speakRussian(text, rate);
  }
}

/**
 * Levenshtein distance-based Russian pronunciation similarity (0..100).
 */
export function computeRussianSimilarity(expected: string, heard: string): number {
  const a = normalizeRussianInput(expected).replace(/[.,!?;:«»"'-]/g, '').replace(/ё/g, 'е');
  const b = normalizeRussianInput(heard).replace(/[.,!?;:«»"'-]/g, '').replace(/ё/g, 'е');
  if (!a || !b) return 0;
  if (a === b) return 100;

  const dp: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  const maxLen = Math.max(a.length, b.length);
  return Math.max(0, Math.round((1 - dp[a.length][b.length] / maxLen) * 100));
}

export interface SpeechCheckResult {
  supported: boolean;
  transcript: string;
  similarity: number;
}

/**
 * Runs one-shot Russian speech recognition (Chrome Android / Desktop) to evaluate Step 2 pronunciation.
 */
export function startRussianSpeechCheck(
  expectedWord: string,
  onResult: (res: SpeechCheckResult) => void
): { stop: () => void; supported: boolean } {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    return { stop: () => {}, supported: false };
  }

  const recognition = new Ctor();
  recognition.lang = 'ru-RU';
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;

  recognition.onresult = (event: SpeechRecognitionEventLike) => {
    let bestTranscript = '';
    let bestScore = -1;
    const lastRes = event.results[event.results.length - 1];
    if (!lastRes) return;

    for (let i = 0; i < lastRes.length; i++) {
      const alt = lastRes[i].transcript;
      const sc = computeRussianSimilarity(expectedWord, alt);
      if (sc > bestScore) {
        bestScore = sc;
        bestTranscript = alt;
      }
    }

    onResult({
      supported: true,
      transcript: bestTranscript,
      similarity: Math.max(0, bestScore),
    });
  };

  recognition.onerror = () => {
    // Gracefully keep audio recording working even if speech recognition is offline
  };

  try {
    recognition.start();
  } catch {
    // ignore double-start
  }

  return {
    supported: true,
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
  };
}

/**
 * Multi-language live speech-to-text transcription for voice letters & comments.
 * Supports Korean ('ko-KR'), Russian ('ru-RU'), and English ('en-US').
 */
export function startVoiceTranscription(
  speechLang: 'ko-KR' | 'ru-RU' | 'en-US',
  onTranscriptUpdate: (fullText: string) => void
): { stop: () => void; supported: boolean } {
  const w = window as unknown as {
    SpeechRecognition?: new () => ContinuousSpeechRecognitionLike;
    webkitSpeechRecognition?: new () => ContinuousSpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    return { stop: () => {}, supported: false };
  }

  const recognition = new Ctor();
  recognition.lang = speechLang;
  recognition.continuous = true;
  recognition.interimResults = true;

  let finalized = '';

  recognition.onresult = (event: ContinuousSpeechEventLike) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const text = res[0]?.transcript ?? '';
      if (res.isFinal) {
        finalized += (finalized ? ' ' : '') + text.trim();
      } else {
        interim += text;
      }
    }
    const combined = `${finalized}${interim ? (finalized ? ' ' : '') + interim.trim() : ''}`.trim();
    if (combined) {
      onTranscriptUpdate(combined);
    }
  };

  recognition.onerror = () => {
    // Keep audio recording intact even if speech recognition fails or is offline
  };

  try {
    recognition.start();
  } catch {
    // ignore
  }

  return {
    supported: true,
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
  };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: unknown) => void) | null;
  start: () => void;
  stop: () => void;
}

interface ContinuousSpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: ContinuousSpeechEventLike) => void) | null;
  onerror: ((e: unknown) => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface ContinuousSpeechEventLike {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}
