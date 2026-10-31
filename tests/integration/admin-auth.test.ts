import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET } from "@/app/api/admin/quizzes/route";
import { requireAdmin } from "@/lib/auth/authorization";

let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
const request = (path: string, input: unknown, origin = "http://localhost") => new NextRequest(`http://localhost/api/auth/${path}`, {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(input),
});
const credentials = (user: typeof admin) => ({ email: user.email, password: user.password });
beforeAll(async () => {
  fixture = await openAdminAuthFixture();
  client = fixture.client();
  admin = await fixture.identity();
});
afterAll(async () => { await fixture?.close(); });

describe("admin-auth real Auth and RLS", () => {
  it("denies anonymous direct reads without disclosing draft information", async () => {
    const response = await GET();
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ error: "La sessione non è valida o è scaduta. Accedi di nuovo." });
  });
  it.each([
    ["student", "approved", true], ["student", "pending", true],
    ["student", "rejected", true], ["student", "suspended", true],
    ["admin", "pending", true], ["admin", "rejected", true],
    ["admin", "suspended", true], ["admin", "pending", false],
  ])("denies %s/%s/verified=%s despite forged metadata and direct database access", async (role, status, verified) => {
    const user = await fixture.identity(String(role), String(status), Boolean(verified));
    client = fixture.client();
    const response = await login(request("login", credentials(user)));
    expect(response.status).toBe(verified ? 403 : 401);
    expect((await GET()).status).toBe(401); // refused login clears the new session
    if (verified) {
      expect((await client.auth.signInWithPassword(credentials(user))).error).toBeNull();
      expect((await GET()).status).toBe(403);
      expect((await client.from("edition_revisions").select("id")).data).toEqual([]);
      expect((await client.from("revision_answer_keys").select("question_id")).data).toEqual([]);
      expect((await client.from("quiz_editions").update({ visibility: "archived" }).eq("id", "30000000-0000-4000-8000-000000000001").select("id")).data).toEqual([]);
      expect((await client.from("quizzes").select("id").in("slug", ["ripasso-sintetico", "pronomi", "articoli"])).data).toHaveLength(3);
    }
  });
  it("permits provisioned admin metadata/keys through RLS but projects only list metadata to HTTP", async () => {
    client = fixture.client();
    const response = await login(request("login", credentials(admin)));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const list = await GET();
    expect(list.status).toBe(200);
    const listData = await list.json();
    const data = listData.filter((quiz: { id: string }) => quiz.id === "20000000-0000-4000-8000-000000000001");
    expect(data[0].editions).toHaveLength(2);
    expect(data[0].editions[0]).toEqual({ displayName: null, id: "30000000-0000-4000-8000-000000000001", number: 1, visibility: "published", hasDraft: true, draftId: "40000000-0000-4000-8000-000000000003" });
    for (const marker of ["accepted_answers", "correct_option_id", "explanation", "import_origin", "edited_by", "@example.invalid", "access_token"]) expect(JSON.stringify(data)).not.toContain(marker);
    expect((await client.from("revision_answer_keys").select("question_id").limit(1)).data).toHaveLength(1);
  });
  it("rechecks approval and verification for already signed-in admins", async () => {
    try {
      await fixture.db.query("update public.profiles set approval_status='suspended' where id=$1", [admin.id]);
      expect((await GET()).status).toBe(403);
      expect((await client.from("revision_answer_keys").select("question_id")).data).toEqual([]);
      await fixture.db.query("update public.profiles set approval_status='approved' where id=$1", [admin.id]);
      await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [admin.id]);
      await expect(requireAdmin()).rejects.toMatchObject({ status: 403 });
    } finally { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [admin.id]); }
  });
  it("refreshes an expired local access token using its real refresh token", async () => {
    const { data } = await client.auth.getSession();
    expect(data.session).not.toBeNull();
    const refreshed = fixture.client();
    expect((await refreshed.auth.setSession({ access_token: `${Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url")}.${Buffer.from(JSON.stringify({ exp: 1 })).toString("base64url")}.c2ln`, refresh_token: data.session!.refresh_token })).error).toBeNull();
    client = refreshed;
    expect((await GET()).status).toBe(200);
  });
  it("logs out and denies subsequent protected reads", async () => {
    expect((await logout(request("logout", {}))).status).toBe(200);
    expect((await GET()).status).toBe(401);
  });
  it("rejects forged and invalidated refresh sessions", async () => {
    client = fixture.client();
    expect((await client.auth.setSession({ access_token: "forged.invalid.token", refresh_token: "invalid-refresh-token" })).error).not.toBeNull();
    expect((await GET()).status).toBe(401);
  });
  it("rejects cross-origin auth changes and user-editable privilege fields", async () => {
    expect((await login(request("login", credentials(admin), "https://evil.example"))).status).toBe(403);
    expect((await logout(request("logout", {}, "https://evil.example"))).status).toBe(403);
    expect((await login(request("login", { ...credentials(admin), role: "admin" }))).status).toBe(400);
    expect((await login(request("login", { ...credentials(admin), password: "wrong-password" }))).status).toBe(401);
    expect((await GET()).status).toBe(401);
  });
});
