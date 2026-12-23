import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { extractAiPayload } from "@/lib/ai-chat";
import { makePlan, PlaceSearchError, quickPlan, suggestFromSearch } from "@/lib/ai-places";
import { createSearch } from "@/lib/place-verify";
import { searchByTopic } from "@/lib/places";
import { GeminiError, candidateModels, generateJson, type GeminiErrorCode } from "@/lib/gemini";
import { DEFAULT_AI_PRIVACY_SETTINGS, type AiPrivacySettings } from "@/lib/ai-privacy";

export const maxDuration = 60;

type PrivacyRow = { share_timeline: boolean; share_chat: boolean; share_dates: boolean; mask_notes: boolean };

/** 明確に判定できるメールアドレス・電話番号・APIキー形式を送信前に伏せる。 */
function redactCommonPersonalData(value: string): string {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[メールアドレス]")
    .replace(/(?<!\d)(?:\+?81[-ー ]?)?0\d{1,4}[-ー ]?\d{1,4}[-ー ]?\d{3,4}(?!\d)/g, "[電話番号]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[APIキー]");
}

const ERROR_MESSAGES: Record<GeminiErrorCode | "NO_KEY" | "BAD_REQUEST" | "UNAUTHORIZED" | "FORBIDDEN", { text: string; status: number }> = {
  NO_KEY: { text: "AI機能の設定が完了していません。管理者にお問い合わせください。", status: 500 },
  BAD_KEY: { text: "AIサービスの認証に失敗しました。時間をおいて再度お試しください。", status: 500 },
  RATE_LIMIT: { text: "AIの利用上限に達したか、混み合っています。少し待ってから再度お試しください。", status: 429 },
  MODEL_UNAVAILABLE: { text: "現在利用できるAIモデルがありません。", status: 500 },
  BLOCKED: { text: "安全上の理由でAIが回答できませんでした。言い方を変えて試してください。", status: 422 },
  EMPTY: { text: "AIから回答が得られませんでした。もう一度お試しください。", status: 502 },
  TIMEOUT: { text: "AIから応答がありませんでした。時間をおいて再度お試しください。", status: 504 },
  UPSTREAM: { text: "AIサービスに接続できませんでした。時間をおいて再度お試しください。", status: 502 },
  BAD_REQUEST: { text: "入力内容が正しくありません。", status: 400 },
  UNAUTHORIZED: { text: "ログインが必要です。", status: 401 },
  FORBIDDEN: { text: "この旅行へのアクセス権がありません。", status: 403 },
};

function errorResponse(code: keyof typeof ERROR_MESSAGES) {
  const { text, status } = ERROR_MESSAGES[code];
  return NextResponse.json({ error: text, code }, { status });
}

async function createAuthedClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (values) => {
          try { values.forEach(({ name, value, options }) => cookieStore.set(name, value, options)); } catch {}
        },
      },
    }
  );
}

export async function POST(req: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return errorResponse("NO_KEY");

    const body = await req.json().catch(() => null);
    const tripId = typeof body?.tripId === "string" ? body.tripId : "";
    const rawUserMessage = typeof body?.userMessage === "string" ? body.userMessage.trim().slice(0, 1000) : "";
    const userMessage = redactCommonPersonalData(rawUserMessage);
    if (!tripId || !userMessage) return errorResponse("BAD_REQUEST");

    const supabase = await createAuthedClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return errorResponse("UNAUTHORIZED");

    // tripIdだけでなく、認証済みユーザーが旅行メンバーであることをサーバー側で確認する。
    const { data: membership, error: membershipError } = await supabase
      .from("trip_members").select("user_id").eq("trip_id", tripId).eq("user_id", user.id).maybeSingle();
    if (membershipError || !membership) return errorResponse("FORBIDDEN");

    // 設定が存在しない場合は必ず安全側(共有OFF・メモ秘匿ON)に倒す。
    const { data: privacyRow, error: privacyError } = await supabase
      .from("trip_ai_privacy_settings")
      .select("share_timeline, share_chat, share_dates, mask_notes")
      .eq("trip_id", tripId).eq("user_id", user.id).maybeSingle();
    if (privacyError) {
      console.error("[ai/chat] privacy settings lookup failed", privacyError.code);
      return NextResponse.json({ error: "AIプライバシー設定を確認できません。設定用SQLを適用してください。" }, { status: 503 });
    }
    const privacy: AiPrivacySettings = privacyRow ? {
      shareTimeline: (privacyRow as PrivacyRow).share_timeline === true,
      shareChat: (privacyRow as PrivacyRow).share_chat === true,
      shareDates: (privacyRow as PrivacyRow).share_dates === true,
      maskNotes: (privacyRow as PrivacyRow).mask_notes !== false,
    } : DEFAULT_AI_PRIVACY_SETTINGS;

    const { data: trip, error: tripError } = await supabase.from("trips").select("*").eq("id", tripId).maybeSingle();
    if (tripError || !trip) return errorResponse("FORBIDDEN");

    let timelineSummary = "（予定情報は共有されていません）";
    if (privacy.shareTimeline) {
      // select()には固定文字列を渡し、Supabaseの型パーサーがParserErrorを返すのを防ぐ。
      // メモ共有OFFの場合は、DBからnote列自体を取得しない。
      type TimelineRow = {
        day_number: number | null;
        start_time: string | null;
        end_time: string | null;
        title: string | null;
        note?: string | null;
      };
      let timelineRows: TimelineRow[] = [];

      if (privacy.maskNotes) {
        const { data, error } = await supabase
          .from("timeline_items")
          .select("day_number,start_time,end_time,title")
          .eq("trip_id", tripId)
          .order("day_number", { ascending: true })
          .order("position", { ascending: true })
          .limit(60);
        if (error) return NextResponse.json({ error: "旅行の予定を取得できませんでした。" }, { status: 500 });
        timelineRows = (data ?? []) as unknown as TimelineRow[];
      } else {
        const { data, error } = await supabase
          .from("timeline_items")
          .select("day_number,start_time,end_time,title,note")
          .eq("trip_id", tripId)
          .order("day_number", { ascending: true })
          .order("position", { ascending: true })
          .limit(60);
        if (error) return NextResponse.json({ error: "旅行の予定を取得できませんでした。" }, { status: 500 });
        timelineRows = (data ?? []) as unknown as TimelineRow[];
      }

      timelineSummary = timelineRows.map((item) =>
        `・${Number(item.day_number) || 1}日目: ${String(item.start_time || "時間未定")} 〜 ${String(item.end_time || "")} ${redactCommonPersonalData(String(item.title || ""))}${!privacy.maskNotes && item.note ? ` (${redactCommonPersonalData(String(item.note).slice(0, 120))})` : ""}`
      ).join("\n") || "（現在、登録されている予定はありません）";
    }

    let chatSummary = "（チャット履歴は共有されていません）";
    if (privacy.shareChat) {
      const { data, error } = await supabase.from("trip_messages").select("body,created_at").eq("trip_id", tripId).order("created_at", { ascending: false }).limit(8);
      if (error) return NextResponse.json({ error: "チャット履歴を取得できませんでした。" }, { status: 500 });
      chatSummary = (data ?? []).reverse().map((m) => redactCommonPersonalData(String(m.body ?? "").replace(/^\[TRIPCHAT_AI\]:?\s*/, "AI: ").slice(0, 300))).join("\n") || "（チャット履歴はありません）";
    }

    const startDate = privacy.shareDates ? String(trip.start_date ?? "未定") : "非共有";
    const endDate = privacy.shareDates ? String(trip.end_date ?? "未定") : "非共有";
    // どの処理が遅いかをサーバーのログで確認できるようにする(内容は記録しない)
    const timed = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
      const startedAt = Date.now();
      try {
        return await run();
      } finally {
        console.log(`[ai/chat] ${label} ${Date.now() - startedAt}ms`);
      }
    };
    const generate = (prompt: string) => timed("gemini", async () => (await generateJson(prompt, {
      apiKey,
      models: candidateModels(process.env.GEMINI_MODEL),
      onLog: (message) => console.error("[ai/chat]", message),
    })).text);

    const plan = quickPlan(userMessage) ?? await makePlan(userMessage, chatSummary, generate);
    if (!plan) return errorResponse("EMPTY");

    const context = `【旅行日程】${startDate} 〜 ${endDate}\n【現在のタイムライン】\n${timelineSummary}\n【直近のグループチャット】\n${chatSummary}`;

    // 施設の提案は、必ず検索結果から行う
    if (plan.search) {
      return NextResponse.json(await suggestFromSearch(
        { plan, message: userMessage, context, tripRegion: String(trip.region ?? "").trim(), startDate: trip.start_date ?? null },
        {
          generate,
          searchArea: createSearch(Date.now() + 9000),
          searchPlaces: (bounds, topic) => timed(`places:${topic}`, () => searchByTopic(bounds, topic, 8000)),
        }
      ));
    }

    const result = extractAiPayload(await generate(`あなたは旅行計画アプリ「TripChat」の専属AIアシスタントです。旅行計画の相談に親しみやすいです・ます調で回答してください。
${context}
【ユーザーからの相談】
${userMessage}

回答ルール:
- 具体的な店舗名・施設名・住所は挙げないでください。施設を知りたい場合は「〇〇市でカフェを探して」のように相談するよう案内してください。
- 次のJSON形式のみで返してください: {"message":"回答本文"}`));
    if (!result.message) return errorResponse("EMPTY");
    return NextResponse.json({ message: result.message, suggestedItems: [] });
  } catch (error) {
    if (error instanceof GeminiError) {
      console.error("[ai/chat]", error.code);
      return errorResponse(error.code);
    }
    if (error instanceof PlaceSearchError) {
      return NextResponse.json({ error: error.message, code: "SEARCH_FAILED" }, { status: 503 });
    }
    console.error("[ai/chat] unexpected error", error instanceof Error ? error.name : "unknown");
    return errorResponse("UPSTREAM");
  }
}
