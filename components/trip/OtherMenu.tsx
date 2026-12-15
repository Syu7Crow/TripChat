"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Icon, { type IconName } from "@/components/ui/Icon";

export type OtherView = "menu" | "members" | "trip" | "appearance" | "account" | "privacy";

const VIEW_TITLES: Record<Exclude<OtherView, "menu">, string> = {
  members: "メンバー管理・招待",
  trip: "旅行設定",
  appearance: "外観・テーマ設定",
  account: "アカウント設定",
  privacy: "プライバシー設定",
};

type MenuEntry = { view: Exclude<OtherView, "menu">; icon: IconName; title: string; description: string };

const TRIP_ENTRIES: MenuEntry[] = [
  { view: "members", icon: "users", title: "旅行メンバー管理・招待", description: "招待コードの発行・メンバーの確認" },
  { view: "trip", icon: "calendar", title: "旅行設定", description: "旅行名・日程・ヘッダーの色の変更" },
];

const APP_ENTRIES: MenuEntry[] = [
  { view: "appearance", icon: "palette", title: "外観・テーマ設定", description: "Natural・Simple・Modern・Dark・Custom" },
  { view: "account", icon: "user", title: "アカウント設定", description: "表示名・アイコン・ログイン状態" },
  { view: "privacy", icon: "shield", title: "プライバシー設定", description: "AIに送る情報の範囲" },
];

function MenuGroup({ label, entries, onOpen }: { label: string; entries: MenuEntry[]; onOpen: (v: OtherView) => void }) {
  return (
    <section aria-label={label}>
      <h3 className="px-1 text-xs font-semibold text-ink-text/60">{label}</h3>
      <ul className="mt-2 divide-y divide-paper-line overflow-hidden rounded-2xl border border-paper-line bg-white/80 shadow-2xs">
        {entries.map((entry) => (
          <li key={entry.view}>
            <button
              type="button"
              onClick={() => onOpen(entry.view)}
              className="flex min-h-[56px] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-paper/70 active:bg-paper cursor-pointer"
            >
              <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-soft text-teal">
                <Icon name={entry.icon} className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{entry.title}</span>
                <span className="block text-xs text-ink-text/60">{entry.description}</span>
              </span>
              <span aria-hidden="true" className="shrink-0 text-ink-text/40">
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 「その他」のトップ。現在の旅行の概要と、各設定へのカード型メニュー */
export function OtherMenu({
  tripTitle,
  dateText,
  memberCount,
  onOpen,
}: {
  tripTitle: string;
  dateText: string;
  memberCount: number;
  onOpen: (view: OtherView) => void;
}) {
  const router = useRouter();

  async function handleLogout() {
    await createClient().auth.signOut();
    router.push("/login");
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-5">
      <section aria-label="計画中の旅行" className="rounded-2xl border border-paper-line bg-white/80 p-4 shadow-2xs">
        <p className="text-xs font-semibold text-ink-text/60">計画中の旅行</p>
        <div className="mt-1 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="break-words font-display text-lg font-bold text-ink">{tripTitle}</h2>
            <p className="mt-0.5 text-xs text-ink-text/65">
              {dateText} ・ メンバー{memberCount}人
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl border border-paper-line bg-paper px-3.5 text-xs font-semibold text-ink-text/80 transition hover:bg-white"
          >
            旅行を切替
          </Link>
        </div>
      </section>

      <MenuGroup label="この旅行の管理" entries={TRIP_ENTRIES} onOpen={onOpen} />
      <MenuGroup label="アプリ・アカウント" entries={APP_ENTRIES} onOpen={onOpen} />

      <button
        type="button"
        onClick={() => void handleLogout()}
        className="min-h-[48px] w-full rounded-2xl border border-paper-line bg-white/80 px-4 text-sm font-semibold text-red-700 transition hover:bg-red-50 cursor-pointer"
      >
        ログアウト
      </button>
    </div>
  );
}

/** 「その他」の各画面の枠(戻るボタンと見出し) */
export function OtherSubScreen({
  view,
  onBack,
  children,
}: {
  view: Exclude<OtherView, "menu">;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-xl">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="その他メニューに戻る"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg text-ink-text/80 transition hover:bg-paper-line/40 cursor-pointer"
        >
          ←
        </button>
        <h2 className="font-display text-lg font-bold text-ink">{VIEW_TITLES[view]}</h2>
      </div>
      <div className="mt-4 space-y-8">{children}</div>
    </div>
  );
}
