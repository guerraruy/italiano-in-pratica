import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { openAdminAuthFixture } from "./admin-auth";
import { basicQuiz } from "./import-schema";

export async function openTransportFixture() {
  const auth = await openAdminAuthFixture();
  // This permission belongs only to the fresh runner project, not just a port.
  const ids = execFileSync("docker", ["ps", "-q", "--filter", "publish=55422"], { encoding: "utf8" }).trim().split(/\s+/).filter(Boolean);
  if (ids.length !== 1) throw Error("Owned disposable project required");
  const [container] = JSON.parse(execFileSync("docker", ["inspect", ids[0]], { encoding: "utf8" }));
  if (!/^iip-tests-[a-f0-9]{12}$/.test(container.Config.Labels["com.supabase.cli.project"]) || JSON.stringify(container.NetworkSettings.Ports["5432/tcp"]) !== JSON.stringify([{ HostIp: "127.0.0.1", HostPort: "55422" }])) throw Error("Owned disposable bindings required");
  const service = createClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const actor = await auth.identity();
  const gate = (enabled: boolean) => auth.db.query("update private.admin_transport_gate set enabled=$1 where singleton", [enabled]);
  async function rpc(operation: string, input: object, actorId = actor.id) {
    return service.rpc("qs_admin_transport", { actor_id: actorId, operation, input });
  }
  async function invoke(operation: string, input: object, actorId = actor.id) {
    const result = await rpc(operation, input, actorId);
    if (result.error) throw Object.assign(new Error("Synthetic transport rejected"), { code: result.error.code });
    return result.data;
  }
  const families: string[] = [];
  async function empty() {
    const family = randomUUID(), groupId = randomUUID();
    await auth.db.query("insert into public.quizzes(id,slug,title,primary_category) values($1,$2,'Trasporto sintetico','grammar:articoli')", [family, `transport-${family}`]);
    await auth.db.query("insert into public.quiz_editions(id,quiz_id,number) values($1,$2,1)", [groupId, family]);
    families.push(family);
    return { family, groupId };
  }
  async function draft() {
    const f = await empty();
    const result = await invoke("begin", { groupId: f.groupId, sourceId: null, activeRevisionId: null, operationId: randomUUID(), title: "Bozza di prova", settings: basicQuiz().edition.settings });
    return { ...f, ...result, activeRevisionId: null };
  }
  return { ...auth, actor, service, gate, rpc, invoke, empty, draft, trackFamily: (id: string) => families.push(id),
    async close() {
      try {
        await gate(false);
        await auth.db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: actor.id, role: "authenticated" })]);
        // Remove only this fixture's families, destinations before active sources.
        // Retained attribution intentionally prevents deleting their admin first.
        for (let step = 0; step < 100; step++) {
          const groups = (await auth.db.query("select id from public.quiz_editions where quiz_id=any($1::uuid[]) order by id", [families])).rows;
          if (!groups.length) break;
          let removed = false;
          for (const group of groups) {
            const impact = (await auth.db.query("select public.preview_quiz_group_deletion($1) result", [group.id])).rows[0].result;
            if (impact.activeCopies) continue;
            await auth.db.query("select private.qs_delete_group($1,$2,'ELIMINA')", [group.id, impact.fingerprint]); removed = true;
          }
          if (!removed) throw Error("Synthetic cleanup dependency did not progress");
        }
        await auth.db.query("delete from public.quizzes where id=any($1::uuid[])", [families]);
      } finally { await auth.close(); }
    },
  };
}
