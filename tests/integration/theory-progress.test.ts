import { afterAll, beforeAll, expect, it } from "vitest";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";

let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
beforeAll(async () => { fixture = await openAdminAuthFixture(); });
afterAll(async () => { await fixture?.close(); });

it("keeps theory progress private, isolates learners, rejects stale marks and erases with the account", async () => {
  const { db } = fixture;
  for (const role of ["anon", "authenticated", "service_role"]) {
    const rights = await db.query(`select has_function_privilege($1,'public.theory_progress(uuid,text,text,text)','execute') as rpc,
      has_table_privilege($1,'private.theory_progress','select,insert,update,delete') as direct,
      (select relrowsecurity from pg_class where oid='private.theory_progress'::regclass) as rls`, [role]);
    expect(rights.rows[0]).toEqual({ rpc: role === "service_role", direct: false, rls: true });
  }
  const progress = (user: string, lesson: string | null = null, expected: string | null = null, state: string | null = null) =>
    db.query("select public.theory_progress($1,$2,$3,$4) as marks", [user, lesson, expected, state]).then(r => r.rows[0].marks);
  const a = await fixture.identity("student"), b = await fixture.identity("student");
  const denied = await fixture.identity("student", "pending");
  await expect(progress(denied.id, "prima", null, "studied")).rejects.toMatchObject({ code: "42501" });
  expect(await progress(a.id)).toEqual({});
  expect(await progress(a.id, "prima", null, "studied")).toEqual({ prima: "studied" });
  expect(await progress(b.id)).toEqual({});
  expect(await progress(a.id, "prima", "studied", "review")).toEqual({ prima: "review" });
  await expect(progress(a.id, "prima", "studied", "practice")).rejects.toMatchObject({ code: "40001" });
  expect(await progress(a.id, "seconda", null, "mastered")).toEqual({ prima: "review", seconda: "mastered" });
  expect(await progress(a.id, "prima", "review", null)).toEqual({ seconda: "mastered" });
  await expect(progress(a.id, "bad/slug", null, "review")).rejects.toMatchObject({ code: "23514" });
  await expect(progress(a.id, "prima", null, "invalid")).rejects.toMatchObject({ code: "23514" });
  await db.query("update auth.users set email_confirmed_at=null where id=$1", [a.id]);
  await expect(progress(a.id)).rejects.toMatchObject({ code: "42501" });
  await db.query("delete from auth.users where id=$1", [a.id]);
  expect((await db.query("select 1 from private.theory_progress where user_id=$1", [a.id])).rows).toHaveLength(0);
});
