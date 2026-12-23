"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRequireUser } from "@/lib/supabase/useRequireUser";
import type { Trip } from "@/types/trip";
import { resolveTheme } from "@/lib/theme";
import { countUnreadChat } from "@/lib/unread";
import Badge from "@/components/trip/Badge";
import TripCalendar from "./TripCalendar";
import CreateTripForm from "./CreateTripForm";
import { formatDateRange, formatPastDateRange, isPastTrip, todayString } from "@/lib/trip-utils";

/** 旅行カード1枚。通常の旅行と過去の旅行で共通(過去のときは日付に年も出す) */
function TripCard({ trip, unread, past = false }: { trip: Trip; unread: number; past?: boolean }) {
  return (
    <Link
      href={`/trips/${trip.id}`}
      className="relative block rounded-2xl border border-paper-line bg-white/70 px-4 py-3.5 sm:px-5 sm:py-4 transition hover:border-teal shadow-2xs active:scale-[0.99]"
      style={{ borderLeftWidth: 6, borderLeftColor: resolveTheme(trip).bg }}
    >
      <Badge count={unread} className="absolute right-3.5 top-3.5 sm:right-4 sm:top-4" />
      <p className="pr-8 sm:pr-10 font-semibold text-ink-text text-base sm:text-lg">{trip.title}</p>
      {/* 地域が未登録の既存旅行では、この行ごと出さない */}
      {trip.region && <p className="mt-0.5 truncate text-xs sm:text-sm text-ink-text/70">📍 {trip.region}</p>}
      <p className="mt-1 text-xs sm:text-sm text-ink-text/60">
        {past ? formatPastDateRange(trip.start_date, trip.end_date) : formatDateRange(trip.start_date, trip.end_date)}
      </p>
    </Link>
  );
}

export default function HomeScreen() {
  const supabase = createClient();
  const router = useRouter();
  // ログイン必須。未ログインならログイン画面へ送る
  const { userId, authorized } = useRequireUser();
  const ready = authorized;

  const [loading, setLoading] = useState(true);
  const [trips, setTrips] = useState<Trip[]>([]);
  // 旅行ごとのチャット未読件数(カードのバッジ用)
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  // 表示モード: list=縦の一覧 / calendar=月カレンダー(選んだ方は端末に覚えておく)
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  useEffect(() => {
    try {
      const saved = localStorage.getItem("tripchat:homeView");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 保存済みの表示モードを復元するため意図的
      if (saved === "calendar" || saved === "list") setViewMode(saved);
    } catch {
      // 読めなくても一覧表示のまま使える
    }
  }, []);
  function changeViewMode(mode: "list" | "calendar") {
    setViewMode(mode);
    try {
      localStorage.setItem("tripchat:homeView", mode);
    } catch {
      // 保存できなくても動作には影響しない
    }
  }

  const [showCreateForm, setShowCreateForm] = useState(false);
  // 「過去の旅行」は初期状態で折りたたむ
  const [showPast, setShowPast] = useState(false);

  const [joinCode, setJoinCode] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const loadTrips = useCallback(async (uid: string | null) => {
    if (!uid) return;
    // 地域(migration_region.sql)・色(migration_theme.sql)の列が未適用でも一覧を出せるよう、
    // 失敗したら取る列を減らして取り直す
    const columnSets = [
      "id, title, region, start_date, end_date, header_color, header_text_color",
      "id, title, start_date, end_date, header_color, header_text_color",
      "id, title, start_date, end_date",
    ];
    let rows: Array<{ trip: unknown }> | null = null;
    let fetchError: { code?: string } | null = null;
    for (const columns of columnSets) {
      const result = await supabase
        .from("trip_members")
        .select(`trip:trips(${columns})`)
        .eq("user_id", uid);
      rows = result.data as Array<{ trip: unknown }> | null;
      fetchError = result.error;
      if (fetchError?.code !== "42703") break;
    }

    if (fetchError) {
      setError("旅行の一覧を取得できませんでした。");
      setLoading(false);
      return;
    }

    const list = (rows ?? []).map((row) => row.trip as unknown as Trip).filter(Boolean);

    setTrips(list);
    setLoading(false);

    // 未読件数は一覧を出した後に数える(遅くても一覧の表示は待たせない)
    const counts = await Promise.all(
      list.map(async (trip) => [trip.id, await countUnreadChat(supabase, trip.id, uid)] as const)
    );
    setUnread(Object.fromEntries(counts));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ready || !userId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ログイン後の初回データ取得のため意図的
    loadTrips(userId);
  }, [ready, userId, loadTrips]);

  // 終了日を基準に、これからの旅行(通常の一覧)と過去の旅行に分ける。
  // 日付は "YYYY-MM-DD" の文字列のまま端末の「今日」と比べる(UTC変換による1日のずれを避ける)
  const { currentTrips, pastTrips } = useMemo(() => {
    const today = todayString();
    const current: Trip[] = [];
    const past: Trip[] = [];
    for (const trip of trips) (isPastTrip(trip, today) ? past : current).push(trip);
    current.sort((a, b) => (a.start_date ?? "9999").localeCompare(b.start_date ?? "9999"));
    past.sort((a, b) => (b.end_date ?? "").localeCompare(a.end_date ?? ""));
    return { currentTrips: current, pastTrips: past };
  }, [trips]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!joinCode.trim()) return;

    setJoining(true);
    setJoinError(null);
    const { data: tripId, error: joinRpcError } = await supabase.rpc("join_trip", {
      _code: joinCode.trim(),
    });
    setJoining(false);

    if (joinRpcError || !tripId) {
      // DB側のトリガー(migration_members.sql)が、BANされた人の参加を "BANNED" で拒否する
      setJoinError(
        joinRpcError?.message?.includes("BANNED")
          ? "この旅行には参加できません(作成者によってBANされています)。"
          : "招待コードが正しくないか、期限切れの可能性があります。"
      );
      return;
    }

    setJoinCode("");
    await loadTrips(userId);
    router.push(`/trips/${tripId}`);
  }

  const createItem = (
    <div className="relative">
      {!showCreateForm ? (
        <button
          onClick={() => setShowCreateForm(true)}
          className="min-h-[52px] w-full sm:w-auto rounded-2xl border-2 border-dashed border-amber bg-white/40 px-5 py-3.5 sm:py-4 font-medium text-amber-dark transition hover:bg-amber/10 active:scale-95 cursor-pointer text-sm sm:text-base text-left sm:text-center"
        >
          + 新しい旅行をつくる
        </button>
      ) : (
        <CreateTripForm onCancel={() => setShowCreateForm(false)} />
      )}
    </div>
  );

  return (
    <main className="min-h-screen bg-paper pb-12">
      <section className="rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-bar px-5 py-8 sm:px-8 sm:py-12 md:px-12 md:py-16 text-on-bar shadow-xs">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl md:text-6xl text-amber">
              Tripchat
            </h1>
            <p className="mt-2 sm:mt-3 max-w-md text-sm sm:text-base text-on-bar/85">
              みんなの「行きたい」を、納得できる国内旅行計画に。
            </p>
          </div>
          <Link
            href="/account"
            className="shrink-0 rounded-lg border border-on-bar/30 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm text-on-bar/80 transition hover:bg-on-bar/10 active:scale-95"
          >
            アカウント
          </Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-4xl gap-8 px-4 py-8 sm:gap-10 sm:px-6 md:grid-cols-[1fr_260px] md:px-12 md:py-12">
        {/* 旅行一覧: 経路のように点線でつなぐ */}
        <div>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl text-ink font-semibold">あなたの旅</h2>
            <div
              role="tablist"
              aria-label="表示の切り替え"
              className="flex rounded-xl border border-paper-line bg-white/70 p-0.5 text-xs sm:text-sm"
            >
              {(
                [
                  ["list", "リスト"],
                  ["calendar", "カレンダー"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={viewMode === mode}
                  onClick={() => changeViewMode(mode)}
                  className={`min-h-[36px] rounded-[10px] px-3 font-semibold transition cursor-pointer active:scale-95 ${
                    viewMode === mode ? "bg-bar text-on-bar shadow-xs" : "text-ink-text/70"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="mt-4 text-sm text-red-700">{error}</p>
          )}

          {loading ? (
            <p className="mt-6 text-ink-text/60">旅の予定を読み込み中…</p>
          ) : viewMode === "calendar" ? (
            <>
              <TripCalendar trips={trips} />
              <div className="mt-6">{createItem}</div>
            </>
          ) : (
            <>
              <ul className="mt-6 border-l-2 border-dashed border-paper-line pl-5 sm:pl-6">
                {currentTrips.map((trip) => (
                  <li key={trip.id} className="relative mb-5 sm:mb-6">
                    <span className="absolute -left-[27px] sm:-left-[29px] top-3 h-3 w-3 rounded-full bg-teal" />
                    <TripCard trip={trip} unread={unread[trip.id] ?? 0} />
                  </li>
                ))}

                {currentTrips.length === 0 && (
                  <li className="mb-6 rounded-xl border border-dashed border-paper-line p-5 text-center text-sm text-ink-text/60">
                    {pastTrips.length > 0
                      ? "これからの旅行はまだありません。新しいしおりを作ってみましょう。"
                      : "まだ旅の予定がありません。最初のしおりを作ってみましょう。"}
                  </li>
                )}

                <li className="relative">
                  <span className="absolute -left-[27px] sm:-left-[29px] top-3 h-3 w-3 rounded-full border-2 border-amber bg-paper" />
                  {createItem}
                </li>
              </ul>

              {/* 過去の旅行(終了日が今日より前)。0件のときは見出しごと出さない */}
              {pastTrips.length > 0 && (
                <div className="mt-8">
                  <button
                    type="button"
                    onClick={() => setShowPast((v) => !v)}
                    aria-expanded={showPast}
                    aria-controls="past-trips"
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-paper-line bg-white/60 px-4 text-left transition hover:border-teal cursor-pointer active:scale-[0.99]"
                  >
                    <span className="font-display text-base font-semibold text-ink">
                      過去の旅行 <span className="text-sm font-normal text-ink-text/60">({pastTrips.length}件)</span>
                    </span>
                    <span aria-hidden="true" className={`text-ink-text/50 transition-transform ${showPast ? "rotate-180" : ""}`}>
                      ▾
                    </span>
                  </button>
                  {showPast && (
                    <ul id="past-trips" className="mt-3 space-y-3">
                      {pastTrips.map((trip) => (
                        <li key={trip.id}>
                          <TripCard trip={trip} unread={unread[trip.id] ?? 0} past />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* 招待コードで参加 */}
        <aside className="h-fit rounded-2xl border border-paper-line bg-teal-soft/80 p-4 sm:p-5 shadow-2xs">
          <h2 className="font-display text-lg text-ink font-semibold">招待コードで参加</h2>
          <p className="mt-1 text-xs sm:text-sm text-ink-text/70">
            友だちから届いた招待コードを入力してください。
          </p>
          <form onSubmit={handleJoin} className="mt-3">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="招待コード"
              className="w-full rounded-lg border border-paper-line bg-white px-3 py-2 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none"
            />
            {joinError && (
              <p className="mt-2 text-xs sm:text-sm text-red-700">{joinError}</p>
            )}
            <button
              type="submit"
              disabled={joining || !joinCode.trim()}
              className="mt-3 w-full rounded-lg bg-teal px-4 py-2.5 text-sm font-medium text-on-teal transition hover:opacity-90 disabled:opacity-50 cursor-pointer shadow-xs active:scale-95"
            >
              {joining ? "確認中…" : "参加する"}
            </button>
          </form>
        </aside>
      </section>
    </main>
  );
}
