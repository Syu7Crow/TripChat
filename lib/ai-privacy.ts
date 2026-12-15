/** AIに送信する情報の範囲。設定は旅行ごと・ユーザーごとにサーバー保存する。 */
export type AiPrivacySettings = {
  shareTimeline: boolean;
  shareChat: boolean;
  shareDates: boolean;
  maskNotes: boolean;
};

/** 初回は共有を最小限にする。明示的にONにした情報だけAIへ渡す。 */
export const DEFAULT_AI_PRIVACY_SETTINGS: AiPrivacySettings = {
  shareTimeline: false,
  shareChat: false,
  shareDates: false,
  maskNotes: true,
};

function normalize(value: unknown): AiPrivacySettings {
  if (!value || typeof value !== "object") return DEFAULT_AI_PRIVACY_SETTINGS;
  const v = value as Record<string, unknown>;
  return {
    shareTimeline: v.shareTimeline === true,
    shareChat: v.shareChat === true,
    shareDates: v.shareDates === true,
    maskNotes: v.maskNotes !== false,
  };
}

export async function loadAiPrivacySettings(tripId: string): Promise<AiPrivacySettings> {
  const response = await fetch(`/api/ai/privacy?tripId=${encodeURIComponent(tripId)}`, {
    method: "GET",
    cache: "no-store",
  });
  if (!response.ok) throw new Error("AIプライバシー設定を読み込めませんでした。");
  const data = await response.json();
  return normalize(data.settings);
}

export async function saveAiPrivacySettings(
  tripId: string,
  settings: AiPrivacySettings
): Promise<void> {
  const response = await fetch("/api/ai/privacy", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tripId, settings }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.error || "AIプライバシー設定を保存できませんでした。");
  }
}
