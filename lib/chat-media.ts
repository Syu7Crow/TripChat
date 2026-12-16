/**
 * チャットの画像・動画添付まわりの共通処理。
 * 上限の値は sql/migration_chat_media.sql(サーバー側の検証)と必ず揃えること。
 * クライアントの確認は使いやすさのためで、最終的な検証はサーバー(トリガー・バケット設定)が行う。
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const CHAT_MEDIA_BUCKET = "chat-media";
export const MAX_FILES_PER_MESSAGE = 6;
export const MAX_VIDEOS_PER_MESSAGE = 2;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
/** 署名付きURLの有効時間(秒)。閲覧のたびに旅行メンバーかどうかが確認される */
export const SIGNED_URL_TTL = 60 * 60;

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];

export const FILE_INPUT_ACCEPT = [...IMAGE_TYPES, ...VIDEO_TYPES].join(",");

export type ChatAttachment = {
  id: string;
  message_id: string | null;
  trip_id: string;
  storage_path: string;
  kind: "image" | "video";
  mime_type: string;
  size_bytes: number;
  created_at: string;
  expires_at: string;
  deleted_at: string | null;
};

export const ATTACHMENT_COLUMNS =
  "id, message_id, trip_id, storage_path, kind, mime_type, size_bytes, created_at, expires_at, deleted_at";

export function kindOf(mime: string): "image" | "video" | null {
  if (IMAGE_TYPES.includes(mime)) return "image";
  if (VIDEO_TYPES.includes(mime)) return "video";
  return null;
}

/** 保存期限が過ぎた(または削除済み)か。期限後は再生・閲覧させない */
export function isAttachmentExpired(a: Pick<ChatAttachment, "expires_at" | "deleted_at">, now = Date.now()): boolean {
  return a.deleted_at !== null || new Date(a.expires_at).getTime() <= now;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  return `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** 選んだファイルの形式・サイズの確認。問題があれば、利用者向けの理由を返す */
export function validateFile(file: File): string | null {
  const kind = kindOf(file.type);
  if (!kind) return `「${file.name}」は対応していない形式です(画像: JPEG/PNG/WebP/GIF、動画: MP4/MOV/WebM)。`;
  const limit = kind === "image" ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (file.size > limit) {
    return `「${file.name}」は大きすぎます(${kind === "image" ? "画像" : "動画"}は${formatBytes(limit)}まで)。`;
  }
  return null;
}

function extensionFor(mime: string): string {
  switch (mime) {
    case "image/jpeg": return "jpg";
    case "image/png": return "png";
    case "image/webp": return "webp";
    case "image/gif": return "gif";
    case "video/mp4": return "mp4";
    case "video/quicktime": return "mov";
    case "video/webm": return "webm";
    default: return "bin";
  }
}

/** 保存先のパス: {旅行ID}/{ユーザーID}/{ランダム}.{拡張子}(Storageのポリシーがこの形を前提にしている) */
export function buildStoragePath(tripId: string, userId: string, mime: string): string {
  return `${tripId}/${userId}/${crypto.randomUUID()}.${extensionFor(mime)}`;
}

/**
 * 大きな写真を、長辺1920px・WebP/JPEGに縮小する(通信量と保存容量を減らすため)。
 * GIF(アニメーション)や、すでに小さい画像はそのまま返す。失敗したら元のファイルを返す。
 */
export async function prepareImage(file: File): Promise<File> {
  if (file.type === "image/gif" || file.size < 1.2 * 1024 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
    if (!blob || blob.type !== "image/webp" || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".webp", { type: "image/webp" });
  } catch {
    return file;
  }
}

/** 進捗つきでアップロードする(Storage の標準アップロードAPIに、ログイン中のトークンで直接送る) */
export async function uploadWithProgress(
  supabase: SupabaseClient,
  path: string,
  file: File,
  onProgress: (ratio: number) => void
): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("ログインの有効期限が切れました。もう一度ログインしてください。");

  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${CHAT_MEDIA_BUCKET}/${path}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new Error(`アップロードに失敗しました(${xhr.status})。`));
      }
    };
    xhr.onerror = () => reject(new Error("通信に失敗しました。電波の状態を確認してください。"));
    xhr.ontimeout = () => reject(new Error("通信がタイムアウトしました。"));
    xhr.timeout = 5 * 60 * 1000;
    xhr.send(file);
  });
}

/** サーバー側の検証エラー(トリガーの例外名)を、利用者向けの文に直す */
export function describeAttachmentError(message: string | undefined): string {
  const m = message ?? "";
  if (m.includes("IMAGE_TOO_LARGE")) return "画像が大きすぎます。";
  if (m.includes("VIDEO_TOO_LARGE")) return "動画が大きすぎます。";
  if (m.includes("UNSUPPORTED_TYPE")) return "対応していない形式です。";
  if (m.includes("TOO_MANY")) return "1つのメッセージに付けられる数を超えました。";
  if (m.includes("ATTACH_WINDOW_CLOSED")) return "送信から時間が経ったため、追加できません。";
  return "送信できませんでした。";
}
