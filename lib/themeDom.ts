/**
 * 決まったテーマを、実際の画面(<html>)に反映する。ブラウザ専用の処理だけを持つ。
 *
 * - <html data-theme="..." data-scheme="light|dark"> を付ける(app/globals.css がこれを見る)。
 * - Custom のときだけ、計算した色を <html> の style(CSS変数)に直接書く。
 *   プリセット(Natural / Simple / Modern / Dark)のときは、それらを消して CSS の定義に任せる。
 * - スマホのブラウザの上部バーの色(theme-color)も、ヘッダー色に合わせる。
 * - サーバー側(document がない)では何もしない。
 */
import { TOKEN_NAMES, type ResolvedTheme } from "@/lib/appTheme";

export const THEME_ATTRIBUTE = "data-theme";
export const SCHEME_ATTRIBUTE = "data-scheme";

export function applyResolvedTheme(resolved: ResolvedTheme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  if (resolved.id === "custom") {
    for (const name of TOKEN_NAMES) root.style.setProperty(`--color-${name}`, resolved.tokens[name]);
  } else {
    for (const name of TOKEN_NAMES) root.style.removeProperty(`--color-${name}`);
  }
  root.setAttribute(THEME_ATTRIBUTE, resolved.id);
  root.setAttribute(SCHEME_ATTRIBUTE, resolved.scheme);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved.tokens.bar);
}
