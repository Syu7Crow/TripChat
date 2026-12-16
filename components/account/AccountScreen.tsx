"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRequireUser } from "@/lib/supabase/useRequireUser";
import { formatAccountLabel, isInternalEmail, validateEmail } from "@/lib/auth-utils";
import AppearanceSettings from "@/components/theme/AppearanceSettings";

export default function AccountScreen() {
  const supabase = createClient();
  const router = useRouter();
  const { email, authorized } = useRequireUser();

  const [newEmail, setNewEmail] = useState("");
  const [savingEmail, setSavingEmail] = useState(false);
  const [emailMsg, setEmailMsg] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  // 以前のユーザーIDで作ったアカウントに、受信できるメールアドレスを登録する(パスワード再設定に必要)
  async function handleRegisterEmail(e: React.FormEvent) {
    e.preventDefault();
    if (savingEmail) return;
    setEmailMsg(null);
    const check = validateEmail(newEmail);
    if (!check.ok) return setEmailMsg({ type: "error", text: check.message ?? "メールアドレスが正しくありません。" });

    setSavingEmail(true);
    const { error } = await supabase.auth.updateUser(
      { email: newEmail.trim().toLowerCase() },
      { emailRedirectTo: `${window.location.origin}/account` }
    );
    setSavingEmail(false);
    if (error) {
      setEmailMsg({
        type: "error",
        text: error.message.toLowerCase().includes("already")
          ? "このメールアドレスは既に使われています。"
          : "登録できませんでした: " + error.message,
      });
      return;
    }
    setEmailMsg({
      type: "ok",
      text: "確認メールを送りました。メール内のリンクを開くと登録が完了します。完了後は、このメールアドレスでログインしてください。",
    });
    setNewEmail("");
  }

  if (!authorized) {
    return <main className="min-h-screen bg-paper px-6 py-14 text-ink-text/60">読み込み中…</main>;
  }

  return (
    <main className="min-h-screen bg-paper pb-10">
      <section className="rounded-b-[2rem] sm:rounded-b-[2.5rem] bg-bar px-5 py-8 sm:px-8 sm:py-10 text-on-bar md:px-12 shadow-xs">
        <Link href="/" className="inline-flex min-h-[36px] items-center gap-1 text-xs sm:text-sm text-on-bar/70 transition hover:text-on-bar">
          <span>←</span>
          <span>ホーム</span>
        </Link>
        <h1 className="mt-1 font-display text-2xl sm:text-3xl text-amber md:text-4xl">アカウント</h1>
      </section>

      <section className="mx-auto max-w-md px-4 py-8 sm:px-6 md:px-12">
        <div className="rounded-2xl border border-paper-line bg-white/70 px-5 py-5 shadow-2xs">
          <p className="text-xs sm:text-sm text-ink-text/60">ログイン中のアカウント</p>
          <p className="mt-1 break-all text-base sm:text-lg font-semibold text-ink-text">{formatAccountLabel(email)}</p>
          <p className="mt-3 text-xs sm:text-sm text-ink-text/60">
            他の端末でも同じアカウントでログインすれば、旅行データを共有・同期できます。
          </p>

          {isInternalEmail(email) && (
            <form onSubmit={handleRegisterEmail} className="mt-4 border-t border-paper-line pt-4" noValidate>
              <label htmlFor="acct-email" className="block text-xs font-semibold text-ink-text/80">
                メールアドレスを登録する
              </label>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-text/55">
                以前のユーザーIDのアカウントです。メールアドレスを登録すると、パスワードを忘れたときに再設定できます。
              </p>
              <input
                id="acct-email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="例: you@example.com"
                className="mt-2 w-full min-h-[48px] rounded-xl border border-paper-line bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none"
              />
              {emailMsg && (
                <p
                  role={emailMsg.type === "error" ? "alert" : "status"}
                  className={`mt-2 text-xs leading-relaxed ${emailMsg.type === "error" ? "text-red-700" : "text-teal"}`}
                >
                  {emailMsg.text}
                </p>
              )}
              <button
                type="submit"
                disabled={savingEmail || !newEmail.trim()}
                className="mt-2 min-h-[44px] rounded-xl bg-teal px-4 text-sm font-semibold text-on-teal disabled:opacity-50 cursor-pointer active:scale-95"
              >
                {savingEmail ? "送信中…" : "確認メールを送る"}
              </button>
            </form>
          )}

          <button
            onClick={handleLogout}
            className="mt-4 min-h-[44px] rounded-lg border border-paper-line px-4 py-2 text-sm text-red-600 transition hover:bg-red-50 cursor-pointer active:scale-95"
          >
            ログアウト
          </button>
        </div>

        <div className="mt-6 rounded-2xl border border-paper-line bg-white/70 px-5 py-5 shadow-2xs">
          <AppearanceSettings scope="app" />
        </div>
      </section>
    </main>
  );
}
