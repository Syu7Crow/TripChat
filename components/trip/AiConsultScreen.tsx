"use client";

import Icon from "@/components/ui/Icon";
import { useState } from "react";
import type { AiPayload } from "@/lib/ai-chat";
import PlaceCheckInfo, { SkippedNotice } from "./PlaceCheckInfo";

const QUICK_QUESTIONS = [
  "雨の日の代替スポット",
  "移動時間の目安",
  "営業時間・予約の有無",
];

/**
 * AI相談の独立画面(旅の調べもの)。
 * ここでの質問と回答は、「チャットに共有する」を押すまで自分の画面にだけ表示される。
 * AIは調べものと提案の補助役で、予定の採用や日程の決定はしない。
 */
export default function AiConsultScreen({
  onBack,
  onAsk,
  onShare,
}: {
  onBack: () => void;
  /** AIに質問して回答を受け取る(失敗したら Error を投げる) */
  onAsk: (query: string) => Promise<AiPayload>;
  /** 回答をグループのチャットに共有する(失敗したら Error を投げる) */
  onShare: (payload: AiPayload) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [result, setResult] = useState<AiPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function ask(raw: string) {
    const q = raw.trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    setShared(false);
    setCopied(false);
    setAsked(q);
    try {
      setResult(await onAsk(q));
      setQuery("");
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "AIからの応答の取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  async function share() {
    if (!result || sharing || shared) return;
    setSharing(true);
    setError(null);
    try {
      await onShare(result);
      setShared(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "チャットに共有できませんでした。");
    } finally {
      setSharing(false);
    }
  }

  async function copyMemo() {
    if (!result) return;
    const lines = [result.message];
    for (const item of result.suggestedItems ?? []) {
      const time = item.start_time ? `${item.start_time}${item.end_time ? `〜${item.end_time}` : ""} ` : "";
      lines.push(`・${item.day_number}日目 ${time}${item.title}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("コピーできませんでした。メモの文章を選択してコピーしてください。");
    }
  }

  return (
    <div className="flex h-full w-full flex-col bg-paper">
      <header className="flex shrink-0 items-center gap-2 border-b border-paper-line bg-white/70 px-2 py-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="チャットに戻る"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg text-ink-text/80 transition hover:bg-paper-line/40 cursor-pointer"
        >
          ←
        </button>
        <div className="min-w-0">
          <h2 className="truncate font-display text-base font-bold text-ink">旅の調べもの</h2>
          <p className="truncate text-xs text-ink-text/60">移動時間や周辺スポットの下調べメモ</p>
        </div>
      </header>

      <div className="flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4">
        <section aria-label="よく調べる項目">
          <h3 className="text-xs font-semibold text-ink-text/60">よく調べる項目</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {QUICK_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => void ask(q)}
                className="min-h-[44px] rounded-full border border-paper-line bg-white px-3.5 text-xs font-medium text-ink-text/85 transition hover:border-teal hover:text-teal disabled:opacity-50 cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
        </section>

        {asked && (
          <p className="rounded-xl bg-paper-line/40 px-3.5 py-2.5 text-sm text-ink-text/85">
            <Icon name="search" className="mr-1 inline h-4 w-4 align-[-3px]" />
            {asked}
          </p>
        )}

        {loading && (
          <p role="status" className="text-sm text-ink-text/60">
            AIが調べています…
          </p>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
            <p>{error}</p>
            {asked && !result && (
              <button
                type="button"
                onClick={() => void ask(asked)}
                className="mt-2 min-h-[44px] rounded-lg border border-red-200 bg-white px-3.5 text-xs font-semibold cursor-pointer"
              >
                もう一度試す
              </button>
            )}
          </div>
        )}

        {result && !loading && (
          <section aria-label="調べもののメモ" className="rounded-2xl border border-paper-line bg-white/85 p-4 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">旅のメモ</h3>
              <span className="rounded-full bg-paper-line/40 px-2 py-0.5 text-xs text-ink-text/65">参考情報</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink-text/90">
              {result.message}
            </p>
            <SkippedNotice items={result.suggestedItems ?? []} />
            {(result.suggestedItems?.length ?? 0) > 0 && (
              <ul className="mt-3 space-y-1 rounded-xl bg-paper/80 px-3 py-2.5 text-xs text-ink-text/85">
                {result.suggestedItems?.map((item, index) => (
                  <li key={`${item.day_number}-${item.title}-${index}`}>
                    {item.day_number}日目{item.start_time ? ` ${item.start_time}` : ""}
                    {item.end_time ? `〜${item.end_time}` : ""} {item.title}
                    <PlaceCheckInfo check={item.check} name={item.title} />
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-ink-text/55">
              AIの提案は予定には自動で入りません。候補への追加は、チャットに共有した後に行えます。共有後、チャットで相談して決めましょう。
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void share()}
                disabled={sharing || shared}
                className="min-h-[46px] flex-1 rounded-xl bg-teal px-4 text-sm font-bold text-on-teal transition hover:opacity-90 disabled:opacity-60 cursor-pointer"
              >
                {shared ? "チャットに共有しました" : sharing ? "共有中…" : "チャットに共有する"}
              </button>
              <button
                type="button"
                onClick={() => void copyMemo()}
                className="min-h-[46px] rounded-xl border border-paper-line bg-white px-4 text-sm font-semibold text-ink-text/85 transition hover:bg-paper cursor-pointer"
              >
                {copied ? "コピーしました" : "メモをコピー"}
              </button>
            </div>
          </section>
        )}

        {!asked && !loading && (
          <p className="text-xs text-ink-text/55">
            この画面での質問と回答は、「チャットに共有する」を押すまでメンバーには表示されません。
          </p>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(query);
        }}
        className="flex shrink-0 items-center gap-2 border-t border-paper-line bg-white/70 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] md:pb-3"
      >
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="移動時間やスポットについて質問…"
          aria-label="AIへの質問"
          className="min-h-[46px] min-w-0 flex-1 rounded-xl border border-paper-line bg-paper px-3 py-2 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="min-h-[46px] shrink-0 rounded-xl bg-bar px-4 text-sm font-bold text-on-bar transition hover:opacity-90 disabled:opacity-40 cursor-pointer"
        >
          送信
        </button>
      </form>
    </div>
  );
}
