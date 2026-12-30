export type MessageLang = 'ko' | 'ru' | 'en';

export interface TriTranslation {
  detectedLang: MessageLang;
  ko: string;
  ru: string;
  en: string;
}

/**
 * Instantly detects whether text is Korean, Russian, or English based on script characters.
 */
export function detectMessageLanguage(text: string): MessageLang {
  const cleaned = text.trim();
  const koCount = (cleaned.match(/[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/g) ?? []).length;
  const ruCount = (cleaned.match(/[\u0400-\u04FF]/g) ?? []).length;
  const enCount = (cleaned.match(/[A-Za-z]/g) ?? []).length;

  if (koCount >= ruCount && koCount >= enCount && koCount > 0) return 'ko';
  if (ruCount >= koCount && ruCount >= enCount && ruCount > 0) return 'ru';
  return 'en';
}

export function hasCompleteTriTranslation(tr?: TriTranslation): boolean {
  if (!tr) return false;
  return Boolean(tr.ko?.trim() && tr.ru?.trim() && tr.en?.trim());
}

async function fetchWithTimeout(url: string, timeoutMs = 9000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function translatePairGoogle(
  text: string,
  source: MessageLang | 'auto',
  target: MessageLang
): Promise<string> {
  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${source}&tl=${target}&dt=t&q=` +
    encodeURIComponent(text);
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Google translate HTTP ${res.status}`);
  const data = (await res.json()) as unknown[];
  const segments = data[0];
  if (!Array.isArray(segments)) throw new Error('Unexpected response');
  return segments
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();
}

async function translatePairMyMemory(
  text: string,
  source: MessageLang,
  target: MessageLang
): Promise<string> {
  const url =
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${source}|${target}`;
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`MyMemory HTTP ${res.status}`);
  const data = (await res.json()) as { responseData?: { translatedText?: string } };
  const out = data.responseData?.translatedText?.trim();
  if (!out) throw new Error('Empty translation');
  return out;
}

async function translateSinglePair(
  text: string,
  source: MessageLang,
  target: MessageLang
): Promise<string> {
  if (source === target || !text.trim()) return text.trim();
  try {
    const g = await translatePairGoogle(text, source, target);
    if (g) return g;
  } catch {
    // try auto-detect source on Google
  }
  try {
    const gAuto = await translatePairGoogle(text, 'auto', target);
    if (gAuto) return gAuto;
  } catch {
    // fall back to MyMemory
  }
  try {
    return await translatePairMyMemory(text, source, target);
  } catch {
    return '';
  }
}

/**
 * Translates any student/teacher message into ALL THREE languages: Russian, English, and Korean.
 * Including both English and Korean/Russian prevents misunderstandings from single-pair translation errors.
 */
export async function translateToTriLanguages(
  text: string,
  hintLang?: MessageLang
): Promise<TriTranslation> {
  const trimmed = text.trim();
  const detectedLang = trimmed ? detectMessageLanguage(trimmed) : (hintLang ?? 'ko');

  if (!trimmed) {
    return { detectedLang, ko: '', ru: '', en: '' };
  }

  const [ko, ru, en] = await Promise.all([
    detectedLang === 'ko'
      ? Promise.resolve(trimmed)
      : translateSinglePair(trimmed, detectedLang, 'ko'),
    detectedLang === 'ru'
      ? Promise.resolve(trimmed)
      : translateSinglePair(trimmed, detectedLang, 'ru'),
    detectedLang === 'en'
      ? Promise.resolve(trimmed)
      : translateSinglePair(trimmed, detectedLang, 'en'),
  ]);

  return {
    detectedLang,
    ko: ko || (detectedLang === 'ko' ? trimmed : ''),
    ru: ru || (detectedLang === 'ru' ? trimmed : ''),
    en: en || (detectedLang === 'en' ? trimmed : ''),
  };
}
