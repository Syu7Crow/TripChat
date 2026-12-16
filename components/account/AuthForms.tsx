"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  buildLoginUrl,
  loginIdentifierToEmail,
  validateEmail,
  validatePassword,
} from "@/lib/auth-utils";

const inputClass =
  "w-full min-h-[48px] rounded-xl border border-paper-line bg-white px-3.5 py-2.5 text-base sm:text-sm text-ink placeholder:text-ink-text/40 focus:border-teal focus:outline-none shadow-2xs";

/**
 * メールアドレス / パスワード / Google の、ログイン・新規登録フォーム。
 *
 * variant="upgrade" は、以前の匿名ログインのセッションが端末に残っている人向け。
 * 同じユーザーIDのまま正式アカウントに切り替えるので、作った旅行・チャット・メンバー情報は失われない。
 * (新しくログインし直すと別のユーザーになってしまうため、この表示ではログインの選択肢を出さない)
 */
export default function AuthForms({
  redirectPath,
  variant = "default",
}: {
  redirectPath: string;
  variant?: "default" | "upgrade";
}) {
  const supabase = createClient();
  const router = useRouter();
  const isUpgrade = variant === "upgrade";

  const [mode, setMode] = useState<"register" | "login">(isUpgrade ? "register" : "login");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Google・確認メールから戻る先は、ログインしなくても開けるログイン画面にする。
  // (戻った時点ではまだセッションが無いので、保護されたページを直接指定すると入口で弾かれてしまう)
  // ログイン画面がセッションを確立したあと、next の元のページへ移動する
  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}${buildLoginUrl(redirectPath)}` : undefined;

  async function saveProfile(userId: string, name: string) {
    // 表示名の保存に失敗しても、登録・ログイン自体は成功しているので画面は止めない
    await supabase.from("profiles").upsert({ id: userId, display_name: name });
  }

  function finish() {
    router.replace(redirectPath);
    router.refresh();
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setMessage(null);

    const email = identifier.trim().toLowerCase();
    const emailCheck = validateEmail(email);
    if (!emailCheck.ok) return setError(emailCheck.message ?? "メールアドレスが正しくありません。");
    const pwCheck = validatePassword(password);
    if (!pwCheck.ok) return setError(pwCheck.message ?? "パスワードが正しくありません。");

    const name = displayName.trim() || email.split("@")[0];
    setSubmitting(true);

    if (isUpgrade) {
      // 匿名ユーザーのまま、メールとパスワードを設定する(ユーザーIDは変わらない)
      const { error: updateError } = await supabase.auth.updateUser(
        { email, password, data: { display_name: name } },
        { emailRedirectTo: redirectTo }
      );
      if (updateError) {
        setSubmitting(false);
        const text = updateError.message.toLowerCase();
        setError(
          text.includes("already") || text.includes("exists")
            ? "このメールアドレスは既に使われています。別のメールアドレスを入力してください。"
            : "登録できませんでした: " + updateError.message
        );
        return;
      }
      // メール確認が必要な設定だと、確認が済むまで匿名のまま。結果を見て案内を分ける
      const { data: refreshed } = await supabase.auth.getUser();
      setSubmitting(false);
      if (refreshed.user && !refreshed.user.is_anonymous) {
        await saveProfile(refreshed.user.id, name);
        finish();
      } else {
        setMessage(
          `${email} に確認メールを送りました。メール内のリンクを開くと引き継ぎが完了します。それまで、これまでの旅行データはそのまま残ります。`
        );
      }
      return;
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { display_name: name }, emailRedirectTo: redirectTo },
    });
    setSubmitting(false);

    if (signUpError) {
      const text = signUpError.message.toLowerCase();
      setError(
        text.includes("already") || text.includes("registered")
          ? "このメールアドレスは既に登録されています。「ログイン」をお試しください。"
          : "登録できませんでした: " + signUpError.message
      );
      return;
    }
    // メール確認が有効だと、登録済みのアドレスでもエラーにならず identities が空で返る
    if (data.user && data.user.identities?.length === 0) {
      setError("このメールアドレスは既に登録されています。「ログイン」をお試しください。");
      return;
    }
    if (data.session && data.user) {
      await saveProfile(data.user.id, name);
      finish();
      return;
    }
    setMessage(
      `${email} に確認メールを送りました。メール内のリンクを開くと登録が完了します。届かないときは迷惑メールフォルダもご確認ください。`
    );
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setMessage(null);

    if (!identifier.trim()) return setError("メールアドレスを入力してください。");
    if (!password) return setError("パスワードを入力してください。");

    setSubmitting(true);
    // @ が無い入力は、以前のユーザーIDでのログインとして扱う(既存アカウントを使い続けられるように)
    const { email } = loginIdentifierToEmail(identifier);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    setSubmitting(false);

    if (signInError) {
      const text = signInError.message.toLowerCase();
      setError(
        text.includes("confirm")
          ? "メールアドレスの確認がまだ完了していません。届いた確認メールのリンクを開いてください。"
          : "メールアドレス(またはユーザーID)かパスワードが正しくありません。"
      );
      return;
    }
    finish();
  }

  async function handleGoogle() {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    setMessage(null);

    const { error: oauthError } = isUpgrade
      ? await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo } })
      : await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });

    // 成功するとGoogleの画面へ移動するので、ボタンはそのまま無効にしておく
    if (oauthError) {
      setSubmitting(false);
      setError(
        isUpgrade
          ? "Googleアカウントへの引き継ぎを開始できませんでした。メールアドレスでの登録をお試しください。"
          : "Googleログインを開始できませんでした。しばらくしてからお試しください。"
      );
    }
  }

  function toggleMode(next: "register" | "login") {
    setMode(next);
    setError(null);
    setMessage(null);
  }

  const submitLabel = submitting
    ? "処理中…"
    : isUpgrade
      ? "アカウントを登録して引き継ぐ"
      : mode === "register"
        ? "アカウントを作成する"
        : "ログインする";

  return (
    <div className="w-full">
      {!isUpgrade && (
        <div className="relative flex rounded-2xl bg-paper-line/40 p-1.5 shadow-2xs">
          {(
            [
              ["login", "ログイン"],
              ["register", "新規登録"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => toggleMode(value)}
              className={`flex-1 min-h-[44px] rounded-xl text-sm font-bold transition-all cursor-pointer active:scale-98 ${
                mode === value
                  ? "bg-white text-ink shadow-sm ring-1 ring-black/5"
                  : "text-ink-text/60 hover:text-ink-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      <p className="mt-4 text-xs sm:text-sm text-ink-text/65 leading-relaxed">
        {isUpgrade
          ? "これまで使っていた旅行・チャット・メンバーの情報はそのまま引き継がれます。メールアドレスとパスワードを登録してください。"
          : mode === "register"
            ? "メールアドレスとパスワードでアカウントを無料作成します。"
            : "登録したメールアドレスとパスワードでログインします。"}
      </p>

      <form
        onSubmit={mode === "register" ? handleRegister : handleLogin}
        className="mt-4 space-y-3.5"
        noValidate
      >
        <div>
          <label htmlFor="auth-id" className="mb-1.5 block text-xs font-semibold text-ink-text/80">
            メールアドレス
            {mode === "login" && (
              <span className="ml-1 text-[11px] font-normal text-ink-text/50">(以前のユーザーIDも使えます)</span>
            )}
          </label>
          <input
            id="auth-id"
            type={mode === "login" ? "text" : "email"}
            inputMode="email"
            autoComplete={mode === "login" ? "username" : "email"}
            autoCapitalize="none"
            autoCorrect="off"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="例: you@example.com"
            className={inputClass}
          />
        </div>

        {mode === "register" && (
          <div>
            <label htmlFor="auth-name" className="mb-1.5 block text-xs font-semibold text-ink-text/80">
              表示名 <span className="text-[11px] font-normal text-ink-text/50">(ニックネーム・後から変更可能)</span>
            </label>
            <input
              id="auth-name"
              type="text"
              autoComplete="nickname"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例: やまだ"
              className={inputClass}
            />
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="auth-pw" className="block text-xs font-semibold text-ink-text/80">
              パスワード{mode === "register" && <span className="ml-1 text-[11px] font-normal text-ink-text/50">(6文字以上)</span>}
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="min-h-[32px] px-1 text-xs text-ink-text/60 hover:text-ink cursor-pointer"
            >
              {showPassword ? "非表示" : "表示する"}
            </button>
          </div>
          <input
            id="auth-pw"
            type={showPassword ? "text" : "password"}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className={inputClass}
          />
          {mode === "login" && !isUpgrade && (
            <Link
              href="/auth/reset"
              className="mt-1.5 inline-flex min-h-[36px] items-center text-xs text-teal hover:underline"
            >
              パスワードを忘れた場合
            </Link>
          )}
        </div>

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
          disabled={submitting || !identifier.trim() || !password}
          className="flex w-full min-h-[50px] items-center justify-center rounded-xl bg-amber px-5 py-3 text-base font-bold text-on-amber shadow-sm transition hover:opacity-90 disabled:opacity-50 cursor-pointer active:scale-98"
        >
          {submitLabel}
        </button>
      </form>

      {!isUpgrade && (
        <p className="mt-4 text-center text-xs sm:text-sm text-ink-text/60">
          {mode === "login" ? "アカウントをお持ちでないですか？" : "すでにアカウントをお持ちですか？"}
          <button
            type="button"
            onClick={() => toggleMode(mode === "login" ? "register" : "login")}
            className="ml-1 inline-flex min-h-[36px] items-center font-bold text-teal hover:underline cursor-pointer"
          >
            {mode === "login" ? "新規登録はこちら" : "ログインはこちら"}
          </button>
        </p>
      )}

      <div className="my-5 flex items-center gap-3 text-xs text-ink-text/40">
        <span className="h-px flex-1 bg-paper-line" />
        または
        <span className="h-px flex-1 bg-paper-line" />
      </div>

      <button
        type="button"
        onClick={handleGoogle}
        disabled={submitting}
        className="flex w-full min-h-[48px] items-center justify-center gap-2.5 rounded-xl border border-paper-line bg-white px-4 py-2.5 text-sm font-semibold text-ink-text shadow-2xs transition hover:bg-paper-line/20 disabled:opacity-50 cursor-pointer active:scale-98"
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
        </svg>
        <span>{isUpgrade ? "Googleアカウントで引き継ぐ" : "Google でログイン / 登録"}</span>
      </button>
    </div>
  );
}
