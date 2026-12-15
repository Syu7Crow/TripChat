import type { ThemeTokens } from "@/lib/appTheme";

/**
 * Custom の設定中に見せる、ミニ画面。ヘッダー・カード・チップ・ボタン・状態色など、
 * 実際のUIで使う組み合わせを並べる。色はインラインで指定するので、設定中の3色がそのまま見える。
 */
export default function ThemePreview({ tokens }: { tokens: ThemeTokens }) {
  const t = tokens;
  return (
    <div
      aria-hidden="true"
      className="overflow-hidden rounded-xl border text-left"
      style={{ backgroundColor: t.paper, borderColor: t["paper-line"], color: t["ink-text"] }}
    >
      <div className="flex items-center justify-between px-3 py-2" style={{ backgroundColor: t.bar, color: t["on-bar"] }}>
        <span className="font-display text-sm" style={{ color: t.amber }}>
          旅のしおり
        </span>
        <span className="text-[11px]">ホーム</span>
      </div>
      <div className="space-y-2.5 p-3">
        <div className="rounded-lg border p-2.5" style={{ backgroundColor: t.white, borderColor: t["paper-line"] }}>
          <p className="text-sm font-bold" style={{ color: t.ink }}>
            京都 2泊3日
          </p>
          <p className="mt-0.5 text-xs">清水寺 → 祇園 → 夕食</p>
          <p className="mt-0.5 text-[11px]" style={{ color: t["ink-muted"] }}>
            10/12〜10/14 ・ 3人
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ backgroundColor: t["teal-soft"], color: t.teal }}>
              あなた
            </span>
            <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ backgroundColor: t["teal-soft"], color: t["ink-muted"] }}>
              3人
            </span>
            <span className="text-[11px] font-bold" style={{ color: t["amber-dark"] }}>
              要確認
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg px-3 py-1.5 text-xs font-bold" style={{ backgroundColor: t.teal, color: t["on-teal"] }}>
            決定
          </span>
          <span className="rounded-lg px-3 py-1.5 text-xs font-bold" style={{ backgroundColor: t.amber, color: t["on-amber"] }}>
            投票
          </span>
          <span
            className="inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-5"
            style={{ backgroundColor: t.danger, color: t["on-solid"] }}
          >
            3
          </span>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
          <span className="rounded px-1.5" style={{ backgroundColor: t["danger-soft"], color: t.danger }}>
            エラー
          </span>
          <span className="rounded px-1.5" style={{ backgroundColor: t["success-soft"], color: t.success }}>
            完了
          </span>
          <span className="rounded px-1.5" style={{ backgroundColor: t["warning-soft"], color: t.warning }}>
            注意
          </span>
        </div>
      </div>
    </div>
  );
}
