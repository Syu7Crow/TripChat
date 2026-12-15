"use client";

/**
 * Custom テーマの設定UI。背景・文字・アクセントの3色を決めると、残りの色は自動で計算される。
 * 入力するたびに、HEXの形式とコントラストを検査し、結果とプレビューを見せる。
 * 読みにくい組み合わせ(本文・見出し・ボタン文字が下限未満)は適用できない。7:1 に届かないだけなら、
 * 警告を出すだけで適用できる。
 */
import { useId, useMemo, useState } from "react";
import {
  CONTRAST_RECOMMENDED_RATIO,
  CUSTOM_COLOR_KEYS,
  DEFAULT_CUSTOM_COLORS,
  normalizeHex,
  validateCustomTheme,
  type ContrastCheck,
  type CustomColorKey,
  type CustomColors,
} from "@/lib/appTheme";
import ThemePreview from "./ThemePreview";

const FIELD_LABELS: Record<CustomColorKey, { label: string; hint: string }> = {
  background: { label: "背景の色", hint: "ページ全体の背景" },
  text: { label: "文字の色", hint: "本文・見出しの文字" },
  accent: { label: "アクセントの色", hint: "ボタン・選択中・リンク" },
};

const ratioText = (check: ContrastCheck) => `${check.ratio.toFixed(2)}:1`;

export default function CustomThemeEditor({
  initialColors,
  appliedColors,
  onApply,
}: {
  /** 入力欄の最初の値(保存済みのカスタム、なければ初期値) */
  initialColors: CustomColors;
  /** いま実際に適用されているカスタムの色(なければ null)。「適用中」の表示に使う */
  appliedColors: CustomColors | null;
  onApply: (colors: CustomColors) => void;
}) {
  const baseId = useId();
  const [draft, setDraft] = useState<Record<CustomColorKey, string>>({ ...initialColors });
  const result = useMemo(() => validateCustomTheme(draft), [draft]);

  const blocking = result.checks.filter((check) => check.blocking && check.level === "error");
  const weak = result.checks.filter((check) => !check.blocking && check.level === "error");
  const warnings = result.checks.filter((check) => check.level === "warning");
  const isApplied =
    result.colors !== null &&
    appliedColors !== null &&
    CUSTOM_COLOR_KEYS.every((key) => result.colors?.[key] === appliedColors[key]);

  function update(key: CustomColorKey, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return (
    <div className="mt-4 rounded-2xl border border-paper-line bg-white/70 p-4">
      <h4 className="font-display text-base text-ink">カスタムの配色</h4>
      <p className="mt-1 text-xs leading-relaxed text-ink-text/75">
        3色を決めると、カードの色・補助の文字・エラーの色などは自動で計算されます。
      </p>

      <div className="mt-4 space-y-4">
        {CUSTOM_COLOR_KEYS.map((key) => {
          const invalid = result.invalidFields.includes(key);
          const fieldId = `${baseId}-${key}`;
          return (
            <div key={key}>
              <label htmlFor={`${fieldId}-hex`} className="block text-sm font-bold text-ink">
                {FIELD_LABELS[key].label}
                <span className="ml-2 text-xs font-normal text-ink-text/75">{FIELD_LABELS[key].hint}</span>
              </label>
              <div className="mt-1.5 flex items-center gap-2">
                <input
                  type="color"
                  aria-label={`${FIELD_LABELS[key].label}を選ぶ`}
                  value={normalizeHex(draft[key]) ?? "#000000"}
                  onChange={(event) => update(key, event.target.value)}
                  className="h-11 w-14 shrink-0 cursor-pointer rounded-lg border border-paper-line bg-white p-1"
                />
                <input
                  id={`${fieldId}-hex`}
                  type="text"
                  inputMode="text"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={9}
                  value={draft[key]}
                  onChange={(event) => update(key, event.target.value)}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? `${fieldId}-error` : undefined}
                  placeholder="#rrggbb"
                  className={`h-11 min-w-0 flex-1 rounded-lg border bg-white px-3 font-mono text-base text-ink outline-none focus:border-teal ${
                    invalid ? "border-red-300" : "border-paper-line"
                  }`}
                />
              </div>
              {invalid && (
                <p id={`${fieldId}-error`} className="mt-1 text-xs text-red-700">
                  色は「#rrggbb」(または「#rgb」)の形で入力してください。
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4">
        {result.tokens ? (
          <ThemePreview tokens={result.tokens} />
        ) : (
          <p className="rounded-xl border border-dashed border-paper-line px-3 py-6 text-center text-xs text-ink-text/75">
            色の形式が正しくなると、ここにプレビューが出ます。
          </p>
        )}
      </div>

      <div className="mt-4 space-y-2 text-sm" aria-live="polite">
        {result.invalidFields.length > 0 && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">
            形式が正しくない色があります。直すとプレビューと検査結果が出ます。
          </p>
        )}
        {result.invalidFields.length === 0 && blocking.length > 0 && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700">
            <p className="font-bold">この組み合わせは読みにくいため、適用できません。</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {blocking.map((check) => (
                <li key={check.id}>
                  {check.label}: {ratioText(check)}(必要 {check.minRatio}:1 以上)
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs">背景と文字の明るさの差を大きくしてください。</p>
          </div>
        )}
        {result.canApply && (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700">
            適用できます。{isApplied ? "(いま適用中の配色です)" : ""}
          </p>
        )}
        {result.canApply && weak.length > 0 && (
          <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">
            <p className="font-bold">読みにくくなる組み合わせがあります(適用はできます)</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {weak.map((check) => (
                <li key={check.id}>
                  {check.label}: {ratioText(check)}(目安 {check.minRatio}:1 以上)
                </li>
              ))}
            </ul>
          </div>
        )}
        {result.canApply && warnings.length > 0 && (
          <details className="rounded-lg border border-paper-line px-3 py-2 text-ink-text/75">
            <summary className="cursor-pointer py-3 text-xs">
              推奨({CONTRAST_RECOMMENDED_RATIO}:1)に届いていない組み合わせ: {warnings.length}件(適用には影響しません)
            </summary>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">
              {warnings.map((check) => (
                <li key={check.id}>
                  {check.label}: {ratioText(check)}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <div className="mt-4 grid gap-2 min-[420px]:grid-cols-[1fr_auto]">
        <button
          type="button"
          disabled={!result.canApply || result.colors === null}
          onClick={() => result.colors && onApply(result.colors)}
          className="min-h-11 rounded-lg bg-bar px-4 py-2.5 text-sm font-medium whitespace-nowrap text-on-bar transition active:scale-95 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        >
          このカスタムを使う
        </button>
        <button
          type="button"
          onClick={() => setDraft({ ...DEFAULT_CUSTOM_COLORS })}
          className="min-h-11 rounded-lg border border-paper-line px-4 py-2.5 text-sm text-ink-text transition hover:bg-paper-line/30 active:scale-95 cursor-pointer"
        >
          初期値に戻す
        </button>
      </div>
    </div>
  );
}
