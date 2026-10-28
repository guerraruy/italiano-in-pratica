import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicConfig } from "./config";

// Request-scoped, publishable-key client. This does not grant privileged access
// or authorize a user. Session refresh/authorization belongs to later tasks.
export async function createClient() {
  const { url, key } = getSupabasePublicConfig();
  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (values) => {
        // Use cookie-writing auth operations from Server Actions/Route Handlers.
        // Read-only Server Components must not attempt session mutations yet.
        for (const { name, value, options } of values) cookieStore.set(name, value, options);
      },
    },
  });
}
