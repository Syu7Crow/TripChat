import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { buildLoginUrl } from "@/lib/auth-utils";

/**
 * 入口でのログイン確認(Cookieのセッションを見るだけの簡易チェック)。
 * - 未ログイン、または以前の匿名ログインのまま → ログイン画面へ(元のページは ?next= に載せる)
 * - 同時に、期限が近いセッションのトークンを更新して Cookie に書き戻す
 *
 * ここは「画面を出さない」ための入口。データの保護は Supabase の RLS が担う。
 * 画面側の useRequireUser も同じ判定をしているので、ここが通らなくても未ログインでは使えない。
 */

/** ログインしなくても開ける画面 */
const PUBLIC_PATHS = ["/login", "/auth"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );

  // JWTの署名を検証してユーザーを確かめる(トークン更新もここで行われる)
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  const loggedIn = !!claims?.sub && claims.is_anonymous !== true;

  if (!loggedIn && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    const target = new URL(buildLoginUrl(pathname + search), request.url);
    url.pathname = target.pathname;
    url.search = target.search;
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  // API・静的ファイル・画像は対象外(APIは各ルートで認証を確認している)
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
