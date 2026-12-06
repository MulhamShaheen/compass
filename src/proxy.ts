import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions, isLocalMode, supabaseEnv } from "./lib/supabase/env";

const PUBLIC_PATHS = ["/login", "/auth/", "/offline"];

/**
 * Runs before every page request: refreshes the Supabase session cookie and sends
 * signed-out visitors to /login. Pages and actions still check the user themselves;
 * this is the optimistic first gate.
 */
export async function proxy(request: NextRequest) {
  if (isLocalMode()) return NextResponse.next();

  const { pathname, searchParams } = request.nextUrl;
  if (pathname === "/api/mcp" || pathname === "/.well-known/oauth-protected-resource/api/mcp") return NextResponse.next();
  // The scheduled job authenticates its bearer token in the route handler.
  if (pathname === "/api/cron/calendar-sync") return NextResponse.next();

  // If Supabase falls back to the Site URL, the magic-link code lands on "/". Finish it here.
  if (pathname === "/" && searchParams.has("code")) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/callback";
    return NextResponse.redirect(url);
  }

  let response = NextResponse.next({ request });
  const { url, key } = supabaseEnv();
  const supabase = createServerClient(url, key, {
    cookieOptions: authCookieOptions,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims?.sub;
  const isPublic = pathname === "/mcp/consent" || PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p));

  if ((!signedIn && !isPublic) || (signedIn && pathname === "/login")) {
    const target = request.nextUrl.clone();
    target.pathname = signedIn ? "/" : "/login";
    target.search = "";
    const redirect = NextResponse.redirect(target);
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    redirect.headers.set("Cache-Control", "private, no-store");
    return redirect;
  }
  return response;
}

export const config = {
  // Static files, the manifest and the service worker are public: browsers fetch them without the session.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
