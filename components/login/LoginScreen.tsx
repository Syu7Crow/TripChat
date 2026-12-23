"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSupabaseUser } from "@/lib/supabase/useUser";
import { sanitizeNextPath } from "@/lib/auth-utils";
import AuthForms from "@/components/account/AuthForms";

export default function LoginScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // ログイン後に戻るページ。同一サイト内のパス以外は無視する
  const redirectPath = sanitizeNextPath(searchParams.get("next"));
  const { userId, isAnonymous, ready } = useSupabaseUser();

  // 正式アカウントでログイン済みなら、元のページへ戻す
  const loggedIn = ready && !!userId && !isAnonymous;
  useEffect(() => {
    if (loggedIn) router.replace(redirectPath);
  }, [loggedIn, router, redirectPath]);

  if (!ready || loggedIn) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-paper px-6 text-sm text-ink-text/60">
        読み込み中…
      </main>
    );
  }

  // 以前の匿名ログインのセッションが残っている端末は、同じデータのまま正式アカウントへ引き継ぐ
  const upgrade = !!userId && isAnonymous;

  return (
    <main className="flex min-h-screen flex-col bg-paper">
      <header className="rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-bar px-5 py-8 sm:px-8 sm:py-10 text-on-bar md:px-12 shadow-xs">
        <div className="mx-auto max-w-md">
          <h1 className="font-display text-3xl sm:text-4xl text-amber font-bold tracking-tight">Tripchat</h1>
          <p className="mt-1 text-xs sm:text-sm text-on-bar/85">
            みんなの「行きたい」を、納得できる国内旅行計画に。
          </p>
        </div>
      </header>

      <section className="flex flex-1 flex-col justify-center px-4 py-6 sm:py-8">
        <div className="mx-auto w-full max-w-md rounded-3xl border border-paper-line/80 bg-white p-5 sm:p-7 shadow-sm">
          {upgrade && (
            <div className="mb-4 rounded-xl border border-amber/40 bg-amber/10 p-3 text-xs sm:text-sm leading-relaxed text-ink-text">
              <p className="font-semibold">ゲスト利用から、正式なアカウントへ切り替えます</p>
              <p className="mt-1 text-ink-text/75">
                ゲストでの利用は終了しました。登録すると、これまでの旅行・チャット・メンバー情報をそのまま使い続けられます。
              </p>
            </div>
          )}
          <AuthForms redirectPath={redirectPath} variant={upgrade ? "upgrade" : "default"} />
        </div>
      </section>
    </main>
  );
}
