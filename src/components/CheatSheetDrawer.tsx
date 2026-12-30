import React, { useState } from 'react';
import { BookOpen, X } from 'lucide-react';
import { CASE_CHEAT_SHEET, VERB_CHEAT_SHEET } from '../data/grammar';

interface CheatSheetDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const CheatSheetDrawer: React.FC<CheatSheetDrawerProps> = ({ open, onClose }) => {
  const [tab, setTab] = useState<'cases' | 'gender' | 'verbs'>('cases');

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
      <div className="w-full max-w-2xl h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] flex flex-col shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[var(--accent)]" />
            <div>
              <h2 className="text-base font-bold">러시아어 문법 치트시트</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                공부하다 헷갈릴 때 언제든 펼쳐보세요
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-[var(--bg-surface-2)] text-[var(--text-secondary)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-2 px-5 pt-3 pb-2 border-b border-[var(--border-subtle)]">
          {[
            { id: 'cases', label: '6격 변화표' },
            { id: 'gender', label: '명사 성별 판별' },
            { id: 'verbs', label: '동사 1·2변화' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'cases' | 'gender' | 'verbs')}
              className={`px-3.5 py-1.5 rounded-xl text-sm font-medium transition ${
                tab === t.id
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'cases' && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                단수 명사 기본 어미 변화 기준입니다. 입문 단계에서는 <strong>전치격 → 대격 → 생격</strong> 순서로 익히면 가장 빠릅니다.
              </p>
              <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-surface-2)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="p-3 font-semibold">격 (질문)</th>
                      <th className="p-3 font-semibold">역할 · 대표 전치사</th>
                      <th className="p-3 font-semibold text-blue-400">남성</th>
                      <th className="p-3 font-semibold text-rose-400">여성</th>
                      <th className="p-3 font-semibold text-emerald-400">중성</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {CASE_CHEAT_SHEET.map((row) => (
                      <tr key={row.caseRu} className="hover:bg-[var(--bg-surface-2)]/50">
                        <td className="p-3 align-top">
                          <div className="font-semibold text-[var(--text-primary)]">{row.caseRu}</div>
                          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{row.question}</div>
                        </td>
                        <td className="p-3 align-top">
                          <div>{row.role}</div>
                          <div className="text-[11px] text-[var(--accent)] mt-0.5">{row.prepositions}</div>
                        </td>
                        <td className="p-3 align-top font-cyrillic font-medium">{row.masc}</td>
                        <td className="p-3 align-top font-cyrillic font-medium">{row.fem}</td>
                        <td className="p-3 align-top font-cyrillic font-medium">{row.neut}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'gender' && (
            <div className="space-y-3">
              <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-500/10">
                <h3 className="font-bold text-blue-400 mb-1">남성 명사 (Мужско́й род · м.)</h3>
                <p className="text-sm">끝글자가 <strong>자음</strong> 또는 <strong>-й</strong> (예: дом, стол, чай, музе́й)</p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  ★ 예외: -а/-я로 끝나지만 남성 사람(па́па, де́душка, мужчи́на), 외래어 ко́фе
                </p>
              </div>
              <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/10">
                <h3 className="font-bold text-rose-400 mb-1">여성 명사 (Же́нский род · ж.)</h3>
                <p className="text-sm">끝글자가 <strong>-а</strong> 또는 <strong>-я</strong> (예: ма́ма, кни́га, семья́, Росси́я)</p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  ★ 팁: ч, ш, щ, ж + ь 로 끝나면 100% 여성! (ночь, вещь)
                </p>
              </div>
              <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10">
                <h3 className="font-bold text-emerald-400 mb-1">중성 명사 (Сре́дний род · ср.)</h3>
                <p className="text-sm">끝글자가 <strong>-о</strong>, <strong>-е</strong>, <strong>-ё</strong> (예: окно́, мо́ре, я́блоко)</p>
                <p className="text-xs text-[var(--text-secondary)] mt-1">
                  ★ 예외: -мя로 끝나는 10개 단어는 중성! (и́мя 이름, вре́мя 시간)
                </p>
              </div>
              <div className="p-4 rounded-xl surface-2">
                <h3 className="font-bold mb-1">연음부호 (-ь)로 끝나는 명사는?</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  남성(день, учи́тель, слова́рь)일 수도, 여성(ночь, соль, тетра́дь)일 수도 있어 단어와 함께 외우는 것이 가장 좋습니다.
                </p>
              </div>
            </div>
          )}

          {tab === 'verbs' && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                대부분의 <strong>-ать</strong> 동사는 1변화(е/ё 계열), <strong>-ить</strong> 동사는 2변화(и 계열)입니다.
              </p>
              <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[var(--bg-surface-2)] text-xs text-[var(--text-secondary)]">
                    <tr>
                      <th className="p-3">인칭</th>
                      <th className="p-3">1변화 어미</th>
                      <th className="p-3">예시 (чита́ть)</th>
                      <th className="p-3">2변화 어미</th>
                      <th className="p-3">예시 (говори́ть)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] font-cyrillic">
                    {VERB_CHEAT_SHEET.map((r) => (
                      <tr key={r.pronoun}>
                        <td className="p-3 font-medium text-xs text-[var(--text-secondary)]">{r.pronoun}</td>
                        <td className="p-3 font-bold text-[var(--accent)]">{r.group1}</td>
                        <td className="p-3">{r.ex1}</td>
                        <td className="p-3 font-bold text-emerald-400">{r.group2}</td>
                        <td className="p-3">{r.ex2}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
