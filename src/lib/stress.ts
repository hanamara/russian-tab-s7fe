/**
 * Utilities for handling Russian stress marks (combining acute accent U+0301).
 */
export const ACUTE_ACCENT = '\u0301';

export function stripStress(text: string): string {
  return text.replace(/\u0301/g, '');
}

export function normalizeRussianInput(text: string): string {
  return stripStress(text)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function formatRussianDisplay(stressedText: string, showStress: boolean): string {
  return showStress ? stressedText : stripStress(stressedText);
}

/**
 * Splits a Russian string into parts so stressed vowels can be highlighted cleanly.
 */
export interface StressSegment {
  text: string;
  isStressed: boolean;
}

export function splitStressSegments(stressedText: string, showStress: boolean): StressSegment[] {
  const segments: StressSegment[] = [];
  const chars = Array.from(stressedText);

  let buffer = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];

    if (next === ACUTE_ACCENT) {
      if (buffer) {
        segments.push({ text: buffer, isStressed: false });
        buffer = '';
      }
      segments.push({
        text: showStress ? ch + ACUTE_ACCENT : ch,
        isStressed: showStress,
      });
      i++; // skip combining acute accent
    } else if (ch === 'ё' || ch === 'Ё') {
      if (buffer) {
        segments.push({ text: buffer, isStressed: false });
        buffer = '';
      }
      segments.push({ text: ch, isStressed: showStress });
    } else {
      buffer += ch;
    }
  }

  if (buffer) {
    segments.push({ text: buffer, isStressed: false });
  }
  return segments;
}
