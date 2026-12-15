import type { ThemeTokens } from "@/lib/appTheme";

/**
 * テーマの小さな色見本(背景・ヘッダー・アクセント2色)。
 * 色はインラインで指定するので、いま使っているテーマに左右されず、そのテーマの見た目を示せる。
 */
export default function ThemeSwatch({ tokens }: { tokens: ThemeTokens }) {
  return (
    <span
      aria-hidden="true"
      className="block h-11 w-14 shrink-0 overflow-hidden rounded-lg border"
      style={{ backgroundColor: tokens.paper, borderColor: tokens["paper-line"] }}
    >
      <span className="block h-3.5" style={{ backgroundColor: tokens.bar }} />
      <span className="mt-1.5 flex gap-1 px-1.5">
        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: tokens.teal }} />
        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: tokens.amber }} />
        <span className="h-3 flex-1 rounded-sm" style={{ backgroundColor: tokens.white }} />
      </span>
    </span>
  );
}
