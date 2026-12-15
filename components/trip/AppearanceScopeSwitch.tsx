"use client";

import { useState } from "react";
import AppearanceSettings from "@/components/theme/AppearanceSettings";

/** 外観・テーマの適用範囲(アプリ全体 / この旅行だけ)を切り替えて、既存のテーマ設定を表示する */
export default function AppearanceScopeSwitch({ tripId }: { tripId: string }) {
  const [scope, setScope] = useState<"app" | "trip">("app");

  return (
    <div>
      <p className="text-xs font-semibold text-ink-text/60">適用する範囲</p>
      <div
        role="tablist"
        aria-label="テーマを適用する範囲"
        className="mt-2 grid grid-cols-2 gap-1 rounded-xl border border-paper-line bg-white/80 p-1"
      >
        {(
          [
            { value: "app", label: "アプリ全体に適用" },
            { value: "trip", label: "この旅行だけに適用" },
          ] as const
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={scope === option.value}
            onClick={() => setScope(option.value)}
            className={`min-h-[44px] rounded-lg px-2 text-xs font-semibold transition cursor-pointer ${
              scope === option.value ? "bg-teal text-on-teal shadow-xs" : "text-ink-text/80 hover:bg-paper"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="mt-5">
        {scope === "app" ? (
          <AppearanceSettings scope="app" />
        ) : (
          <AppearanceSettings scope="trip" tripId={tripId} />
        )}
      </div>
    </div>
  );
}
