import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

// Refresh before request-scoped Supabase reads, including public pages visited
// by a signed-in admin. Otherwise a read-only page could rotate and lose cookies.
// Authorization remains in each protected read; public practice has no guard.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  try {
    const { url, key } = getSupabasePublicConfig();
    const client = createServerClient(url, key, {
      cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (values, headers) => {
          for (const { name, value } of values) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of values) response.cookies.set(name, value, options);
          for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
        },
      },
    });
    await client.auth.getUser();
  } catch { /* Protected reads fail closed with safe Italian feedback. */ }
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.append("Vary", "Cookie");
  return response;
}

export const config = { matcher: ["/", "/admin/:path*", "/api/admin/:path*", "/catalogo/:path*", "/api/attempts/:path*"] };
