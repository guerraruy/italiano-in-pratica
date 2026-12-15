import { afterAll, beforeAll, expect, it } from "vitest";
import { openAdminAuthFixture } from "@/tests/fixtures/admin-auth";

let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
beforeAll(async () => { fixture = await openAdminAuthFixture(); });
afterAll(async () => { await fixture?.close(); });

it("restricts all snapshot access to the trusted RPC and cascades account deletion", async () => {
  const { db } = fixture;
  for (const role of ["anon", "authenticated", "service_role"]) {
    const rights = await db.query(`select has_function_privilege($1,'public.study_progress(uuid,uuid,jsonb)','execute') as rpc,
      has_table_privilege($1,'private.conjugation_progress','select,insert,update,delete') as direct`, [role]);
    expect(rights.rows[0]).toEqual({ rpc: role === "service_role", direct: false });
  }
  const a = await fixture.identity("student"), b = await fixture.identity("student");

  const read = (user: string, version: string | null = null, replacement: Record<string,string> | null = null) =>
    db.query("select public.study_progress($1,$2,$3) as data", [user, version, replacement]).then(r => r.rows[0].data);
  const key = JSON.stringify(["andare","gerundio",null,null]);
  for (const [status, verified] of [["pending", true], ["rejected", true], ["approved", false]] as const) {
    const denied = await fixture.identity("student", status);
    // Approval itself requires verification. Simulate loss of verification afterward.
    if (!verified) await db.query("update auth.users set email_confirmed_at=null where id=$1", [denied.id]);
    await expect(read(denied.id)).rejects.toMatchObject({ code: "42501" });
    await expect(read(denied.id, null, { [key]: "1" })).rejects.toMatchObject({ code: "42501" });
  }
  await expect(read(a.id, null, { [key]: "111111" })).rejects.toMatchObject({ code: "22023" });
  const first = await read(a.id, null, { [key]: "110" });
  expect((await read(a.id)).history).toEqual({ [key]: "110" });
  expect((await read(b.id)).history).toEqual({});
  await expect(read(a.id, null, {})).rejects.toMatchObject({ code: "40001" });
  const cleared = await read(a.id, first.version, {});
  expect(cleared.version).not.toBe(first.version);
  await expect(read(a.id, first.version, { [key]: "1" })).rejects.toMatchObject({ code: "40001" });
  expect((await read(a.id)).history).toEqual({});
  await db.query("update public.profiles set approval_status='suspended' where id=$1", [a.id]);
  await expect(read(a.id)).rejects.toMatchObject({ code: "42501" });
  await expect(read(a.id, cleared.version, {})).rejects.toMatchObject({ code: "42501" });
  await db.query("delete from auth.users where id=$1", [a.id]);
  expect((await db.query("select 1 from private.conjugation_progress where user_id=$1", [a.id])).rowCount).toBe(0);
});
