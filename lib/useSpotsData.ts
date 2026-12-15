import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type {
  Spot,
  SpotPoll,
  SpotPollMember,
  SpotPollSubmission,
  SpotPollVote,
  SpotPreferenceRecord,
} from "@/lib/trip-utils";

/** イベント受信から再取得までの待ち時間(連続イベントをまとめる) */
const REFETCH_DEBOUNCE_MS = 300;

type SpotsSnapshot = {
  spots: Spot[];
  preferences: SpotPreferenceRecord[];
  poll: SpotPoll | null;
  pollMembers: SpotPollMember[];
  pollVotes: SpotPollVote[];
  submissions: SpotPollSubmission[];
};

const EMPTY_SNAPSHOT: SpotsSnapshot = {
  spots: [],
  preferences: [],
  poll: null,
  pollMembers: [],
  pollVotes: [],
  submissions: [],
};

export type UseSpotsDataResult = SpotsSnapshot & {
  /** 最初のデータ取得が終わるまで true。再取得(Realtime・タブ復帰・refetch)では true にならない */
  loading: boolean;
  /** 直近の取得が失敗したときのメッセージ。成功すると null に戻る。失敗してもデータは消さない */
  error: string | null;
  /** すぐに(デバウンスなしで)再取得する。失敗しても reject せず、error に反映する */
  refetch: () => Promise<void>;
};

/**
 * 候補スポット画面用のデータ取得フック。Supabaseへのアクセスはここに集約する。
 *
 * - spots / spot_preferences / 投票(spot_polls・members・votes・submissions)を取得する
 * - 投票は「進行中があればそれ、なければ最新の終了済み」を使う(どちらも無ければ poll: null)
 * - 進行中の投票では自分の votes だけ、終了済みでは全員の votes を取得する
 * - Realtime(旅行単位の1チャンネル)で変更を検知し、デバウンス後に再取得する
 *
 * 投票の秘匿性は RLS が担保する前提。ここでは「自分の分だけ取得する」クエリにとどめ、
 * フロント側のフィルタで秘匿性を保証しようとはしない。
 */
export function useSpotsData(
  tripId: string | null | undefined,
  userId: string | null | undefined
): UseSpotsDataResult {
  const [data, setData] = useState<SpotsSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 取得リクエストの世代番号。新しい取得が始まったら古い取得の結果は捨てる
  const requestIdRef = useRef(0);

  const enabled = !!tripId && !!userId;

  const fetchAll = useCallback(async (): Promise<void> => {
    if (!tripId || !userId) return;

    const requestId = ++requestIdRef.current;
    const isStale = () => requestId !== requestIdRef.current;
    const supabase = createClient();

    try {
      // 1) スポットと進行中の投票を同時に取得
      const [spotsRes, activePollRes] = await Promise.all([
        supabase
          .from("spots")
          .select("*")
          .eq("trip_id", tripId)
          .order("created_at", { ascending: true }),
        supabase
          .from("spot_polls")
          .select("*")
          .eq("trip_id", tripId)
          .eq("status", "active")
          .order("started_at", { ascending: false })
          .limit(1),
      ]);
      if (spotsRes.error) throw spotsRes.error;
      if (activePollRes.error) throw activePollRes.error;

      const spots = (spotsRes.data ?? []) as Spot[];
      let poll = ((activePollRes.data ?? [])[0] ?? null) as SpotPoll | null;

      // 2) 進行中が無ければ、最新の終了済み投票を使う
      if (!poll) {
        const closedRes = await supabase
          .from("spot_polls")
          .select("*")
          .eq("trip_id", tripId)
          .eq("status", "closed")
          .order("ended_at", { ascending: false, nullsFirst: false })
          .order("started_at", { ascending: false })
          .limit(1);
        if (closedRes.error) throw closedRes.error;
        poll = ((closedRes.data ?? [])[0] ?? null) as SpotPoll | null;
      }

      // 3) 希望設定・投票参加者・提出履歴・投票内容を同時に取得
      //    spot_preferences は旅行IDの列が確認できていないため、この旅行のスポットIDで絞る
      const spotIds = spots.map((s) => s.id);

      const preferencesPromise =
        spotIds.length > 0
          ? supabase.from("spot_preferences").select("*").in("spot_id", spotIds)
          : Promise.resolve({ data: [] as SpotPreferenceRecord[], error: null });

      const pollId = poll?.id ?? null;
      const isActive = poll?.status === "active";

      const membersPromise = pollId
        ? supabase.from("spot_poll_members").select("*").eq("poll_id", pollId)
        : Promise.resolve({ data: [] as SpotPollMember[], error: null });

      const submissionsPromise = pollId
        ? supabase.from("spot_poll_submissions").select("*").eq("poll_id", pollId)
        : Promise.resolve({ data: [] as SpotPollSubmission[], error: null });

      const votesPromise = pollId
        ? isActive
          ? // 進行中: 自分の投票だけ取得する(他人の投票内容は取得しない)
            supabase
              .from("spot_poll_votes")
              .select("*")
              .eq("poll_id", pollId)
              .eq("user_id", userId)
          : // 終了済み: 全員の投票を取得する
            supabase.from("spot_poll_votes").select("*").eq("poll_id", pollId)
        : Promise.resolve({ data: [] as SpotPollVote[], error: null });

      const [prefsRes, membersRes, submissionsRes, votesRes] = await Promise.all([
        preferencesPromise,
        membersPromise,
        submissionsPromise,
        votesPromise,
      ]);
      if (prefsRes.error) throw prefsRes.error;
      if (membersRes.error) throw membersRes.error;
      if (submissionsRes.error) throw submissionsRes.error;
      if (votesRes.error) throw votesRes.error;

      // 取得中に新しい取得が始まっていたら、この結果は捨てる
      if (isStale()) return;

      setData({
        spots,
        preferences: (prefsRes.data ?? []) as SpotPreferenceRecord[],
        poll,
        pollMembers: (membersRes.data ?? []) as SpotPollMember[],
        pollVotes: (votesRes.data ?? []) as SpotPollVote[],
        submissions: (submissionsRes.data ?? []) as SpotPollSubmission[],
      });
      setError(null);
    } catch (e) {
      if (isStale()) return;
      // 前回のデータは残したまま、エラーだけ記録する
      console.error("useSpotsData: fetch failed", e);
      setError("候補スポットの情報を取得できませんでした。通信を確認してください。");
    } finally {
      if (!isStale()) setLoading(false);
    }
  }, [tripId, userId]);

  // tripId / userId が変わったら、前の旅行・ユーザーのデータを破棄して最初から取得する
  useEffect(() => {
    requestIdRef.current++; // 実行中の取得があれば無効にする
    /* eslint-disable react-hooks/set-state-in-effect -- 対象が変わったときの状態リセットのため意図的 */
    setData(EMPTY_SNAPSHOT);
    setError(null);
    setLoading(enabled);
    /* eslint-enable react-hooks/set-state-in-effect */
    if (!enabled) return;
    void fetchAll();
  }, [enabled, fetchAll]);

  // Realtime(旅行単位で1チャンネル)+ タブ復帰時の再取得
  useEffect(() => {
    if (!tripId || !userId) return;

    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const scheduleRefetch = () => {
      if (disposed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (!disposed) void fetchAll();
      }, REFETCH_DEBOUNCE_MS);
    };

    // spots / spot_polls は trip_id で絞れる。
    // spot_preferences / spot_poll_members / spot_poll_submissions は、旅行IDの列が
    // 確認できていないためフィルタ無しで購読する(見えるイベントの範囲は RLS に任せ、
    // 受信したら再取得するだけにする)。spot_poll_votes は購読しない。
    const channel = supabase
      .channel(`spots-${tripId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "spots", filter: `trip_id=eq.${tripId}` },
        scheduleRefetch
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "spot_polls", filter: `trip_id=eq.${tripId}` },
        scheduleRefetch
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "spot_preferences" },
        scheduleRefetch
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "spot_poll_members" },
        scheduleRefetch
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "spot_poll_submissions" },
        scheduleRefetch
      )
      .subscribe((status) => {
        // 購読開始(再接続を含む)の完了時に、取りこぼしを埋めるため再取得する
        if (status === "SUBSCRIBED") scheduleRefetch();
      });

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void fetchAll();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      supabase.removeChannel(channel);
    };
  }, [tripId, userId, fetchAll]);

  return { ...data, loading, error, refetch: fetchAll };
}
