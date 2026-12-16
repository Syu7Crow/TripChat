"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { isInternalEmail, validateEmail, validatePassword } from "@/lib/auth-utils";

const inputClass =
  "w-full min-h-[48px] rounded-xl border border-paper-line bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none shadow-2xs";

/**
 * パスワード再設定。
 * - 通常アクセス: メールアドレスを入力して、再設定メールを送る
 * - メールのリンクから戻ってきたとき(Supabaseが復旧用セッションを作る): 新しいパスワードを入力する
 */
export default function PasswordResetScreen() {
  const supabase = createClient();
  const router = useRouter();

  const [recovering, setRecovering] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
    });
    return () => listener.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setMessage(null);

    const check = validateEmail(email);
    if (!check.ok) {
      // 以前のユーザーIDアカウントのメール(内部用)は受信できないので、案内を分ける
      setError(
        isInternalEmail(email.trim())
          ? "以前のユーザーIDで作ったアカウントは、パスワード再設定メールを受け取れません。ログイン後にアカウント画面からメールアドレスを登録してください。"
          : (check.message ?? "メールアドレスが正しくありません。")
      );
      return;
    }

    setBusy(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/auth/reset`,
    });
    setBusy(false);

    if (resetError) {
      setError("メールを送信できませんでした。時間をおいてもう一度お試しください。");
      return;
    }
    // 登録の有無は知らせない(第三者によるアドレスの探り当て対策)
    setMessage("登録されているメールアドレスであれば、パスワード再設定用のメールを送りました。メール内のリンクを開いてください。");
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);

    const check = validatePassword(password);
    if (!check.ok) return setError(check.message ?? "パスワードが正しくありません。");

    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);

    if (updateError) {
      setError("パスワードを変更できませんでした。メールのリンクの有効期限が切れた可能性があります。もう一度やり直してください。");
      return;
    }
    setMessage("パスワードを変更しました。");
    router.replace("/");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen flex-col bg-paper">
      <header className="rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-bar px-5 py-8 sm:px-8 sm:py-10 text-on-bar md:px-12 shadow-xs">
        <div className="mx-auto max-w-md">
          <Link href="/login" className="inline-flex min-h-[36px] items-center gap-1 text-xs text-on-bar/70 transition hover:text-on-bar">
            <span>←</span>
            <span>ログインへ戻る</span>
          </Link>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl text-amber font-bold">パスワードの再設定</h1>
        </div>
      </header>

      <section className="flex flex-1 flex-col justify-center px-4 py-6 sm:py-8">
        <div className="mx-auto w-full max-w-md rounded-3xl border border-paper-line/80 bg-white p-5 sm:p-7 shadow-sm">
          <form onSubmit={recovering ? handleUpdate : handleSend} className="space-y-3.5" noValidate>
            {recovering ? (
              <div>
                <label htmlFor="reset-pw" className="mb-1.5 block text-xs font-semibold text-ink-text/80">
                  新しいパスワード <span className="text-[11px] font-normal text-ink-text/50">(6文字以上)</span>
                </label>
                <input
                  id="reset-pw"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            ) : (
              <>
                <p className="text-xs sm:text-sm leading-relaxed text-ink-text/65">
                  登録したメールアドレスを入力してください。パスワード再設定用のリンクを送ります。
                </p>
                <div>
                  <label htmlFor="reset-email" className="mb-1.5 block text-xs font-semibold text-ink-text/80">
                    メールアドレス
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="例: you@example.com"
                    className={inputClass}
                  />
                </div>
              </>
            )}

            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs sm:text-sm leading-snug text-red-700">
                {error}
              </div>
            )}
            {message && (
              <div role="status" className="rounded-xl border border-teal/30 bg-teal/10 p-3 text-xs sm:text-sm leading-snug text-teal">
                {message}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || (recovering ? !password : !email.trim())}
              className="flex w-full min-h-[50px] items-center justify-center rounded-xl bg-amber px-5 py-3 text-base font-bold text-on-amber shadow-sm transition hover:opacity-90 disabled:opacity-50 cursor-pointer active:scale-98"
            >
              {busy ? "処理中…" : recovering ? "パスワードを変更する" : "再設定メールを送る"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
