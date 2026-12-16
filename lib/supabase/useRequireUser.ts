"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSupabaseUser } from "@/lib/supabase/useUser";
import { buildLoginUrl } from "@/lib/auth-utils";

/**
 * ログイン必須の画面で使う。
 * - 未ログイン: ログイン画面へ(今いるページを next に載せ、ログイン後に戻れるようにする)
 * - 以前の匿名セッション: 同じログイン画面の「引き継ぎ」表示へ(旅行データはそのまま残る)
 * 正式アカウントでログインしているときだけ authorized が true になる。
 *
 * 画面を守る最終的な判定は Supabase 側の RLS(と proxy.ts の入口チェック)。これは表示と案内のためのもの。
 */
export function useRequireUser() {
  const router = useRouter();
  const user = useSupabaseUser();

  const needsLogin = user.ready && (!user.userId || user.isAnonymous);

  useEffect(() => {
    if (!needsLogin) return;
    // 今のURL(クエリ付き)を戻り先にする。useSearchParams を使わないので Suspense が不要
    router.replace(buildLoginUrl(window.location.pathname + window.location.search));
  }, [needsLogin, router]);

  return { ...user, authorized: user.ready && !!user.userId && !user.isAnonymous };
}
