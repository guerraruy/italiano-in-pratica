import { readFileSync } from "node:fs";
import type { Client } from "pg";

export const historyTransitionMigration = "20261117020000_historical_reference_transition.sql";
export const historyTransitionSql = () => readFileSync(`supabase/migrations/${historyTransitionMigration}`, "utf8");
export const transitionHistory = (db: Client) => db.query("select private.qs_transition_history_references()");
export async function historyConstraints(db: Client) {
  return (await db.query(`select conname,confrelid::regclass::text target,convalidated,pg_get_constraintdef(oid) definition
    from pg_constraint where conrelid='public.attempt_answers'::regclass and contype='f' order by conname`)).rows;
}

/** Complete tiny synthetic database baseline, no educational payload logging. */
export async function historySnapshot(db: Client) {
  const tables = (await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth') order by 1,2")).rows;
  const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
  const data = [];
  for (const t of tables) data.push({ ...t, ...(await db.query(`select count(*)::text n,
    md5(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text),'')) hash
    from ${quote(t.schemaname)}.${quote(t.tablename)} t`)).rows[0] });
  return { data,
    constraints: (await db.query(`select oid,convalidated,pg_get_constraintdef(oid) definition from pg_constraint
      where connamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace)
        and not (conrelid='public.attempt_answers'::regclass and
          (conname='attempt_answers_membership_fk' or confrelid='public.revision_questions'::regclass)) order by oid`)).rows,
    policies: (await db.query("select * from pg_policies where schemaname in ('public','private','auth') order by schemaname,tablename,policyname")).rows,
    grants: (await db.query("select oid,relacl::text,relowner,relrowsecurity,relforcerowsecurity from pg_class where relnamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace) order by oid")).rows,
    // Aggregates also live in pg_proc, but pg_get_functiondef rejects them.
    // Preserve their full pg_proc/pg_aggregate metadata instead of omitting them.
    functions: (await db.query(`select p.oid,p.proowner,p.proacl::text,to_jsonb(p) attributes,
      case when p.prokind<>'a' then pg_get_functiondef(p.oid) end definition
      from pg_proc p where p.pronamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace) order by p.oid`)).rows,
    aggregates: (await db.query(`select a.aggfnoid::oid oid,to_jsonb(a) definition from pg_aggregate a
      join pg_proc p on p.oid=a.aggfnoid
      where p.pronamespace in ('public'::regnamespace,'private'::regnamespace,'auth'::regnamespace) order by a.aggfnoid::oid`)).rows,
    triggers: (await db.query("select oid,tgenabled,pg_get_triggerdef(oid) definition from pg_trigger where not tgisinternal order by oid")).rows,
  };
}
