"use client";

import type { Spot, SpotPreference } from "@/lib/trip-utils";
import type { SpotPreferenceInsight } from "@/lib/spotInsights";
import Avatar from "./Avatar";
import type { TripMember } from "./MembersTab";

const PREFERENCE_BADGE: Record<SpotPreference, { label: string; className: string }> = {
  must: { label: "Must", className: "bg-amber/20 text-amber-dark" },
  want: { label: "Want", className: "bg-teal-soft text-teal" },
  either: { label: "Either", className: "bg-paper-line/40 text-ink-text/70" },
};

/** メンバーごとの希望(誰がMust / Want / Eitherか)を並べる */
export function MemberPreferenceList({
  insight,
  memberById,
  currentUserId,
}: {
  insight: SpotPreferenceInsight;
  memberById: Map<string, TripMember>;
  currentUserId: string;
}) {
  if (insight.entries.length === 0 && insight.unset === 0) return null;
  return (
    <div className="mt-3 rounded-xl bg-paper/70 px-3 py-2.5">
      <h5 className="text-xs font-semibold text-ink-text/70">メンバーごとの希望</h5>
      {insight.entries.length > 0 ? (
        <ul className="mt-2 grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2">
          {insight.entries.map((entry) => {
            const member = memberById.get(entry.userId);
            const name = entry.userId === currentUserId ? "あなた" : (member?.display_name ?? "メンバー");
            const badge = PREFERENCE_BADGE[entry.preference];
            return (
              <li
                key={entry.userId}
                className="flex min-h-[28px] items-center justify-between gap-2 rounded-lg bg-white/80 px-2 py-1"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Avatar
                    name={name}
                    emoji={member?.avatar_emoji}
                    color={member?.avatar_color}
                    url={member?.avatar_url}
                    size={20}
                  />
                  <span className="truncate text-xs text-ink-text/80">{name}</span>
                </span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${badge.className}`}>
                  {badge.label}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1.5 text-xs text-ink-text/55">まだ誰も希望を出していません。</p>
      )}
      {insight.unset > 0 && insight.entries.length > 0 && (
        <p className="mt-1.5 text-xs text-ink-text/55">未設定 {insight.unset}人</p>
      )}
    </div>
  );
}

export function MinorityMustBadge() {
  return (
    <span className="shrink-0 rounded-full bg-amber/20 px-2.5 py-0.5 text-xs font-medium text-amber-dark">
      少数派の強い希望あり
    </span>
  );
}

/**
 * 「少数派のMustピックアップ」。
 * Mustを選んだ人がいても多数派の希望に埋もれやすい候補を目立たせる。
 * 採用・日程決定はここでは行わず、相談(チャット)と候補への移動だけを案内する。
 */
export function MinorityMustPanel({
  items,
  insights,
  memberById,
  currentUserId,
  onShowSpot,
  onDiscuss,
}: {
  items: Spot[];
  insights: Map<string, SpotPreferenceInsight>;
  memberById: Map<string, TripMember>;
  currentUserId: string;
  onShowSpot: (spotId: string) => void;
  onDiscuss?: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <section
      aria-label="少数派のMustピックアップ"
      className="rounded-2xl border border-amber/40 bg-amber/10 p-4"
    >
      <div className="flex items-center gap-2">
        <h3 className="font-display text-base font-semibold text-ink">少数派のMustピックアップ</h3>
      </div>
      <p className="mt-1 text-xs leading-relaxed text-ink-text/70">
        「絶対行きたい」を選んだ人がいても、行きたい人が半数に満たない候補です。多数決だけでは埋もれやすいので、
        日程に組み込めるか話し合ってみましょう。自動では採用されません。
      </p>
      <ul className="mt-3 space-y-2.5">
        {items.map((spot) => {
          const insight = insights.get(spot.id);
          if (!insight) return null;
          const musters = insight.entries
            .filter((e) => e.preference === "must")
            .map((e) =>
              e.userId === currentUserId ? "あなた" : (memberById.get(e.userId)?.display_name ?? "メンバー")
            );
          return (
            <li key={spot.id} className="rounded-xl bg-white/80 p-3">
              <p className="break-words text-sm font-semibold text-ink">{spot.title}</p>
              <p className="mt-0.5 text-xs text-ink-text/70">
                Must {insight.must} ・ Want {insight.want} ・ Either {insight.either}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-text/80">
                {musters.join("、")}さんが「絶対行きたい」を選んでいます。
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onShowSpot(spot.id)}
                  className="min-h-[44px] rounded-xl border border-paper-line bg-white px-3.5 text-xs font-semibold text-ink-text/80 transition hover:border-ink/30 active:scale-98 cursor-pointer"
                >
                  候補を見る
                </button>
                {onDiscuss && (
                  <button
                    type="button"
                    onClick={onDiscuss}
                    className="min-h-[44px] rounded-xl bg-teal px-3.5 text-xs font-semibold text-on-teal transition hover:opacity-90 active:scale-98 cursor-pointer"
                  >
                    チャットで相談
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
