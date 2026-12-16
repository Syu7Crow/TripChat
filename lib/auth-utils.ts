/**
 * 認証まわりの共通ユーティリティ。
 *
 * 以前のアカウントは「ユーザーID + パスワード」で、Supabase Auth には内部用メール
 * (例: taro_123@tripchat.local)として登録されている。
 * 正式ログインはメールアドレスに切り替えるが、既存アカウントを失わないよう、
 * 「@ を含まない入力は従来のユーザーID」として扱うログインだけは残している。
 */

export const INTERNAL_EMAIL_DOMAIN = "@tripchat.local";

/** ユーザーIDを内部用メールアドレスに変換。例: "taro_123" -> "taro_123@tripchat.local" */
export function idToInternalEmail(username: string): string {
  return `${username.toLowerCase().trim()}${INTERNAL_EMAIL_DOMAIN}`;
}

/** 内部用メール(従来のユーザーIDアカウント)か */
export function isInternalEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(INTERNAL_EMAIL_DOMAIN);
}

/** 画面に出すアカウント名。従来のIDアカウントは「ID: xxx」、それ以外はメールアドレス */
export function formatAccountLabel(email: string | null | undefined): string {
  if (!email) return "未設定";
  if (isInternalEmail(email)) {
    return `ID: ${email.slice(0, -INTERNAL_EMAIL_DOMAIN.length)}`;
  }
  return email;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(value: string): { ok: boolean; message?: string } {
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, message: "メールアドレスを入力してください。" };
  if (!EMAIL_PATTERN.test(trimmed)) {
    return { ok: false, message: "メールアドレスの形式が正しくありません。" };
  }
  if (isInternalEmail(trimmed)) {
    return { ok: false, message: "このメールアドレスは使用できません。" };
  }
  return { ok: true };
}

/**
 * ログイン欄の入力を Supabase Auth のメールに直す。
 * @ を含めばメールアドレス、含まなければ従来のユーザーID(内部用メール)として扱う。
 */
export function loginIdentifierToEmail(input: string): { email: string; legacyId: boolean } {
  const trimmed = input.trim();
  if (trimmed.includes("@")) return { email: trimmed.toLowerCase(), legacyId: false };
  return { email: idToInternalEmail(trimmed), legacyId: true };
}

export const MIN_PASSWORD_LENGTH = 6;

export function validatePassword(password: string): { ok: boolean; message?: string } {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return { ok: false, message: `パスワードは${MIN_PASSWORD_LENGTH}文字以上で入力してください。` };
  }
  return { ok: true };
}

/**
 * ログイン後の戻り先として安全なパスだけを返す(オープンリダイレクト対策)。
 * "/" で始まる同一サイト内のパスのみ許可し、"//evil.example" や "/\evil" は拒否する。
 * ログイン画面自身へ戻るループも避ける。
 */
export function sanitizeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return fallback;
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//") || decoded.includes("\\")) return fallback;
  if (/[\u0000-\u001f]/.test(decoded)) return fallback;
  if (decoded === "/login" || decoded.startsWith("/login?") || decoded.startsWith("/login/")) return fallback;
  return decoded;
}

/** 未ログインのときにログイン画面へ送る URL(元のページは next に載せる) */
export function buildLoginUrl(nextPath: string): string {
  const next = sanitizeNextPath(nextPath);
  return next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
}
