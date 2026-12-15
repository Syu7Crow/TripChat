import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { DEFAULT_AI_PRIVACY_SETTINGS, type AiPrivacySettings } from "@/lib/ai-privacy";

async function getContext() {
  const cookieStore = await cookies();
  const supabase = createServerClient(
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
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user };
}

async function isTripMember(supabase: Awaited<ReturnType<typeof getContext>>["supabase"], tripId: string, userId: string) {
  const { data, error } = await supabase.from("trip_members").select("user_id").eq("trip_id", tripId).eq("user_id", userId).maybeSingle();
  return !error && !!data;
}

export async function GET(request: Request) {
  const tripId = new URL(request.url).searchParams.get("tripId");
  if (!tripId) return NextResponse.json({ error: "tripIdが必要です。" }, { status: 400 });
  const { supabase, user } = await getContext();
  if (!user) return NextResponse.json({ error: "ログインが必要です。" }, { status: 401 });
  if (!(await isTripMember(supabase, tripId, user.id))) return NextResponse.json({ error: "この旅行へのアクセス権がありません。" }, { status: 403 });
  const { data, error } = await supabase.from("trip_ai_privacy_settings").select("share_timeline, share_chat, share_dates, mask_notes").eq("trip_id", tripId).eq("user_id", user.id).maybeSingle();
  if (error) return NextResponse.json({ error: "設定を読み込めませんでした。DBマイグレーションを確認してください。" }, { status: 500 });
  const settings: AiPrivacySettings = data ? {
    shareTimeline: data.share_timeline === true,
    shareChat: data.share_chat === true,
    shareDates: data.share_dates === true,
    maskNotes: data.mask_notes !== false,
  } : DEFAULT_AI_PRIVACY_SETTINGS;
  return NextResponse.json({ settings });
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => null);
  const tripId = typeof body?.tripId === "string" ? body.tripId : "";
  const raw = body?.settings;
  if (!tripId || !raw || typeof raw !== "object") return NextResponse.json({ error: "入力内容が正しくありません。" }, { status: 400 });
  const { supabase, user } = await getContext();
  if (!user) return NextResponse.json({ error: "ログインが必要です。" }, { status: 401 });
  if (!(await isTripMember(supabase, tripId, user.id))) return NextResponse.json({ error: "この旅行へのアクセス権がありません。" }, { status: 403 });
  const settings = {
    share_timeline: raw.shareTimeline === true,
    share_chat: raw.shareChat === true,
    share_dates: raw.shareDates === true,
    mask_notes: raw.maskNotes !== false,
  };
  const { error } = await supabase.from("trip_ai_privacy_settings").upsert({ trip_id: tripId, user_id: user.id, ...settings }, { onConflict: "trip_id,user_id" });
  if (error) return NextResponse.json({ error: "設定を保存できませんでした。DBマイグレーションを確認してください。" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
