import { expect, it } from "vitest";
import { openDisposable } from "../../scripts/question-storage/tool";
import { distribution, filters, group, saveReport } from "../fixtures/learner-performance";

// Persistent native fixture is installed by the exact runner before this file.
it.runIf(Boolean(process.env.SQS08F2_PROJECT))("measures warm native learner SQL using actual API roles", async () => {
  const db = await openDisposable(process.env.TEST_DATABASE_URL!, process.env.SQS08F2_PROJECT!);
  const report: Record<string, unknown> = {};
  try {
    const revision = (await db.query("select active_revision_id from public.quiz_editions where id=$1", [group])).rows[0].active_revision_id;
    const ids = (await db.query("select question_id from private.revision_question_memberships where revision_id=$1 order by position limit 6", [revision])).rows.map(r => r.question_id);
    const operations = [
      ["catalog", "anon", "select public.qs_catalog_page('conjugation') result", []],
      ["group", "anon", "select public.qs_catalog_page(null,'ripasso-sintetico',0,1,'ripasso-sintetico') result", []],
      ["verbs", "anon", "select public.qs_inventory_page($1,'verb',$2) result", [group, ""]],
      ["tenses", "anon", "select public.qs_study_availability('andare') result", []],
      ["prepare", "anon", "select public.qs_prepare($1,$2) result", [group, filters]],
      ["start6", "service_role", "select public.qs_select_attempt($1,$2) result", [group, filters]],
      ["start24", "service_role", "select public.qs_select_attempt($1,'{}','24') result", [group]],
      ["study", "service_role", "select public.qs_study_items('andare',array['presente']) result", []],
      ["grading", "service_role", "select public.get_attempt_grading_items($1,$2,$3) result", [group, revision, ids]],
    ] as const;
    for (const [name, role, sql, args] of operations) {
      await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ role })]);
      await db.query(`set role ${role}`);
      const ms: number[] = []; let coldFirst = 0;
      try {
        for (let n = -5; n < 30; n++) {
          const start = performance.now();
          const result = await db.query(sql, [...args]);
          const elapsed = performance.now() - start;
          expect(result.rows.length).toBeGreaterThan(0);
          if (n === -5) coldFirst = elapsed;
          if (n >= 0) ms.push(elapsed);
        }
      } finally { await db.query("reset role"); }
      report[name] = { role, coldFirst, ...distribution(ms) };
      saveReport("db", report);
      expect(distribution(ms).p95).toBeLessThan(1000);
    }
  } finally { await db.end(); }
}, 60000);
