import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicConfig } from "./config";

// Request-scoped, publishable-key client. This does not grant privileged access
// or authorize a user. Proxy refreshes admin page sessions before rendering.
export async function createClient() {
  const { url, key } = getSupabasePublicConfig();
  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (values) => {
        // Use cookie-writing auth operations from Server Actions/Route Handlers.
        // Proxy persists refreshed page cookies; Server Components cannot write.
        try {
          for (const { name, value, options } of values) cookieStore.set(name, value, options);
        } catch { /* Read-only rendering; auth mutations use Route Handlers. */ }
      },
    },
  });
}
