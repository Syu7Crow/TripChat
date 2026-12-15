import type { SpotPreference, SpotPreferenceRecord } from "@/lib/trip-utils";

export type MemberPreference = {
  userId: string;
  preference: SpotPreference;
};

export type SpotPreferenceInsight = {
  /** 希望を設定したメンバー(設定順ではなく、Must → Want → Either の順) */
  entries: MemberPreference[];
  must: number;
  want: number;
  either: number;
  /** まだ希望を出していないメンバーの人数 */
  unset: number;
  /** Mustを選んだ人がいるのに、行きたい(Must+Want)人が半数未満 → 多数決では埋もれやすい */
  isMinorityMust: boolean;
};

const ORDER: Record<SpotPreference, number> = { must: 0, want: 1, either: 2 };

/**
 * スポットごとの「メンバーごとの希望」と「少数派のMust」を算出する。
 * 既存の spot_preferences だけから計算する純粋関数(DBやRPCは変更しない)。
 * 多数決で自動採用するためのものではなく、少数派の強い希望を目立たせるための表示用。
 */
export function buildPreferenceInsights(
  spotIds: string[],
  preferences: SpotPreferenceRecord[],
  activeMemberIds: string[]
): Map<string, SpotPreferenceInsight> {
  const active = new Set(activeMemberIds);
  const bySpot = new Map<string, MemberPreference[]>();
  for (const p of preferences) {
    // すでに旅行から外れたメンバーの希望は数えない
    if (!active.has(p.user_id)) continue;
    const list = bySpot.get(p.spot_id) ?? [];
    list.push({ userId: p.user_id, preference: p.preference });
    bySpot.set(p.spot_id, list);
  }

  const total = activeMemberIds.length;
  const result = new Map<string, SpotPreferenceInsight>();
  for (const spotId of spotIds) {
    const entries = [...(bySpot.get(spotId) ?? [])].sort(
      (a, b) => ORDER[a.preference] - ORDER[b.preference]
    );
    const must = entries.filter((e) => e.preference === "must").length;
    const want = entries.filter((e) => e.preference === "want").length;
    const either = entries.filter((e) => e.preference === "either").length;
    result.set(spotId, {
      entries,
      must,
      want,
      either,
      unset: Math.max(0, total - entries.length),
      isMinorityMust: total >= 2 && must >= 1 && (must + want) * 2 < total,
    });
  }
  return result;
}
