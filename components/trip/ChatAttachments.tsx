"use client";

import { useEffect, useState } from "react";
import { isAttachmentExpired, type ChatAttachment } from "@/lib/chat-media";

/**
 * メッセージに付いた画像・動画の表示。
 * - 画像はサムネイル(タップで拡大)、動画はその場で再生・一時停止
 * - 保存期限が過ぎたものは、再生・閲覧できない旨を表示する(メッセージ本文・送信者・日時はそのまま残る)
 * サムネイルは高さを固定しているので、読み込み後に画面が跳ねない。
 */
export default function ChatAttachments({
  attachments,
  urls,
}: {
  attachments: ChatAttachment[];
  /** storage_path → 署名付きURL */
  urls: Record<string, string>;
}) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  const sorted = [...attachments].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const active = sorted.filter((a) => !isAttachmentExpired(a));
  const expired = sorted.filter((a) => isAttachmentExpired(a));
  const images = active.filter((a) => a.kind === "image");
  const videos = active.filter((a) => a.kind === "video");
  const viewable = images.filter((a) => urls[a.storage_path]);

  useEffect(() => {
    if (viewerIndex === null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setViewerIndex(null);
      if (e.key === "ArrowLeft") setViewerIndex((i) => (i === null ? i : Math.max(0, i - 1)));
      if (e.key === "ArrowRight") setViewerIndex((i) => (i === null ? i : Math.min(viewable.length - 1, i + 1)));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewerIndex, viewable.length]);

  if (sorted.length === 0) return null;

  const current = viewerIndex !== null ? viewable[viewerIndex] : null;

  return (
    <div className="space-y-1.5">
      {images.length > 0 && (
        <div className={`grid gap-1 ${images.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
          {images.map((a) => {
            const url = urls[a.storage_path];
            const index = viewable.findIndex((v) => v.id === a.id);
            return url ? (
              <button
                key={a.id}
                type="button"
                onClick={() => setViewerIndex(index)}
                aria-label="画像を拡大して見る"
                className={`block overflow-hidden rounded-lg bg-black/10 cursor-pointer ${images.length === 1 ? "h-52" : "h-32"}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- 署名付きURLの画像(期限付き)なので next/image は使わない */}
                <img src={url} alt="添付された画像" loading="lazy" decoding="async" className="h-full w-full object-cover" />
              </button>
            ) : (
              <div key={a.id} className={`animate-pulse rounded-lg bg-black/10 ${images.length === 1 ? "h-52" : "h-32"}`} />
            );
          })}
        </div>
      )}

      {videos.map((a) => {
        const url = urls[a.storage_path];
        return url ? (
          <video
            key={a.id}
            src={`${url}#t=0.1`}
            controls
            playsInline
            preload="metadata"
            className="aspect-video w-full rounded-lg bg-black"
          />
        ) : (
          <div key={a.id} className="aspect-video w-full animate-pulse rounded-lg bg-black/10" />
        );
      })}

      {expired.map((a) => (
        <div
          key={a.id}
          className="rounded-lg border border-dashed border-current/30 px-3 py-2.5 text-[11px] leading-snug opacity-80"
        >
          {a.kind === "video" ? "🎞" : "🖼"} 保存期限が過ぎたため削除されました
        </div>
      ))}

      {current && urls[current.storage_path] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="画像の拡大表示"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90"
          onClick={() => setViewerIndex(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={urls[current.storage_path]}
            alt="拡大した画像"
            className="max-h-full max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            onClick={() => setViewerIndex(null)}
            aria-label="閉じる"
            className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-2xl text-white cursor-pointer"
          >
            ×
          </button>
          {viewable.length > 1 && viewerIndex !== null && (
            <>
              {viewerIndex > 0 && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setViewerIndex(viewerIndex - 1); }}
                  aria-label="前の画像"
                  className="absolute left-2 flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-2xl text-white cursor-pointer"
                >
                  ‹
                </button>
              )}
              {viewerIndex < viewable.length - 1 && (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setViewerIndex(viewerIndex + 1); }}
                  aria-label="次の画像"
                  className="absolute right-2 flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-2xl text-white cursor-pointer"
                >
                  ›
                </button>
              )}
              <p className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] text-xs text-white/80">
                {viewerIndex + 1} / {viewable.length}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
