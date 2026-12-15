"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseUser } from "@/lib/supabase/useUser";

export default function InvitePageClient({ code }: { code: string }) {
  const supabase = createClient();
  const router = useRouter();
  const { userId, ready } = useSupabaseUser({ autoAnonymous: false });
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ready && !userId) {
      const next = `/invite/${encodeURIComponent(code)}`;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
    }
  }, [ready, userId, router, code]);

  async function handleJoin() {
    if (!userId || joining) return;

    setJoining(true);
    setError(null);

    const { data: tripId, error: joinError } = await supabase.rpc("join_trip", {
      _code: code,
    });

    setJoining(false);

    if (joinError || !tripId) {
      setError(
        joinError?.message?.includes("BANNED")
          ? "この旅行には参加できません。旅行の作成者にお問い合わせください。"
          : "招待リンクが正しくないか、利用できなくなっています。コードを確認してもらってください。"
      );
      return;
    }

    router.replace(`/trips/${tripId}`);
  }

  if (!ready || !userId) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-paper px-5 text-sm text-ink-text/60">
        招待情報を確認しています…
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col bg-paper">
      <header className="rounded-b-[2rem] bg-bar px-5 py-8 text-on-bar shadow-xs sm:px-8 sm:py-10">
        <div className="mx-auto max-w-md">
          <Link href="/" className="text-xs text-on-bar/70 transition hover:text-on-bar">
            ← ホームへ戻る
          </Link>
          <h1 className="mt-3 font-display text-3xl font-bold tracking-tight text-amber">
            Tripchat
          </h1>
          <p className="mt-2 text-sm text-on-bar/85">旅行への招待が届いています。</p>
        </div>
      </header>

      <section className="flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-3xl border border-paper-line bg-white p-6 shadow-sm sm:p-7">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-soft text-2xl">
            ✈
          </div>
          <h2 className="mt-4 text-center font-display text-xl font-semibold text-ink">
            この旅行に参加しますか？
          </h2>
          <p className="mt-2 text-center text-sm leading-relaxed text-ink-text/65">
            参加すると、旅行の予定・スポット・チャットをメンバーと共有できます。
          </p>
          <p className="mt-4 rounded-xl bg-paper px-3 py-2 text-center font-mono text-xs text-ink-text/60">
            招待コード：{code}
          </p>

          {error && (
            <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleJoin}
            disabled={joining}
            className="mt-5 min-h-12 w-full rounded-xl bg-teal px-5 py-3 text-sm font-bold text-on-teal shadow-xs transition hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {joining ? "参加しています…" : "この旅行に参加する"}
          </button>
          <p className="mt-3 text-center text-xs text-ink-text/45">
            招待リンクを開いただけでは参加されません。
          </p>
        </div>
      </section>
    </main>
  );
}
