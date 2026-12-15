"use client";

/**
 * 外観(テーマ)の設定。アカウント画面(アプリ全体)と、旅行の設定(その旅行だけ)で共通に使う。
 *
 * - 設定はこの端末のブラウザ(localStorage)にだけ保存する。他の端末・他のメンバーには影響しない。
 * - 旅行ごとの設定には「アプリ全体に合わせる」(=旅行のテーマを消す)がある。
 * - 旅行ごとのヘッダー色(TripThemeEditor)とは別の設定。
 */
import { useId, useState } from "react";
import {
  DEFAULT_CUSTOM_COLORS,
  PRESET_THEMES,
  THEME_IDS,
  THEME_LABELS,
  THEME_SETTINGS_VERSION,
  resolveThemeSettings,
  validateCustomTheme,
  type CustomColors,
  type PresetThemeId,
  type ThemeId,
  type ThemeSaveResult,
  type ThemeSettings,
  type ThemeTokens,
} from "@/lib/appTheme";
import { useAppTheme } from "./ThemeProvider";
import ThemeSwatch from "./ThemeSwatch";
import CustomThemeEditor from "./CustomThemeEditor";

const DESCRIPTIONS: Record<ThemeId, string> = {
  natural: "やわらかな生成りと深い青。いつもの配色",
  simple: "白とネイビーで、すっきり",
  modern: "ベージュとテラコッタの、あたたかい配色",
  dark: "暗い場所でも目に優しい配色",
  custom: "背景・文字・アクセントの3色から作る",
};

type Props = { scope: "app" } | { scope: "trip"; tripId: string };
type Choice = ThemeId | "follow";

export default function AppearanceSettings(props: Props) {
  const { ready, userId, activeTripId, savedApp, savedTrip, saveApp, resetApp, saveTrip, clearTrip } = useAppTheme();
  const headingId = useId();
  const isTrip = props.scope === "trip";
  const tripId = props.scope === "trip" ? props.tripId : null;
  const [customOpen, setCustomOpen] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "warn"; text: string } | null>(null);

  // 旅行の設定は、いま開いている旅行にだけ使える(ThemeProvider が URL の旅行IDを見ている)
  const tripUsable = !isTrip || (tripId !== null && tripId === activeTripId);
  // この画面が編集する「保存済みの設定」
  const current: ThemeSettings | null = isTrip ? (tripUsable ? savedTrip : null) : savedApp;
  const selected: Choice = current?.theme ?? (isTrip ? "follow" : "natural");
  const showEditor = customOpen || selected === "custom";

  // Custom の入力欄の最初の値: この画面の保存済み → アプリ全体の保存済み → 初期値
  const savedCustom = (s: ThemeSettings | null): CustomColors | null => (s?.theme === "custom" ? s.custom : null);
  const initialColors = savedCustom(current) ?? savedCustom(savedApp) ?? DEFAULT_CUSTOM_COLORS;

  function tokensFor(choice: ThemeId): ThemeTokens {
    if (choice !== "custom") return PRESET_THEMES[choice].tokens;
    const colors = savedCustom(current) ?? savedCustom(savedApp) ?? DEFAULT_CUSTOM_COLORS;
    return validateCustomTheme(colors).tokens ?? PRESET_THEMES.natural.tokens;
  }

  const appThemeId: ThemeId = savedApp?.theme ?? "natural";

  function report(result: ThemeSaveResult, okText: string) {
    if (result.ok) {
      setMessage({ kind: "ok", text: okText });
    } else if (result.reason === "invalid") {
      setMessage({ kind: "warn", text: "この設定は保存できません。色を確認してください。" });
    } else {
      setMessage({
        kind: "warn",
        text: "この端末では設定を保存できませんでした。今回の表示にだけ適用しています(プライベートモードや容量の制限が原因のことがあります)。",
      });
    }
  }

  function save(settings: ThemeSettings, okText: string) {
    report(isTrip && tripId ? saveTrip(tripId, settings) : saveApp(settings), okText);
  }

  function choosePreset(id: PresetThemeId) {
    setCustomOpen(false);
    save({ v: THEME_SETTINGS_VERSION, theme: id }, `「${THEME_LABELS[id]}」にしました。`);
  }

  function chooseFollow() {
    setCustomOpen(false);
    if (tripId) report(clearTrip(tripId), "アプリ全体の設定に合わせました。");
  }

  function applyCustom(colors: CustomColors) {
    save({ v: THEME_SETTINGS_VERSION, theme: "custom", custom: colors }, "カスタムの配色を適用しました。");
  }

  function resetAll() {
    setCustomOpen(false);
    report(resetApp(), "初期値(ナチュラル)に戻しました。");
  }

  const choices: Choice[] = isTrip ? ["follow", ...THEME_IDS] : [...THEME_IDS];

  function labelOf(choice: Choice): string {
    return choice === "follow" ? "アプリ全体に合わせる" : THEME_LABELS[choice];
  }
  function descriptionOf(choice: Choice): string {
    return choice === "follow" ? `いまのアプリ全体: ${THEME_LABELS[appThemeId]}` : DESCRIPTIONS[choice];
  }
  function swatchOf(choice: Choice): ThemeTokens {
    if (choice === "follow") return resolveThemeSettings(savedApp ?? { v: THEME_SETTINGS_VERSION, theme: "natural" }).tokens;
    return tokensFor(choice);
  }
  function onChoose(choice: Choice) {
    if (choice === "follow") chooseFollow();
    else if (choice === "custom") {
      setCustomOpen(true);
      setMessage(null);
    } else choosePreset(choice);
  }

  return (
    <section aria-labelledby={headingId} data-appearance="true">
      <h3 id={headingId} className="font-display text-lg text-ink">
        {isTrip ? "この旅行の外観" : "外観"}
      </h3>
      <p className="mt-1 text-sm leading-relaxed text-ink-text/75">
        {isTrip
          ? "この旅行を開いているときだけ、配色を変えられます。設定はこの端末のブラウザにだけ保存され、他のメンバーには影響しません。"
          : "アプリ全体の配色を選べます。設定はこの端末のブラウザにだけ保存され、他の端末やメンバーには影響しません。"}
      </p>

      {!ready ? (
        <p className="mt-3 text-sm text-ink-text/75">読み込み中…</p>
      ) : !userId ? (
        <p className="mt-3 text-sm text-ink-text/75">ログイン状態を確認できてから、設定できます。</p>
      ) : !tripUsable ? (
        <p className="mt-3 text-sm text-ink-text/75">旅行ごとの外観は、その旅行を開いているときに設定できます。</p>
      ) : (
        <>
          <div role="radiogroup" aria-labelledby={headingId} className="mt-3 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
            {choices.map((choice) => {
              // 選択状態は常に1つ。Custom を編集中は Custom(まだ適用前なら「編集中」と表示)
              const checked = customOpen ? choice === "custom" : selected === choice;
              const editingOnly = choice === "custom" && selected !== "custom";
              return (
                <button
                  key={choice}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  onClick={() => onChoose(choice)}
                  className={`flex min-h-[4.25rem] items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.98] cursor-pointer ${
                    checked ? "border-teal bg-teal-soft/60 ring-2 ring-teal/40" : "border-paper-line bg-white/70 hover:bg-paper-line/30"
                  }`}
                >
                  <ThemeSwatch tokens={swatchOf(choice)} />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-ink">
                      {labelOf(choice)}
                      {checked && (
                        <span className="ml-1.5 text-xs font-normal text-ink-text/75">{editingOnly ? "編集中" : "選択中"}</span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-ink-text/75">{descriptionOf(choice)}</span>
                  </span>
                </button>
              );
            })}
          </div>

          {showEditor && (
            <CustomThemeEditor
              initialColors={initialColors}
              appliedColors={current?.theme === "custom" ? current.custom : null}
              onApply={applyCustom}
            />
          )}

          {!isTrip && savedApp && (
            <button
              type="button"
              onClick={resetAll}
              className="mt-3 min-h-11 rounded-lg border border-paper-line px-3 py-2 text-xs text-ink-text transition hover:bg-paper-line/30 active:scale-95 cursor-pointer"
            >
              初期値(ナチュラル)に戻す
            </button>
          )}
        </>
      )}

      <p
        role="status"
        aria-live="polite"
        className={`mt-3 text-sm ${message?.kind === "warn" ? "text-amber-800" : "text-emerald-700"}`}
      >
        {message?.text}
      </p>
    </section>
  );
}
