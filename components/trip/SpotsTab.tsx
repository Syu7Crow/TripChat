"use client";

import { useSwipeToClose } from "@/lib/useSwipeToClose";
import SheetHandle from "./SheetHandle";
import Icon from "@/components/ui/Icon";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type {
  Spot,
  SpotCategory,
  SpotPoll,
  SpotPollMember,
  SpotPollSubmission,
  SpotPollVote,
  SpotPreference,
  SpotPreferenceRecord,
  SpotStatus,
} from "@/lib/trip-utils";
import Avatar from "./Avatar";
import type { TripMember } from "./MembersTab";
import LocationPicker, {
  EMPTY_LOCATION,
  resolveLocation,
  type LocationValue,
} from "./LocationPicker";
import type { LatLng } from "@/lib/geocode";
import { buildPreferenceInsights, type SpotPreferenceInsight } from "@/lib/spotInsights";
import { MemberPreferenceList, MinorityMustBadge, MinorityMustPanel } from "./SpotInsights";

/** スポット追加フォームから親に渡す入力(空欄は null) */
export type NewSpotInput = {
  title: string;
  category: SpotCategory | null;
  url: string | null;
  memo: string | null;
  lat?: number | null;
  lng?: number | null;
};

/**
 * 候補スポット画面。表示と入力だけを担当し、Supabase・認証・Realtime・RPC には触れない。
 * データと操作(コールバック)はすべて親から受け取る。コールバックが失敗(reject)したら、
 * 画面にエラーを出す。成功したら、親が最新の値を props に反映している前提で動く。
 */
export type SpotsTabProps = {
  /** 旅行の全スポット(候補・採用済み・アーカイブ済みをすべて渡す) */
  spots: Spot[];
  /** 登録者名・アイコンの表示用 */
  members: TripMember[];
  currentUserId: string;
  /** 希望設定。自分の分だけを表示に使う(他のメンバーの希望は表示しない) */
  preferences: SpotPreferenceRecord[];
  /** 現在の投票。なければ null(投票がまだ始まっていない) */
  poll: SpotPoll | null;
  /** 投票の参加メンバー */
  pollMembers: SpotPollMember[];
  /**
   * 投票内容(spot_poll_votes)。投票期間中は自分の分しか使わない(他のメンバーの投票内容・人数は表示しない)。
   * 終了後だけ、集計に使う。アーカイブしたスポットの受付中の投票は、Supabase側で削除される
   * (archive_spot_candidate)。アーカイブ・復元のあとは、親が最新の投票を渡し直すこと。
   */
  pollVotes: SpotPollVote[];
  /**
   * 投票の提出履歴(spot_poll_submissions)。「投票済み」かどうかは、投票内容ではなくこちらで判定する
   * (0件で提出した人も投票済み)。期間中は自分の分だけを使い、他のメンバーの分は終了後だけ表示する。
   */
  submissions: SpotPollSubmission[];
  onAddSpot: (input: NewSpotInput) => Promise<void>;
  onEditSpot?: (spotId: string, input: NewSpotInput) => Promise<void>;
  near?: LatLng | null;
  onChangePreference: (spotId: string, preference: SpotPreference) => Promise<void>;
  /** 自分が投票するスポットのid一覧(チェックを全部まとめて渡す。0件もあり得る) */
  onChangeVotes: (spotIds: string[]) => Promise<void>;
  onArchive: (spotId: string) => Promise<void>;
  onRestore: (spotId: string) => Promise<void>;
  /** 投票を始められるか(旅行メンバー全員)。省略時は開始ボタンを出さない */
  canStartPoll?: boolean;
  /** 投票を終われるか(投票開始者または旅行のowner)。省略時は終了ボタンを出さない */
  canClosePoll?: boolean;
  /** 投票を始める。失敗したら reject する */
  onStartPoll?: () => Promise<void>;
  /** 進行中の投票を終了する。失敗したら reject する */
  onClosePoll?: () => Promise<void>;
  /** 日程に採用するときに選べる日(何日目か)の一覧。空・省略時は「日程に採用」を出さない */
  dayOptions?: Array<{ value: number; label: string }>;
  /** 少数派Mustの候補などについて、チャットで相談する画面へ移る */
  onDiscussInChat?: () => void;
  /** 候補を日程に採用する。失敗したら reject する */
  onAdoptSpot?: (spotId: string, dayNumber: number) => Promise<void>;
};

/** アーカイブ = status が "rejected" のスポット(削除はしない) */
const ARCHIVED_STATUS: SpotStatus = "rejected";

const CATEGORY_OPTIONS: Array<{ value: SpotCategory; label: string }> = [
  { value: "sightseeing", label: "観光" },
  { value: "food", label: "食事" },
  { value: "lodging", label: "宿泊" },
  { value: "other", label: "その他" },
];

const CATEGORY_LABELS: Record<SpotCategory, string> = {
  sightseeing: "観光",
  food: "食事",
  lodging: "宿泊",
  other: "その他",
};

const PREFERENCE_OPTIONS: Array<{
  value: SpotPreference;
  label: string;
  selectedClass: string;
}> = [
  { value: "must", label: "絶対に行きたい", selectedClass: "border-amber bg-amber text-on-amber" },
  { value: "want", label: "行きたい", selectedClass: "border-teal bg-teal text-on-teal" },
  { value: "either", label: "どちらでもよい", selectedClass: "border-bar bg-bar text-on-bar" },
];

const SAVE_ERROR_MESSAGE = "保存できませんでした。通信を確認して、もう一度お試しください。";

/** http / https のURLだけを通す(javascript: などをリンクにしないため) */
function parseHttpUrl(value: string | null): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** "example.com" のようにスキームが無い入力には https:// を補う */
function normalizeUrlInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function sameIds(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const id of a) if (!b.has(id)) return false;
  return true;
}

/** 主なボタン・補助ボタンの見た目(投票の開始・終了、日程への採用で共通) */
const PRIMARY_BUTTON =
  "min-h-[44px] rounded-xl bg-amber px-4 py-2 text-sm font-bold text-on-amber shadow-xs transition hover:opacity-90 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";
const SECONDARY_BUTTON =
  "min-h-[44px] rounded-xl border border-paper-line bg-white px-4 py-2 text-sm font-bold text-ink transition hover:bg-paper-line/40 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";

const INPUT_CLASS =
  "w-full min-h-[46px] rounded-xl border border-paper-line bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none shadow-2xs box-border";

/* ------------------------------------------------------------------ */
/* スポット追加フォーム(ボトムシート)                                   */
/* ------------------------------------------------------------------ */

function SpotFormModal({
  mode,
  initialSpot,
  near,
  onClose,
  onSubmit,
}: {
  mode: "add" | "edit";
  initialSpot?: Spot | null;
  near?: LatLng | null;
  onClose: () => void;
  onSubmit: (input: NewSpotInput) => Promise<void>;
}) {
  const [title, setTitle] = useState(initialSpot?.title ?? "");
  const [category, setCategory] = useState<SpotCategory | null>(initialSpot?.category ?? null);
  const [url, setUrl] = useState(initialSpot?.url ?? "");
  const [memo, setMemo] = useState(initialSpot?.memo ?? "");
  const [showLocation, setShowLocation] = useState(
    initialSpot?.lat != null && initialSpot?.lng != null
  );
  const [location, setLocation] = useState<LocationValue>(() =>
    initialSpot?.lat != null && initialSpot?.lng != null
      ? {
          text: "",
          lat: initialSpot.lat,
          lng: initialSpot.lng,
          resolvedText: "",
          label: "登録済みの位置",
          how: "saved",
        }
      : EMPTY_LOCATION
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Escapeで閉じる + 表示中は背景のスクロールを止める
const sheetRef = useSwipeToClose(onClose);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle || submitting) return;

    const normalizedUrl = normalizeUrlInput(url);
    if (normalizedUrl && !parseHttpUrl(normalizedUrl)) {
      setFormError("URLは http:// または https:// から始まる形式で入力してください。");
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      let lat = showLocation ? location.lat : null;
      let lng = showLocation ? location.lng : null;
      if (showLocation && location.text.trim() && lat == null) {
        const resolved = await resolveLocation(location, near);
        lat = resolved.value.lat;
        lng = resolved.value.lng;
      }

      await onSubmit({
        title: trimmedTitle,
        category,
        url: normalizedUrl || null,
        memo: memo.trim() || null,
        lat,
        lng,
      });
      onClose();
    } catch {
      setFormError("保存できませんでした。通信を確認して、もう一度お試しください。");
      setSubmitting(false);
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === "add" ? "候補スポットを追加" : "候補スポットを編集"}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-bar/60 backdrop-blur-xs"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div ref={sheetRef} className="relative z-10 w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border-t sm:border border-paper-line bg-paper px-5 pt-0 pb-[calc(env(safe-area-inset-bottom,0px)+20px)] sm:p-6 shadow-2xl">
        <SheetHandle />
        <div className="flex items-center justify-between border-b border-paper-line pb-3">
          <h2 className="font-display text-lg font-bold text-ink">
            {mode === "add" ? "候補スポットを追加" : "候補スポットを編集"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-2xl leading-none text-ink-text/50 transition hover:bg-paper-line/50 hover:text-ink cursor-pointer"
            aria-label="閉じる"
          >
            ×
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-ink-text/75">
              スポット名 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: 浅草寺"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold text-ink-text/75">カテゴリ (任意)</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="カテゴリ">
              {CATEGORY_OPTIONS.map((c) => {
                const selected = category === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCategory(selected ? null : c.value)}
                    className={`min-h-[44px] rounded-full px-4 py-1.5 text-sm font-medium transition cursor-pointer ${
                      selected
                        ? "bg-bar text-on-bar shadow-xs"
                        : "border border-paper-line bg-white text-ink-text/75 hover:border-ink/30"
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-ink-text/75">URL (任意)</label>
            <input
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              className={INPUT_CLASS}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-ink-text/75">メモ (任意)</label>
            <textarea
              rows={3}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="おすすめポイントや営業時間など"
              className="w-full resize-none rounded-xl border border-paper-line bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none shadow-2xs box-border"
            />
          </div>

          <div className="rounded-xl border border-paper-line bg-white/50 p-3">
            <button
              type="button"
              onClick={() => setShowLocation((v) => !v)}
              className="flex min-h-[36px] w-full items-center justify-between text-xs font-semibold text-teal cursor-pointer"
            >
              <span>地図の位置を設定する（任意）</span>
              <span>{showLocation ? "閉じる ▲" : "開く ▼"}</span>
            </button>
            {showLocation && (
              <div className="mt-2.5">
                <LocationPicker value={location} onChange={setLocation} near={near} />
              </div>
            )}
          </div>

          {formError && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {formError}
            </p>
          )}

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting || !title.trim()}
              className="flex min-h-[50px] w-full items-center justify-center rounded-xl bg-amber px-5 py-3 text-base font-bold text-on-amber shadow-sm transition hover:opacity-90 active:scale-98 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "保存中…" : mode === "add" ? "候補に追加する" : "変更を保存する"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

/* ------------------------------------------------------------------ */
/* 投票終了後の参加状況                                                 */
/* ------------------------------------------------------------------ */

type ParticipationEntry = { userId: string; member: TripMember | null };

function ParticipationGroup({
  label,
  entries,
  currentUserId,
  chipClass,
}: {
  label: string;
  entries: ParticipationEntry[];
  currentUserId: string;
  chipClass: string;
}) {
  return (
    <div className="mt-2.5">
      <p className="text-xs font-semibold text-ink-text/70">
        {label} <span className="font-normal text-ink-text/50">({entries.length}人)</span>
      </p>
      {entries.length > 0 ? (
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {entries.map(({ userId, member }) => {
            const name = member?.display_name ?? "不明なメンバー";
            return (
              <li
                key={userId}
                className={`flex max-w-full items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-xs text-ink-text ${chipClass}`}
              >
                <Avatar
                  name={name}
                  emoji={member?.avatar_emoji}
                  color={member?.avatar_color}
                  url={member?.avatar_url}
                  size={20}
                />
                <span className="truncate">
                  {name}
                  {userId === currentUserId && "(あなた)"}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-ink-text/50">いません</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 候補スポットのカード                                                 */
/* ------------------------------------------------------------------ */

type VoteView =
  | { kind: "none" }
  | { kind: "voting"; checked: boolean; disabled: boolean; onToggle: () => void }
  | { kind: "result"; count: number; total: number; isTop: boolean; mine: boolean };

/** 「日程に採用」の表示用データ。null なら、そのカードには採用ボタンを出さない */
type AdoptView = {
  open: boolean;
  dayOptions: Array<{ value: number; label: string }>;
  day: number;
  busy: boolean;
  error: string | null;
  onOpen: () => void;
  onChangeDay: (day: number) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

function SpotCard({
  spot,
  adder,
  isMyself,
  myPreference,
  preferenceSummary,
  insight,
  memberById,
  currentUserId,
  preferenceBusy,
  archiveBusy,
  vote,
  adopt,
  onSelectPreference,
  onEdit,
  onArchive,
}: {
  spot: Spot;
  adder: TripMember | null;
  isMyself: boolean;
  myPreference: SpotPreference | null;
  preferenceSummary: { must: number; want: number; either: number };
  insight: SpotPreferenceInsight | null;
  memberById: Map<string, TripMember>;
  currentUserId: string;
  preferenceBusy: boolean;
  archiveBusy: boolean;
  vote: VoteView;
  adopt: AdoptView | null;
  onSelectPreference: (preference: SpotPreference) => void;
  onEdit?: () => void;
  onArchive: () => void;
}) {
  const link = parseHttpUrl(spot.url);
  const adderName = isMyself ? "あなた" : (adder?.display_name ?? "不明なメンバー");

  return (
    <li
      id={`spot-card-${spot.id}`}
      className="scroll-mt-24 rounded-2xl border border-paper-line bg-white/75 p-4 shadow-2xs"
    >
      {/* タイトル・カテゴリ */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h4 className="min-w-0 break-words font-display text-base font-semibold text-ink">
          {spot.title}
        </h4>
        {spot.category && (
          <span className="shrink-0 rounded-full bg-teal-soft/80 px-2.5 py-0.5 text-xs text-ink-text/75">
            {CATEGORY_LABELS[spot.category]}
          </span>
        )}
        {spot.lat != null && spot.lng != null && (
          <span className="shrink-0 rounded-full border border-paper-line bg-paper px-2 py-0.5 text-xs text-ink-text/70">
            <Icon name="pin" className="mr-0.5 inline h-3 w-3 align-[-1px]" />地図あり
          </span>
        )}
        {insight?.isMinorityMust && <MinorityMustBadge />}
        {vote.kind === "result" && vote.isTop && (
          <span className="shrink-0 rounded-full bg-amber/20 px-2.5 py-0.5 text-xs font-medium text-amber-dark">
            最多票
          </span>
        )}
      </div>

      {spot.memo && (
        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-text/80">{spot.memo}</p>
      )}

      {link && (
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex max-w-full items-center gap-1 text-sm text-teal underline underline-offset-2 hover:opacity-80"
        >
          <span className="truncate">{link.hostname}</span>
          <span aria-hidden="true">↗</span>
          <span className="sr-only">(新しいタブで開く)</span>
        </a>
      )}

      {/* 登録者 */}
      <div className="mt-2.5 flex items-center gap-1.5 text-xs text-ink-text/60">
        <Avatar
          name={adderName}
          emoji={adder?.avatar_emoji}
          color={adder?.avatar_color}
          url={adder?.avatar_url}
          size={20}
        />
        <span className="truncate">{adderName}が登録</span>
      </div>

      {/* 自分の希望(投票とは別) ＋ 全員の希望集計 */}
      <div className="mt-3.5 border-t border-paper-line/70 pt-3">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-ink-text/75">
          <span>あなたの希望</span>
          <div className="flex flex-wrap items-center gap-2 font-normal text-ink-text/65">
            {preferenceSummary.must > 0 && (
              <span className="rounded-full bg-amber/20 px-2 py-0.5 text-xs font-medium text-amber-dark">
                絶対行きたい {preferenceSummary.must}人
              </span>
            )}
            {preferenceSummary.want > 0 && (
              <span className="rounded-full bg-teal-soft px-2 py-0.5 text-xs font-medium text-teal">
                行きたい {preferenceSummary.want}人
              </span>
            )}
            {preferenceSummary.either > 0 && (
              <span className="rounded-full bg-paper-line/40 px-2 py-0.5 text-xs text-ink-text/70">
                どちらでも {preferenceSummary.either}人
              </span>
            )}
            {myPreference === null &&
              preferenceSummary.must === 0 &&
              preferenceSummary.want === 0 &&
              preferenceSummary.either === 0 && (
                <span className="text-ink-text/50">未設定</span>
              )}
          </div>
        </div>
        <div
          role="radiogroup"
          aria-label={`${spot.title}への希望`}
          className="grid grid-cols-3 gap-1.5"
        >
          {PREFERENCE_OPTIONS.map((option) => {
            const selected = myPreference === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={preferenceBusy}
                onClick={() => {
                  if (!selected) onSelectPreference(option.value);
                }}
                className={`min-h-[44px] rounded-xl border px-1 py-2 text-xs sm:text-sm font-medium leading-tight transition disabled:opacity-60 cursor-pointer ${
                  selected
                    ? `${option.selectedClass} shadow-xs`
                    : "border-paper-line bg-white text-ink-text/70 hover:border-ink/30"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {insight && (
        <MemberPreferenceList insight={insight} memberById={memberById} currentUserId={currentUserId} />
      )}

      {/* 投票(期間中はチェック、終了後は結果) */}
      {vote.kind === "voting" && (
        <label
          className={`mt-3 flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
            vote.checked
              ? "border-amber bg-amber/15 text-ink"
              : "border-paper-line bg-white text-ink-text/70 hover:border-ink/30"
          }`}
        >
          <input
            type="checkbox"
            checked={vote.checked}
            disabled={vote.disabled}
            onChange={vote.onToggle}
            className="h-5 w-5 shrink-0 cursor-pointer rounded border-paper-line accent-teal"
          />
          {vote.checked ? "投票する (選択中)" : "このスポットに投票する"}
        </label>
      )}

      {vote.kind === "result" && (
        <div className="mt-3 rounded-xl bg-paper px-3.5 py-2.5">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-semibold text-ink">{vote.count}票</span>
            <span className="text-xs text-ink-text/60">参加{vote.total}人中</span>
          </div>
          <div
            className="mt-1.5 h-2 overflow-hidden rounded-full bg-paper-line/60"
            role="img"
            aria-label={`${vote.count}票 (参加${vote.total}人中)`}
          >
            <div
              className="h-full rounded-full bg-teal"
              style={{ width: `${vote.total > 0 ? Math.min(100, (vote.count / vote.total) * 100) : 0}%` }}
            />
          </div>
          {vote.mine && <p className="mt-1.5 text-xs text-teal">あなたも投票しました</p>}
        </div>
      )}

      {/* 日程に採用(投票終了後の候補だけ) */}
      {adopt && (
        <div className="mt-3">
          {adopt.open ? (
            <div className="rounded-xl border border-paper-line bg-white/70 px-3.5 py-3">
              <label
                htmlFor={`adopt-day-${spot.id}`}
                className="mb-1 block text-xs font-semibold text-ink-text/70"
              >
                追加する日
              </label>
              <select
                id={`adopt-day-${spot.id}`}
                value={adopt.day}
                onChange={(e) => adopt.onChangeDay(Number(e.target.value))}
                disabled={adopt.busy}
                className={INPUT_CLASS}
              >
                {adopt.dayOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-xs text-ink-text/60">
                選んだ日の日程に、このスポットを追加します。
              </p>
              {adopt.error && (
                <p role="alert" className="mt-2 text-xs text-red-700">
                  {adopt.error}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={adopt.onConfirm}
                  disabled={adopt.busy}
                  className={PRIMARY_BUTTON}
                >
                  {adopt.busy ? "追加中…" : "日程に追加する"}
                </button>
                <button
                  type="button"
                  onClick={adopt.onCancel}
                  disabled={adopt.busy}
                  className={SECONDARY_BUTTON}
                >
                  やめる
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={adopt.onOpen} className={`${PRIMARY_BUTTON} w-full`}>
              日程に採用
            </button>
          )}
        </div>
      )}

      {/* 編集・アーカイブ */}
      <div className="mt-3 flex items-center justify-end gap-2">
        {onEdit && (
          <button
            type="button"
            onClick={onEdit}
            className="min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-medium text-ink-text/70 transition hover:bg-paper-line/40 hover:text-ink cursor-pointer"
          >
            編集
          </button>
        )}
        <button
          type="button"
          onClick={onArchive}
          disabled={archiveBusy}
          title="候補から外します (削除はされません。あとで戻せます)"
          className="min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-medium text-ink-text/65 transition hover:bg-paper-line/40 hover:text-ink disabled:opacity-50 cursor-pointer"
        >
          {archiveBusy ? "処理中…" : "アーカイブ"}
        </button>
      </div>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* 画面本体                                                             */
/* ------------------------------------------------------------------ */

export default function SpotsTab({
  spots,
  members,
  currentUserId,
  preferences,
  poll,
  pollMembers,
  pollVotes,
  submissions,
  onAddSpot,
  onEditSpot,
  near,
  onChangePreference,
  onChangeVotes,
  onArchive,
  onRestore,
  canStartPoll = false,
  canClosePoll = false,
  onStartPoll,
  onClosePoll,
  dayOptions = [],
  onAdoptSpot,
  onDiscussInChat,
}: SpotsTabProps) {
  const [showForm, setShowForm] = useState(false);
  const [editingSpot, setEditingSpot] = useState<Spot | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  /** 保存前のチェック状態。どの投票のものかも持つ(別の投票に持ち越さないため) */
  const [draft, setDraft] = useState<{ pollId: string; ids: string[] } | null>(null);
  const [busyKeys, setBusyKeys] = useState<string[]>([]);
  /** 投票の開始・終了の確認表示を出しているとき、どちらか */
  const [confirmingPoll, setConfirmingPoll] = useState<"start" | "close" | null>(null);
  /** 「日程に採用」の日程選択を開いている候補と、選んでいる日 */
  const [adopting, setAdopting] = useState<{ spotId: string; day: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const closeForm = useCallback(() => setShowForm(false), []);

  const isBusy = (key: string) => busyKeys.includes(key);

  async function run(key: string, action: () => Promise<void>): Promise<boolean> {
    setBusyKeys((prev) => [...prev, key]);
    setError(null);
    try {
      await action();
      return true;
    } catch {
      setError(SAVE_ERROR_MESSAGE);
      return false;
    } finally {
      setBusyKeys((prev) => prev.filter((k) => k !== key));
    }
  }

  /* ---- 一覧の振り分け ---- */
  const byCreatedAt = (a: Spot, b: Spot) => a.created_at.localeCompare(b.created_at);
  const candidates = spots.filter((s) => s.status === "candidate").sort(byCreatedAt);
  const adopted = spots.filter((s) => s.status === "adopted").sort(byCreatedAt);
  const archived = spots.filter((s) => s.status === ARCHIVED_STATUS).sort(byCreatedAt);
  const candidateIds = new Set(candidates.map((s) => s.id));

  const memberById = new Map(members.map((m) => [m.user_id, m]));
  // メンバーごとの希望と「少数派のMust」(表示用。採用は必ず手動)
  const preferenceInsights = buildPreferenceInsights(
    spots.map((x) => x.id),
    preferences,
    members.map((m) => m.user_id)
  );
  const minorityMustSpots = candidates.filter((x) => preferenceInsights.get(x.id)?.isMinorityMust);
  function showSpotCard(spotId: string) {
    document.getElementById(`spot-card-${spotId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  /* ---- 自分の希望 & 全員の希望集計 ---- */
  const myPreferenceBySpot = new Map<string, SpotPreference>();
  const prefSummaryBySpot = new Map<string, { must: number; want: number; either: number }>();
  for (const p of preferences) {
    if (p.user_id === currentUserId) myPreferenceBySpot.set(p.spot_id, p.preference);
    const curr = prefSummaryBySpot.get(p.spot_id) ?? { must: 0, want: 0, either: 0 };
    curr[p.preference]++;
    prefSummaryBySpot.set(p.spot_id, curr);
  }

  /* ---- 投票 ---- */
  const pollId = poll?.id ?? null;
  const isVoting = poll?.status === "active";
  const isClosed = poll?.status === "closed";
  const participants = pollMembers.filter((m) => m.poll_id === pollId);
  const canVote = isVoting && participants.some((m) => m.user_id === currentUserId);

  // この投票の投票内容。アーカイブしたスポットの受付中の投票はSupabase側で消えるので、
  // 復元しても古い投票は戻らない(画面側で投票の有効・無効は判定しない)
  const votesInPoll = poll === null ? [] : pollVotes.filter((v) => v.poll_id === poll.id);

  // 提出履歴。0件で提出した人も含まれる。期間中に使うのは自分の分だけ
  const submissionsInPoll =
    poll === null ? [] : submissions.filter((sub) => sub.poll_id === poll.id);
  const hasSubmitted = submissionsInPoll.some((sub) => sub.user_id === currentUserId);

  // 選択済みにするのは、いま候補になっている自分の投票だけ(アーカイブ済みは選択済みにしない)
  const savedVoteIds = new Set(
    votesInPoll
      .filter((v) => v.user_id === currentUserId && candidateIds.has(v.spot_id))
      .map((v) => v.spot_id)
  );
  const draftIds =
    draft !== null && draft.pollId === pollId
      ? new Set(draft.ids.filter((id) => candidateIds.has(id)))
      : null;
  const hasUnsavedVotes = draftIds !== null && !sameIds(draftIds, savedVoteIds);
  const selectedIds = hasUnsavedVotes && draftIds ? draftIds : savedVoteIds;

  function toggleVote(spotId: string) {
    if (pollId === null) return;
    const next = new Set(selectedIds);
    if (next.has(spotId)) next.delete(spotId);
    else next.add(spotId);
    setDraft({ pollId, ids: Array.from(next) });
  }

  async function saveVotes() {
    const ok = await run("vote", () => onChangeVotes(Array.from(selectedIds)));
    if (ok) setDraft(null);
  }

  async function startPoll() {
    if (!onStartPoll) return;
    await run("poll:start", onStartPoll);
    setConfirmingPoll(null);
  }

  async function adoptSpot(spotId: string, day: number) {
    const key = `adopt:${spotId}`;
    if (!onAdoptSpot || isBusy(key)) return;
    const ok = await run(key, () => onAdoptSpot(spotId, day));
    // 失敗したときは日程選択を開いたままにして、選び直せるようにする
    if (ok) setAdopting(null);
  }

  async function closePoll() {
    if (!onClosePoll) return;
    await run("poll:close", onClosePoll);
    setConfirmingPoll(null);
  }

  // アーカイブしたスポットのチェックは、保存前の状態からも外す(復元しても戻らない)
  async function archiveSpot(spotId: string) {
    const ok = await run(`archive:${spotId}`, () => onArchive(spotId));
    if (!ok) return;
    setDraft((prev) =>
      prev === null || !prev.ids.includes(spotId)
        ? prev
        : { pollId: prev.pollId, ids: prev.ids.filter((id) => id !== spotId) }
    );
  }

  // 集計は投票終了後だけ。期間中は他のメンバーの投票を読まない。
  // 終了後にアーカイブされたスポットの結果も、データはそのまま残して表示できるよう、全スポット分を数える
  const voteCounts = new Map<string, number>();
  if (isClosed) {
    const voters = new Map<string, Set<string>>();
    for (const v of votesInPoll) {
      const set = voters.get(v.spot_id) ?? new Set<string>();
      set.add(v.user_id);
      voters.set(v.spot_id, set);
    }
    for (const [spotId, set] of voters) voteCounts.set(spotId, set.size);
  }
  const countOf = (spotId: string) => voteCounts.get(spotId) ?? 0;
  const maxCount = spots.reduce((max, s) => Math.max(max, countOf(s.id)), 0);
  const shownCandidates = isClosed
    ? [...candidates].sort((a, b) => countOf(b.id) - countOf(a.id) || byCreatedAt(a, b))
    : candidates;

  // 日程に採用できるのは、投票が終了していて、候補(candidate)のスポットだけ。
  // 投票者が0人でも、終了後なら採用できる
  const canAdopt = isClosed && !!onAdoptSpot && dayOptions.length > 0;

  function adoptViewFor(spot: Spot): AdoptView | null {
    if (!canAdopt || spot.status !== "candidate") return null;
    const open = adopting?.spotId === spot.id;
    // 日の候補が変わって、選んでいた日がなくなったときは、先頭の日にする
    const day =
      adopting && dayOptions.some((option) => option.value === adopting.day)
        ? adopting.day
        : dayOptions[0].value;
    return {
      open,
      dayOptions,
      day,
      busy: isBusy(`adopt:${spot.id}`),
      error: open ? error : null,
      onOpen: () => {
        setError(null);
        setAdopting({ spotId: spot.id, day: dayOptions[0].value });
      },
      onChangeDay: (nextDay) => setAdopting({ spotId: spot.id, day: nextDay }),
      onConfirm: () => void adoptSpot(spot.id, day),
      onCancel: () => setAdopting(null),
    };
  }

  function voteViewFor(spot: Spot): VoteView {
    if (isVoting && canVote) {
      return {
        kind: "voting",
        checked: selectedIds.has(spot.id),
        disabled: isBusy("vote"),
        onToggle: () => toggleVote(spot.id),
      };
    }
    if (isClosed) {
      const count = countOf(spot.id);
      return {
        kind: "result",
        count,
        total: participants.length,
        isTop: maxCount > 0 && count === maxCount,
        mine: votesInPoll.some((v) => v.spot_id === spot.id && v.user_id === currentUserId),
      };
    }
    return { kind: "none" };
  }

  const saveVotesButton = canVote ? (
    <button
      type="button"
      onClick={saveVotes}
      disabled={(hasSubmitted && !hasUnsavedVotes) || isBusy("vote")}
      className="min-h-[46px] w-full rounded-xl bg-amber px-5 py-2.5 text-sm font-bold text-on-amber shadow-xs transition hover:opacity-90 active:scale-98 disabled:opacity-50 cursor-pointer"
    >
      {isBusy("vote")
        ? "保存中…"
        : hasSubmitted
          ? "投票を更新する"
          : selectedIds.size === 0
            ? "選択なしで提出する"
            : "投票を保存する"}
    </button>
  ) : null;

  // 参加状況は投票終了後だけ計算・表示する(期間中は他のメンバーの投票状況を出さない)
  const participantIds = Array.from(new Set(participants.map((m) => m.user_id)));
  const votedUserIds = new Set(isClosed ? submissionsInPoll.map((sub) => sub.user_id) : []);
  const toEntry = (userId: string): ParticipationEntry => ({
    userId,
    member: memberById.get(userId) ?? null,
  });
  const votedEntries = isClosed ? participantIds.filter((id) => votedUserIds.has(id)).map(toEntry) : [];
  const notVotedEntries = isClosed
    ? participantIds.filter((id) => !votedUserIds.has(id)).map(toEntry)
    : [];

  const endedDate =
    poll?.ended_at !== null && poll?.ended_at !== undefined
      ? new Date(poll.ended_at).toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" })
      : null;

  /* ---- 投票の開始・終了ボタン ---- */
  // 開始: 進行中でないとき(投票なし・終了後)に出す。候補が0件のときは押せない
  const startBusy = isBusy("poll:start");
  const startPollControl =
    canStartPoll && onStartPoll && !isVoting ? (
      <div className="mt-3">
        {confirmingPoll === "start" && isClosed ? (
          <div className="rounded-xl border border-paper-line bg-white/70 px-3.5 py-3">
            <p className="text-sm text-ink-text/80">
              新しい投票を始めると、前回の投票結果はこの画面に表示されなくなります。過去のデータは削除されません。
            </p>
            <p className="mt-1 text-xs text-ink-text/60">
              投票を始めた時点の旅行メンバー全員が、参加メンバーになります。
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void startPoll()}
                disabled={startBusy}
                className={PRIMARY_BUTTON}
              >
                {startBusy ? "開始中…" : "新しい投票を始める"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingPoll(null)}
                disabled={startBusy}
                className={SECONDARY_BUTTON}
              >
                やめる
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => (isClosed ? setConfirmingPoll("start") : void startPoll())}
            disabled={candidates.length === 0 || startBusy}
            className={PRIMARY_BUTTON}
          >
            {startBusy ? "開始中…" : isClosed ? "新しい投票を始める" : "投票を始める"}
          </button>
        )}
        {candidates.length === 0 && (
          <p className="mt-2 text-xs text-ink-text/60">
            候補を追加すると、投票を始められます。
          </p>
        )}
      </div>
    ) : null;

  // 終了: 進行中の投票があり、開始者またはownerのときだけ出す
  const closeBusy = isBusy("poll:close");
  const closePollControl =
    canClosePoll && onClosePoll && isVoting ? (
      <div className="mt-4 border-t border-amber/40 pt-3">
        {confirmingPoll === "close" ? (
          <div className="rounded-xl border border-paper-line bg-white/70 px-3.5 py-3">
            <p className="text-sm text-ink-text/80">
              投票を終了します。まだ保存(提出)していない選択内容は、保存されません。
            </p>
            <p className="mt-1 text-xs text-ink-text/60">
              終了すると、全員の投票内容と結果が表示されます。この画面から終了を取り消すことはできません。
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void closePoll()}
                disabled={closeBusy}
                className={PRIMARY_BUTTON}
              >
                {closeBusy ? "終了中…" : "投票を終了する"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingPoll(null)}
                disabled={closeBusy}
                className={SECONDARY_BUTTON}
              >
                やめる
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmingPoll("close")}
            disabled={closeBusy}
            className={SECONDARY_BUTTON}
          >
            投票を終了する
          </button>
        )}
      </div>
    ) : null;

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* ヘッダー */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold text-ink">候補スポット</h3>
          <p className="mt-0.5 text-xs text-ink-text/60">
            希望の設定は、投票とは別にいつでも変えられます。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="min-h-[44px] shrink-0 rounded-xl bg-amber px-4 py-2 text-sm font-bold text-on-amber shadow-xs transition hover:opacity-90 active:scale-95 cursor-pointer"
        >
          ＋ 候補を追加
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* 投票の状態 */}
      {poll === null && (
        <div>
          <p className="rounded-xl border border-dashed border-paper-line px-4 py-3 text-xs sm:text-sm text-ink-text/60">
            投票はまだ始まっていません。投票が始まると、ここでチェックして投票できます。
          </p>
          {startPollControl}
        </div>
      )}

      {isVoting && (
        <section
          aria-label="投票受付中"
          className="rounded-2xl border border-amber/60 bg-amber/10 p-4"
        >
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-amber px-2.5 py-0.5 text-xs font-bold text-on-amber">
              投票受付中
            </span>
            {canVote && (
              <span className="text-xs text-ink-text/70">
                {hasSubmitted
                  ? savedVoteIds.size > 0
                    ? `投票済み (${savedVoteIds.size}件)`
                    : "提出済み (選択なし)"
                  : "まだ投票していません"}
                {hasUnsavedVotes && " ・ 未保存の変更があります"}
              </span>
            )}
          </div>
          {canVote ? (
            <>
              <p className="mt-2 text-sm text-ink-text/80">
                行きたい候補をいくつでもチェックして、「投票を保存する」を押してください。投票終了までは何度でも変更できます。どれも選ばずに提出することもできます。
              </p>
              <p className="mt-1 text-xs text-ink-text/60">
                他のメンバーの投票内容や人数は、投票終了後に表示されます。
              </p>
              <div className="mt-3">{saveVotesButton}</div>
            </>
          ) : (
            <p className="mt-2 text-sm text-ink-text/80">
              この投票の参加メンバーではないため、投票できません。
            </p>
          )}
          {closePollControl}
        </section>
      )}

      {isClosed && (
        <section aria-label="投票終了" className="rounded-2xl border border-ink/20 bg-teal-soft/60 p-4">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-bar px-2.5 py-0.5 text-xs font-bold text-on-bar">
              投票終了
            </span>
            {endedDate && <span className="text-xs text-ink-text/70">{endedDate} に終了</span>}
          </div>
          <p className="mt-2 text-sm text-ink-text/80">
            結果を表示しています。票数の多い順に並んでいます。
          </p>
          <p className="mt-1 text-xs text-ink-text/60">
            多数決で自動的に日程へ採用されることはありません。結果を見ながら話し合って決めましょう。
          </p>

          <div className="mt-3 rounded-xl bg-white/60 px-3.5 py-3">
            <div className="flex items-baseline justify-between gap-2">
              <h4 className="text-xs font-semibold text-ink-text/70">投票の参加状況</h4>
              <span className="text-sm font-semibold text-ink">
                {votedEntries.length} / {participantIds.length}人が投票
              </span>
            </div>
            <ParticipationGroup
              label="投票済み"
              entries={votedEntries}
              currentUserId={currentUserId}
              chipClass="bg-teal-soft"
            />
            <ParticipationGroup
              label="未投票"
              entries={notVotedEntries}
              currentUserId={currentUserId}
              chipClass="border border-paper-line bg-white"
            />
          </div>
          {startPollControl}
        </section>
      )}

      <MinorityMustPanel
        items={minorityMustSpots}
        insights={preferenceInsights}
        memberById={memberById}
        currentUserId={currentUserId}
        onShowSpot={showSpotCard}
        onDiscuss={onDiscussInChat}
      />

      {/* 候補一覧 */}
      <section aria-label="候補スポット一覧">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-ink">候補</h3>
          <span className="text-xs text-ink-text/50">{candidates.length}件</span>
        </div>
        <ul className="mt-3 space-y-3">
          {shownCandidates.map((spot) => (
            <SpotCard
              key={spot.id}
              spot={spot}
              adder={memberById.get(spot.added_by) ?? null}
              isMyself={spot.added_by === currentUserId}
              myPreference={myPreferenceBySpot.get(spot.id) ?? null}
              preferenceSummary={prefSummaryBySpot.get(spot.id) ?? { must: 0, want: 0, either: 0 }}
              insight={preferenceInsights.get(spot.id) ?? null}
              memberById={memberById}
              currentUserId={currentUserId}
              preferenceBusy={isBusy(`pref:${spot.id}`)}
              archiveBusy={isBusy(`archive:${spot.id}`)}
              vote={voteViewFor(spot)}
              adopt={adoptViewFor(spot)}
              onSelectPreference={(preference) =>
                void run(`pref:${spot.id}`, () => onChangePreference(spot.id, preference))
              }
              onEdit={
                onEditSpot && spot.added_by === currentUserId
                  ? () => setEditingSpot(spot)
                  : undefined
              }
              onArchive={() => void archiveSpot(spot.id)}
            />
          ))}
          {candidates.length === 0 && (
            <li className="rounded-2xl border border-dashed border-paper-line p-5 text-center">
              <p className="text-sm text-ink-text/70">まだ候補がありません。</p>
              <p className="mt-1 text-xs text-ink-text/50">
                「＋ 候補を追加」から、行きたい場所を登録しましょう。
              </p>
            </li>
          )}
        </ul>
        {canVote && candidates.length > 0 && <div className="mt-4">{saveVotesButton}</div>}
      </section>

      {/* 日程に採用済み(参照のみ) */}
      {adopted.length > 0 && (
        <section aria-label="日程に採用済みのスポット">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-ink">日程に採用済み</h3>
            <span className="text-xs text-ink-text/50">{adopted.length}件</span>
          </div>
          <ul className="mt-3 space-y-2">
            {adopted.map((spot) => (
              <li
                key={spot.id}
                className="flex items-center gap-2 rounded-xl border border-paper-line bg-white/50 px-3.5 py-2.5"
              >
                <span className="shrink-0 rounded-full bg-teal px-2.5 py-0.5 text-xs font-bold text-on-teal">
                  採用済み
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-ink-text">{spot.title}</span>
                {isClosed && countOf(spot.id) > 0 && (
                  <span className="shrink-0 text-xs text-ink-text/60">{countOf(spot.id)}票</span>
                )}
                {spot.category && (
                  <span className="shrink-0 rounded-full bg-teal-soft/80 px-2.5 py-0.5 text-xs text-ink-text/70">
                    {CATEGORY_LABELS[spot.category]}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* アーカイブ済み(候補とは分けて表示) */}
      <section aria-label="アーカイブ済みのスポット">
        <button
          type="button"
          onClick={() => setShowArchived((v) => !v)}
          aria-expanded={showArchived}
          className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-paper-line bg-white/50 px-4 py-2.5 text-sm font-medium text-ink-text/70 transition hover:border-ink/30 cursor-pointer"
        >
          <span>アーカイブ済み ({archived.length})</span>
          <span aria-hidden="true">{showArchived ? "▲" : "▼"}</span>
        </button>
        {showArchived && (
          <div className="mt-3">
            <p className="mb-2 text-xs text-ink-text/60">
              アーカイブしたスポットは削除されていません。「候補に戻す」でいつでも復元できます。
            </p>
            <ul className="space-y-2">
              {archived.map((spot) => (
                <li
                  key={spot.id}
                  className="flex items-center gap-2 rounded-xl border border-paper-line bg-paper-line/20 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-ink-text/60">{spot.title}</p>
                    {isClosed && countOf(spot.id) > 0 && (
                      <p className="text-xs text-ink-text/60">
                        投票結果: {countOf(spot.id)}票 (参加{participants.length}人中)
                      </p>
                    )}
                    {spot.category && (
                      <p className="text-xs text-ink-text/50">{CATEGORY_LABELS[spot.category]}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void run(`restore:${spot.id}`, () => onRestore(spot.id))}
                    disabled={isBusy(`restore:${spot.id}`)}
                    className="min-h-[44px] shrink-0 rounded-lg border border-paper-line bg-white px-3 py-1.5 text-xs font-medium text-ink transition hover:border-teal hover:text-teal disabled:opacity-50 cursor-pointer"
                  >
                    {isBusy(`restore:${spot.id}`) ? "処理中…" : "候補に戻す"}
                  </button>
                </li>
              ))}
              {archived.length === 0 && (
                <li className="rounded-xl border border-dashed border-paper-line p-4 text-center text-xs sm:text-sm text-ink-text/50">
                  アーカイブ済みのスポットはありません。
                </li>
              )}
            </ul>
          </div>
        )}
      </section>

      {showForm && (
        <SpotFormModal mode="add" near={near} onClose={closeForm} onSubmit={onAddSpot} />
      )}
      {editingSpot && onEditSpot && (
        <SpotFormModal
          mode="edit"
          initialSpot={editingSpot}
          near={near}
          onClose={() => setEditingSpot(null)}
          onSubmit={(input) => onEditSpot(editingSpot.id, input)}
        />
      )}
    </div>
  );
}
