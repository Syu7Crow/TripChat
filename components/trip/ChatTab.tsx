"use client";

import Icon from "@/components/ui/Icon";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseUser } from "@/lib/supabase/useUser";
import type { TimelineItem, TripInfo } from "@/lib/trip-utils";
import Avatar from "./Avatar";
import ChatAttachments from "./ChatAttachments";
import {
  ATTACHMENT_COLUMNS,
  CHAT_MEDIA_BUCKET,
  FILE_INPUT_ACCEPT,
  MAX_FILES_PER_MESSAGE,
  MAX_VIDEOS_PER_MESSAGE,
  SIGNED_URL_TTL,
  buildStoragePath,
  describeAttachmentError,
  isAttachmentExpired,
  kindOf,
  prepareImage,
  uploadWithProgress,
  validateFile,
  type ChatAttachment,
} from "@/lib/chat-media";
import AiConsultScreen from "./AiConsultScreen";
import PlaceCheckInfo, { SkippedNotice } from "./PlaceCheckInfo";
import { isDuplicate } from "@/lib/place-verify";
import { canRegister, sanitizeSuggestedItems, webSearchUrl, type AiPayload, type AiSuggestedItem } from "@/lib/ai-chat";

type Message = {
  id: string;
  trip_id: string;
  user_id: string;
  body: string;
  created_at: string;
};

type Member = {
  user_id: string;
  display_name: string;
  avatar_emoji?: string | null;
  avatar_color?: string | null;
  avatar_url?: string | null;
};

const AI_PREFIX = "[TRIPCHAT_AI]:";

/** 送信前の添付(プレビュー表示用) */
type PendingFile = { id: string; file: File; kind: "image" | "video"; previewUrl: string };
/** 送信中・失敗した添付 */
type UploadItem = PendingFile & {
  status: "queued" | "uploading" | "done" | "error";
  progress: number;
  error?: string;
};
type UploadBatch = { messageId: string; files: UploadItem[] };

/** 1回に読み込むメッセージ数(新しい方から) */
const PAGE_SIZE = 100;
/** 最下部から、この距離(px)以内なら「最新を見ている」とみなして新着に追従する */
const NEAR_BOTTOM_PX = 80;

function cleanDisplayMessage(text: string): string {
  if (!text) return "";
  let clean = text.trim();

  // [TRIPCHAT_AI]: プレフィックスの除去
  if (clean.includes("[TRIPCHAT_AI]")) {
    clean = clean.replace(/\[TRIPCHAT_AI\]:?\s*/g, "");
  }

  // もし {"message": "..."} のようなJSON文字列がそのまま入っていたら抽出
  if (clean.startsWith("{") && clean.endsWith("}")) {
    try {
      const obj = JSON.parse(clean);
      if (typeof obj.message === "string") {
        return cleanDisplayMessage(obj.message);
      }
    } catch {}
  }

  // ```json ... ``` コードブロック記法が残っていたら除去
  clean = clean.replace(/```(?:json)?\s*([\s\S]*?)\s*```/gi, "$1");

  return clean.trim();
}

/** JSONから、質問との紐付け情報だけを取り出す */
function readAiLink(parsed: unknown): Pick<AiPayload, "replyTo" | "outdated"> {
  const obj = (parsed ?? {}) as { replyTo?: unknown; outdated?: unknown };
  return {
    ...(typeof obj.replyTo === "string" && obj.replyTo ? { replyTo: obj.replyTo } : {}),
    ...(obj.outdated === true ? { outdated: true } : {}),
  };
}

/** AIの回答を trip_messages.body に保存する形(接頭辞 + JSON)にする */
function serializeAiBody(payload: AiPayload): string {
  return `${AI_PREFIX}${JSON.stringify(payload)}`;
}

function parseAiMessage(body: string): AiPayload | null {
  if (!body) return null;
  const trimmed = body.trim();

  // [TRIPCHAT_AI] または [TRIPCHAT_AI]: で始まる、または含まれているかを検出
  const isAi = trimmed.startsWith(AI_PREFIX) || trimmed.includes("[TRIPCHAT_AI]");
  if (!isAi) return null;

  // プレフィックスを取り除く
  let raw = trimmed;
  if (raw.startsWith(AI_PREFIX)) {
    raw = raw.slice(AI_PREFIX.length).trim();
  } else {
    const idx = raw.indexOf("[TRIPCHAT_AI]");
    raw = raw.slice(idx + "[TRIPCHAT_AI]".length).replace(/^:\s*/, "").trim();
  }

  // 1. JSONパースを試みる
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const rawMsg = typeof parsed.message === "string" ? parsed.message : JSON.stringify(parsed.message || "");
      const items = sanitizeSuggestedItems(parsed.suggestedItems);
      return {
        message: cleanDisplayMessage(rawMsg),
        suggestedItems: items,
        ...readAiLink(parsed),
      };
    }
  } catch {}

  // 2. { ... } の抽出を試みる
  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    try {
      const jsonSnippet = raw.slice(firstBrace, lastBrace + 1);
      const parsed = JSON.parse(jsonSnippet);
      if (parsed && typeof parsed === "object") {
        const rawMsg = typeof parsed.message === "string" ? parsed.message : "";
        const items = sanitizeSuggestedItems(parsed.suggestedItems);
        return {
          message: cleanDisplayMessage(rawMsg || raw),
          suggestedItems: items,
          ...readAiLink(parsed),
        };
      }
    } catch {}
  }

  // 3. 正規表現で message の中身を抽出
  const msgMatch = raw.match(/"message"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
  if (msgMatch) {
    try {
      const unescaped = JSON.parse(`"${msgMatch[1]}"`);
      return {
        message: cleanDisplayMessage(unescaped),
        suggestedItems: [],
      };
    } catch {}
  }

  // 4. パースできなくても、AIメッセージであることは確定しているため、
  // 決して null にせず、AIメッセージとして安全にテキストを表示する！
  return {
    message: cleanDisplayMessage(raw),
    suggestedItems: [],
  };
}

export default function ChatTab({
  tripId,
  members,
  trip,
  onSpotsUpdated,
}: {
  tripId: string;
  members: Member[];
  trip?: TripInfo | null;
  timelineItems?: TimelineItem[];
  onTimelineUpdated?: () => void;
  onSpotsUpdated?: () => Promise<void>;
}) {
  const supabase = createClient();
  const { userId } = useSupabaseUser();

  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [showAiMenu, setShowAiMenu] = useState(false);
  const [showAiScreen, setShowAiScreen] = useState(false);
  const [applyNotice, setApplyNotice] = useState<{ id: string; text: string } | null>(null);
  const [applyingPlanId, setApplyingPlanId] = useState<string | null>(null);
  // AIの呼び出しやタイムライン反映に失敗したときの理由。retryQuery があれば「もう一度」で再試行できる
  const [aiError, setAiError] = useState<{ message: string; retryQuery?: string; retryReplyTo?: string } | null>(null);

  // メッセージ編集・削除
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // 画像・動画の添付
  const [attachments, setAttachments] = useState<Record<string, ChatAttachment[]>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const urlExpiryRef = useRef<Record<string, number>>({});
  const attachmentsRef = useRef(attachments);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [pickError, setPickError] = useState<string | null>(null);
  const [batches, setBatches] = useState<UploadBatch[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);
  useEffect(() => {
    const previews = previewUrlsRef.current;
    return () => previews.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  // 古いメッセージの読み込み・新着通知
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [newBelow, setNewBelow] = useState(0);

  // スクロール制御(最新を見ている間だけ新着に追従し、過去を読んでいる間は動かさない)
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const initialScrollDoneRef = useRef(false);
  const lastMessageIdRef = useRef<string | null>(null);
  const pendingRestoreRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const userIdRef = useRef<string | null>(null);
  useEffect(() => {
    userIdRef.current = userId;
  }, [userId]);

  /** 閲覧できる添付に、署名付きURLを用意する(期限が近いものは取り直す)。期限切れ・削除済みには発行しない */
  const signAttachments = useCallback(async (list: ChatAttachment[]) => {
    const now = Date.now();
    const need = list.filter(
      (a) => !isAttachmentExpired(a, now) && (urlExpiryRef.current[a.storage_path] ?? 0) < now + 15 * 60 * 1000
    );
    if (need.length === 0) return;
    const { data } = await supabase.storage
      .from(CHAT_MEDIA_BUCKET)
      .createSignedUrls(need.map((a) => a.storage_path), SIGNED_URL_TTL);
    if (!data) return;
    const next: Record<string, string> = {};
    for (const row of data) {
      if (row.signedUrl && row.path) {
        next[row.path] = row.signedUrl;
        urlExpiryRef.current[row.path] = now + SIGNED_URL_TTL * 1000;
      }
    }
    setUrls((prev) => ({ ...prev, ...next }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addAttachment = useCallback((row: ChatAttachment) => {
    if (!row.message_id) return;
    const messageId = row.message_id;
    setAttachments((prev) => {
      const current = prev[messageId] ?? [];
      const exists = current.some((a) => a.id === row.id);
      return {
        ...prev,
        [messageId]: exists ? current.map((a) => (a.id === row.id ? row : a)) : [...current, row],
      };
    });
    void signAttachments([row]);
  }, [signAttachments]);

  /** 読み込んだメッセージの添付を取得する */
  const loadAttachmentsFor = useCallback(async (messageIds: string[]) => {
    if (messageIds.length === 0) return;
    const { data } = await supabase
      .from("trip_message_attachments")
      .select(ATTACHMENT_COLUMNS)
      .in("message_id", messageIds);
    const rows = (data ?? []) as ChatAttachment[];
    if (rows.length === 0) return;
    setAttachments((prev) => {
      const next = { ...prev };
      for (const row of rows) {
        if (!row.message_id) continue;
        const current = next[row.message_id] ?? [];
        next[row.message_id] = current.some((a) => a.id === row.id)
          ? current.map((a) => (a.id === row.id ? row : a))
          : [...current, row];
      }
      return next;
    });
    void signAttachments(rows);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signAttachments]);

  // 新しい方から PAGE_SIZE 件を読む(古い順に並べ直して表示)。最初から古い順に200件読むと、新しい発言が欠けるため
  const loadMessages = useCallback(async (initial = true) => {
    if (initial) setLoading(true);
    const { data } = await supabase
      .from("trip_messages")
      .select("id, trip_id, user_id, body, created_at")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    const rows = ((data ?? []) as Message[]).reverse();
    setMessages(rows);
    setHasMore(rows.length >= PAGE_SIZE);
    setLoading(false);
    void loadAttachmentsFor(rows.map((m) => m.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId, loadAttachmentsFor]);

  /** さらに古いメッセージを読み込む。表示位置は動かさない(上に足された分だけスクロール位置を補正する) */
  async function loadOlder() {
    if (loadingOlder || !hasMore || messages.length === 0) return;
    setLoadingOlder(true);
    const { data, error } = await supabase
      .from("trip_messages")
      .select("id, trip_id, user_id, body, created_at")
      .eq("trip_id", tripId)
      .lt("created_at", messages[0].created_at)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    if (error) {
      setLoadingOlder(false);
      setAiError({ message: "過去のメッセージを読み込めませんでした。もう一度お試しください。" });
      return;
    }
    const older = ((data ?? []) as Message[]).reverse();
    const el = scrollRef.current;
    if (el) pendingRestoreRef.current = { prevHeight: el.scrollHeight, prevTop: el.scrollTop };
    setMessages((prev) => {
      const known = new Set(prev.map((m) => m.id));
      return [...older.filter((m) => !known.has(m.id)), ...prev];
    });
    setHasMore(older.length >= PAGE_SIZE);
    setLoadingOlder(false);
    void loadAttachmentsFor(older.map((m) => m.id));
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 初回読み込みのため意図的
    loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    const channel = supabase
      .channel(`chat-${tripId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "trip_messages", filter: `trip_id=eq.${tripId}` },
        (payload) => {
          const row = payload.new as Message;
          setMessages((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row]));
          // 過去を読んでいる最中に他の人のメッセージが来たら、動かさずに「新着」を知らせる
          if (!stickToBottomRef.current && row.user_id !== userIdRef.current) {
            setNewBelow((n) => n + 1);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "trip_messages", filter: `trip_id=eq.${tripId}` },
        (payload) => {
          const row = payload.new as Message;
          setMessages((prev) => prev.map((m) => (m.id === row.id ? row : m)));
        }
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "trip_messages", filter: `trip_id=eq.${tripId}` },
        (payload) => {
          const oldRow = payload.old as { id?: string };
          if (oldRow?.id) {
            setMessages((prev) => prev.filter((m) => m.id !== oldRow.id));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "trip_message_attachments", filter: `trip_id=eq.${tripId}` },
        (payload) => addAttachment(payload.new as ChatAttachment)
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "trip_message_attachments", filter: `trip_id=eq.${tripId}` },
        // 期限切れの削除(deleted_at)を、開いたままの画面にも反映する
        (payload) => addAttachment(payload.new as ChatAttachment)
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

  /** この質問(messageId)に紐付いた、自分が投稿したAIの回答。他の人の投稿は変更できないので対象にしない */
  function linkedAiReplies(messageId: string) {
    return messages.filter((m) => {
      if (m.user_id !== userId) return false;
      return parseAiMessage(m.body)?.replyTo === messageId;
    });
  }

  async function handleDeleteMessage(messageId: string) {
    const linked = linkedAiReplies(messageId);
    const ok = confirm(
      linked.length > 0
        ? `この質問を削除します。この質問に対するAIの回答(${linked.length}件)も一緒に削除され、グループ全員のチャットから消えます。よろしいですか？`
        : (attachments[messageId]?.length ?? 0) > 0
          ? "このメッセージを削除しますか？添付された画像・動画も削除されます。"
          : "このメッセージを削除しますか？"
    );
    if (!ok) return;

    const ids = [messageId, ...linked.map((m) => m.id)];
    setMessages((prev) => prev.filter((m) => !ids.includes(m.id)));

    // 添付の実ファイルも消す(メッセージを消すと、期限を待たずに見られなくなるため)
    const ownFiles = (attachments[messageId] ?? []).filter((a) => !a.deleted_at).map((a) => a.storage_path);
    if (ownFiles.length > 0) {
      await supabase.storage.from(CHAT_MEDIA_BUCKET).remove(ownFiles);
    }

    // 先に回答を消す。ここで失敗したら質問は残し、回答だけ消えたり質問だけ消えたりしないようにする
    if (linked.length > 0) {
      const { error: replyError } = await supabase
        .from("trip_messages")
        .delete()
        .in("id", linked.map((m) => m.id));
      if (replyError) {
        alert("AIの回答を削除できませんでした。質問は削除していません: " + replyError.message);
        void loadMessages(false);
        return;
      }
    }
    const { error } = await supabase.from("trip_messages").delete().eq("id", messageId);
    if (error) {
      alert("メッセージを削除できませんでした: " + error.message);
      void loadMessages(false);
    }
  }

  function handleStartEdit(messageId: string, currentText: string) {
    setEditingMessageId(messageId);
    setEditingText(currentText);
  }

  async function handleSaveEdit(messageId: string) {
    const trimmed = editingText.trim();
    if (!trimmed || savingEdit) return;
    const original = messages.find((m) => m.id === messageId);
    if (!original || trimmed === original.body.trim()) {
      setEditingMessageId(null);
      return;
    }

    // AIへの質問なら、編集後の質問に答え直す。グループ全員に新しい回答が表示されるので先に確認する
    const linked = linkedAiReplies(messageId).filter((m) => !parseAiMessage(m.body)?.outdated);
    if (linked.length > 0) {
      const ok = confirm(
        "このメッセージはAIへの質問です。編集すると、AIが新しい回答をチャットに投稿します。以前の回答は「編集前の質問への回答」として残ります。よろしいですか？"
      );
      if (!ok) return;
    }

    setSavingEdit(true);
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, body: trimmed } : m)));
    setEditingMessageId(null);
    const { error } = await supabase.from("trip_messages").update({ body: trimmed }).eq("id", messageId);
    if (error) {
      setSavingEdit(false);
      alert("メッセージの更新に失敗しました: " + error.message);
      void loadMessages(false);
      return;
    }

    if (linked.length > 0) {
      // 古い回答に印を付ける(消さずに残す)。失敗しても新しい回答は続けて投稿する
      let markFailed = false;
      for (const reply of linked) {
        const payload = parseAiMessage(reply.body);
        if (!payload) continue;
        const nextBody = serializeAiBody({ ...payload, outdated: true });
        setMessages((prev) => prev.map((m) => (m.id === reply.id ? { ...m, body: nextBody } : m)));
        const { error: markError } = await supabase.from("trip_messages").update({ body: nextBody }).eq("id", reply.id);
        if (markError) markFailed = true;
      }
      if (markFailed) {
        setAiError({ message: "以前のAIの回答に「編集前」の印を付けられませんでした。新しい回答は続けて投稿します。" });
      }
      setSavingEdit(false);
      await callAiAssistant(trimmed.replace(/@ai/gi, "").trim() || trimmed, messageId);
      return;
    }
    setSavingEdit(false);
  }

  // スクロール位置の制御。DOMの操作だけを行い、状態は変えない
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || loading) return;

    // 古いメッセージを上に足したときは、見ていた位置がずれないよう補正する
    if (pendingRestoreRef.current) {
      const { prevHeight, prevTop } = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      el.scrollTop = el.scrollHeight - prevHeight + prevTop;
      return;
    }

    const last = messages[messages.length - 1];
    const lastId = last?.id ?? null;

    // 開いた直後は、アニメーションなしで一気に最新の位置へ(全履歴をなぞるスクロールをしない)
    if (!initialScrollDoneRef.current) {
      el.scrollTop = el.scrollHeight;
      initialScrollDoneRef.current = true;
      lastMessageIdRef.current = lastId;
      stickToBottomRef.current = true;
      return;
    }

    const appended = lastId !== lastMessageIdRef.current;
    lastMessageIdRef.current = lastId;

    // 最新を見ている間、または自分が送った(AIに聞いた)ときだけ最下部へ。過去を読んでいる間は動かさない
    if ((appended && (stickToBottomRef.current || last?.user_id === userId)) || (!appended && aiThinking && stickToBottomRef.current)) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      stickToBottomRef.current = true;
    }
  }, [messages, loading, aiThinking, userId]);

  // 署名付きURLの期限が切れる前に取り直す。期限が過ぎた添付の画面表示も、ここで切り替える
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      void signAttachments(Object.values(attachmentsRef.current).flat());
      setNow(Date.now());
    }, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [signAttachments]);

  // 送信中に閉じようとしたら確認する(途中で閉じると添付が届かないため)
  const uploading = batches.some((b) => b.files.some((f) => f.status === "uploading"));
  useEffect(() => {
    if (!uploading) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [uploading]);

  // 添付が届いて高さが増えたときも、最新を見ている間は下に合わせる
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && initialScrollDoneRef.current && stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [attachments, batches.length]);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    stickToBottomRef.current = nearBottom;
    if (nearBottom) setNewBelow(0);
  }

  function scrollToLatest() {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    stickToBottomRef.current = true;
    setNewBelow(0);
  }

  function memberName(id: string) {
    return members.find((m) => m.user_id === id)?.display_name ?? "元メンバー";
  }

  /** 自分が投稿した行を、リアルタイム通知を待たずに表示する(後から通知が来てもIDで重複を防ぐ) */
  function appendMessage(row: Message) {
    setMessages((prev) => (prev.some((m) => m.id === row.id) ? prev : [...prev, row]));
  }

  // AIに相談して返答を受け取る。旅行情報・共有設定はサーバー側で取得・判定する。
  /** AIに質問して回答を受け取る(チャットへの保存はしない)。失敗したら Error を投げる */
  async function requestAiAnswer(userQuery: string): Promise<AiPayload> {
    let res: Response;
    try {
      res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripId, userMessage: userQuery }),
      });
    } catch {
      throw new Error("通信に失敗しました。電波の状態を確認して、もう一度お試しください。");
    }

    const aiResponse = await res.json().catch(() => null);
    if (!res.ok || !aiResponse || typeof aiResponse.message !== "string") {
      throw new Error(aiResponse?.error ?? "AIの呼び出しに失敗しました。時間をおいてもう一度お試しください。");
    }
    return {
      message: aiResponse.message,
      suggestedItems: sanitizeSuggestedItems(aiResponse.suggestedItems),
    };
  }

  /** AIの回答をチャットに保存して、グループ全員に共有する */
  async function postAiPayload(payload: AiPayload, replyTo?: string) {
    const { data, error: insertError } = await supabase.from("trip_messages").insert({
      trip_id: tripId,
      user_id: userId,
      body: serializeAiBody(replyTo ? { ...payload, replyTo } : payload),
    }).select("id, trip_id, user_id, body, created_at").single();
    if (insertError || !data) {
      throw new Error("AIの返答をチャットに保存できませんでした。もう一度お試しください。");
    }
    appendMessage(data as Message);
  }

  async function callAiAssistant(userQuery: string, questionMessageId?: string) {
    setAiThinking(true);
    setAiError(null);
    try {
      const payload = await requestAiAnswer(userQuery);
      await postAiPayload(payload, questionMessageId);
    } catch (err) {
      console.error(err);
      setAiError({
        message: err instanceof Error ? err.message : "AIからの応答の取得に失敗しました。",
        retryQuery: userQuery,
        retryReplyTo: questionMessageId,
      });
    } finally {
      setAiThinking(false);
    }
  }

  // ---------- 画像・動画の添付 ----------

  function discardPending(id: string) {
    setPending((prev) => prev.filter((p) => p.id !== id));
  }

  async function handlePickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // 同じファイルをもう一度選べるようにする
    if (files.length === 0) return;
    setPickError(null);

    const problems: string[] = [];
    const accepted: PendingFile[] = [];
    let count = pending.length;
    let videos = pending.filter((p) => p.kind === "video").length;

    for (const original of files) {
      const kind = kindOf(original.type);
      if (count >= MAX_FILES_PER_MESSAGE) {
        problems.push(`1回に送れるのは${MAX_FILES_PER_MESSAGE}点までです。`);
        break;
      }
      if (kind === "video" && videos >= MAX_VIDEOS_PER_MESSAGE) {
        problems.push(`動画は1回に${MAX_VIDEOS_PER_MESSAGE}本までです。`);
        continue;
      }
      // 大きな写真は縮小してから確認する(縮小後のサイズで判定)
      const file = kind === "image" ? await prepareImage(original) : original;
      const problem = validateFile(file);
      if (problem) {
        problems.push(problem);
        continue;
      }
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.add(previewUrl);
      accepted.push({ id: crypto.randomUUID(), file, kind: kindOf(file.type)!, previewUrl });
      count++;
      if (kind === "video") videos++;
    }

    if (accepted.length > 0) setPending((prev) => [...prev, ...accepted]);
    if (problems.length > 0) setPickError(problems.join("\n"));
  }

  function patchItem(messageId: string, itemId: string, patch: Partial<UploadItem>) {
    setBatches((prev) =>
      prev.map((b) =>
        b.messageId === messageId
          ? { ...b, files: b.files.map((f) => (f.id === itemId ? { ...f, ...patch } : f)) }
          : b
      )
    );
  }

  /** 添付を順にアップロードし、成功したものから添付として登録する。失敗したものは再送できるよう残す */
  async function uploadItems(messageId: string, items: UploadItem[]) {
    if (!userId) return;
    for (const item of items) {
      if (item.status === "done") continue;
      patchItem(messageId, item.id, { status: "uploading", progress: 0, error: undefined });
      const path = buildStoragePath(tripId, userId, item.file.type);
      try {
        await uploadWithProgress(supabase, path, item.file, (ratio) =>
          patchItem(messageId, item.id, { progress: ratio })
        );
        const { error } = await supabase
          .from("trip_message_attachments")
          .insert({ message_id: messageId, trip_id: tripId, storage_path: path });
        if (error) {
          // 登録できなかったファイルが残らないよう、アップロード済みの実ファイルを消す
          await supabase.storage.from(CHAT_MEDIA_BUCKET).remove([path]);
          throw new Error(describeAttachmentError(error.message));
        }
        patchItem(messageId, item.id, { status: "done", progress: 1 });
      } catch (err) {
        patchItem(messageId, item.id, {
          status: "error",
          error: err instanceof Error ? err.message : "送信できませんでした。",
        });
      }
    }
    // すべて成功したら、送信中の表示を片付ける
    setBatches((prev) => prev.filter((b) => !(b.messageId === messageId && b.files.every((f) => f.status === "done"))));
  }

  function retryBatch(batch: UploadBatch) {
    void uploadItems(batch.messageId, batch.files.filter((f) => f.status === "error"));
  }

  /** 失敗した添付を取りやめる。本文も無く、届いた添付も無い空のメッセージは一緒に消す */
  async function cancelBatch(batch: UploadBatch) {
    setBatches((prev) => prev.filter((b) => b.messageId !== batch.messageId));
    const hasDelivered = (attachments[batch.messageId]?.length ?? 0) > 0;
    const message = messages.find((m) => m.id === batch.messageId);
    if (!hasDelivered && !message?.body.trim()) {
      setMessages((prev) => prev.filter((m) => m.id !== batch.messageId));
      await supabase.from("trip_messages").delete().eq("id", batch.messageId);
    }
  }

  // 通常メッセージ送信またはAI呼び出し
  async function handleSend(e: React.FormEvent, forceAi = false) {
    e.preventDefault();
    const body = text.trim();
    const files = pending;
    if ((!body && files.length === 0) || !userId || sending) return;

    setSending(true);
    setText("");

    // 1. まずユーザー自身のメッセージをチャットに投稿(AIの回答と紐付けるため、IDを受け取る)
    const { data: posted, error } = await supabase
      .from("trip_messages")
      .insert({
        trip_id: tripId,
        user_id: userId,
        body,
      })
      .select("id, trip_id, user_id, body, created_at")
      .single();
    setSending(false);
    if (posted) appendMessage(posted as Message);

    if (error || !posted) {
      setText(body); // 送れなかった内容は消さずに戻す
      alert("メッセージの送信に失敗しました。");
      return;
    }

    // 添付があれば、メッセージを作ったあとにアップロードする(進捗と再送は送信中の表示で扱う)
    if (files.length > 0) {
      const items: UploadItem[] = files.map((f) => ({ ...f, status: "queued", progress: 0 }));
      setPending([]);
      setPickError(null);
      setBatches((prev) => [...prev, { messageId: posted.id, files: items }]);
      void uploadItems(posted.id, items);
      return;
    }

    // 2. AI呼び出し判定（「AIに聞く」ボタン、または @ai / @AI が含まれる場合）
    const isAiQuery = forceAi || /@ai/i.test(body);
    if (isAiQuery) {
      const cleanQuery = body.replace(/@ai/gi, "").trim() || body;
      await callAiAssistant(cleanQuery, posted.id);
    }
  }

  // クイック相談ボタンを押した時
  async function handleQuickAiPrompt(promptText: string) {
    if (!userId || sending || aiThinking) return;
    setSending(true);

    // 質問を投稿
    const { data: posted } = await supabase
      .from("trip_messages")
      .insert({
        trip_id: tripId,
        user_id: userId,
        body: promptText,
      })
      .select("id, trip_id, user_id, body, created_at")
      .single();
    setSending(false);
    if (posted) appendMessage(posted as Message);

    // AIを即時呼び出し
    await callAiAssistant(promptText, posted?.id);
  }

  // 確認できた場所だけを「候補スポット」に登録する(確定予定には入れない)
  async function handleApplySuggestedItems(messageId: string, items: AiSuggestedItem[]) {
    setApplyingPlanId(messageId);
    setAiError(null);
    setApplyNotice(null);
    let added = 0;
    let skipped = 0;
    try {
      const { data, error } = await supabase.from("spots").select("title,lat,lng,memo").eq("trip_id", tripId);
      const { data: auth } = await supabase.auth.getUser();
      if (error || !auth.user) throw error ?? new Error("not signed in");
      const known = [...(data ?? [])];
      for (const { title, check, category } of items) {
        if (!canRegister(check) || check?.lat == null || check.lng == null) continue;
        const here = { lat: check.lat, lng: check.lng };
        const osmTag = check.osmId ? `OSM:${check.osmId}` : "";
        const sameOsm = !!osmTag && known.some((s) => s.memo?.split(" / ").includes(osmTag));
        if (sameOsm || isDuplicate(known, title, here)) {
          skipped++;
          continue;
        }
        const { error: insertError } = await supabase.from("spots").insert({
          trip_id: tripId, title, category: category ?? "other", url: check.website ?? webSearchUrl(title, check.address ?? check.areaLabel),
          memo: [check.categoryLabel && `種類: ${check.categoryLabel}`, check.address, ...check.reasons, osmTag].filter(Boolean).join(" / "),
          ...here, status: "candidate", added_by: auth.user.id,
        });
        if (insertError) throw insertError;
        known.push({ title, ...here, memo: osmTag });
        added++;
      }
      setApplyNotice({ id: messageId, text: `${added}件を候補に追加しました${skipped ? `(${skipped}件は登録済み)` : ""}` });
    } catch (err) {
      console.error(err);
      const detail = (err as { message?: string })?.message;
      setAiError({ message: `候補への登録に失敗しました。${detail ? `(${detail})` : ""}` });
    } finally {
      if (added) await onSpotsUpdated?.();
      setApplyingPlanId(null);
    }
  }

  return (
    <div className="relative flex h-full w-full flex-col rounded-none md:rounded-2xl border-0 md:border border-paper-line bg-white/70 shadow-xs overflow-hidden">
      {/* AI相談の独立画面(チャットの状態はそのまま残し、上に重ねて表示する) */}
      {showAiScreen && (
        <div className="absolute inset-0 z-20">
          <AiConsultScreen
            onBack={() => setShowAiScreen(false)}
            onAsk={requestAiAnswer}
            onShare={postAiPayload}
          />
        </div>
      )}

      {/* チャットの見出し: メンバー数とAI相談への入口 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-paper-line bg-white/60 px-3 py-1.5">
        <p className="text-xs text-ink-text/60">メンバー{members.length}人</p>
        <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setShowAiMenu((v) => !v)}
          aria-expanded={showAiMenu}
          title="AI相談メニューを開く"
          className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition cursor-pointer ${
            showAiMenu
              ? "border-teal bg-teal-soft text-teal"
              : "border-paper-line bg-white text-ink-text/75 hover:border-teal"
          }`}
        >
          AI補助
        </button>
        <button
          type="button"
          onClick={() => setShowAiScreen(true)}
          className="min-h-[44px] rounded-xl border border-teal/40 bg-teal-soft/50 px-3 text-xs font-semibold text-teal transition hover:bg-teal-soft cursor-pointer"
        >
          <Icon name="search" className="mr-1 inline h-4 w-4 align-[-3px]" />AI相談
        </button>
        </div>
      </div>

      {/* チャット履歴表示エリア: 画面全体のスクロールを防ぎ、ここだけがスクロールする */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 space-y-3 sm:space-y-4 overflow-y-auto p-3 sm:p-4 overscroll-contain"
        style={{ overflowAnchor: "none" }}
      >
        {loading && <p className="text-sm text-ink-text/50">読み込み中…</p>}
        {!loading && hasMore && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={loadOlder}
              disabled={loadingOlder}
              className="min-h-[40px] rounded-full border border-paper-line bg-white px-4 text-xs font-medium text-ink-text/70 transition hover:border-teal disabled:opacity-50 cursor-pointer"
            >
              {loadingOlder ? "読み込み中…" : "過去のメッセージを表示"}
            </button>
          </div>
        )}
        {!loading && messages.length === 0 && (
          <div className="rounded-xl border border-dashed border-paper-line p-5 sm:p-6 text-center text-sm text-ink-text/60">
            <p className="font-medium text-ink">まだメッセージはありません</p>
            <p className="mt-1 text-xs">メンバー同士の雑談はもちろん、下のボタンからAIに旅行プランや代案を相談できます。</p>
          </div>
        )}

        {messages.map((m) => {
          const aiPayload = parseAiMessage(m.body);
          const mine = m.user_id === userId;

          // AIメッセージのレンダリング
          if (aiPayload) {
            const isApplying = applyingPlanId === m.id;
            const outdated = aiPayload.outdated === true;
            // 答えている質問が画面にあれば、冒頭を引用して「どの質問への回答か」を分かるようにする
            const question = aiPayload.replyTo ? messages.find((q) => q.id === aiPayload.replyTo) : undefined;
            const questionExcerpt = question ? question.body.replace(/\s+/g, " ").trim().slice(0, 40) : null;

            return (
              <div key={m.id} className="flex justify-start">
                <div className={`max-w-[94%] sm:max-w-[85%] rounded-2xl border border-teal/30 bg-teal-soft/20 p-3 sm:p-4 text-sm text-ink-text shadow-xs ${outdated ? "opacity-70" : ""}`}>
                  <div className="mb-2 flex items-center gap-1.5 font-medium text-teal">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal text-[11px] text-on-teal">
                      AI
                    </span>
                    <span className="font-semibold text-xs sm:text-sm">Tripchat AI</span>
                    <span className="text-[10px] text-teal/70">アシスタント</span>
                  </div>

                  {(outdated || questionExcerpt) && (
                    <p className="mb-2 rounded-lg bg-white/70 px-2 py-1 text-[11px] leading-snug text-ink-text/70">
                      {outdated && <span className="mr-1 font-semibold text-amber-dark">編集前の質問への回答</span>}
                      {questionExcerpt && <span>質問: {questionExcerpt}{question && question.body.trim().length > 40 ? "…" : ""}</span>}
                    </p>
                  )}

                  <p className="whitespace-pre-wrap leading-relaxed text-xs sm:text-sm">{aiPayload.message}</p>

                  {/* 提案された予定リストとタイムライン反映ボタン */}
                  {aiPayload.suggestedItems && aiPayload.suggestedItems.length > 0 && (
                    <div className="mt-3 rounded-xl border border-teal/20 bg-white/90 p-2.5 sm:p-3">
                      <p className="text-xs font-semibold text-teal-dark">提案されたスケジュール案（詳細）</p>
                      <SkippedNotice items={aiPayload.suggestedItems} />
                      <ul className="mt-2 space-y-2 text-xs">
                        {aiPayload.suggestedItems.map((item, idx) => (
                          <li
                            key={idx}
                            className="rounded-lg bg-teal/5 border border-teal/15 p-2 sm:p-2.5 text-ink-text"
                          >
                            <div className="flex items-center gap-1.5 font-medium">
                              <span className="shrink-0 rounded bg-teal/15 px-1.5 py-0.5 font-mono text-[10px] sm:text-[11px] text-teal font-bold">
                                {item.day_number}日目 {item.start_time ? item.start_time.slice(0, 5) : ""}
                              </span>
                              <span className="font-bold text-xs sm:text-sm text-ink break-words">
                                {item.title}
                              </span>
                            </div>
                            <PlaceCheckInfo check={item.check} name={item.title} />
                            {canRegister(item.check) && !outdated && (
                              <button type="button" disabled={isApplying} onClick={() => handleApplySuggestedItems(m.id, [item])}
                                className="mt-1 min-h-11 rounded-lg border border-teal px-3 text-xs font-bold text-teal disabled:opacity-50 cursor-pointer">
                                この場所を候補に追加
                              </button>
                            )}
                            {item.note && (
                              <p className="mt-1.5 text-[11px] text-ink-text/80 leading-relaxed bg-white/80 rounded p-1.5 border border-teal/10">
                                メモ: {item.note}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>

                      {applyNotice?.id === m.id && <p role="status" className="mt-2 text-xs font-bold text-teal-dark">{applyNotice.text}</p>}
                      <div className="mt-3 pt-2 border-t border-paper-line/50 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleApplySuggestedItems(m.id, aiPayload.suggestedItems!)}
                          disabled={isApplying || outdated || !aiPayload.suggestedItems.some((i) => canRegister(i.check))}
                          className={`w-full sm:w-auto rounded-lg px-3 py-2 text-xs font-medium transition text-center ${
                            "bg-teal disabled:opacity-50 text-on-teal hover:opacity-90 cursor-pointer shadow-xs active:scale-95"
                          }`}
                        >
                          {isApplying
                            ? "登録中…"
                            : outdated
                            ? "編集前の回答のため登録できません"
                            : !aiPayload.suggestedItems.some((i) => canRegister(i.check))
                            ? "追加できる場所がありません"
                            : "確認できた場所をまとめて追加"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          }

          // 通常のユーザーメッセージ
          const sender = members.find((member) => member.user_id === m.user_id);
          const isEditing = editingMessageId === m.id;
          const messageAttachments = attachments[m.id] ?? [];
          // 本文が空で添付もまだ無い: 送信中、または届かなかったメッセージ
          const awaitingAttachments = !m.body.trim() && messageAttachments.length === 0;
          const recent = now - new Date(m.created_at).getTime() < 10 * 60 * 1000;

          return (
            <div
              key={m.id}
              className={`group flex items-end gap-1.5 sm:gap-2 ${
                mine ? "justify-end" : "justify-start"
              }`}
            >
              {!mine && (
                <div className="shrink-0 mb-1">
                  <Avatar
                    name={memberName(m.user_id)}
                    emoji={sender?.avatar_emoji}
                    color={sender?.avatar_color}
                    url={sender?.avatar_url}
                    size={28}
                  />
                </div>
              )}

              {/* 自分のメッセージの編集・削除ボタン */}
              {mine && !isEditing && (
                <div className="opacity-75 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-center gap-0.5 text-xs mb-1">
                  <button
                    type="button"
                    onClick={() => handleStartEdit(m.id, m.body)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-paper-line/40 text-ink-text/60 hover:text-teal cursor-pointer"
                    title="メッセージを編集"
                    aria-label="メッセージを編集"
                  >
                    <Icon name="pencil" className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMessage(m.id)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-red-50 text-ink-text/60 hover:text-red-600 cursor-pointer"
                    title="メッセージを削除"
                    aria-label="メッセージを削除"
                  >
                    <Icon name="trash" className="h-4 w-4" />
                  </button>
                </div>
              )}

              <div
                className={`max-w-[82%] sm:max-w-[75%] rounded-2xl px-3 sm:px-3.5 py-2 sm:py-2.5 text-xs sm:text-sm ${
                  mine ? "bg-teal text-on-teal" : "bg-paper-line/40 text-ink-text"
                }`}
              >
                {!mine && (
                  <p className="mb-0.5 text-[11px] font-medium text-teal">
                    {memberName(m.user_id)}
                  </p>
                )}

                {isEditing ? (
                  <div className="flex flex-col gap-2 min-w-[200px] text-ink">
                    <textarea
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      className="w-full rounded-xl border border-teal-300 bg-white p-2 text-xs text-ink focus:outline-teal resize-none"
                      rows={2}
                      autoFocus
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingMessageId(null)}
                        className="rounded px-2.5 py-1 text-[11px] text-on-teal/80 hover:text-on-teal cursor-pointer"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(m.id)}
                        disabled={savingEdit || !editingText.trim()}
                        className="rounded bg-white px-3 py-1 text-[11px] font-bold text-teal shadow-xs hover:bg-white/90 disabled:opacity-50 cursor-pointer"
                      >
                        {savingEdit ? "保存中…" : "保存"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {messageAttachments.length > 0 && (
                      <div className={`w-[min(68vw,17rem)] ${m.body.trim() ? "mb-1.5" : ""}`}>
                        <ChatAttachments attachments={messageAttachments} urls={urls} />
                      </div>
                    )}
                    {m.body.trim() && <p className="whitespace-pre-wrap leading-relaxed break-words">{m.body}</p>}
                    {awaitingAttachments && (
                      <p className="text-[11px] opacity-70">{recent ? "📎 添付を送信中…" : "添付は届きませんでした"}</p>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}

        {/* 送信中・失敗した添付(自分の画面だけに出る。成功すると消える) */}
        {batches.map((batch) => {
          const busy = batch.files.some((f) => f.status === "uploading" || f.status === "queued");
          const failed = batch.files.some((f) => f.status === "error");
          return (
            <div key={batch.messageId} className="flex justify-end">
              <div className="w-full max-w-[82%] sm:max-w-[75%] rounded-2xl border border-paper-line bg-white p-3 text-xs shadow-xs">
                <p className="mb-2 font-semibold text-ink-text/80">
                  {busy ? "添付を送信中…" : failed ? "送信できなかった添付があります" : "送信しました"}
                </p>
                <ul className="space-y-2">
                  {batch.files.map((f) => (
                    <li key={f.id} className="flex items-center gap-2">
                      <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-paper-line/40">
                        {f.kind === "image" ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={f.previewUrl} alt="" className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center text-lg">🎞</span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-ink-text/80">{f.file.name}</p>
                        {f.status === "error" ? (
                          <p role="alert" className="text-red-700">{f.error}</p>
                        ) : f.status === "done" ? (
                          <p className="text-teal">送信済み</p>
                        ) : (
                          <div
                            role="progressbar"
                            aria-valuenow={Math.round(f.progress * 100)}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper-line/60"
                          >
                            <div className="h-full bg-teal transition-[width]" style={{ width: `${Math.round(f.progress * 100)}%` }} />
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {failed && !busy && (
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => cancelBatch(batch)}
                      className="min-h-[40px] rounded-lg px-3 text-ink-text/70 hover:bg-paper-line/40 cursor-pointer"
                    >
                      取り消す
                    </button>
                    <button
                      type="button"
                      onClick={() => retryBatch(batch)}
                      className="min-h-[40px] rounded-lg bg-teal px-4 font-bold text-on-teal cursor-pointer active:scale-95"
                    >
                      再送する
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* AI思考中インジケーター */}
        {aiThinking && (
          <div className="flex justify-start">
            <div className="flex items-center gap-2 rounded-2xl border border-teal/20 bg-teal-soft/20 px-3.5 py-2 text-xs text-teal">
              <Icon name="loader" className="h-4 w-4 animate-spin" />
              <span>AIが旅行プランやアドバイスを考えています…</span>
            </div>
          </div>
        )}

      </div>

      {/* 過去を読んでいる間に届いた新着の知らせ。押すと最新へ移動する */}
      {newBelow > 0 && (
        <button
          type="button"
          onClick={scrollToLatest}
          className="absolute bottom-3 left-1/2 min-h-[40px] -translate-x-1/2 rounded-full bg-bar px-4 text-xs font-bold text-on-bar shadow-md cursor-pointer active:scale-95"
        >
          ↓ 新着メッセージ{newBelow > 1 ? `(${newBelow}件)` : ""}
        </button>
      )}
      </div>

      {/* AIの呼び出し・反映に失敗したときの理由と、やり直しボタン */}
      {aiError && (
        <div
          role="alert"
          className="flex items-start gap-2 border-t border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <p className="min-w-0 flex-1 leading-relaxed">{aiError.message}</p>
          {aiError.retryQuery && (
            <button
              type="button"
              onClick={() => callAiAssistant(aiError.retryQuery as string, aiError.retryReplyTo)}
              disabled={aiThinking}
              className="min-h-9 shrink-0 rounded-md border border-red-300 bg-white px-3 font-medium text-red-700 active:bg-red-100 disabled:opacity-50"
            >
              もう一度
            </button>
          )}
          <button
            type="button"
            onClick={() => setAiError(null)}
            aria-label="閉じる"
            className="min-h-9 shrink-0 px-2 text-red-700"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* AIクイック相談パネル（必要な時だけ開く補助機能） */}
      {showAiMenu && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-paper-line bg-paper/70 px-3 py-2 text-xs whitespace-nowrap">
          <span className="shrink-0 text-xs font-semibold text-teal">AI補助:</span>
          <button
            type="button"
            onClick={() => {
              setShowAiMenu(false);
              void handleQuickAiPrompt("みんなの候補や希望を踏まえて、回りやすい流れを整理して");
            }}
            disabled={sending || aiThinking}
            className="min-h-[36px] shrink-0 rounded-full border border-paper-line bg-white px-3 py-1 text-xs font-medium text-ink-text/85 transition hover:border-teal hover:text-teal disabled:opacity-50 cursor-pointer"
          >
            候補の整理
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAiMenu(false);
              void handleQuickAiPrompt("移動時間や予算のバランスを見て日程の相談に乗って");
            }}
            disabled={sending || aiThinking}
            className="min-h-[36px] shrink-0 rounded-full border border-paper-line bg-white px-3 py-1 text-xs font-medium text-ink-text/85 transition hover:border-teal hover:text-teal disabled:opacity-50 cursor-pointer"
          >
            日程・移動の相談
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAiMenu(false);
              void handleQuickAiPrompt("急に雨が降ってきた！近くの屋内で楽しめる代案を提案して");
            }}
            disabled={sending || aiThinking}
            className="min-h-[36px] shrink-0 rounded-full border border-paper-line bg-white px-3 py-1 text-xs font-medium text-ink-text/85 transition hover:border-teal hover:text-teal disabled:opacity-50 cursor-pointer"
          >
            雨天の代案
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAiMenu(false);
              void handleQuickAiPrompt("前の予定が1時間遅れてしまった！この後のスケジュールを再調整して");
            }}
            disabled={sending || aiThinking}
            className="min-h-[36px] shrink-0 rounded-full border border-paper-line bg-white px-3 py-1 text-xs font-medium text-ink-text/85 transition hover:border-teal hover:text-teal disabled:opacity-50 cursor-pointer"
          >
            遅れの調整
          </button>
        </div>
      )}

      {/* 選んだ写真・動画のプレビュー(送信前) */}
      {(pending.length > 0 || pickError) && (
        <div className="border-t border-paper-line bg-white/60 px-3 pt-2.5">
          {pending.length > 0 && (
            <ul className="flex gap-2 overflow-x-auto pb-2.5 pt-1.5">
              {pending.map((p) => (
                <li key={p.id} className="relative h-16 w-16 shrink-0">
                  <div className="h-full w-full overflow-hidden rounded-lg bg-paper-line/40">
                    {p.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.previewUrl} alt="送信する画像" className="h-full w-full object-cover" />
                    ) : (
                      <video src={`${p.previewUrl}#t=0.1`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => discardPending(p.id)}
                    aria-label="この添付を取り消す"
                    className="absolute -right-1.5 -top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-bar text-sm text-on-bar shadow-md cursor-pointer"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {pickError && (
            <p role="alert" className="whitespace-pre-line pb-2 text-xs text-red-700">{pickError}</p>
          )}
        </div>
      )}

      {/* メッセージ入力・送信バー（通常会話中心） */}
      <form onSubmit={(e) => handleSend(e, false)} className="flex items-center gap-1.5 sm:gap-2 border-t border-paper-line p-2.5 sm:p-3 bg-white/60">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={pending.length >= MAX_FILES_PER_MESSAGE}
          aria-label="写真・動画を添付"
          title="写真・動画を添付"
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-paper-line bg-white text-2xl leading-none text-ink-text/75 transition hover:border-teal disabled:opacity-40 cursor-pointer active:scale-95"
        >
          +
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={FILE_INPUT_ACCEPT}
          onChange={handlePickFiles}
          className="hidden"
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={pending.length > 0 ? "コメントを追加(任意)" : "メッセージを入力（@AI で質問も可）"}
          className="min-h-[46px] min-w-0 flex-1 rounded-xl border border-paper-line bg-paper px-3 py-2 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none"
        />
        <button
          type="button"
          onClick={(e) => handleSend(e, true)}
          disabled={sending || aiThinking || !text.trim() || pending.length > 0}
          className="min-h-[44px] shrink-0 flex items-center justify-center gap-1 rounded-xl border border-teal/40 bg-teal-soft/50 px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold text-teal transition hover:bg-teal-soft disabled:opacity-40 cursor-pointer active:scale-95"
          title="入力内容についてAIに相談する"
        >
          <span>AIに聞く</span>
        </button>
        <button
          type="submit"
          disabled={sending || aiThinking || (!text.trim() && pending.length === 0)}
          aria-label="送信"
          className="min-h-[44px] shrink-0 flex items-center justify-center rounded-xl bg-bar px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold text-on-bar transition hover:opacity-90 disabled:opacity-40 cursor-pointer shadow-xs active:scale-95"
        >
          <svg className="h-4 w-4 sm:hidden" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
          </svg>
          <span className="hidden sm:inline">送信</span>
        </button>
      </form>
    </div>
  );
}
