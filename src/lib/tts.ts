import { stripStress } from './stress';

export interface TtsStatus {
  supported: boolean;
  hasRussianVoice: boolean;
  voiceName: string | null;
  availableRussianVoices: string[];
}

function getVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices();
}

export function pickBestRussianVoice(): SpeechSynthesisVoice | null {
  const voices = getVoices().filter((v) => v.lang.toLowerCase().startsWith('ru'));
  if (voices.length === 0) return null;

  // Prefer Google / Samsung / Microsoft neural or local ru-RU voices
  const scored = [...voices].sort((a, b) => {
    const score = (v: SpeechSynthesisVoice) => {
      let s = 0;
      if (v.lang.toLowerCase() === 'ru-ru') s += 10;
      if (v.localService) s += 5;
      const n = v.name.toLowerCase();
      if (n.includes('google') || n.includes('samsung') || n.includes('natural')) s += 8;
      if (n.includes('irina') || n.includes('dmitry') || n.includes('svetlana')) s += 4;
      return s;
    };
    return score(b) - score(a);
  });

  return scored[0];
}

export function getTtsStatus(): TtsStatus {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return {
      supported: false,
      hasRussianVoice: false,
      voiceName: null,
      availableRussianVoices: [],
    };
  }
  const ruVoices = getVoices().filter((v) => v.lang.toLowerCase().startsWith('ru'));
  const best = pickBestRussianVoice();
  return {
    supported: true,
    hasRussianVoice: ruVoices.length > 0,
    voiceName: best?.name ?? null,
    availableRussianVoices: ruVoices.map((v) => `${v.name} (${v.lang})`),
  };
}

export function speakRussian(text: string, rate = 0.9): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const clean = stripStress(text).trim();
  if (!clean) return;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = 'ru-RU';
  utterance.rate = rate;
  utterance.pitch = 1.0;

  const voice = pickBestRussianVoice();
  if (voice) {
    utterance.voice = voice;
  }

  window.speechSynthesis.speak(utterance);
}

export function pickBestKoreanVoice(): SpeechSynthesisVoice | null {
  const voices = getVoices().filter((v) => v.lang.toLowerCase().startsWith('ko'));
  if (voices.length === 0) return null;

  const scored = [...voices].sort((a, b) => {
    const score = (v: SpeechSynthesisVoice) => {
      let s = 0;
      if (v.lang.toLowerCase() === 'ko-kr') s += 10;
      if (v.localService) s += 5;
      const n = v.name.toLowerCase();
      if (n.includes('google') || n.includes('samsung') || n.includes('natural')) s += 8;
      return s;
    };
    return score(b) - score(a);
  });
  return scored[0];
}

export function speakKorean(text: string, rate = 0.9): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const clean = text.trim();
  if (!clean) return;

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = 'ko-KR';
  utterance.rate = rate;
  utterance.pitch = 1.0;

  const voice = pickBestKoreanVoice();
  if (voice) {
    utterance.voice = voice;
  }

  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
}
