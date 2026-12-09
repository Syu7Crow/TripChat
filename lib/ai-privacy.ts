/**
 * AIアシスタント(Gemini)に送信する情報のプライバシー・セキュリティ設定。
 * ユーザー自身が出力(送信)する情報の範囲を自由にコントロールできます。
 */

export type AiPrivacySettings = {
  /** タイムラインの予定（スポット名・時間）を送信するか */
  shareTimeline: boolean;
  /** 直近のグループチャット会話ログを送信するか */
  shareChat: boolean;
  /** 旅行の日程（開始日・終了日）を送信するか */
  shareDates: boolean;
  /** 予定のメモ欄（個人情報や持ち物等の自由記述）を秘匿・除外するか */
  maskNotes: boolean;
};

export const DEFAULT_AI_PRIVACY_SETTINGS: AiPrivacySettings = {
  shareTimeline: true,
  shareChat: true,
  shareDates: true,
  maskNotes: false,
};

const STORAGE_PREFIX = "tripchat:ai_privacy:";

export function loadAiPrivacySettings(tripId: string): AiPrivacySettings {
  if (typeof window === "undefined") return DEFAULT_AI_PRIVACY_SETTINGS;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${tripId}`);
    if (!raw) return DEFAULT_AI_PRIVACY_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      shareTimeline: parsed.shareTimeline ?? true,
      shareChat: parsed.shareChat ?? true,
      shareDates: parsed.shareDates ?? true,
      maskNotes: parsed.maskNotes ?? false,
    };
  } catch {
    return DEFAULT_AI_PRIVACY_SETTINGS;
  }
}

export function saveAiPrivacySettings(tripId: string, settings: AiPrivacySettings): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${tripId}`, JSON.stringify(settings));
  } catch (e) {
    console.error("Failed to save AI privacy settings", e);
  }
}
