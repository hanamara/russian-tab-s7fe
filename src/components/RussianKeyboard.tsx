import React, { useState } from 'react';
import { Delete } from 'lucide-react';

interface RussianKeyboardProps {
  onKey: (char: string) => void;
  onBackspace: () => void;
  onClear?: () => void;
}

const JCUKEN_ROWS = [
  ['й', 'ц', 'у', 'к', 'е', 'н', 'г', 'ш', 'щ', 'з', 'х', 'ъ'],
  ['ф', 'ы', 'в', 'а', 'п', 'р', 'о', 'л', 'д', 'ж', 'э'],
  ['я', 'ч', 'с', 'м', 'и', 'т', 'ь', 'б', 'ю', 'ё'],
];

const PHONETIC_ROWS = [
  ['я', 'ш', 'е', 'р', 'т', 'ы', 'у', 'и', 'о', 'п', 'ю', 'щ'],
  ['а', 'с', 'д', 'ф', 'г', 'ч', 'й', 'к', 'л', 'ь', 'ъ'],
  ['з', 'х', 'ц', 'в', 'б', 'н', 'м', 'ж', 'э', 'ё'],
];

export const RussianKeyboard: React.FC<RussianKeyboardProps> = ({
  onKey,
  onBackspace,
  onClear,
}) => {
  const [layout, setLayout] = useState<'phonetic' | 'jcuken'>('phonetic');
  const rows = layout === 'phonetic' ? PHONETIC_ROWS : JCUKEN_ROWS;

  return (
    <div className="surface-2 rounded-xl p-2.5 select-none">
      <div className="flex items-center justify-between mb-2 px-1">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">
          내장 러시아어 키보드
        </span>
        <div className="flex items-center gap-1 bg-[var(--bg-surface)] p-0.5 rounded-lg border border-[var(--border-subtle)] text-[11px]">
          <button
            type="button"
            onClick={() => setLayout('phonetic')}
            className={`px-2 py-0.5 rounded-md transition ${
              layout === 'phonetic'
                ? 'bg-[var(--accent)] text-white font-medium'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            음성 배열 (입문)
          </button>
          <button
            type="button"
            onClick={() => setLayout('jcuken')}
            className={`px-2 py-0.5 rounded-md transition ${
              layout === 'jcuken'
                ? 'bg-[var(--accent)] text-white font-medium'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            표준 ЙЦУКЕН
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {rows.map((row, rIdx) => (
          <div key={rIdx} className="flex justify-center gap-1">
            {row.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onKey(key)}
                className="flex-1 max-w-[44px] h-10 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent)] active:scale-95 text-base font-cyrillic font-medium transition flex items-center justify-center"
              >
                {key}
              </button>
            ))}
            {rIdx === 2 && (
              <button
                type="button"
                onClick={onBackspace}
                className="px-3 h-10 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 active:scale-95 transition flex items-center justify-center"
                title="지우기"
              >
                <Delete className="w-4 h-4" />
              </button>
            )}
          </div>
        ))}
        <div className="flex gap-1.5 mt-0.5">
          <button
            type="button"
            onClick={() => onKey(' ')}
            className="flex-1 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] active:scale-[0.99]"
          >
            띄어쓰기 (Space)
          </button>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="px-3 h-9 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] hover:text-rose-400"
            >
              비우기
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
