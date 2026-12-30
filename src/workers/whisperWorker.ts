import { env, pipeline } from '@huggingface/transformers';

// Always pull quantized ONNX weights from Hugging Face Hub and cache them in browser CacheStorage
env.allowLocalModels = false;
env.useBrowserCache = true;

type AsrCallable = (
  audio: Float32Array,
  options?: Record<string, unknown>
) => Promise<{ text?: string } | Array<{ text?: string }>>;

const MODEL_ID = 'onnx-community/whisper-base';
let transcriberPromise: Promise<AsrCallable> | null = null;
let modelLoaded = false;

interface WorkerRequest {
  id: string;
  audio: Float32Array;
  language?: string;
}

const fileProgressMap = new Map<string, { loaded: number; total: number }>();

function computeOverallDownloadPct(): number {
  let loaded = 0;
  let total = 0;
  for (const v of fileProgressMap.values()) {
    loaded += v.loaded;
    total += v.total;
  }
  if (total <= 0) return 0;
  return Math.min(99, Math.round((loaded / total) * 100));
}

async function getTranscriber(requestId: string): Promise<AsrCallable> {
  if (!transcriberPromise) {
    transcriberPromise = (
      pipeline('automatic-speech-recognition', MODEL_ID, {
        device: 'wasm',
        dtype: {
          encoder_model: 'q8',
          decoder_model_merged: 'q8',
        },
        progress_callback: (info: {
          status?: string;
          file?: string;
          progress?: number;
          loaded?: number;
          total?: number;
        }) => {
          if (info.file && typeof info.loaded === 'number' && typeof info.total === 'number' && info.total > 0) {
            fileProgressMap.set(info.file, { loaded: info.loaded, total: info.total });
          }
          if (info.status === 'progress' || info.status === 'initiate' || info.status === 'download') {
            const pct =
              fileProgressMap.size > 0
                ? computeOverallDownloadPct()
                : Math.round(info.progress ?? 0);
            self.postMessage({
              id: requestId,
              type: 'progress',
              phase: 'downloading',
              progress: pct,
              file: info.file,
            });
          }
        },
      }) as unknown as Promise<AsrCallable>
    )
      .then((instance) => {
        modelLoaded = true;
        return instance;
      })
      .catch((err) => {
        transcriberPromise = null;
        throw err;
      });
  }
  return transcriberPromise;
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const { id, audio, language } = event.data;

  try {
    if (!modelLoaded) {
      self.postMessage({
        id,
        type: 'progress',
        phase: 'downloading',
        progress: computeOverallDownloadPct(),
      });
    }

    const transcriber = await getTranscriber(id);

    self.postMessage({
      id,
      type: 'progress',
      phase: 'transcribing',
      progress: 100,
    });

    const opts: Record<string, unknown> = {
      chunk_length_s: 30,
      stride_length_s: 5,
      task: 'transcribe',
      return_timestamps: false,
      no_repeat_ngram_size: 3,
      condition_on_previous_text: false,
    };
    if (language && language !== 'auto') {
      opts.language = language;
    }

    const raw = await transcriber(audio, opts);
    const text = Array.isArray(raw) ? raw.map((r) => r.text ?? '').join(' ') : (raw?.text ?? '');

    self.postMessage({
      id,
      type: 'complete',
      text: text.trim(),
    });
  } catch (err) {
    self.postMessage({
      id,
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
  }
});
