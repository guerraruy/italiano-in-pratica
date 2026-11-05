import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Client } from "pg";

// Out-of-band, ephemeral LOCAL identities; no signup endpoint or seeded password.
export async function openAdminAuthFixture() {
  const endpoint = new URL(process.env.TEST_SUPABASE_URL ?? "http://invalid");
  const database = new URL(process.env.TEST_DATABASE_URL ?? "http://invalid");
  if (endpoint.origin !== "http://127.0.0.1:55421" || endpoint.pathname !== "/" || endpoint.search || endpoint.hash || endpoint.username || endpoint.password ||
      database.protocol !== "postgresql:" || database.hostname !== "127.0.0.1" || database.port !== "55422" || database.pathname !== "/postgres" || database.username !== "postgres" || database.search || database.hash) throw new Error("Use only the disposable local Auth/database.");
  const key = process.env.TEST_SUPABASE_PUBLISHABLE_KEY;
  const serviceKey = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !serviceKey) throw new Error("Explicit local test keys required.");
  const owner = createClient(endpoint.href, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const db = new Client({ connectionString: database.href, ssl: false });
  await db.connect();
  if ((await db.query("select slug from public.quizzes where id='20000000-0000-4000-8000-000000000001'")).rows[0]?.slug !== "ripasso-sintetico") throw new Error("Synthetic database required.");
  const ids: string[] = [];
  return {
    db,
    trackIdentity: (id: string) => { ids.push(id); },
    client: () => createClient(endpoint.href, key, { auth: { persistSession: false, autoRefreshToken: false } }),
    async identity(role = "admin", status = "approved", verified = true) {
      const email = `admin-auth-${randomUUID()}@example.invalid`;
      const password = randomBytes(24).toString("hex");
      const { data, error } = await owner.auth.admin.createUser({ email, password, email_confirm: verified, user_metadata: { role: "admin", approval_status: "approved" } });
      if (error || !data.user) throw new Error("Local fixture creation failed.");
      ids.push(data.user.id);
      await db.query("update public.profiles set role=$1,approval_status=$2 where id=$3", [role, status, data.user.id]);
      return { id: data.user.id, email, password };
    },
    async close() {
      try {
        for (const id of ids) {
          const { error } = await owner.auth.admin.deleteUser(id);
          if (error && error.code !== "user_not_found") throw new Error("Local fixture cleanup failed.");
        }
      } finally { await db.end(); }
    },
  };
}
