import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { getSupabasePublicConfig } from "@/lib/supabase/config";
import { theoryRouteExists } from "@/lib/theory/lessons";

// Refresh before request-scoped Supabase reads, including public pages visited
// by a signed-in admin. Otherwise a read-only page could rotate and lose cookies.
// Authorization remains in each protected read; public practice has no guard.
export async function proxy(request: NextRequest) {
  let missingTheory = false;
  if (request.nextUrl.pathname.startsWith("/teoria/")) {
    const slug = request.nextUrl.pathname.slice("/teoria/".length);
    try { missingTheory = !(await theoryRouteExists(slug)); }
    catch { /* Let the page's safe Italian error boundary handle filesystem outages. */ }
  }
  const makeResponse = () => missingTheory
    ? NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404, request })
    : NextResponse.next({ request });
  let response = makeResponse();
  try {
    const { url, key } = getSupabasePublicConfig();
    const client = createServerClient(url, key, {
      cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (values, headers) => {
          for (const { name, value } of values) request.cookies.set(name, value);
          response = makeResponse();
          for (const { name, value, options } of values) response.cookies.set(name, value, options);
          for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
        },
      },
    });
    await client.auth.getUser();
  } catch { /* Protected reads fail closed with safe Italian feedback. */ }
  if (request.nextUrl.pathname === "/auth/recupera" || request.nextUrl.pathname === "/nuova-password") response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.append("Vary", "Cookie");
  return response;
}

// The shell reads account status on every page, including not-found routes.
// Refresh before all those reads; no public route is protected by this proxy.
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
