# Authenticated staging connection — 2026-11-25

For the current staging deployment, hosted acceptance and outstanding checks, see
the [hosting environment execution record](hosting-environments.md). The
connection, migration and early Preview checkpoints below are historical.

## Italian Auth mail/recovery follow-up (2026-11-26)

Owner-configured Resend SMTP confirmed on staging: `smtp.resend.com:465`,
`no-reply@auth.ruyguerra.dev`, **Italiano in Pratica**; no SMTP/credential change.
Provider shows verified domain and no sent email history, so delivery is pending.
Italian confirmation/recovery/secure-email-change templates are saved; fixed
`/auth/recupera` appended beside `/auth/conferma`, Site URL unchanged. Optional
security notification bodies are prepared in source; existing off switches stay off.

Recovery application code is implemented and locally verified: **42 unit /5 real
Auth integration /4 focused browser viewport cases**, scoped lint/typecheck/build
and **38-artifact** secret scan pass. No schema/content/approval/history change,
LOCAL data mutation, new deployment, real test email or hosted account/reset.
Current Preview still predates these new routes. Next is the separately approved
protected Preview update and exactly two emails for one dedicated student test
account, never the administrator. Full actual commands, initial test-only failures,
cleanup and hosted approval package: **5.5-AUTH-01** in the plan and
[release packet §2.1](production-release.md#21-italian-mail-and-recovery--scoped-staging-acceptance).
Earlier missing-SMTP/recovery observations below are historical and superseded.

## Protected staging Preview deployed (2026-11-26)

**Staging URL: https://staging.ruyguerra.dev** — Vercel Authentication remains
**All Deployments**, no bypass, no public launch.

- One explicitly authorized static bootstrap, Production-classified only for
  initialization: **`dpl_CV3hx1qQeUAbABRwDkuazFYMGsrz`**. Single 203-byte HTML
  placeholder, zero Production variables/credentials, `--prod --skip-domain`,
  **zero aliases**, unauthenticated request redirects to Vercel sign-in.
- Real application **Preview**: **`dpl_5feB5oAg1eFSuFCDSARNpVERS5ES`**, READY.
  Deployment URL:
  `https://italiano-in-pratica-preview-2nsjo772f-guerraruys-projects.vercel.app`.
  Explicit `environment=preview`, API `target=null`, classification checked before
  supported manual alias assignment. Remote compilation/TypeScript passed.
- HTTPS chain/hostname valid. Four unauthenticated page/API probes redirect to
  Vercel Authentication. Owner browser loads all five public groups (**17,186**
  questions), theory index/two complete lessons. Complete guest test **12/12 /100%**,
  corrections/explanation and cleared fresh retry passed. No content edits or
  learner account/history transfer. Preview-only native flag is **`1`**.
- Real administrator login/read-only verification **passed** after private owner
  password entry: approved account, all five published groups with preserved IDs,
  immutable published native view loads **32/32** pronoun questions and accepted
  answers. Source guards enforce verified/approved admin role. No save, publish,
  export, draft creation, deletion or account change. Prior guest denial is reused.
  Protected Preview scoped acceptance is **Complete**; no full test rerun.
- Remaining production gates: custom SMTP/verified sender/Italian confirmation mail
  and real hosted learner email/callback/approval/history acceptance; password
  recovery needs its own approved implementation and staging test (currently no
  recovery UI/handler; email-only `/auth/conferma` does not implement recovery).
  Production-specific target/setup/recovery evidence, owner privacy/operations
  sign-off and explicit launch authorization remain separate. SMTP alone does not
  supply the missing application recovery flow.

Final guards retain zero Production variables, no Git connection/automatic deploy,
no bootstrap alias. LOCAL environment hash unchanged; no LOCAL/production DB or
`italiano` mutation. No paid resource, commit/push or real-application Production
launch. Full exact commands/receipts/limitations in current E/F plan record.
Earlier deployment-blocked observations below are historical and superseded.

## First Preview attempt blocked (2026-11-26)

Owner authorized Preview-only deployment and limited read-only-content smoke,
explicitly deferring SMTP flows. Set **`SCALABLE_ADMIN_TRANSPORT_ENABLED=1`** as
Sensitive **Preview only**, checked all five variable names/scopes, retained All
Deployments Authentication and no bypass. Dry-run upload inventory passed: 253
application/build files, secrets/operator/LOCAL assets excluded.

Vercel CLI 66.6.0 rejected explicit `--environment preview` because the project
has no deployments and the first deployment would be assigned to Production.
Stopped; **no `--prod`, placeholder deployment, promotion or API workaround**.
Independent API verification still shows **zero deployments**. No URL/ID/alias
assignment exists, so hosted startup, five groups, theory, guest completion and
administrator login are **not tested**. Original Sensitive values are provider-
masked; deployed binding verification remains pending. Existing domain/TLS/Auth
URL and database acceptance below remain valid earlier evidence.

No LOCAL, production, `italiano`, Git or paid-service changes. Resolve the supported
first-Preview path with Vercel or review a concrete changed plan before proceeding;
SMTP is not the blocker. Full command/results: current 5.5-E/F plan record.

## Complete: staging DNS/TLS and Auth origin (2026-11-26)

CNAME propagation verified against both Cloudflare authoritative servers plus
Cloudflare/Google public resolvers. Vercel reports correct CNAME, verified domain,
no DNS conflict and `misconfigured=false`. Issued the standard managed certificate
for only `staging.ruyguerra.dev` after initial TLS failure; strict chain/hostname
validation now passes (Let's Encrypt YR1, expires **2027-02-23 22:16:52 UTC**).
HTTPS returns Vercel 404 because there is no deployment/alias yet.

Saved and confirmed after full Dashboard reload on staging
`yphlaxjfmxznplaagmxf` only:

- Site URL: **`https://staging.ruyguerra.dev`**.
- One exact allowed redirect: **`https://staging.ruyguerra.dev/auth/conferma`**.

No wildcard/localhost redirects, SMTP/template changes or Auth account/data writes.
Vercel Authentication **All Deployments**, no Git link, automatic Git deployments
and automatic domain assignment disabled, **zero deployments**, unchanged LOCAL
environment hash. No production or `italiano` changes. Callback functional test
waits for separately authorized Preview deployment/alias and SMTP/Italian mail
setup. Private receipts and exact checks are in the current plan completion
record; earlier DNS/Auth-pending text below is historical and superseded here.

## Complete: approved staging database execution

Final independent checks passed at `2026-11-25T22:34:48.058Z` for
**`yphlaxjfmxznplaagmxf` / `eu-west-1` (Ireland)**. All **40/40** reviewed migrations
were applied in **28→32→40** phases with seeds disabled. Real email verification
and the actual API/DB-matched Auth UUID bound the README administrator provisioning
transaction and explicit source-to-target audit mapping. Exactly one verified
administrator exists; no LOCAL accounts or attempts were imported.

Transferred **5 public groups / 17,186 current questions / 237 verbs**, preserving
IDs, published revisions, answer keys, explanations and relationships: **25**
retained revisions (**24** published, one draft), **76,312** memberships. The **30**
approved theory documents remain hash-verified application assets. **21** exact
table comparisons, **5** native certificates and **3** denied direct-key roles
passed. SQL native activation completed after validated history-reference
transition and integrity checks. The Vercel Preview server flag is unchanged.

Independent final acceptance confirms all 40 ledger names/versions, zero broken
membership/key/lineage chains, invalid FKs or audit actors, validated membership
history FK, zero attempts/answers, restrictive RLS/owner-helper permissions and
SQL gate enabled. Anonymous catalog returns HTTP 200 with correct counts and no
protected answer fields; answer-key access is HTTP 401 and private-schema access
HTTP 406. Execution and exact commands are recorded in the
[current plan completion record](../IMPLEMENTATION_PLAN.md#complete-staging-migrations-content-and-sql-activation).

Recovery retains the original immutable 56-file package below plus **13/13**
checksum-verified live execution/provenance receipts in its separate
`live-staging-20261125T223611Z` subdirectory. Existing ledger inspection and
conflict-checking content resume/repetition are the recovery route; never reset,
repair/stamp or overwrite real Auth/accounts/history. Isolated recovery limitations
below remain explicit; hosted managed-Auth restore entitlement is not claimed.
LOCAL educational fingerprint, history counts/container and `.env.local` hash
are unchanged. No production, Vercel, paid service, deployment, commit or push.

No database blocker remains. Next scoped task is Preview-only native flag and
protected deployment configuration/authorization, actual stable Auth URL/callback
and custom SMTP/Italian mail before learner registration acceptance. Default SMTP
locked custom template editing; no Auth/SMTP setting was pushed. The temporary
owner email-verification server is stopped; no further owner verification is needed.

The sections below are **historical preparation/checkpoints**. Their pending-write,
empty-database and administrator prerequisites were satisfied by the completed
execution above; they are retained as procedure/evidence, not current status.

## Historical migration preparation (5.5-D)

Owner authorizes preparation and disposable rehearsal only. Hosted application
writes remain unauthorized. Fresh provider checks reconfirm the same project and
region, PostgreSQL 17.12, zero Auth users/public tables and absent migration ledger.
The SQL operator is `postgres`/`postgres`. The separate seed-disabled workdir is
now linked to this ref. Migration list shows zero remote entries; dry run lists
exactly the 40 reviewed files, with **no seeds and no role imports**.

`node scripts/staging/rehearse-migrations.mjs` passed empty 40-file replay,
no-op migration repetition, closed native gate, key-table privilege checks and
independent logical restore. The first restore attempt correctly failed managed
schema ownership under ordinary `postgres`; the disposable restore uses that
cluster's existing bootstrap superuser. This is **not evidence of a hosted
superuser entitlement or a hosted whole-cluster restore procedure**.

The exact-ID adapter is `scripts/staging/content-transfer.mjs`, exercised by
`node scripts/staging/rehearse-migrations.mjs --content`. It uses the current
40-file inventory in three boundaries covered by one package approval:

1. Apply the first 28 files to an empty target. Establish the independently
   verified real Auth administrator using the supported procedure below.
   Import the approved legacy revision snapshots as drafts, including their
   original UUIDs, revision numbers, provenance and timestamps; then restore their
   published status through the installed snapshot checks. No account/history
   data accompanies the educational snapshot.
2. Apply files 29–32. Install the existing owner-only backfill helpers at their
   supported boundary, insert paired source-equal immutable version/key rows with
   their original version UUIDs, and run bounded `copyRevision`/`qs_bf_finish`.
   An independent relational comparison checks all 23,936 legacy question/key/
   explanation/position chains. Recompute legacy attestations for the mapped
   target provenance; never install the old helper over the final guards.
3. Apply files 33–40. Restore the five native published snapshots as drafts under
   their original IDs. Restore declarations/memberships, monotonically advance
   generations, retain historical failed and current complete certificates,
   copy/import receipts and source metadata. A target publication intent uses the
   real mapped actor and **new target transaction ID**; the original source
   transaction/actor IDs remain in the protected source snapshot. Existing final
   certification, immutable-snapshot and pointer guards remain enabled.

Final independent comparisons cover content, versions/keys, memberships,
declarations, metadata and audit/certification rows. Target state must contain
five current public groups / 17,186 questions / 237 verbs, 25 retained revisions
(24 published, one draft), 76,312 memberships, and no imported learner attempts.
Thirty hash-verified theory documents remain application source assets; they are
not SQL seed rows. The fixed study group UUID is retained.

**Administrator prerequisite:** the owner must name the real staging email. Use
the supported Supabase Auth signup/invitation and email-verification flow; do not
copy a LOCAL account or manufacture an audit identity. After independently
matching the resulting verified Auth UUID, use exactly the transactional
[README provisioning procedure](../README.md#out-of-band-admin-provisioning-procedure)
and verify exactly one returned profile before commit. Record the real operator,
time, approved target and source→target actor map privately. All non-null content
audit references map explicitly to that approved verified administrator. Original
source actor IDs remain protected provenance, never source rewrites. The
disposable rehearsal's isolated Auth fixture is not a proposed staging identity.

**Recovery/stop points:** retain the protected source snapshot/checksum, actor map,
exact migration hashes and phase receipts outside tracked/deployed assets. LOCAL
remains the untouched source of recovery. Standard CLI migration transactions
record their actual commits; after interruption inspect the real ordered ledger
and rerun only pending reviewed files, never repair/stamp/reset it. Content pages
compare existing rows before inserting; conflicts stop rather than overwrite.
Completed native publications are inspected/skipped; partial drafts resume under
the same actor/source fingerprint. Keep application writers absent and SQL/native
gates closed. Do not downgrade guards or delete accounts/history to restart.
Logical restore is tested on an independent disposable database, including the
authentic ledger; hosted recovery must use the supported operator/provider route,
without restoring managed roles or Auth over existing identities. No paid backup
system or provider backup entitlement is assumed for this empty staging setup.

Before activation, validate all integrity/ACL/certificate checks and invoke the
existing owner-only `private.qs_transition_history_references()` (also on empty
history). Only explicitly approved activation may then open the SQL gate and set
the existing Vercel **Preview-only** native flag. No deployment is authorized.
Content transfer and safe repetition passed: all expected counts, 21-table exact
comparisons, five valid native certificates, two original actors explicitly mapped
to one disposable verified administrator, three denied direct key roles, zero
invalid FKs/imported attempts. A focused recovery rerun passes after normalizing
only PostgreSQL's equivalent AND-parenthesis rendering of one historical CHECK;
all other schema/ACL bytes and ten boundary cases in both databases match. The
full content run ended at that old representation check after restored inventory/
ledger/privileges matched; its later full populated digest check was not executed.
Safe exact content repetition is separately demonstrated. Full command outcomes
and limitations are in the current 5.5-D section of `IMPLEMENTATION_PLAN.md`.

The 56-file checksum-verified recovery package is retained in the existing private
backup facility at
`/Users/ruyguerra/Backups/Italiano-in-Pratica/staging-preview-20261125T193923Z`,
outside Git/deployed assets, directories/files 0700/0600. It contains content-only
source/provenance, reviewed migrations/helpers/adapter and recovery evidence.
LOCAL fingerprints/history counts/container and `.env.local` hash are unchanged.
Final staging read still has zero application tables/Auth users and no ledger.
No hosted transfer/activation is claimed. Pending: owner package approval, named
real administrator/verified UUID and protected DB operator connection.

The prepared executor is `scripts/staging/execute.mjs`: `prefix`, then `content`
after real administrator bootstrap, then `activate-sql`. It requires the pinned
private approval packet, exact linked project/pooler route and all reviewed hashes;
it currently refuses every write because owner authorization remains false.
Supply operator credentials only through protected `IIP_STAGING_OPERATOR_URL`,
never chat/argv/tracked files/Vercel. The hosted adapter requires TLS verification
and that independently verified real UUID/email already be admin/approved; it
cannot create a placeholder staging account. Actual operator TLS/provider restore
are not claimed by the disposable evidence.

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

## Earlier migration worksheet — superseded by the phased preparation above

The historical all-40 schema-only command below is not the selected content
preservation route. The current adapter requires the 28→32→40 boundaries described
above, under a single reviewed 40-file package approval. This earlier worksheet is
retained as connection evidence; its missing-adapter statement predates this work.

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
