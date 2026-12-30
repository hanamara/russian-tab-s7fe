import { decodeAudioDataUrlTo16kMono } from './audio';
import type { MessageLang } from './translate';

export interface WhisperProgress {
  phase: 'decoding' | 'downloading' | 'transcribing';
  progress: number;
  file?: string;
}

const WHISPER_LANG_NAME: Record<MessageLang, string> = {
  ko: 'korean',
  ru: 'russian',
  en: 'english',
};

interface PendingJob {
  resolve: (text: string) => void;
  reject: (err: Error) => void;
  onProgress?: (p: WhisperProgress) => void;
}

let workerInstance: Worker | null = null;
let modelReady = false;
const pendingJobs = new Map<string, PendingJob>();

function getOrCreateWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/whisperWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (
      event: MessageEvent<{
        id: string;
        type: 'progress' | 'complete' | 'error';
        phase?: 'downloading' | 'transcribing';
        progress?: number;
        file?: string;
        text?: string;
        message?: string;
      }>
    ) => {
      const msg = event.data;
      const job = pendingJobs.get(msg.id);
      if (!job) return;

      if (msg.type === 'progress') {
        if (msg.phase === 'transcribing') {
          modelReady = true;
        }
        job.onProgress?.({
          phase: msg.phase ?? 'downloading',
          progress: msg.progress ?? 0,
          file: msg.file,
        });
      } else if (msg.type === 'complete') {
        modelReady = true;
        pendingJobs.delete(msg.id);
        job.resolve(cleanWhisperTranscript(msg.text ?? ''));
      } else if (msg.type === 'error') {
        pendingJobs.delete(msg.id);
        job.reject(new Error(msg.message || '음성 인식 분석에 실패했습니다.'));
      }
    };

    workerInstance.onerror = (err) => {
      const message = err.message || '음성 분석 워커 오류가 발생했습니다.';
      for (const [, job] of pendingJobs.entries()) {
        job.reject(new Error(message));
      }
      pendingJobs.clear();
      workerInstance = null;
    };
  }
  return workerInstance;
}

function cleanWhisperTranscript(raw: string): string {
  const cleaned = raw
    .replace(/\[(?:BLANK_AUDIO|Silence|음악|박수|웃음|Music|Applause)\]/gi, '')
    .replace(/\((?:silence|music|음악|무음)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

export function isWhisperModelReady(): boolean {
  return modelReady;
}

/**
 * Analyzes any recorded voice clip (data URL) into text on-device via Whisper (Web Worker).
 * Works cleanly on Galaxy Tab S7 FE (Android Chrome) with ZERO microphone conflict.
 */
export async function transcribeAudioDataUrl(
  audioDataUrl: string,
  lang: MessageLang,
  onProgress?: (p: WhisperProgress) => void
): Promise<string> {
  onProgress?.({ phase: 'decoding', progress: 0 });
  const pcm16k = await decodeAudioDataUrlTo16kMono(audioDataUrl);
  if (pcm16k.length < 800) {
    return '';
  }

  // Silence guard: prevent Whisper from hallucinating YouTube phrases on near-silent clips
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < pcm16k.length; i++) {
    const abs = Math.abs(pcm16k[i]);
    if (abs > peak) peak = abs;
    sumSq += pcm16k[i] * pcm16k[i];
  }
  const rms = Math.sqrt(sumSq / pcm16k.length);
  if (rms < 0.0035 && peak < 0.02) {
    return '';
  }

  const worker = getOrCreateWorker();
  const id = `asr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  return new Promise<string>((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject, onProgress });
    worker.postMessage(
      {
        id,
        audio: pcm16k,
        language: WHISPER_LANG_NAME[lang],
      },
      [pcm16k.buffer]
    );
  });
}
