import { useCallback, useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

/**
 * 現在のログイン状態を返す。匿名ログインは行わない(セッションが無ければ userId は null のまま ready になる)。
 * 登録・ログイン・ログアウトなどの変化もリアルタイムに反映する。
 *
 * isAnonymous は「以前の匿名ログインで作られたセッションが端末に残っている」状態。
 * この場合は旅行データを失わないよう、正式アカウントへの引き継ぎ画面に案内する(useRequireUser)。
 * セッションが無いときは false。
 */
export function useSupabaseUser() {
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [ready, setReady] = useState(false);

  const applyUser = useCallback((user: User | null) => {
    setUserId(user?.id ?? null);
    setEmail(user?.email ?? null);
    setIsAnonymous(user?.is_anonymous ?? false);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      applyUser(data.session?.user ?? null);
      setReady(true);
    })();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      applyUser(session?.user ?? null);
    });

    return () => {
      cancelled = true;
      listener.subscription.unsubscribe();
    };
  }, [applyUser]);

  return { userId, email, isAnonymous, ready };
}
