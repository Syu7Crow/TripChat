/**
 * アプリ全体のテーマ(個人の外観設定)の基盤。
 *
 * - 旅行ごとのヘッダー色(lib/theme.ts)とは別物。lib/theme.ts は変更せず、
 *   HEXの判定(isValidHex)とコントラスト比(contrastRatio)だけを再利用する。
 * - テーマの設定は、この端末のブラウザ(localStorage)にだけ保存する。
 *   ユーザーごと・旅行ごとにキーを分け、旅行メンバーとは共有しない。
 * - このファイルは「値の定義・計算・保存」だけを持つ。画面やCSSには触れない。
 * - SSR中は window を参照しない。localStorage が使えなくても例外を投げない。
 */
import { contrastRatio, isValidHex } from "@/lib/theme";

/* ------------------------------------------------------------------ */
/* 1. テーマの種類・色の型                                              */
/* ------------------------------------------------------------------ */

export const THEME_IDS = ["natural", "simple", "modern", "dark", "custom"] as const;
export type ThemeId = (typeof THEME_IDS)[number];
/** あらかじめ用意されたテーマ(custom 以外) */
export type PresetThemeId = Exclude<ThemeId, "custom">;

export const THEME_LABELS: Record<ThemeId, string> = {
  natural: "ナチュラル",
  simple: "シンプル",
  modern: "モダン",
  dark: "ダーク",
  custom: "カスタム",
};

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && (THEME_IDS as readonly string[]).includes(value);
}

export function isPresetThemeId(value: unknown): value is PresetThemeId {
  return isThemeId(value) && value !== "custom";
}

/** ブラウザのフォームやスクロールバーの明暗(CSSの color-scheme に対応) */
export type ColorScheme = "light" | "dark";

/**
 * テーマが決める色の名前。CSS変数 `--color-<名前>` に対応する(Tailwind v4 の @theme と同じ名前)。
 * - paper: ページの背景 / white: カード・入力欄の面 / paper-line: 枠線
 * - ink: 見出しの文字 / ink-text: 本文の文字 / ink-muted: 補助の文字(透明度に頼らない独立した色)
 * - teal・amber: アクセント(主・副) / *-soft・amber-dark: その淡い面・警告用の濃い色
 * - bar: 暗い面(ヘッダー・選択中のボタン・モーダルの暗幕) / on-*: その面の上の文字
 * - danger・success・warning: 状態の色(文字・枠) / *-soft: その背景
 */
export const TOKEN_NAMES = [
  "paper",
  "white",
  "ink",
  "ink-text",
  "ink-muted",
  "paper-line",
  "teal",
  "teal-soft",
  "amber",
  "amber-dark",
  "bar",
  "on-bar",
  "on-teal",
  "on-amber",
  "on-solid",
  "danger",
  "danger-soft",
  "success",
  "success-soft",
  "warning",
  "warning-soft",
] as const;
export type TokenName = (typeof TOKEN_NAMES)[number];

/** すべての値は小文字の `#rrggbb` */
export type ThemeTokens = Record<TokenName, string>;

export type ThemeDefinition = {
  id: PresetThemeId;
  label: string;
  scheme: ColorScheme;
  tokens: ThemeTokens;
};

/** 色の値を、CSS変数の名前と値の組にする(例: { "--color-paper": "#faf6ee", ... }) */
export function toCssVariables(tokens: ThemeTokens): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const name of TOKEN_NAMES) variables[`--color-${name}`] = tokens[name];
  return variables;
}

/* ------------------------------------------------------------------ */
/* 2. あらかじめ用意するテーマ                                          */
/* ------------------------------------------------------------------ */

/**
 * ナチュラル: app/globals.css の現在の色をそのまま使う(見た目を変えない)。
 * 新しく加えた色のうち、ink-muted は現在の `ink-text/60` を紙色に重ねた色、
 * 状態色は現在使っている Tailwind の red-700/50・emerald-700/50・amber-800/50 の値。
 * ※ink-muted は、現状維持のため、本文のコントラスト基準(4.5)を少し下回る(4.06)。
 */
const NATURAL_TOKENS: ThemeTokens = {
  paper: "#faf6ee",
  white: "#ffffff",
  ink: "#17222c",
  "ink-text": "#2a2420",
  "ink-muted": "#7d7872",
  "paper-line": "#c8dbe6",
  teal: "#4c9a90",
  "teal-soft": "#dcece8",
  amber: "#e69a35",
  "amber-dark": "#c17d22",
  bar: "#17222c",
  "on-bar": "#faf6ee",
  "on-teal": "#ffffff",
  "on-amber": "#17222c",
  "on-solid": "#ffffff",
  danger: "#c10007",
  "danger-soft": "#fef2f2",
  success: "#007a55",
  "success-soft": "#ecfdf5",
  warning: "#973c00",
  "warning-soft": "#fffbeb",
};

/** シンプル: ホワイト × ネイビー */
const SIMPLE_TOKENS: ThemeTokens = {
  paper: "#f6f8fb",
  white: "#ffffff",
  ink: "#14213d",
  "ink-text": "#1f2a44",
  "ink-muted": "#5f6779",
  "paper-line": "#d3dae6",
  teal: "#2c4a8a",
  "teal-soft": "#e3e9f5",
  amber: "#dca643",
  "amber-dark": "#8a5d0c",
  bar: "#14213d",
  "on-bar": "#f6f8fb",
  "on-teal": "#ffffff",
  "on-amber": "#14213d",
  "on-solid": "#ffffff",
  danger: "#ab231b",
  "danger-soft": "#fdeceb",
  success: "#17683a",
  "success-soft": "#e6f4ec",
  warning: "#8a5300",
  "warning-soft": "#fdf1d6",
};

/** モダン: ベージュ × テラコッタ */
const MODERN_TOKENS: ThemeTokens = {
  paper: "#f3ece2",
  white: "#fbf7f1",
  ink: "#3a2a22",
  "ink-text": "#3a2d27",
  "ink-muted": "#675b54",
  "paper-line": "#dccfbf",
  teal: "#a84a2f",
  "teal-soft": "#f4e6dc",
  amber: "#d9923f",
  "amber-dark": "#8f4f12",
  bar: "#3a2a22",
  "on-bar": "#f3ece2",
  "on-teal": "#ffffff",
  "on-amber": "#3a2a22",
  "on-solid": "#ffffff",
  danger: "#a8281f",
  "danger-soft": "#f8e1da",
  success: "#27693a",
  "success-soft": "#e3eddc",
  warning: "#8a5000",
  "warning-soft": "#f6e3bd",
};

/** ダーク: チャコール × 落ち着いたアクセント(ink と paper の明暗が入れ替わる) */
const DARK_TOKENS: ThemeTokens = {
  paper: "#1d2024",
  white: "#272b30",
  ink: "#ece7de",
  "ink-text": "#dcd8d0",
  "ink-muted": "#a6a5a0",
  "paper-line": "#3d434a",
  teal: "#7fb5a9",
  "teal-soft": "#263a37",
  amber: "#d4a35c",
  "amber-dark": "#e0b46f",
  bar: "#14171a",
  "on-bar": "#ece7de",
  "on-teal": "#14181b",
  "on-amber": "#14181b",
  "on-solid": "#14181b",
  danger: "#f2877f",
  "danger-soft": "#3a2224",
  success: "#79d08f",
  "success-soft": "#1f3327",
  warning: "#e6b455",
  "warning-soft": "#3a2f18",
};

/**
 * ナチュラルの「既存のコントラスト不足」(仕様上の例外)。見た目を変えないため、このまま残す。
 * auditThemeTokens(ナチュラル) で "error" になる検査と一致する(テストで確認)。
 */
export const NATURAL_KNOWN_EXCEPTIONS = [
  "on-teal",
  "muted-on-paper",
  "muted-on-surface",
  "muted-on-soft",
  "accent-text-on-base",
  "accent-text-on-soft",
  "amber-dark-on-base",
] as const;

export const PRESET_THEMES: Record<PresetThemeId, ThemeDefinition> = {
  natural: { id: "natural", label: THEME_LABELS.natural, scheme: "light", tokens: NATURAL_TOKENS },
  simple: { id: "simple", label: THEME_LABELS.simple, scheme: "light", tokens: SIMPLE_TOKENS },
  modern: { id: "modern", label: THEME_LABELS.modern, scheme: "light", tokens: MODERN_TOKENS },
  dark: { id: "dark", label: THEME_LABELS.dark, scheme: "dark", tokens: DARK_TOKENS },
};

/* ------------------------------------------------------------------ */
/* 3. 色の計算の道具                                                    */
/* ------------------------------------------------------------------ */

/**
 * HEXを `#rrggbb`(小文字)にそろえる。`#` なしと3桁(#abc)も受け付ける。
 * 8桁(透明度つき)や色名など、それ以外は null。
 */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(value.trim());
  if (!match) return null;
  let digits = match[1].toLowerCase();
  if (digits.length === 3) digits = digits.replace(/./g, (c) => c + c);
  const hex = `#${digits}`;
  return isValidHex(hex) ? hex : null;
}

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rgbToHex([r, g, b]: Rgb): string {
  const part = (v: number) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** a から b へ、割合 t(0〜1)だけ近づけた色 */
export function mixColors(a: string, b: string, t: number): string {
  const ratio = clamp(t, 0, 1);
  const from = hexToRgb(a);
  const to = hexToRgb(b);
  return rgbToHex([
    from[0] + (to[0] - from[0]) * ratio,
    from[1] + (to[1] - from[1]) * ratio,
    from[2] + (to[2] - from[2]) * ratio,
  ]);
}

/** [色相(0〜360), 彩度(0〜1), 明度(0〜1)] */
type Hsl = [number, number, number];

function rgbToHsl([r8, g8, b8]: Rgb): Hsl {
  const r = r8 / 255;
  const g = g8 / 255;
  const b = b8 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb([hDeg, s, l]: Hsl): Rgb {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = l * 255;
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (tIn: number) => {
    const t = tIn < 0 ? tIn + 1 : tIn > 1 ? tIn - 1 : tIn;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255];
}

const BLACK = "#000000";
const WHITE = "#ffffff";

/** 背景が「明るい」か(黒い文字のほうが白い文字より読みやすいか) */
function isLightColor(hex: string): boolean {
  return contrastRatio(hex, BLACK) > contrastRatio(hex, WHITE);
}

/** 複数の背景のうち、最も読みにくい背景との比 */
function worstContrast(color: string, backgrounds: readonly string[]): number {
  return Math.min(...backgrounds.map((background) => contrastRatio(color, background)));
}

/**
 * 色 fg を、すべての背景に対して min 以上の比になるまで、明度だけ動かす。
 * 明るい背景なら暗く、暗い背景なら明るくする。届かないときは黒か白にする。
 */
function ensureContrast(fg: string, backgrounds: readonly string[], min: number): string {
  if (worstContrast(fg, backgrounds) >= min) return fg;
  const lightBackgrounds = backgrounds.every(isLightColor);
  const [h, s, l] = rgbToHsl(hexToRgb(fg));
  const step = lightBackgrounds ? -0.02 : 0.02;
  let lightness = l;
  for (let i = 0; i < 60; i += 1) {
    lightness = clamp(lightness + step, 0, 1);
    const candidate = rgbToHex(hslToRgb([h, s, lightness]));
    if (worstContrast(candidate, backgrounds) >= min) return candidate;
  }
  return worstContrast(BLACK, backgrounds) >= worstContrast(WHITE, backgrounds) ? BLACK : WHITE;
}

/** 候補のうち、背景との比が min 以上の最初の色。なければ、黒・白も含めて最も読みやすい色 */
function pickReadableText(background: string, candidates: readonly string[], min: number): string {
  for (const candidate of candidates) {
    if (contrastRatio(candidate, background) >= min) return candidate;
  }
  return [...candidates, WHITE, BLACK].reduce((best, candidate) =>
    contrastRatio(candidate, background) > contrastRatio(best, background) ? candidate : best
  );
}

/**
 * 色相・彩度を保ったまま、すべての背景との比が min 以上になる明度を、元の明度に近い順に探す。
 * (明るい背景と暗い背景の両方に対して足りる中間の明るさを見つけるため。ensureContrast は一方向にしか動かない)
 * 見つからないときは、最もましな(最悪の比が最大の)色を返す。
 */
function findToneWithContrast(base: string, backgrounds: readonly string[], min: number): string {
  const [h, s, l] = rgbToHsl(hexToRgb(base));
  let best = base;
  let bestWorst = worstContrast(base, backgrounds);
  if (bestWorst >= min) return base;
  for (let k = 1; k <= 50; k += 1) {
    for (const direction of [-1, 1]) {
      const candidate = rgbToHex(hslToRgb([h, s, clamp(l + direction * k * 0.02, 0, 1)]));
      const worst = worstContrast(candidate, backgrounds);
      if (worst >= min) return candidate;
      if (worst > bestWorst) {
        best = candidate;
        bestWorst = worst;
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* 4. コントラストの基準と検査                                          */
/* ------------------------------------------------------------------ */

/** 通常の文字(小さい文字・ボタンの文字)の下限。これ未満は読みにくい */
export const CONTRAST_MIN_RATIO = 4.5;
/** 大きな文字(見出し・ヘッダーの題字)の下限 */
export const CONTRAST_MIN_LARGE_RATIO = 3;
/** 推奨。下限以上なら、これ未満でも適用はできる(警告を出すだけ) */
export const CONTRAST_RECOMMENDED_RATIO = 7;
/** 文字以外(枠線・ボタンの面)が背景に溶けないための目安 */
export const ACCENT_MIN_RATIO = 3;
/** 補助文字は、この比になるまで本文の色から薄くする(本文がこれ未満ならそのまま) */
const MUTED_TARGET_RATIO = 4.8;

export type ContrastLevel = "ok" | "warning" | "error";

/** normal: 通常の文字(4.5) / large: 大きな文字(3) / ui: 文字以外の枠線・面(3、警告のみ) */
export type ContrastKind = "normal" | "large" | "ui";

export type ContrastCheckId =
  | "body-on-paper"
  | "body-on-surface"
  | "body-on-soft"
  | "heading-on-paper"
  | "heading-on-surface"
  | "muted-on-paper"
  | "muted-on-surface"
  | "muted-on-soft"
  | "on-teal"
  | "on-amber"
  | "on-bar"
  | "on-solid"
  | "accent-on-paper"
  | "accent-text-on-base"
  | "accent-text-on-soft"
  | "amber-dark-on-base"
  | "amber-on-bar"
  | "danger-on-soft"
  | "success-on-soft"
  | "warning-on-soft"
  | "danger-on-base"
  | "success-on-base"
  | "warning-on-base";

export type ContrastCheck = {
  id: ContrastCheckId;
  label: string;
  kind: ContrastKind;
  foreground: string;
  /** 背景が複数あるときは、最も読みにくい背景 */
  background: string;
  /** 1〜21(画面に出すときは小数2桁などに丸める) */
  ratio: number;
  /** 下限(kind から決まる: 4.5 / 3 / 3) */
  minRatio: number;
  level: ContrastLevel;
  /** true の検査が "error" だと、そのテーマは適用できない */
  blocking: boolean;
};

type CheckSpec = {
  id: ContrastCheckId;
  label: string;
  kind: ContrastKind;
  foreground: string;
  background: string | readonly string[];
  /** true なら、下限以上でも推奨(7)未満のとき "warning" にする */
  recommend?: boolean;
  blocking: boolean;
};

function minRatioOf(kind: ContrastKind): number {
  return kind === "normal" ? CONTRAST_MIN_RATIO : kind === "large" ? CONTRAST_MIN_LARGE_RATIO : ACCENT_MIN_RATIO;
}

function runCheck(spec: CheckSpec): ContrastCheck {
  const backgrounds = typeof spec.background === "string" ? [spec.background] : spec.background;
  let worstBackground = backgrounds[0];
  let ratio = contrastRatio(spec.foreground, worstBackground);
  for (const background of backgrounds.slice(1)) {
    const candidate = contrastRatio(spec.foreground, background);
    if (candidate < ratio) {
      ratio = candidate;
      worstBackground = background;
    }
  }
  const minRatio = minRatioOf(spec.kind);
  let level: ContrastLevel = "ok";
  if (spec.kind === "ui") {
    // 文字ではないので、適用を止めない(警告だけ)
    if (ratio < minRatio) level = "warning";
  } else if (ratio < minRatio) {
    level = "error";
  } else if (spec.recommend && ratio < CONTRAST_RECOMMENDED_RATIO) {
    level = "warning";
  }
  return {
    id: spec.id,
    label: spec.label,
    kind: spec.kind,
    foreground: spec.foreground,
    background: worstBackground,
    ratio,
    minRatio,
    level,
    blocking: spec.blocking,
  };
}

/**
 * テーマの色の組み合わせを、実際にUIで使う組み合わせで検査する(用意したテーマの確認にも使える)。
 *
 * 基準: 通常の文字は 4.5:1、大きな文字(見出しなど)は 3:1 を下限とし、下限未満は "error"。
 *       7:1 未満は "warning" にとどめ、それだけで適用不可にはしない。
 * - 適用不可(blocking)にするのは、本文・見出し・ボタンの文字の下限割れだけ。
 * - 推奨(7)の警告は、本文・見出し・ボタンの文字だけに出す。補助文字・アクセントの文字・
 *   状態色は、計算で決まる色で、ユーザーが直せないことが多いため、下限(4.5)だけを見る。
 * - アクセントなど文字以外(枠・面)は、3 未満を "warning"(適用は止めない)。
 */
export function auditThemeTokens(tokens: ThemeTokens): ContrastCheck[] {
  const base = [tokens.paper, tokens.white];
  const soft = tokens["teal-soft"];
  return [
    // --- 本文・見出し(適用の可否を決める) ---
    runCheck({ id: "body-on-paper", label: "本文 × 背景", kind: "normal", foreground: tokens["ink-text"], background: tokens.paper, recommend: true, blocking: true }),
    runCheck({ id: "body-on-surface", label: "本文 × カード", kind: "normal", foreground: tokens["ink-text"], background: tokens.white, recommend: true, blocking: true }),
    runCheck({ id: "heading-on-paper", label: "見出し × 背景", kind: "large", foreground: tokens.ink, background: tokens.paper, recommend: true, blocking: true }),
    runCheck({ id: "heading-on-surface", label: "見出し × カード", kind: "large", foreground: tokens.ink, background: tokens.white, recommend: true, blocking: true }),
    // --- ボタン・バッジの文字(適用の可否を決める) ---
    runCheck({ id: "on-teal", label: "ボタン文字 × アクセント", kind: "normal", foreground: tokens["on-teal"], background: tokens.teal, recommend: true, blocking: true }),
    runCheck({ id: "on-amber", label: "ボタン文字 × 副アクセント", kind: "normal", foreground: tokens["on-amber"], background: tokens.amber, recommend: true, blocking: true }),
    runCheck({ id: "on-bar", label: "ヘッダーの文字 × ヘッダー", kind: "normal", foreground: tokens["on-bar"], background: tokens.bar, recommend: true, blocking: true }),
    runCheck({ id: "on-solid", label: "赤いバッジ・ボタンの文字 × 赤", kind: "normal", foreground: tokens["on-solid"], background: tokens.danger, recommend: true, blocking: true }),
    // --- 補助文字・淡い面の上の文字(下限だけ見る。適用は止めない) ---
    runCheck({ id: "body-on-soft", label: "本文 × 淡いアクセント面", kind: "normal", foreground: tokens["ink-text"], background: soft, blocking: false }),
    runCheck({ id: "muted-on-paper", label: "補助文字 × 背景", kind: "normal", foreground: tokens["ink-muted"], background: tokens.paper, blocking: false }),
    runCheck({ id: "muted-on-surface", label: "補助文字 × カード", kind: "normal", foreground: tokens["ink-muted"], background: tokens.white, blocking: false }),
    runCheck({ id: "muted-on-soft", label: "補助文字 × 淡いアクセント面", kind: "normal", foreground: tokens["ink-muted"], background: soft, blocking: false }),
    // --- アクセントの使われ方(文字として / 枠・面として / ヘッダーの題字として) ---
    runCheck({ id: "accent-text-on-base", label: "アクセントの文字 × 背景・カード", kind: "normal", foreground: tokens.teal, background: base, blocking: false }),
    runCheck({ id: "accent-text-on-soft", label: "アクセントの文字 × 淡いアクセント面", kind: "normal", foreground: tokens.teal, background: soft, blocking: false }),
    runCheck({ id: "accent-on-paper", label: "アクセント(枠・面) × 背景", kind: "ui", foreground: tokens.teal, background: tokens.paper, blocking: false }),
    runCheck({ id: "amber-dark-on-base", label: "副アクセントの濃い文字 × 背景・カード", kind: "normal", foreground: tokens["amber-dark"], background: base, blocking: false }),
    runCheck({ id: "amber-on-bar", label: "ヘッダーの題字(副アクセント) × ヘッダー", kind: "large", foreground: tokens.amber, background: tokens.bar, blocking: false }),
    // --- 状態色(エラー・成功・注意) ---
    runCheck({ id: "danger-on-base", label: "エラーの文字 × 背景・カード", kind: "normal", foreground: tokens.danger, background: base, blocking: false }),
    runCheck({ id: "success-on-base", label: "成功の文字 × 背景・カード", kind: "normal", foreground: tokens.success, background: base, blocking: false }),
    runCheck({ id: "warning-on-base", label: "注意の文字 × 背景・カード", kind: "normal", foreground: tokens.warning, background: base, blocking: false }),
    runCheck({ id: "danger-on-soft", label: "エラーの文字 × その背景", kind: "normal", foreground: tokens.danger, background: tokens["danger-soft"], blocking: false }),
    runCheck({ id: "success-on-soft", label: "成功の文字 × その背景", kind: "normal", foreground: tokens.success, background: tokens["success-soft"], blocking: false }),
    runCheck({ id: "warning-on-soft", label: "注意の文字 × その背景", kind: "normal", foreground: tokens.warning, background: tokens["warning-soft"], blocking: false }),
  ];
}

/* ------------------------------------------------------------------ */
/* 5. カスタムテーマ(背景・本文・アクセントの3色)                      */
/* ------------------------------------------------------------------ */

export type CustomColors = {
  background: string;
  text: string;
  accent: string;
};

export const CUSTOM_COLOR_KEYS = ["background", "text", "accent"] as const;
export type CustomColorKey = (typeof CUSTOM_COLOR_KEYS)[number];

/** カスタムの初期値(ナチュラルの背景・本文・アクセント) */
export const DEFAULT_CUSTOM_COLORS: CustomColors = {
  background: NATURAL_TOKENS.paper,
  text: NATURAL_TOKENS["ink-text"],
  accent: NATURAL_TOKENS.teal,
};

/** 状態色の基準(明るい背景用・暗い背景用)。背景との比が足りなければ明度を調整する */
const STATUS_ANCHORS = {
  light: { danger: "#c62828", success: "#2e7d32", warning: "#b26a00" },
  dark: { danger: "#ff8a80", success: "#81c995", warning: "#f2b95a" },
} as const;

/**
 * 3色から、ほかの色をすべて計算する。colors は normalizeHex 済みであること。
 * 本文・見出し・ボタンの文字(適用の可否を決める検査)は、本文と背景が 4.5 以上なら、
 * 計算の側で必ず下限を満たすようにする。
 */
function deriveCustomTokens(colors: CustomColors): { scheme: ColorScheme; tokens: ThemeTokens } {
  const { background, text, accent } = colors;
  const dark = !isLightColor(background);
  const scheme: ColorScheme = dark ? "dark" : "light";

  // カードの面: 背景よりわずかに浮かせる。本文との比が基準を割るとき、または
  // 暗い背景で白(状態色の最終手段)との比が基準を割るときは、背景と同じにする
  let surface = mixColors(background, WHITE, dark ? 0.06 : 0.6);
  const surfaceReadable =
    contrastRatio(text, surface) >= CONTRAST_MIN_RATIO &&
    (!dark || contrastRatio(WHITE, surface) >= CONTRAST_MIN_RATIO);
  if (!surfaceReadable) surface = background;

  // 淡いアクセント面(チップ・選択中の背景): 色づきが濃い順に、本文が読めるものを選ぶ。
  // アクセントの文字も読めるものがあれば、それを優先する
  const softCandidates = (dark ? [0.18, 0.14, 0.1, 0.06, 0.03] : [0.14, 0.1, 0.07, 0.04, 0.02]).map((amount) =>
    mixColors(background, accent, amount)
  );
  const tealSoft =
    softCandidates.find(
      (candidate) =>
        contrastRatio(text, candidate) >= CONTRAST_MIN_RATIO &&
        contrastRatio(accent, candidate) >= CONTRAST_MIN_RATIO
    ) ??
    softCandidates.find((candidate) => contrastRatio(text, candidate) >= CONTRAST_MIN_RATIO) ??
    background;

  // 補助文字: 本文の色から背景へ近づけた「独立した色」(背景・カード・淡い面のすべてで 4.8 以上)
  const mutedBackgrounds = [background, surface, tealSoft];
  let muted = text;
  if (worstContrast(text, mutedBackgrounds) >= MUTED_TARGET_RATIO) {
    for (let i = 1; i <= 100; i += 1) {
      const candidate = mixColors(text, background, i / 100);
      if (worstContrast(candidate, mutedBackgrounds) >= MUTED_TARGET_RATIO) muted = candidate;
      else break;
    }
  }

  // 暗い面(ヘッダーなど)と、副アクセント。副アクセントは、背景にもヘッダー(題字として使う)にも
  // 3 以上で浮く必要がある。本文色が中間の明るさだと両立しないので、そのときはヘッダーをより暗くする
  const [accentHue, accentSaturation, accentLightness] = rgbToHsl(hexToRgb(accent));
  const amberBase = rgbToHex(
    hslToRgb([
      accentHue + 35,
      clamp(accentSaturation, 0.45, 0.9),
      clamp(accentLightness, 0.4, 0.7),
    ])
  );
  const baseBar = dark ? mixColors(background, BLACK, 0.35) : mixColors(text, BLACK, 0.2);
  let bar = baseBar;
  let amber = findToneWithContrast(amberBase, [background, bar], ACCENT_MIN_RATIO);
  for (const darken of [0.35, 0.6, 0.8]) {
    if (worstContrast(amber, [background, bar]) >= ACCENT_MIN_RATIO) break;
    bar = mixColors(baseBar, BLACK, darken);
    amber = findToneWithContrast(amberBase, [background, bar], ACCENT_MIN_RATIO);
  }
  const onBar = pickReadableText(bar, [background, WHITE, BLACK], CONTRAST_MIN_RATIO);
  const amberDark = ensureContrast(mixColors(amber, text, 0.4), [background, surface], CONTRAST_MIN_RATIO);

  // 状態色: 基準の色を、背景・カードで 4.5 以上にする。淡い背景は、その文字が読める濃さまでに抑える
  const anchors = dark ? STATUS_ANCHORS.dark : STATUS_ANCHORS.light;
  const status = (anchor: string) => {
    const color = ensureContrast(anchor, [background, surface], CONTRAST_MIN_RATIO);
    let soft = background;
    for (const amount of dark ? [0.2, 0.14, 0.08, 0.04] : [0.1, 0.07, 0.04, 0.02]) {
      const candidate = mixColors(background, anchor, amount);
      if (contrastRatio(color, candidate) >= CONTRAST_MIN_RATIO) {
        soft = candidate;
        break;
      }
    }
    return { color, soft };
  };
  const danger = status(anchors.danger);
  const success = status(anchors.success);
  const warning = status(anchors.warning);

  const tokens: ThemeTokens = {
    paper: background,
    white: surface,
    ink: text,
    "ink-text": text,
    "ink-muted": muted,
    "paper-line": mixColors(background, text, dark ? 0.22 : 0.16),
    teal: accent,
    "teal-soft": tealSoft,
    amber,
    "amber-dark": amberDark,
    bar,
    "on-bar": onBar,
    "on-teal": pickReadableText(accent, [WHITE, text, background, BLACK], CONTRAST_MIN_RATIO),
    "on-amber": pickReadableText(amber, [text, WHITE, background, BLACK], CONTRAST_MIN_RATIO),
    // 赤いバッジ・ボタン(Tailwind の red-600 を danger に置き換えた面)の上の文字
    "on-solid": pickReadableText(danger.color, [WHITE, BLACK], CONTRAST_MIN_RATIO),
    danger: danger.color,
    "danger-soft": danger.soft,
    success: success.color,
    "success-soft": success.soft,
    warning: warning.color,
    "warning-soft": warning.soft,
  };
  return { scheme, tokens };
}

export type CustomThemeResult = {
  /** HEXが不正な項目(空なら全部正しい) */
  invalidFields: CustomColorKey[];
  /** 正規化(小文字の #rrggbb)した3色。HEXが1つでも不正なら null */
  colors: CustomColors | null;
  scheme: ColorScheme | null;
  /** 3色から計算した、すべての色。HEXが不正なら null */
  tokens: ThemeTokens | null;
  /** コントラストの検査結果(HEXが不正なら空) */
  checks: ContrastCheck[];
  /** 適用できるか(HEXがすべて正しく、適用不可の検査がない) */
  canApply: boolean;
  /** 適用はできるが、注意が必要な検査があるか */
  hasWarnings: boolean;
};

/** カスタムの3色を検証し、問題がなければ、すべての色を計算して返す */
export function validateCustomTheme(
  input: Partial<Record<CustomColorKey, unknown>> | null | undefined
): CustomThemeResult {
  const background = normalizeHex(input?.background);
  const text = normalizeHex(input?.text);
  const accent = normalizeHex(input?.accent);

  const invalidFields = CUSTOM_COLOR_KEYS.filter((key) => normalizeHex(input?.[key]) === null);
  if (!background || !text || !accent) {
    return {
      invalidFields,
      colors: null,
      scheme: null,
      tokens: null,
      checks: [],
      canApply: false,
      hasWarnings: false,
    };
  }

  const colors: CustomColors = { background, text, accent };
  const { scheme, tokens } = deriveCustomTokens(colors);
  const checks = auditThemeTokens(tokens);
  const canApply = !checks.some((check) => check.blocking && check.level === "error");
  return {
    invalidFields: [],
    colors,
    scheme,
    tokens,
    checks,
    canApply,
    // 「適用はできるが注意が必要」を表すので、適用できないときは false(エラーのほうを表示する)
    hasWarnings: canApply && checks.some((check) => check.level === "warning"),
  };
}

/* ------------------------------------------------------------------ */
/* 6. テーマの設定(保存する内容)と、実際に使う色の決定                */
/* ------------------------------------------------------------------ */

export const THEME_SETTINGS_VERSION = 1;

export type PresetThemeSettings = { v: typeof THEME_SETTINGS_VERSION; theme: PresetThemeId };
export type CustomThemeSettings = {
  v: typeof THEME_SETTINGS_VERSION;
  theme: "custom";
  custom: CustomColors;
};
export type ThemeSettings = PresetThemeSettings | CustomThemeSettings;

/** テーマの初期値(何も保存されていないとき) */
export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  v: THEME_SETTINGS_VERSION,
  theme: "natural",
};

/**
 * 保存された(または受け取った)値を、安全な ThemeSettings にする。
 * 形が違う・バージョンが違う・カスタムの色が不正または適用不可なら null。
 * 余分な項目は捨てる。
 */
export function parseThemeSettings(value: unknown): ThemeSettings | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== THEME_SETTINGS_VERSION) return null;
  const theme = record.theme;
  if (!isThemeId(theme)) return null;
  if (theme !== "custom") return { v: THEME_SETTINGS_VERSION, theme };

  const custom = record.custom;
  if (typeof custom !== "object" || custom === null) return null;
  const result = validateCustomTheme(custom as Partial<Record<CustomColorKey, unknown>>);
  if (!result.canApply || !result.colors) return null;
  return { v: THEME_SETTINGS_VERSION, theme: "custom", custom: result.colors };
}

/**
 * 保存用の文字列にする。カスタムには、計算済みの色(tokens)と color-scheme も入れる
 * (初回表示のスクリプトが、計算せずにそのまま適用できるようにするため。読み込み時は信用せず、再計算する)。
 */
export function serializeThemeSettings(settings: ThemeSettings): string {
  if (settings.theme !== "custom") return JSON.stringify(settings);
  const result = validateCustomTheme(settings.custom);
  return JSON.stringify({
    v: settings.v,
    theme: settings.theme,
    custom: result.colors ?? settings.custom,
    scheme: result.scheme,
    tokens: result.tokens,
  });
}

export type ResolvedTheme = {
  id: ThemeId;
  scheme: ColorScheme;
  tokens: ThemeTokens;
  /** カスタムが適用できず、ナチュラルに戻したとき true */
  fallback: boolean;
};

/** 設定から、実際に使う色を決める(カスタムが適用できないときはナチュラル) */
export function resolveThemeSettings(settings: ThemeSettings): ResolvedTheme {
  if (settings.theme !== "custom") {
    const preset = PRESET_THEMES[settings.theme];
    return { id: preset.id, scheme: preset.scheme, tokens: preset.tokens, fallback: false };
  }
  const result = validateCustomTheme(settings.custom);
  if (result.canApply && result.tokens && result.scheme) {
    return { id: "custom", scheme: result.scheme, tokens: result.tokens, fallback: false };
  }
  const natural = PRESET_THEMES.natural;
  return { id: "natural", scheme: natural.scheme, tokens: natural.tokens, fallback: true };
}

export type EffectiveTheme = {
  /** どの設定を使ったか: 旅行のテーマ / アプリ全体のテーマ / 初期値 */
  source: "trip" | "app" | "default";
  settings: ThemeSettings;
  resolved: ResolvedTheme;
};

/**
 * 適用の優先順位: 旅行ごとのテーマ → アプリ全体のテーマ → 初期値。
 * 旅行のテーマが未設定(null)なら、アプリ全体のテーマを使う。
 * (旅行の外の画面では tripSettings に null を渡す)
 */
export function resolveEffectiveTheme(
  appSettings: ThemeSettings | null | undefined,
  tripSettings?: ThemeSettings | null
): EffectiveTheme {
  const picked: { source: EffectiveTheme["source"]; settings: ThemeSettings } = tripSettings
    ? { source: "trip", settings: tripSettings }
    : appSettings
      ? { source: "app", settings: appSettings }
      : { source: "default", settings: DEFAULT_THEME_SETTINGS };
  return { ...picked, resolved: resolveThemeSettings(picked.settings) };
}

/* ------------------------------------------------------------------ */
/* 7. 保存キー(ユーザーIDと旅行IDを取り違えないようにする)           */
/* ------------------------------------------------------------------ */

export const THEME_STORAGE_PREFIX = "tripchat:theme:v1";

type Brand<T, B extends string> = T & { readonly __brand: B };
/** ユーザーID。toUserId を通した値だけがこの型になる */
export type UserId = Brand<string, "UserId">;
/** 旅行ID。toTripId を通した値だけがこの型になる */
export type TripId = Brand<string, "TripId">;

/** キーの区切り(:)や空白を含む値は、キーが混ざる原因になるので受け付けない */
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function toUserId(value: unknown): UserId | null {
  return typeof value === "string" && ID_PATTERN.test(value) ? (value as UserId) : null;
}

export function toTripId(value: unknown): TripId | null {
  return typeof value === "string" && ID_PATTERN.test(value) ? (value as TripId) : null;
}

/** アプリ全体のテーマ: `tripchat:theme:v1:u:<userId>` */
export function appThemeStorageKey(userId: UserId): string {
  return `${THEME_STORAGE_PREFIX}:u:${userId}`;
}

/** 旅行ごとのテーマ: `tripchat:theme:v1:u:<userId>:t:<tripId>` */
export function tripThemeStorageKey(userId: UserId, tripId: TripId): string {
  return `${THEME_STORAGE_PREFIX}:u:${userId}:t:${tripId}`;
}

/* ------------------------------------------------------------------ */
/* 8. localStorage の読み書き(SSR・使えない環境・壊れた値に対応)      */
/* ------------------------------------------------------------------ */

/** これより長い保存値は、壊れている(または他の用途の)ものとして読まない */
const MAX_STORED_LENGTH = 8192;

/** サーバー側(window がない)や、localStorage へのアクセスが禁止されている環境では null */
function getLocalStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export type ThemeLoadResult =
  | { status: "ok"; settings: ThemeSettings }
  /** 何も保存されていない */
  | { status: "empty" }
  /** 保存されていたが、壊れている・形が違う・適用できない */
  | { status: "invalid" }
  /** localStorage が使えない(サーバー側、プライベートモードなど) */
  | { status: "unavailable" };

export type ThemeSaveResult =
  | { ok: true }
  | { ok: false; reason: "unavailable" | "invalid" | "quota" | "error" };

function readThemeSettings(key: string): ThemeLoadResult {
  const storage = getLocalStorage();
  if (!storage) return { status: "unavailable" };
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return { status: "unavailable" };
  }
  if (raw === null) return { status: "empty" };
  if (raw.length > MAX_STORED_LENGTH) return { status: "invalid" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: "invalid" };
  }
  const settings = parseThemeSettings(parsed);
  return settings ? { status: "ok", settings } : { status: "invalid" };
}

/**
 * localStorage から読んだ文字列(なければ null)を、安全な ThemeSettings にする。
 * 長すぎる・JSONでない・形が違う・適用できないカスタムは null(例外は投げない)。
 */
export function parseStoredThemeSettings(raw: string | null): ThemeSettings | null {
  if (raw === null || raw.length > MAX_STORED_LENGTH) return null;
  try {
    return parseThemeSettings(JSON.parse(raw));
  } catch {
    return null;
  }
}

function isQuotaError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { name, code } = error as { name?: unknown; code?: unknown };
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014;
}

function writeThemeSettings(key: string, settings: unknown): ThemeSaveResult {
  const valid = parseThemeSettings(settings);
  if (!valid) return { ok: false, reason: "invalid" };
  const storage = getLocalStorage();
  if (!storage) return { ok: false, reason: "unavailable" };
  try {
    storage.setItem(key, serializeThemeSettings(valid));
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: isQuotaError(error) ? "quota" : "error" };
  }
}

function removeThemeSettings(key: string): ThemeSaveResult {
  const storage = getLocalStorage();
  if (!storage) return { ok: false, reason: "unavailable" };
  try {
    storage.removeItem(key);
    return { ok: true };
  } catch {
    return { ok: false, reason: "error" };
  }
}

/** アプリ全体のテーマを読む */
export function loadAppThemeSettings(userId: UserId): ThemeLoadResult {
  return readThemeSettings(appThemeStorageKey(userId));
}

/** 旅行ごとのテーマを読む("empty" なら、アプリ全体のテーマを使う) */
export function loadTripThemeSettings(userId: UserId, tripId: TripId): ThemeLoadResult {
  return readThemeSettings(tripThemeStorageKey(userId, tripId));
}

/** アプリ全体のテーマを保存する(不正な設定は保存しない) */
export function saveAppThemeSettings(userId: UserId, settings: ThemeSettings): ThemeSaveResult {
  return writeThemeSettings(appThemeStorageKey(userId), settings);
}

/** 旅行ごとのテーマを保存する(不正な設定は保存しない) */
export function saveTripThemeSettings(
  userId: UserId,
  tripId: TripId,
  settings: ThemeSettings
): ThemeSaveResult {
  return writeThemeSettings(tripThemeStorageKey(userId, tripId), settings);
}

/** アプリ全体のテーマを消す(初期値に戻す) */
export function removeAppThemeSettings(userId: UserId): ThemeSaveResult {
  return removeThemeSettings(appThemeStorageKey(userId));
}

/** 旅行ごとのテーマを消す(アプリ全体のテーマに戻す) */
export function removeTripThemeSettings(userId: UserId, tripId: TripId): ThemeSaveResult {
  return removeThemeSettings(tripThemeStorageKey(userId, tripId));
}

/* ------------------------------------------------------------------ */
/* 9. 初回表示用: この端末で最後に使ったユーザー                        */
/* ------------------------------------------------------------------ */

/**
 * 初回表示のスクリプト(ページが描かれる前)は、ログイン状態を調べられないので、
 * この端末で最後にテーマを読み込んだユーザーのIDから、保存されたテーマを探す。
 * 実際のユーザーが分かったあと、ThemeProvider が正しいテーマに合わせ直す。
 */
export const LAST_USER_STORAGE_KEY = `${THEME_STORAGE_PREFIX}:last-user`;

export function loadLastUserId(): UserId | null {
  const storage = getLocalStorage();
  if (!storage) return null;
  try {
    return toUserId(storage.getItem(LAST_USER_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveLastUserId(userId: UserId): ThemeSaveResult {
  const storage = getLocalStorage();
  if (!storage) return { ok: false, reason: "unavailable" };
  try {
    storage.setItem(LAST_USER_STORAGE_KEY, userId);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: isQuotaError(error) ? "quota" : "error" };
  }
}
