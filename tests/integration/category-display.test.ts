import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Client } from "pg";
import { NextRequest } from "next/server";
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => client }));
import { GET, POST } from "@/app/api/admin/categories/route";
import { readCategorySettings } from "@/lib/categories/read";
import { readCatalog } from "@/lib/catalog/queries";
import { categoryHref } from "@/lib/catalog/catalog";
import { getPracticeSetup } from "@/lib/catalog/practice";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let client: SupabaseClient;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
let closed = false;
const payload = (version: string | null, extra = {}) => ({ id: "conjugation", title: "Titolo aggiornato", description: "Descrizione aggiornata.", version, ...extra });
const request = (input: unknown, origin = "http://localhost") => new NextRequest("http://localhost/api/admin/categories", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(input) });
const snapshot = async () => {
  const result: Record<string, unknown> = {};
  const tables = (await fixture.db.query("select tablename from pg_tables where schemaname='public' and tablename<>'category_display_settings' order by tablename")).rows;
  for (const { tablename } of tables) {
    if (!/^[a-z_]+$/.test(tablename)) throw new Error();
    result[tablename] = (await fixture.db.query(`select count(*)::int n,md5(coalesce(string_agg(to_jsonb(t)::text,'' order by to_jsonb(t)::text),'')) hash from public.${tablename} t`)).rows;
  }
  result.policies = (await fixture.db.query("select * from pg_policies where schemaname='public' and tablename<>'category_display_settings' order by tablename,policyname")).rows;
  result.grants = (await fixture.db.query("select * from information_schema.role_table_grants where table_schema='public' and table_name<>'category_display_settings' order by table_name,grantee,privilege_type")).rows;
  return result;
};
beforeAll(async () => { fixture = await openAdminAuthFixture(); client = fixture.client(); admin = await fixture.identity(); });
afterAll(async () => { if (!closed) await fixture?.close(); });
describe("category-display isolated Auth, migration and RLS", () => {
  it("replays the additive migration on populated data with exact preservation of every existing public table/policy/grant", async () => {
    const before = await snapshot();
    await fixture.db.query("begin");
    try {
      await fixture.db.query("drop function public.save_category_display(text,text,text,timestamptz); drop table public.category_display_settings;");
      await fixture.db.query(readFileSync("supabase/migrations/20261115000000_category_display_settings.sql", "utf8"));
      expect(await snapshot()).toEqual(before);
      const rows = (await fixture.db.query("select category_id,title,description from public.category_display_settings order by category_id")).rows;
      expect(rows.map(row => [row.category_id, row.title])).toEqual([
        ["conjugation", "Coniugazioni verbali"], ["grammar:congiuntivo-che-di-infinito", "Congiuntivo e infinito"], ["grammar:preposizioni", "Preposizioni italiane"], ["pronouns", "Pronomi diretti e indiretti"],
      ]);
      expect(rows.every(row => row.description.length > 0)).toBe(true);
    } finally { await fixture.db.query("rollback"); }
  });
  it("allows only published public metadata and denies anonymous writes and private keys", async () => {
    expect((await GET()).status).toBe(401);
    expect((await POST(request(payload(null)))).status).toBe(401);
    const settings = await readCategorySettings(client);
    expect(settings.map(row => row.category_id)).toEqual(["conjugation", "pronouns"]);
    expect((await client.from("category_display_settings").insert({ category_id: "grammar:articoli", title: "X", description: "" })).error).not.toBeNull();
    expect((await client.rpc("save_category_display", { target_category: "conjugation", public_title: "X", public_description: "", expected_version: null })).error).not.toBeNull();
    expect((await client.from("revision_answer_keys").select("*")).error).not.toBeNull();
    await fixture.db.query("begin");
    try {
      await fixture.db.query("update public.quiz_editions set visibility='unpublished' where quiz_id=(select id from public.quizzes where primary_category='conjugation')");
      // Check with the same SQL role inside the transaction, so it sees the change.
      await fixture.db.query("set local role anon");
      expect((await fixture.db.query("select category_id from public.category_display_settings order by category_id")).rows).toEqual([{ category_id: "pronouns" }]);
    } finally { await fixture.db.query("rollback"); }
  });
  it.each(["pending", "approved", "rejected", "suspended"])("denies %s students despite forged metadata through HTTP, RPC and direct RLS", async status => {
    const user = await fixture.identity("student", status);
    client = fixture.client();
    expect((await client.auth.signInWithPassword({ email: user.email, password: user.password })).error).toBeNull();
    expect((await POST(request(payload(null)))).status).toBe(403);
    expect((await GET()).status).toBe(403);
    const mutation = await client.from("category_display_settings").update({ title: "Forbidden" }).eq("category_id", "conjugation").select();
    expect(mutation.error).toBeNull(); expect(mutation.data).toEqual([]);
    expect((await client.from("category_display_settings").insert({ category_id: "grammar:articoli", title: "Forbidden", description: "" })).error).not.toBeNull();
    expect((await client.rpc("save_category_display", { target_category: "conjugation", public_title: "Forbidden", public_description: "", expected_version: null })).error?.code).toBe("42501");
    expect((await readCategorySettings(client)).find(row => row.category_id === "conjugation")?.title).toBe("Coniugazioni verbali");
  });
  it("saves and reloads with fresh clients, rejects stale writes and preserves all content and filters", async () => {
    client = fixture.client(); await client.auth.signInWithPassword({ email: admin.email, password: admin.password });
    const before = await snapshot();
    const anonymous = fixture.client();
    const catalogBefore = await readCatalog(anonymous);
    const practiceBefore = await getPracticeSetup("ripasso-sintetico", 1);
    const list = await GET(); expect(list.status).toBe(200); expect(list.headers.get("cache-control")).toContain("no-store");
    const token = (await list.json()).find((row: { id: string }) => row.id === "conjugation").version;
    const save = await POST(request(payload(token))); expect(save.status).toBe(200);
    const result = await save.json(); expect(result.version).not.toBe(token);
    expect((await POST(request(payload(token)))).status).toBe(409);
    expect((await readCategorySettings(anonymous)).find(row => row.category_id === "conjugation")).toMatchObject({ title: "Titolo aggiornato", description: "Descrizione aggiornata." });
    expect(await readCatalog(anonymous)).toEqual(catalogBefore);
    expect(await getPracticeSetup("ripasso-sintetico", 1)).toEqual(practiceBefore);
    expect(categoryHref("conjugation")).toBe("/catalogo/categorie/conjugation");
    expect(await snapshot()).toEqual(before);
    const newRow = await POST(request(payload(null, { id: "grammar:articoli", title: "Articoli nuovi", description: "" })));
    expect(newRow.status).toBe(200);
    expect((await POST(request(payload(null, { id: "grammar:articoli" })))).status).toBe(409);
  });
  it("rejects invalid/unknown input, cross-origin changes, rekeys and deletes", async () => {
    for (const extra of [{ title: " " }, { title: "a".repeat(201) }, { description: "a".repeat(1001) }, { id: "grammar:missing" }, { role: "admin" }, { version: "forged" }]) expect((await POST(request(payload(null, extra)))).status).toBe(400);
    expect((await POST(request(payload(null), "https://evil.example"))).status).toBe(403);
    expect((await client.from("category_display_settings").update({ category_id: "changed" }).eq("category_id", "conjugation")).error?.code).toBe("42501");
    expect((await client.from("category_display_settings").delete().eq("category_id", "conjugation")).error?.code).toBe("42501");
    expect((await client.from("category_display_settings").update({ title: "" }).eq("category_id", "conjugation")).error?.code).toBe("23514");
    expect((await client.rpc("save_category_display", { target_category: "conjugation", public_title: "a".repeat(201), public_description: "", expected_version: null })).error?.code).toBe("22023");
  });
  it("rechecks live admin approval and verification on every write", async () => {
    try {
      await fixture.db.query("update public.profiles set approval_status='suspended' where id=$1", [admin.id]);
      expect((await POST(request(payload(null)))).status).toBe(403);
      expect((await client.rpc("save_category_display", { target_category: "conjugation", public_title: "Forbidden", public_description: "", expected_version: null })).error?.code).toBe("42501");
      await fixture.db.query("update public.profiles set approval_status='approved' where id=$1", [admin.id]);
      await fixture.db.query("update auth.users set email_confirmed_at=null where id=$1", [admin.id]);
      expect((await POST(request(payload(null)))).status).toBe(403);
    } finally { await fixture.db.query("update auth.users set email_confirmed_at=now() where id=$1", [admin.id]); }
  });
  it("retains saved metadata across a restart of only this newly owned disposable database", async () => {
    await fixture.close(); closed = true;
    const ids = execFileSync("docker", ["ps", "-q", "--filter", "publish=55422"], { encoding: "utf8" }).trim().split(/\s+/).filter(Boolean);
    expect(ids).toHaveLength(1);
    const [container] = JSON.parse(execFileSync("docker", ["inspect", ids[0]], { encoding: "utf8" }));
    expect(container.Config.Labels["com.supabase.cli.project"]).toMatch(/^iip-tests-[a-f0-9]+$/);
    expect(container.HostConfig.PortBindings["5432/tcp"]).toEqual([{ HostIp: "127.0.0.1", HostPort: "55422" }]);
    execFileSync("docker", ["restart", ids[0]], { stdio: "ignore", timeout: 30000 });
    await expect.poll(async () => {
      const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
      try { await db.connect(); return (await db.query("select title from public.category_display_settings where category_id='conjugation'")).rows[0]?.title; }
      catch { return null; } finally { await db.end(); }
    }, { timeout: 20000 }).toBe("Titolo aggiornato");
  });
});
