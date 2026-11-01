/** Fail closed before a database/browser suite can touch the everyday dataset. */
export function requireTestEnvironment(browser = false, env: Record<string, string | undefined> = process.env) {
  const fail = () => { throw new Error("Run npm run test:local: database/browser tests require the isolated test stack on 55421/55422."); };
  let api: URL, database: URL;
  try {
    api = new URL(env.TEST_SUPABASE_URL ?? "");
    database = new URL(env.TEST_DATABASE_URL ?? "");
  } catch { return fail(); }
  if (api.origin !== "http://127.0.0.1:55421" || api.pathname !== "/" || api.username || api.password || api.search || api.hash ||
    database.protocol !== "postgresql:" || database.hostname !== "127.0.0.1" || database.port !== "55422" || database.pathname !== "/postgres" || database.username !== "postgres" || database.search || database.hash ||
    !env.TEST_SUPABASE_PUBLISHABLE_KEY || !env.TEST_SUPABASE_SERVICE_ROLE_KEY) fail();
  if (browser && (env.NEXT_PUBLIC_SUPABASE_URL !== api.origin || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY !== env.TEST_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY !== env.TEST_SUPABASE_SERVICE_ROLE_KEY || !/^[a-f0-9]{64}$/.test(env.ATTEMPT_SIGNING_SECRET ?? ""))) fail();
}
