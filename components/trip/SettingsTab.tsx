"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseUser } from "@/lib/supabase/useUser";
import { normalizeRegion } from "@/lib/trip-utils";
import { formatAccountLabel } from "@/lib/auth-utils";
import {
  AVATAR_BUCKET,
  AVATAR_COLORS,
  AVATAR_EMOJIS,
  MAX_PHOTO_MB,
  avatarPathFromUrl,
  resolveAvatar,
} from "@/lib/avatar";
import type { TripInfo } from "@/lib/trip-utils";
import {
  loadAiPrivacySettings,
  saveAiPrivacySettings,
  DEFAULT_AI_PRIVACY_SETTINGS,
  type AiPrivacySettings,
} from "@/lib/ai-privacy";
import Avatar from "./Avatar";
import AvatarCropper from "./AvatarCropper";
import AppearanceSettings from "@/components/theme/AppearanceSettings";

/** 「その他」の各画面で、必要な項目だけを表示するための区分(省略時はすべて表示) */
export type SettingsSection = "all" | "trip" | "account" | "privacy" | "appearance";

export default function SettingsTab({
  trip,
  section = "all",
  onProfileSaved,
  onTripUpdated,
}: {
  trip?: TripInfo | null;
  /** 表示する項目の区分。省略時はすべて */
  section?: SettingsSection;
  /** 名前・アイコンを保存した後に呼ばれる(旅行画面のメンバー表示を最新にするため) */
  onProfileSaved?: () => void | Promise<void>;
  /** 旅行情報(タイトル等)を更新した後に呼ばれる */
  onTripUpdated?: () => void | Promise<void>;
}) {
  const supabase = createClient();
  const router = useRouter();
  const { userId, email, ready } = useSupabaseUser();

  // 旅行タイトル編集
  const [tripTitleInput, setTripTitleInput] = useState(trip?.title ?? "");
  const [savingTripTitle, setSavingTripTitle] = useState(false);
  const [tripTitleMsg, setTripTitleMsg] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const [tripRegionInput, setTripRegionInput] = useState(trip?.region ?? "");

  // 旅行側のタイトル・地域が更新されたら入力欄にも反映する(描画中に前回値と比較して同期)
  const [syncedTripTitle, setSyncedTripTitle] = useState(trip?.title);
  if (trip?.title !== syncedTripTitle) {
    setSyncedTripTitle(trip?.title);
    if (trip?.title) setTripTitleInput(trip.title);
  }
  const [syncedTripRegion, setSyncedTripRegion] = useState(trip?.region ?? null);
  if ((trip?.region ?? null) !== syncedTripRegion) {
    setSyncedTripRegion(trip?.region ?? null);
    setTripRegionInput(trip?.region ?? "");
  }

  // AIプライバシー設定(サーバー保存)
  const [aiPrivacy, setAiPrivacy] = useState<AiPrivacySettings>(DEFAULT_AI_PRIVACY_SETTINGS);
  const [privacySavedMsg, setPrivacySavedMsg] = useState(false);
  const [privacyLoading, setPrivacyLoading] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyError, setPrivacyError] = useState<string | null>(null);

  useEffect(() => {
    if (!trip?.id || !userId || section === "account" || section === "appearance" || section === "trip") return;
    let cancelled = false;
    setPrivacyLoading(true);
    setPrivacyError(null);
    loadAiPrivacySettings(trip.id)
      .then((settings) => { if (!cancelled) setAiPrivacy(settings); })
      .catch((error) => { if (!cancelled) setPrivacyError(error instanceof Error ? error.message : "設定を読み込めませんでした。"); })
      .finally(() => { if (!cancelled) setPrivacyLoading(false); });
    return () => { cancelled = true; };
  }, [trip?.id, userId, section]);

  async function handleTogglePrivacy(key: keyof AiPrivacySettings) {
    if (!trip || privacySaving) return;
    const previous = aiPrivacy;
    const updated = { ...aiPrivacy, [key]: !aiPrivacy[key] };
    setAiPrivacy(updated);
    setPrivacySaving(true);
    setPrivacyError(null);
    try {
      await saveAiPrivacySettings(trip.id, updated);
      setPrivacySavedMsg(true);
      setTimeout(() => setPrivacySavedMsg(false), 2000);
    } catch (error) {
      setAiPrivacy(previous);
      setPrivacyError(error instanceof Error ? error.message : "設定を保存できませんでした。");
    } finally {
      setPrivacySaving(false);
    }
  }

  async function handleSaveTripTitleSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!trip || savingTripTitle) return;
    const newTitle = tripTitleInput.trim();
    const newRegion = normalizeRegion(tripRegionInput);
    if (!newTitle) {
      setTripTitleMsg({ type: "error", text: "旅行タイトルを入力してください。" });
      return;
    }
    if (!newRegion) {
      setTripTitleMsg({ type: "error", text: "主な地域を入力してください。" });
      return;
    }
    setSavingTripTitle(true);
    setTripTitleMsg(null);
    const { error: err } = await supabase
      .from("trips")
      .update({ title: newTitle, region: newRegion })
      .eq("id", trip.id);
    setSavingTripTitle(false);
    if (!err) {
      setTripTitleMsg({ type: "ok", text: "旅行の基本情報を変更しました。" });
      onTripUpdated?.();
      setTimeout(() => setTripTitleMsg(null), 3000);
    } else {
      // 42703 / PGRST204: trips に region 列がまだ無い(migration_region.sql が未適用)
      const missingColumn = err.code === "42703" || err.code === "PGRST204";
      setTripTitleMsg({
        type: "error",
        text: missingColumn
          ? "主な地域の列がデータベースにまだありません。管理者向けの手順(migration_region.sql)を適用してください。"
          : "保存できませんでした: " + err.message,
      });
    }
  }

  const [displayName, setDisplayName] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // アイコン(写真 > 絵文字 + 背景色)。avatarReady / photoReady が false のときは、DBに列がまだ無い状態
  const [avatarEmoji, setAvatarEmoji] = useState<string | null>(null);
  const [avatarColor, setAvatarColor] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [savedAvatar, setSavedAvatar] = useState<{
    emoji: string | null;
    color: string | null;
    url: string | null;
  }>({ emoji: null, color: null, url: null });
  const [avatarReady, setAvatarReady] = useState(true);
  const [photoReady, setPhotoReady] = useState(true);
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState<{ type: "ok" | "error"; text: string } | null>(
    null
  );

  // 写真の切り抜き
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [cropError, setCropError] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  useEffect(() => {
    if (!ready || !userId) return;

    let cancelled = false;
    async function run() {
      // アイコンの列(migration_members.sql / migration_avatar_photo.sql)が未適用でも名前は編集できるよう、
      // 失敗したら取る列を減らして取り直す
      type ProfileRow = {
        display_name: string | null;
        avatar_emoji?: string | null;
        avatar_color?: string | null;
        avatar_url?: string | null;
      };
      const attempts = [
        { columns: "display_name, avatar_emoji, avatar_color, avatar_url", avatar: true, photo: true },
        { columns: "display_name, avatar_emoji, avatar_color", avatar: true, photo: false },
        { columns: "display_name", avatar: false, photo: false },
      ];
      let profile: ProfileRow | null = null;
      let hasAvatarColumns = false;
      let hasPhotoColumn = false;
      for (const attempt of attempts) {
        const result = await supabase
          .from("profiles")
          .select(attempt.columns)
          .eq("id", userId as string)
          .single();
        if (result.error?.code === "42703") continue;
        profile = result.data as unknown as ProfileRow | null;
        hasAvatarColumns = attempt.avatar;
        hasPhotoColumn = attempt.photo;
        break;
      }

      if (!cancelled) {
        const emoji = profile?.avatar_emoji ?? null;
        const color = profile?.avatar_color ?? null;
        const url = profile?.avatar_url ?? null;
        setDisplayName(profile?.display_name ?? "");
        setAvatarEmoji(emoji);
        setAvatarColor(color);
        setAvatarUrl(url);
        setSavedAvatar({ emoji, color, url });
        setAvatarReady(hasAvatarColumns);
        setPhotoReady(hasPhotoColumn);
        setLoadingProfile(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- supabaseは呼び出しごとに新しい参照になるため依存に含めない
  }, [ready, userId]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!userId || !displayName.trim()) return;

    setSaving(true);
    await supabase.from("profiles").update({ display_name: displayName.trim() }).eq("id", userId);
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
    await onProfileSaved?.();
  }

  const avatarDirty =
    avatarEmoji !== savedAvatar.emoji ||
    avatarColor !== savedAvatar.color ||
    avatarUrl !== savedAvatar.url;

  /** 使わなくなった写真をStorageから消す(失敗しても利用には影響しないので無視する) */
  async function removePhotoFile(url: string | null) {
    const path = avatarPathFromUrl(url);
    if (!path) return;
    try {
      await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    } catch {
      // 消せなくても、アイコンの表示には影響しない
    }
  }

  async function handleSaveAvatar() {
    if (!userId) return;
    setSavingAvatar(true);
    setAvatarMessage(null);
    // .select() で実際に更新された行を受け取る(権限で拒否されるとエラーなしで0行になるため)
    const { data: updated, error } = await supabase
      .from("profiles")
      .update({
        avatar_emoji: avatarEmoji,
        avatar_color: avatarColor,
        ...(photoReady ? { avatar_url: avatarUrl } : null),
      })
      .eq("id", userId)
      .select("id");
    setSavingAvatar(false);

    if (error || !updated || updated.length === 0) {
      setAvatarMessage({
        type: "error",
        text:
          error?.code === "42703"
            ? "アイコンの保存先がまだ用意されていません(migration_members.sql と migration_avatar_photo.sql をSupabaseで実行してください)。"
            : "保存できませんでした。時間をおいて試してください。",
      });
      return;
    }
    if (savedAvatar.url && savedAvatar.url !== avatarUrl) await removePhotoFile(savedAvatar.url);
    setSavedAvatar({ emoji: avatarEmoji, color: avatarColor, url: avatarUrl });
    setAvatarMessage({ type: "ok", text: "保存しました。" });
    await onProfileSaved?.();
  }

  // 端末の写真を選んだら、切り抜き画面を開く
  function handlePickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // 同じ写真をもう一度選べるようにする
    if (!file) return;

    setAvatarMessage(null);
    if (!file.type.startsWith("image/")) {
      setAvatarMessage({ type: "error", text: "写真(画像ファイル)を選んでください。" });
      return;
    }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
      setAvatarMessage({
        type: "error",
        text: `写真が大きすぎます。${MAX_PHOTO_MB}MB以下の写真を選んでください。`,
      });
      return;
    }
    setCropError(null);
    setCropFile(file);
  }

  // 切り抜いた写真をアップロードし、そのままアイコンとして保存する
  async function handleCropConfirm(blob: Blob) {
    if (!userId) return;
    setUploadingPhoto(true);
    setCropError(null);

    // 毎回ちがうファイル名にして、古い写真がキャッシュで残らないようにする
    const path = `${userId}/avatar-${Date.now()}.jpg`;
    const upload = await supabase.storage.from(AVATAR_BUCKET).upload(path, blob, {
      contentType: "image/jpeg",
      cacheControl: "31536000",
      upsert: false,
    });
    if (upload.error) {
      setUploadingPhoto(false);
      setCropError(
        /not found/i.test(upload.error.message)
          ? "写真の保存先がまだ用意されていません(migration_avatar_photo.sql をSupabaseで実行してください)。"
          : "写真をアップロードできませんでした。時間をおいて試してください。"
      );
      return;
    }

    const url = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
    const { data: updated, error } = await supabase
      .from("profiles")
      .update({ avatar_url: url })
      .eq("id", userId)
      .select("id");
    setUploadingPhoto(false);

    if (error || !updated || updated.length === 0) {
      await removePhotoFile(url); // 保存に失敗したので、アップロードした写真も消しておく
      setCropError(
        error?.code === "42703"
          ? "写真の保存先がまだ用意されていません(migration_avatar_photo.sql をSupabaseで実行してください)。"
          : "写真を保存できませんでした。時間をおいて試してください。"
      );
      return;
    }

    if (savedAvatar.url) await removePhotoFile(savedAvatar.url);
    setAvatarUrl(url);
    setSavedAvatar((prev) => ({ ...prev, url }));
    setCropFile(null);
    setAvatarMessage({ type: "ok", text: "写真をアイコンにしました。" });
    await onProfileSaved?.();
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
  }

  if (!ready || loadingProfile) {
    return <p className="text-sm text-ink-text/50">読み込み中…</p>;
  }

  const show = (target: Exclude<SettingsSection, "all">) => section === "all" || section === target;

  return (
    <div className={section === "all" ? "max-w-sm space-y-8" : "w-full max-w-lg space-y-8"}>
      {/* 旅行タイトルの変更 */}
      {trip && show("trip") && (
        <div className="border-b border-paper-line pb-8">
          <h3 className="font-display text-lg text-ink">旅行の基本情報</h3>
          <p className="mt-1 text-sm text-ink-text/60">
            グループ全員に表示される、旅行の名前と主な地域です。
          </p>
          <form onSubmit={handleSaveTripTitleSettings} className="mt-3 space-y-3" noValidate>
            <div>
              <label htmlFor="trip-title-input" className="mb-1 block text-xs font-semibold text-ink-text/80">
                旅行タイトル <span className="text-red-600">必須</span>
              </label>
              <input
                id="trip-title-input"
                value={tripTitleInput}
                onChange={(e) => setTripTitleInput(e.target.value)}
                placeholder="例: 夏の北海道旅行"
                maxLength={60}
                className="w-full min-h-[48px] rounded-xl border border-paper-line bg-white px-3 py-2 text-base sm:text-sm text-ink focus:border-teal focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="trip-region-input" className="mb-1 block text-xs font-semibold text-ink-text/80">
                主な地域 <span className="text-red-600">必須</span>
              </label>
              <input
                id="trip-region-input"
                value={tripRegionInput}
                onChange={(e) => setTripRegionInput(e.target.value)}
                placeholder="例: 北海道、札幌・小樽"
                maxLength={60}
                className="w-full min-h-[48px] rounded-xl border border-paper-line bg-white px-3 py-2 text-base sm:text-sm text-ink focus:border-teal focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={
                savingTripTitle ||
                (tripTitleInput.trim() === trip.title && normalizeRegion(tripRegionInput) === (trip.region ?? null))
              }
              className="min-h-[44px] rounded-xl bg-teal px-5 py-2 text-sm font-bold text-on-teal transition hover:opacity-90 disabled:opacity-40 cursor-pointer active:scale-95"
            >
              {savingTripTitle ? "保存中…" : "変更を保存"}
            </button>
          </form>
          {tripTitleMsg && (
            <p
              className={`mt-2 text-xs font-medium ${
                tripTitleMsg.type === "ok" ? "text-teal" : "text-red-600"
              }`}
            >
              {tripTitleMsg.text}
            </p>
          )}
        </div>
      )}

      {/* AIプライバシー・セキュリティ設定 */}
      {trip && show("privacy") && (
        <div className="border-b border-paper-line pb-8">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg text-ink flex items-center gap-1.5">
              <span>AIプライバシー・セキュリティ</span>
            </h3>
            {privacySavedMsg && (
              <span className="text-xs text-teal font-bold animate-in fade-in">
                保存しました
              </span>
            )}
          </div>
          <p className="mt-1 text-xs sm:text-sm text-ink-text/60 leading-relaxed">
            AIチャット（Gemini）に相談する際、外部AIに送信する旅行情報の範囲をご自身でコントロールできます。
          </p>
          {privacyLoading && <p className="mt-2 text-xs text-ink-text/60">設定を読み込み中…</p>}
          {privacySaving && <p className="mt-2 text-xs text-ink-text/60">設定を保存中…</p>}
          {privacyError && <p role="alert" className="mt-2 text-xs text-red-700">{privacyError}</p>}

          <div className="mt-4 space-y-3 rounded-2xl border border-paper-line bg-white/70 p-4">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={aiPrivacy.shareTimeline}
                disabled={privacyLoading || privacySaving}
                onChange={() => handleTogglePrivacy("shareTimeline")}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-teal focus:ring-teal cursor-pointer"
              />
              <div className="text-xs">
                <span className="font-bold text-ink">タイムラインの予定を含める</span>
                <p className="text-ink-text/60 mt-0.5">
                  登録済みのスポット名や訪問時間をAIに共有し、現在の計画に合わせた提案を受けます。
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer border-t border-paper-line/50 pt-3">
              <input
                type="checkbox"
                checked={aiPrivacy.shareChat}
                disabled={privacyLoading || privacySaving}
                onChange={() => handleTogglePrivacy("shareChat")}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-teal focus:ring-teal cursor-pointer"
              />
              <div className="text-xs">
                <span className="font-bold text-ink">直近のチャット会話ログを含める</span>
                <p className="text-ink-text/60 mt-0.5">
                  直近のグループ会話の文脈（「お腹空いた」「疲れた」等）を汲み取った回答を受けます。
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer border-t border-paper-line/50 pt-3">
              <input type="checkbox" checked={aiPrivacy.shareDates} disabled={privacyLoading || privacySaving} onChange={() => handleTogglePrivacy("shareDates")} className="mt-0.5 h-4 w-4 rounded border-gray-300 text-teal focus:ring-teal cursor-pointer" />
              <div className="text-xs"><span className="font-bold text-ink">旅行の日程を含める</span><p className="text-ink-text/60 mt-0.5">旅行の開始日・終了日をAIに共有します。</p></div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer border-t border-paper-line/50 pt-3">
              <input
                type="checkbox"
                checked={aiPrivacy.maskNotes}
                disabled={privacyLoading || privacySaving}
                onChange={() => handleTogglePrivacy("maskNotes")}
                className="mt-0.5 h-4 w-4 rounded border-gray-300 text-teal focus:ring-teal cursor-pointer"
              />
              <div className="text-xs">
                <span className="font-bold text-ink">予定のメモ欄（個人情報）を秘匿する</span>
                <p className="text-ink-text/60 mt-0.5">
                  持ち物や個人的なメモなど、自由記述欄をAIに送信せず非公開にします。
                </p>
              </div>
            </label>
          </div>
        </div>
      )}

      {show("account") && (
      <>
      <div>
        <h3 className="font-display text-lg text-ink">表示名</h3>
        <p className="mt-1 text-sm text-ink-text/60">
          メンバー一覧やチャットで表示される名前です。
        </p>
        <form onSubmit={handleSave} className="mt-3 flex gap-2">
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="flex-1 rounded-lg border border-paper-line bg-white px-3 py-2 text-base sm:text-sm text-ink focus:border-teal focus:outline-none"
          />
          <button
            type="submit"
            disabled={saving || !displayName.trim()}
            className="rounded-lg bg-amber px-4 py-2 text-sm font-medium text-on-amber transition hover:opacity-90 disabled:opacity-50 cursor-pointer shadow-xs active:scale-95"
          >
            {saving ? "保存中…" : "保存"}
          </button>
        </form>
        {saved && <p className="mt-1 text-xs text-teal">保存しました</p>}
      </div>

      <div className="border-t border-paper-line pt-6">
        <h3 className="font-display text-lg text-ink">アイコン</h3>
        <p className="mt-1 text-sm text-ink-text/60">
          メンバー一覧やチャットで、名前の横に表示されます。
        </p>

        <div className="mt-3 flex items-center gap-3">
          <Avatar
            name={displayName || "?"}
            emoji={avatarEmoji}
            color={avatarColor}
            url={avatarUrl}
            size={56}
          />
          <p className="text-xs text-ink-text/50">プレビュー</p>
        </div>

        <p className="mt-4 text-xs text-ink-text/50">写真</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label
            className={`rounded-lg border border-paper-line bg-white px-3 py-2 text-sm text-ink-text focus-within:ring-2 focus-within:ring-teal ${
              photoReady && avatarReady ? "cursor-pointer hover:bg-paper-line/30" : "cursor-not-allowed opacity-50"
            }`}
          >
            写真を選ぶ
            <input
              type="file"
              accept="image/*"
              disabled={!photoReady || !avatarReady || uploadingPhoto}
              onChange={handlePickPhoto}
              className="sr-only"
            />
          </label>
          {avatarUrl && (
            <button
              type="button"
              onClick={() => setAvatarUrl(null)}
              className="rounded-lg border border-paper-line px-3 py-2 text-sm text-ink-text/70 hover:bg-paper-line/30"
            >
              写真をやめる
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-ink-text/50">
          端末の写真から選べます。選んだあとに、丸い枠で表示する範囲を決められます。
          {avatarUrl && "「写真をやめる」のあとは「このアイコンで保存」を押してください。"}
        </p>
        {avatarReady && !photoReady && (
          <p className="mt-1 text-xs text-amber-dark">
            写真の保存先がまだ用意されていません(migration_avatar_photo.sql をSupabaseで実行してください)。
          </p>
        )}

        <p className="mt-4 text-xs text-ink-text/50">絵文字</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setAvatarEmoji(null);
              setAvatarUrl(null);
            }}
            aria-pressed={avatarEmoji === null && !avatarUrl}
            className={`flex h-9 items-center justify-center rounded-lg border px-2 text-xs ${
              avatarEmoji === null && !avatarUrl
                ? "border-teal bg-teal-soft text-teal"
                : "border-paper-line bg-white text-ink-text/70"
            }`}
          >
            名前の1文字
          </button>
          {AVATAR_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                setAvatarEmoji(emoji);
                setAvatarUrl(null);
              }}
              aria-pressed={avatarEmoji === emoji && !avatarUrl}
              aria-label={`アイコンを${emoji}にする`}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border text-lg ${
                avatarEmoji === emoji && !avatarUrl
                  ? "border-teal bg-teal-soft"
                  : "border-paper-line bg-white hover:bg-paper-line/30"
              }`}
            >
              {emoji}
            </button>
          ))}
        </div>

        <p className="mt-4 text-xs text-ink-text/50">背景の色</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {AVATAR_COLORS.map((color) => {
            const selected = resolveAvatar(null, avatarColor).color === color;
            return (
              <button
                key={color}
                type="button"
                onClick={() => setAvatarColor(color)}
                aria-pressed={selected}
                aria-label={`背景色 ${color}`}
                className={`h-8 w-8 rounded-full border-2 ${selected ? "border-ink" : "border-transparent"}`}
                style={{ backgroundColor: color }}
              />
            );
          })}
        </div>

        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={handleSaveAvatar}
            disabled={savingAvatar || !avatarDirty || !avatarReady}
            className="rounded-lg bg-amber px-4 py-2 text-sm font-medium text-on-amber transition hover:opacity-90 disabled:opacity-50 cursor-pointer shadow-xs active:scale-95"
          >
            {savingAvatar ? "保存中…" : "このアイコンで保存"}
          </button>
          {avatarMessage && (
            <p className={`text-xs ${avatarMessage.type === "ok" ? "text-teal" : "text-red-700"}`}>
              {avatarMessage.text}
            </p>
          )}
        </div>
        {!avatarReady && (
          <p className="mt-2 text-xs text-amber-dark">
            アイコンの保存先がまだ用意されていません(migration_members.sql をSupabaseで実行してください)。
          </p>
        )}

        {cropFile && (
          <AvatarCropper
            file={cropFile}
            busy={uploadingPhoto}
            error={cropError}
            onCancel={() => setCropFile(null)}
            onConfirm={handleCropConfirm}
          />
        )}
      </div>

      </>
      )}

      {trip && show("appearance") && (
        <div className="border-t border-paper-line pt-6">
          <AppearanceSettings scope="trip" tripId={trip.id} />
        </div>
      )}

      {show("account") && (
      <div className="border-t border-paper-line pt-6">
        <h3 className="font-display text-lg text-ink">ログイン状態</h3>
        <p className="mt-1 text-sm text-ink-text/60">{formatAccountLabel(email)} でログイン中</p>
        <div className="mt-4">
          <button
            onClick={handleLogout}
            className="rounded-lg border border-paper-line px-4 py-2 text-sm text-red-700 hover:bg-red-50"
          >
            ログアウト
          </button>
        </div>
      </div>
      )}
    </div>
  );
}
