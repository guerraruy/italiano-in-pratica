# Authenticated staging connection — 2026-11-25

Scope: 5.5-E connection/configuration, with 5.5-D target preparation only. No
deployment, hosted application writes, production changes, LOCAL changes or commit.
**Connection/configuration subtask complete:** owner confirmed staging identity and
authorized the separate free Vercel project. Both provider identities, protection
and four Sensitive Preview variables are verified below. Database/content
activation and deployment remain unexecuted and unauthorized in this task.

## Verified accounts and target

- Supabase CLI 2.122.0 authenticates with the existing local login. The sole
  accessible project is `yphlaxjfmxznplaagmxf`, organization
  `uyrnegwncdgoifmhymhq`, display name `ruyguerra.dev@gmail.com's Project`, created
  today, `ACTIVE_HEALTHY`, Ireland `eu-west-1` (owner-approved region).
  Owner explicitly confirmed this project as staging in this session.
- API: `https://yphlaxjfmxznplaagmxf.supabase.co`; DB hostname:
  `db.yphlaxjfmxznplaagmxf.supabase.co`; PostgreSQL 17.12.
  A `BEGIN READ ONLY` inventory returned zero Auth users, zero public tables,
  no migration ledger, no application editions and no native transport gate.
  The CLI reported `Initialising login role...` before the query; this is a
  provider CLI login-side effect, not an application migration or content write.
  No explicit hosted mutation SQL was executed. Supabase tier/backup entitlement
  and pooler operator endpoint remain unverified.
- Vercel login `guerraruy`, confirmed OWNER of `guerraruys-projects`, team ID
  `team_0Zk8aFuitmkRxiNUyNimIltV`, active Hobby plan.
  Accessible projects: `demo-nextjs`, `italiano`, `invoice-93a7`.
  `italiano` is linked to **another** repository, `guerraruy/italiano`, uses Node
  24.x / `iad1`, and has standard protection. It was not changed or selected.
- Created separate project: `italiano-in-pratica-preview`, ID
  `prj_ZF9uJOwEUD1i8Cv7pfigiPrC89i5`, same active Hobby team. Verified Next.js,
  Node 22.x, `npm ci --ignore-scripts`, `npm run build`, Frankfurt `fra1`, Fluid
  functions with 120-second default timeout and basic build machine. No Git link,
  no deployment; provider Git deployment creation disabled and repository dispatch
  events disabled. Automatic custom-domain assignment disabled. Existing `italiano`
  project GET response hash remained identical before/after configuration.
  No upgrade, paid add-on, integration, build or function execution requested.
  Local project link contains IDs only in ignored `.vercel/project.json`.

## Environment separation and key compatibility

| Variable | LOCAL | Vercel Preview | Future Production |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Existing loopback value, preserved | Confirmed staging HTTPS API | Distinct production project |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Existing LOCAL public key | Matching staging publishable key | Matching production public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Existing LOCAL server key | Staging secret key, Sensitive | Production secret key, Sensitive |
| `ATTEMPT_SIGNING_SECRET` | Existing LOCAL secret | New independent 32 random bytes as 64 hex characters, Sensitive | Another independent stable secret, Sensitive |
| `SCALABLE_ADMIN_TRANSPORT_ENABLED` | Existing setting preserved | Omit until certified activation; then `1` | Separate production activation approval |

All four required variables are now stored as **Sensitive**, target **Preview
only**, without a branch restriction. No Production/Development variables exist.
The publishable and secret keys were retrieved for the confirmed staging ref and
transferred from captured CLI output directly to Vercel API stdin, entirely in
process memory; no secret values were printed or saved to disk. The signing secret
was generated independently as 32 cryptographically random bytes / 64 hex
characters. It is retained in Vercel and must not be regenerated on retries.
`SCALABLE_ADMIN_TRANSPORT_ENABLED` remains absent. `.env.local` was not copied,
pulled, overwritten or changed; before/after SHA-256 matched.

`lib/supabase/config.ts` accepts the public key as a string; cookie-scoped SSR and
browser clients use that existing variable. `lib/supabase/grading.ts` passes the
server-only variable to an isolated `@supabase/supabase-js` 2.118.0 client with
session persistence and refresh disabled. The installed SDK explicitly recognizes
modern `sb_publishable_` / `sb_secret_` keys. A modern secret belongs in the existing
`SUPABASE_SERVICE_ROLE_KEY` variable; no rename, JWT decoding or auth-flow change
is needed. Actual modern publishable-key `/auth/v1/settings` and secret-key
`/rest/v1/` requests both returned HTTP 200 using the confirmed staging API and
`apikey` header only. No SQL, signup, email or content mutation was performed.
Service privilege/grants still require migration checks.
See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

Do not upload `TEST_*`, `SQS*`, `IIP_*` development switches or a runtime
`DATABASE_URL`. SMTP and operator DB credentials belong in protected provider/
operator configuration. Production environment variables remain untouched.

## Auth, SMTP and protection

Staging configuration dry-runs wrote nothing. Observed Site URL is
`http://localhost:3000`, confirmation subject is English, minimum password length
is six, API exposes `public` and `graphql_public`. A separate temporary inspection
config reports no differences for required email confirmation, 3600-second expiry,
disabled anonymous Auth, empty additional redirects and disabled custom SMTP.
These matching values are configuration-diff evidence, not a delivered-email test.

After the free Vercel project/alias is assigned, set staging Site URL to that exact
stable protected HTTPS origin and allow its exact `/auth/conferma` URL. Upload
`supabase/templates/confirmation.html` and Italian subject, require minimum length
12, retain confirmation/3600-second expiry, and expose only `public` via Data API.
Do not push the LOCAL config wholesale. The template uses `.SiteURL`; signup
accepts no caller-controlled redirect. No OAuth/password-recovery change is needed.

Owner must identify the existing SMTP provider and verified sender, provide
credentials directly in protected Supabase configuration, verify TLS/SPF/DKIM/DMARC,
disable rewritten-link tracking and test Italian delivery/callback with a named
tester who also has Vercel access. Default mail is not a learner-launch solution.

The [Vercel Auth API](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication)
accepted `ssoProtection.deploymentType = "all"` during project creation, before any
deployment. Independent GET verified `all`, `protectionBypass = null`,
`protectionConfig = null`, no Git link and zero deployments. The team remains on
active Hobby with no trial or upgrade. No bypass/share link was created. After the
first separately authorized Preview deployment, test unauthenticated denial on
deployment, branch and stable aliases plus authorized owner access. Actual HTTP
access protection is untested because no deployment or alias was exposed.

No credential entry is needed for the four installed Preview variables. For SMTP,
enter credentials directly in the confirmed [Supabase staging project](https://supabase.com/dashboard/project/yphlaxjfmxznplaagmxf/auth/templates)
under **Authentication → Email → SMTP Settings** (or **Settings → SMTP** in the
current dashboard). Configure host/port, SMTP username/password and verified sender
there, never in chat or Vercel variables. Auth Site URL/redirects belong under
Authentication → URL Configuration. Review the four installed entries under
[Vercel project Settings → Environment Variables](https://vercel.com/guerraruys-projects/italiano-in-pratica-preview/settings/environment-variables).
For later database operator access, use the project's **Connect** dialog; supply
the DB password only to a protected local prompt/environment when that operation
is separately authorized. The API secret key is not a database password.

## Exact migration and content activation sequence — not authorized to execute

1. Project identity is owner-confirmed; approve the named write operations separately. Recheck identity
   and emptiness immediately before writes; stop on any new data or schema.
   Confirm backup/config custody, recovery procedure and disposable rehearsal.
2. The ignored `.vercel/staging-migration` workdir contains all **40** migrations,
   byte-verified against `docs/evidence/release-content-2026-11-25.json`, with
   PostgreSQL 17 and `[db.seed] enabled = false`, `sql_paths = []`. No seed is
   packaged. Latest is `20261122000000_native_admin_compatibility.sql`.
   Its `target.json` records owner-confirmed identity and writes unauthorized.
3. From the repository, use the pinned CLI with this separate workdir. Supply any
   required DB password through protected operator input/environment, never argv:

   ```sh
   ./node_modules/.bin/supabase link --workdir .vercel/staging-migration --project-ref yphlaxjfmxznplaagmxf
   ./node_modules/.bin/supabase migration list --workdir .vercel/staging-migration --linked
   ./node_modules/.bin/supabase db push --workdir .vercel/staging-migration --linked --dry-run
   ```

   Review exactly the 40 ordered files against the empty ledger and manifest.
   After explicit hosted-write approval and rehearsal/recovery acceptance only:

   ```sh
   ./node_modules/.bin/supabase db push --workdir .vercel/staging-migration --linked
   ```

   Never add `--include-seed`, run reset, use the everyday workdir or repair the
   ledger. Schema installation alone does not transfer content or activate gates.
4. **Content activation remains a real blocker:** the repository has no established
   hosted exact-ID content-only adapter. Bind/review/rehearse it before running any
   target transfer; do not replace it with an ad hoc SQL dump or legacy whole-group
   import. Preserve five active groups / 17,186 questions / 237 verbs, current
   pointers, required revision lineage, immutable versions/keys/declarations/
   certificates and fixed study UUID `30000000-0000-4000-8000-000000000001`.
   Map source audit actors explicitly to an approved target identity/provenance
   strategy. Do not transfer test Auth users, learner profiles or attempts, rewrite
   source actors or change LOCAL data. Thirty theory documents remain source assets.
5. Create the real verified target admin via supported Auth and separately approved
   UUID-bound provisioning. Verify content/counts/digests, certificates, ACL/RLS,
   PostgREST exposure/deadlines and references on the rehearsed target. Under
   separate explicit activation approval, invoke the reviewed
   `private.qs_transition_history_references()` procedure (membership FK validated
   before retiring the legacy FK, even with empty history). Verify the result.
6. Only after those checks, explicitly enable SQL `private.admin_transport_gate`
   and Vercel Preview `SCALABLE_ADMIN_TRANSPORT_ENABLED=1` together. Recheck cache
   and permissions. Build using Preview values, deploy Preview only and perform
   the small hosted smoke set in production-release §6. No production promotion.

## Validation and next owner action

Successful checks: Supabase projects list; Vercel whoami/teams/project list; filtered
Vercel project/team GETs; Supabase config pull `--dry-run`; the read-only empty-target
inventory; all 40 migration hashes and ordered filenames. Initial sandbox CLI cache/
telemetry failures were retried with explicit escalation. No application audits,
unit/integration/E2E suites, build, live LOCAL connection or hosted email tests.
There is no code/schema change requiring an application test rerun.

Follow-up verification: project creation/update and four individual env writes
succeeded; independent project/env/team/deployment GET assertions pass (all Auth,
four Sensitive Preview-only entries, Node/region/timeout/build settings, Hobby,
zero deployments). Existing `italiano` metadata hash and `.env.local` hash match.
Modern-key read-only HTTP probes both pass (200). Initial creation requests were
rejected before creation for unsupported create-only fields; Node/custom-domain
settings were applied through PATCH. Batch env write was rejected with zero entries;
individual writes succeeded. A verification script initially assumed an optional
Git-link field existed; corrected to accept its absence. No repeated failed call
created duplicate resources, exposed credentials or triggered deployment.

Next: review/rehearse the target-bound migration/content/recovery sequence above,
resolve the exact-ID transfer adapter and actor mapping, then separately approve
the actual writes. SMTP sender/credentials, real admin identity and named preview
tester remain owner inputs. Assign the stable protected Preview alias and its exact
Auth callback before registration testing; activate both native gates only after
database/content checks, then separately authorize Preview deployment.
