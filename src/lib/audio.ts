import { normalizeRussianInput } from './stress';
import { speakKorean, speakRussian } from './tts';

/**
 * Detects Android mobile browsers (such as Galaxy Tab S7 FE Chrome / WebAPK)
 * where Android Audio HAL prevents getUserMedia + webkitSpeechRecognition from sharing the mic.
 */
export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

/**
 * Compact browser microphone recorder for native Russian voice clips & voice letters.
 * Uses low-bitrate opus/webm (or mp4 fallback) so 2-6s clips stay compact as base64 data URLs.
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

/**
 * Decodes any recorded audio data URL (webm/opus, mp4, wav, ogg) into 16kHz mono PCM Float32Array
 * suitable for on-device Whisper speech-to-text inference.
 */
export async function decodeAudioDataUrlTo16kMono(dataUrl: string): Promise<Float32Array> {
  const response = await fetch(dataUrl);
  const arrayBuffer = await response.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  const audioCtx = new AudioCtx({ sampleRate: 16000 });
  try {
    const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    const length = decoded.length;
    const mono = new Float32Array(length);
    const chCount = decoded.numberOfChannels;

    for (let c = 0; c < chCount; c++) {
      const data = decoded.getChannelData(c);
      for (let i = 0; i < length; i++) {
        mono[i] += data[i] / chCount;
      }
    }

    if (decoded.sampleRate !== 16000) {
      const duration = decoded.duration || length / decoded.sampleRate;
      const targetLen = Math.max(1, Math.ceil(duration * 16000));
      const offline = new OfflineAudioContext(1, targetLen, 16000);
      const buf = offline.createBuffer(1, length, decoded.sampleRate);
      buf.copyToChannel(mono, 0);
      const src = offline.createBufferSource();
      src.buffer = buf;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      return rendered.getChannelData(0).slice();
    }

    return mono;
  } finally {
    void audioCtx.close();
  }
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
 * Plays Seonghun's recorded native Korean voice if available, otherwise falls back to Korean TTS.
 */
export function playKoreanWordOrTeacherAudio(
  text: string,
  teacherAudio?: string,
  rate = 0.9
): void {
  if (teacherAudio) {
    void playAudioDataUrl(teacherAudio, rate);
  } else {
    speakKorean(text, rate);
  }
}

export function computeKoreanSimilarity(expected: string, heard: string): number {
  const a = expected.replace(/[^\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/g, '').trim();
  const b = heard.replace(/[^\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/g, '').trim();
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

export function startKoreanSpeechCheck(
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
  recognition.lang = 'ko-KR';
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;

  recognition.onresult = (event: SpeechRecognitionEventLike) => {
    let bestTranscript = '';
    let bestScore = -1;
    const lastRes = event.results[event.results.length - 1];
    if (!lastRes) return;

    for (let i = 0; i < lastRes.length; i++) {
      const alt = lastRes[i].transcript;
      const sc = computeKoreanSimilarity(expectedWord, alt);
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
    // Gracefully keep audio recording working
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
 * Runs one-shot Russian speech recognition (Chrome Android / Desktop) to evaluate pronunciation.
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

export interface VoiceTranscriptionSession {
  supported: boolean;
  stop: () => Promise<string>;
}

/**
 * Multi-language live speech-to-text transcription (Korean / Russian / English).
 * Handles Android Chrome's continuous-mode duplicate-result quirk cleanly and flushes
 * the final transcript on stop() before resolving.
 */
export function startVoiceTranscription(
  speechLang: 'ko-KR' | 'ru-RU' | 'en-US',
  onTranscriptUpdate: (fullText: string) => void,
  onError?: (errorCode: string) => void
): VoiceTranscriptionSession {
  const w = window as unknown as {
    SpeechRecognition?: new () => ContinuousSpeechRecognitionLike;
    webkitSpeechRecognition?: new () => ContinuousSpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    return { supported: false, stop: async () => '' };
  }

  const android = isAndroidDevice();
  const recognition = new Ctor();
  recognition.lang = speechLang;
  // On Android Chrome, continuous=true causes duplicate emissions; use false + safe auto-restart.
  recognition.continuous = !android;
  recognition.interimResults = true;

  let stoppedByUser = false;
  let fatalError = false;
  let finalized = '';
  let lastFinalChunk = '';
  let latestCombined = '';
  let endResolver: ((text: string) => void) | null = null;

  recognition.onresult = (event: ContinuousSpeechEventLike) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const alt = res[0];
      const rawText = (alt?.transcript ?? '').trim();
      if (!rawText) continue;

      if (res.isFinal) {
        if (rawText === lastFinalChunk) continue;
        lastFinalChunk = rawText;
        finalized = finalized ? `${finalized} ${rawText}` : rawText;
      } else {
        interim = interim ? `${interim} ${rawText}` : rawText;
      }
    }
    const combined = `${finalized}${interim ? (finalized ? ' ' : '') + interim : ''}`.trim();
    if (combined) {
      latestCombined = combined;
      onTranscriptUpdate(combined);
    }
  };

  recognition.onerror = (evt: SpeechErrorEventLike) => {
    const code = evt?.error ?? 'unknown';
    if (
      code === 'audio-capture' ||
      code === 'not-allowed' ||
      code === 'service-not-allowed' ||
      code === 'network' ||
      code === 'aborted'
    ) {
      fatalError = true;
    }
    onError?.(code);
  };

  recognition.onend = () => {
    if (!stoppedByUser && !fatalError && android) {
      // Seamlessly continue listening on Android until the user taps Stop
      try {
        recognition.start();
        return;
      } catch {
        // fall through
      }
    }
    if (endResolver) {
      const fn = endResolver;
      endResolver = null;
      fn(latestCombined || finalized);
    }
  };

  try {
    recognition.start();
  } catch {
    fatalError = true;
    onError?.('start-failed');
  }

  return {
    supported: true,
    stop: () =>
      new Promise<string>((resolve) => {
        stoppedByUser = true;
        if (fatalError) {
          resolve(latestCombined || finalized);
          return;
        }
        const timer = window.setTimeout(() => {
          if (endResolver) {
            const fn = endResolver;
            endResolver = null;
            fn(latestCombined || finalized);
          }
        }, 700);
        endResolver = (txt) => {
          window.clearTimeout(timer);
          resolve(txt);
        };
        try {
          recognition.stop();
        } catch {
          window.clearTimeout(timer);
          endResolver = null;
          resolve(latestCombined || finalized);
        }
      }),
  };
}

interface SpeechErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
}

interface ContinuousSpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: ContinuousSpeechEventLike) => void) | null;
  onerror: ((e: SpeechErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface ContinuousSpeechEventLike {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }> & { isFinal: boolean }>;
}
