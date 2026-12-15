"use client";

import Icon from "@/components/ui/Icon";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseUser } from "@/lib/supabase/useUser";
import { geocodeAddress } from "@/lib/geocode";
import type { TimelineItem, TripInfo } from "@/lib/trip-utils";
import { loadAiPrivacySettings } from "@/lib/ai-privacy";
import Avatar from "./Avatar";
import AiConsultScreen from "./AiConsultScreen";
import { sanitizeSuggestedItems, type AiPayload, type AiSuggestedItem } from "@/lib/ai-chat";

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
  timelineItems = [],
  onTimelineUpdated,
}: {
  tripId: string;
  members: Member[];
  trip?: TripInfo | null;
  timelineItems?: TimelineItem[];
  onTimelineUpdated?: () => void;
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
  const [appliedItemIds, setAppliedItemIds] = useState<Record<string, boolean>>({});
  const [applyingPlanId, setApplyingPlanId] = useState<string | null>(null);
  // AIの呼び出しやタイムライン反映に失敗したときの理由。retryQuery があれば「もう一度」で再試行できる
  const [aiError, setAiError] = useState<{ message: string; retryQuery?: string } | null>(null);

  // メッセージ編集・削除
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("trip_messages")
      .select("id, trip_id, user_id, body, created_at")
      .eq("trip_id", tripId)
      .order("created_at", { ascending: true })
      .limit(200);
    setMessages((data ?? []) as Message[]);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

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
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tripId]);

  async function handleDeleteMessage(messageId: string) {
    if (!confirm("このメッセージを削除しますか？")) return;
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    const { error } = await supabase.from("trip_messages").delete().eq("id", messageId);
    if (error) {
      alert("メッセージを削除できませんでした: " + error.message);
      loadMessages();
    }
  }

  function handleStartEdit(messageId: string, currentText: string) {
    setEditingMessageId(messageId);
    setEditingText(currentText);
  }

  async function handleSaveEdit(messageId: string) {
    const trimmed = editingText.trim();
    if (!trimmed) return;
    setSavingEdit(true);
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, body: trimmed } : m))
    );
    setEditingMessageId(null);
    const { error } = await supabase
      .from("trip_messages")
      .update({ body: trimmed })
      .eq("id", messageId);
    setSavingEdit(false);
    if (error) {
      alert("メッセージの更新に失敗しました: " + error.message);
      loadMessages();
    }
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, aiThinking]);

  function memberName(id: string) {
    return members.find((m) => m.user_id === id)?.display_name ?? "元メンバー";
  }

  // AIに相談して返答を受け取る
  /** AIに質問して回答を受け取る(チャットへの保存はしない)。失敗したら Error を投げる */
  async function requestAiAnswer(userQuery: string): Promise<AiPayload> {
    const privacy = loadAiPrivacySettings(tripId);

    // 直近のチャット履歴を整形（プライバシー設定に応じて送信）
    const recentChat = privacy.shareChat
      ? messages.slice(-6).map((m) => {
          const ai = parseAiMessage(m.body);
          if (ai) {
            return { sender: "Tripchat AI", body: ai.message };
          }
          return { sender: memberName(m.user_id), body: m.body };
        })
      : [];

    // タイムライン予定（プライバシー設定に応じて送信 & メモ秘匿）
    const timelineItemsToSend = privacy.shareTimeline
      ? timelineItems.map((item) => ({
          day_number: item.day_number,
          title: item.title,
          start_time: item.start_time,
          end_time: item.end_time,
          note: privacy.maskNotes ? undefined : item.note,
        }))
      : [];

    let res: Response;
    try {
      res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripId,
          userMessage: userQuery,
          tripContext: {
            title: trip?.title,
            start_date: privacy.shareDates ? trip?.start_date : undefined,
            end_date: privacy.shareDates ? trip?.end_date : undefined,
            timelineItems: timelineItemsToSend,
            recentMessages: recentChat,
          },
        }),
      });
    } catch {
      throw new Error("通信に失敗しました。電波の状態を確認して、もう一度お試しください。");
    }

    // サーバーは、失敗の理由を { error: "..." } で返してくる。それをそのまま画面に出す
    const aiResponse = await res.json().catch(() => null);
    if (!res.ok || !aiResponse || typeof aiResponse.message !== "string") {
      throw new Error(
        aiResponse?.error ?? "AIの呼び出しに失敗しました。時間をおいてもう一度お試しください。"
      );
    }
    return {
      message: aiResponse.message,
      suggestedItems: sanitizeSuggestedItems(aiResponse.suggestedItems),
    };
  }

  /** AIの回答をチャットに保存して、グループ全員に共有する */
  async function postAiPayload(payload: AiPayload) {
    const { error: insertError } = await supabase.from("trip_messages").insert({
      trip_id: tripId,
      user_id: userId,
      body: `${AI_PREFIX}${JSON.stringify(payload)}`,
    });
    if (insertError) {
      throw new Error("AIの返答をチャットに保存できませんでした。もう一度お試しください。");
    }
  }

  async function callAiAssistant(userQuery: string) {
    setAiThinking(true);
    setAiError(null);
    try {
      const payload = await requestAiAnswer(userQuery);
      await postAiPayload(payload);
    } catch (err) {
      console.error(err);
      setAiError({
        message: err instanceof Error ? err.message : "AIからの応答の取得に失敗しました。",
        retryQuery: userQuery,
      });
    } finally {
      setAiThinking(false);
    }
  }

  // 通常メッセージ送信またはAI呼び出し
  async function handleSend(e: React.FormEvent, forceAi = false) {
    e.preventDefault();
    const body = text.trim();
    if (!body || !userId) return;

    setSending(true);
    setText("");

    // 1. まずユーザー自身のメッセージをチャットに投稿
    const { error } = await supabase.from("trip_messages").insert({
      trip_id: tripId,
      user_id: userId,
      body,
    });
    setSending(false);

    if (error) {
      alert("メッセージの送信に失敗しました。");
      return;
    }

    // 2. AI呼び出し判定（「AIに聞く」ボタン、または @ai / @AI が含まれる場合）
    const isAiQuery = forceAi || /@ai/i.test(body);
    if (isAiQuery) {
      const cleanQuery = body.replace(/@ai/gi, "").trim() || body;
      await callAiAssistant(cleanQuery);
    }
  }

  // クイック相談ボタンを押した時
  async function handleQuickAiPrompt(promptText: string) {
    if (!userId || sending || aiThinking) return;
    setSending(true);

    // 質問を投稿
    await supabase.from("trip_messages").insert({
      trip_id: tripId,
      user_id: userId,
      body: promptText,
    });
    setSending(false);

    // AIを即時呼び出し
    await callAiAssistant(promptText);
  }

  // すでにタイムラインにある予定か(同じ日・同じタイトル)。二重に追加しないための判定
  const planKey = (day: number, title: string) => `${day || 1}|${title.trim()}`;
  const isPlanApplied = (items: AiSuggestedItem[]) =>
    items.length > 0 &&
    items.every((item) =>
      timelineItems.some((t) => planKey(t.day_number, t.title) === planKey(item.day_number, item.title))
    );

  // AIが提案したスケジュールをタイムラインに一括反映
  async function handleApplySuggestedItems(messageId: string, items: AiSuggestedItem[]) {
    if (items.length === 0) return;
    setApplyingPlanId(messageId);
    setAiError(null);

    try {
      const existing = new Set(timelineItems.map((t) => planKey(t.day_number, t.title)));
      // 日ごとの「次に使う並び順」。同じ日に何件も足しても、順番が重ならないようにする
      const nextPosition = new Map<number, number>();

      for (const item of items) {
        const day = item.day_number || 1;
        if (existing.has(planKey(day, item.title))) continue; // 追加済みの予定は飛ばす
        existing.add(planKey(day, item.title));

        // 場所から緯度経度を検索
        let lat: number | null = null;
        let lng: number | null = null;
        try {
          const geo = await geocodeAddress(item.title);
          if (geo) {
            lat = geo.lat;
            lng = geo.lng;
          }
        } catch {
          // ジオコーディング失敗時は位置なしで追加
        }

        const basePosition =
          nextPosition.get(day) ??
          timelineItems.filter((t) => t.day_number === day).reduce((max, t) => Math.max(max, t.position), 0);
        nextPosition.set(day, basePosition + 1000);

        const { error } = await supabase.from("timeline_items").insert({
          trip_id: tripId,
          day_number: day,
          position: basePosition + 1000,
          title: item.title,
          start_time: item.start_time || null,
          end_time: item.end_time || null,
          note: item.note || "AIによる提案プラン",
          lat,
          lng,
        });
        if (error) throw error;
      }

      setAppliedItemIds((prev) => ({ ...prev, [messageId]: true }));
      onTimelineUpdated?.();
    } catch (err) {
      console.error(err);
      setAiError({
        message:
          "タイムラインへの反映に失敗しました。一部だけ追加されている場合があります。タイムラインを確認してから、もう一度お試しください。",
      });
    } finally {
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
        <button
          type="button"
          onClick={() => setShowAiScreen(true)}
          className="min-h-[44px] rounded-xl border border-teal/40 bg-teal-soft/50 px-3 text-xs font-semibold text-teal transition hover:bg-teal-soft cursor-pointer"
        >
          <Icon name="search" className="mr-1 inline h-4 w-4 align-[-3px]" />AI相談（旅の調べもの）
        </button>
      </div>

      {/* チャット履歴表示エリア: 画面全体のスクロールを防ぎ、ここだけがスクロールする */}
      <div className="flex-1 min-h-0 space-y-3 sm:space-y-4 overflow-y-auto p-3 sm:p-4 overscroll-contain">
        {loading && <p className="text-sm text-ink-text/50">読み込み中…</p>}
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
            const isApplied = appliedItemIds[m.id] || isPlanApplied(aiPayload.suggestedItems ?? []);
            const isApplying = applyingPlanId === m.id;

            return (
              <div key={m.id} className="flex justify-start">
                <div className="max-w-[94%] sm:max-w-[85%] rounded-2xl border border-teal/30 bg-teal-soft/20 p-3 sm:p-4 text-sm text-ink-text shadow-xs">
                  <div className="mb-2 flex items-center gap-1.5 font-medium text-teal">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal text-[11px] text-on-teal">
                      AI
                    </span>
                    <span className="font-semibold text-xs sm:text-sm">Tripchat AI</span>
                    <span className="text-[10px] text-teal/70">アシスタント</span>
                  </div>

                  <p className="whitespace-pre-wrap leading-relaxed text-xs sm:text-sm">{aiPayload.message}</p>

                  {/* 提案された予定リストとタイムライン反映ボタン */}
                  {aiPayload.suggestedItems && aiPayload.suggestedItems.length > 0 && (
                    <div className="mt-3 rounded-xl border border-teal/20 bg-white/90 p-2.5 sm:p-3">
                      <p className="text-xs font-semibold text-teal-dark">提案されたスケジュール案（詳細）</p>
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
                            {item.note && (
                              <p className="mt-1.5 text-[11px] text-ink-text/80 leading-relaxed bg-white/80 rounded p-1.5 border border-teal/10">
                                メモ: {item.note}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>

                      <div className="mt-3 pt-2 border-t border-paper-line/50 flex justify-end">
                        <button
                          type="button"
                          onClick={() => handleApplySuggestedItems(m.id, aiPayload.suggestedItems!)}
                          disabled={isApplied || isApplying}
                          className={`w-full sm:w-auto rounded-lg px-3 py-2 text-xs font-medium transition text-center ${
                            isApplied
                              ? "bg-teal/10 text-teal cursor-default"
                              : "bg-teal text-on-teal hover:opacity-90 cursor-pointer shadow-xs active:scale-95"
                          }`}
                        >
                          {isApplying
                            ? "反映中…"
                            : isApplied
                            ? "タイムラインに反映済み"
                            : "このプランをタイムラインに反映"}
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
                  <p className="whitespace-pre-wrap leading-relaxed break-words">{m.body}</p>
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

        <div ref={bottomRef} />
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
              onClick={() => callAiAssistant(aiError.retryQuery as string)}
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

      {/* メッセージ入力・送信バー（通常会話中心） */}
      <form onSubmit={(e) => handleSend(e, false)} className="flex items-center gap-1.5 sm:gap-2 border-t border-paper-line p-2.5 sm:p-3 bg-white/60">
        <button
          type="button"
          onClick={() => setShowAiMenu((v) => !v)}
          aria-expanded={showAiMenu}
          title="AI相談メニューを開く"
          className={`min-h-[44px] shrink-0 rounded-xl border px-2.5 py-2 text-xs font-semibold transition cursor-pointer ${
            showAiMenu
              ? "border-teal bg-teal-soft text-teal"
              : "border-paper-line bg-white text-ink-text/75 hover:border-teal"
          }`}
        >
          AI補助
        </button>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="メッセージを入力（@AI で質問も可）"
          className="min-h-[46px] min-w-0 flex-1 rounded-xl border border-paper-line bg-paper px-3 py-2 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none"
        />
        <button
          type="button"
          onClick={(e) => handleSend(e, true)}
          disabled={sending || aiThinking || !text.trim()}
          className="min-h-[44px] shrink-0 flex items-center justify-center gap-1 rounded-xl border border-teal/40 bg-teal-soft/50 px-2.5 sm:px-3 py-2 text-xs sm:text-sm font-semibold text-teal transition hover:bg-teal-soft disabled:opacity-40 cursor-pointer active:scale-95"
          title="入力内容についてAIに相談する"
        >
          <span>AIに聞く</span>
        </button>
        <button
          type="submit"
          disabled={sending || aiThinking || !text.trim()}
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
