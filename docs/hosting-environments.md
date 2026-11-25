# Hosting environment execution record — 5.5-D–F

## Current authenticated follow-up — 2026-11-25

Both CLIs now authenticate. Owner-confirmed Supabase staging `yphlaxjfmxznplaagmxf` is healthy,
empty of public tables/Auth users, PostgreSQL 17.12 in owner-approved Ireland.
Vercel account `guerraruy` owns the active
Hobby team `guerraruys-projects`; existing `italiano` is another Git repository and
remains untouched (before/after metadata hash matches). Created owner-authorized
free `italiano-in-pratica-preview`, ID `prj_ZF9uJOwEUD1i8Cv7pfigiPrC89i5`, with
all-deployment Authentication from creation, no bypass configuration, Node 22.x,
fra1, 120s function timeout, no Git link and Git deployments disabled. Four required
variables are stored as Sensitive, Preview only, using the confirmed staging ref
and an independent signing secret. Modern-key read-only gateway probes pass (200).
Independent GETs confirm settings, unchanged Hobby plan and zero deployments.
No database migration/content transfer or deployment applied. Seed-disabled,
hash-verified 40-migration workdir remains prepared in ignored `.vercel`; target
identity is confirmed but write authorization remains false. Auth/SMTP/admin and
exact-ID content/recovery acceptance remain pending. `.env.local` hash unchanged;
no LOCAL DB connection, paid service, production resource, commit or push.
See [current connection and exact next operations](staging-connection.md).
The inventory below is historical evidence from the earlier unauthenticated session.

Observed 2026-11-25, starting from clean source HEAD
`fbf7d9a1b7e65f080dcfc750856b7d6c7eab07a2`. This records the protected-preview
session, not a deployment receipt. **NO-GO for hosted writes/deployment until
actual access, target identity, transfer/recovery and protection gates pass.**

## Actual environment inventory

| Environment/service | Verified observation | Identifier / status |
|---|---|---|
| LOCAL | Existing `.env.local` Supabase hostname is `127.0.0.1`; existing config ports 55321 API / 55322 DB, PostgreSQL 17. No database connection was made by this session. | Supabase local project `italiano-in-pratica`; preserved. |
| Supabase preview | Dashboard redirects to sign-in. Repository-pinned CLI project list reports no access token after its sandbox filesystem failure is resolved. | Project ref, organization, region, ledger, contents and plan **unknown**. Not evidence that no project exists. |
| Supabase production | Same access blocker. No production connection, configuration, migration or data write. | Distinct project existence/ref **unknown**; inspection only until separate authorization. |
| Vercel | Dashboard redirects to login; no `vercel` executable, checked auth file, provider env token or `.vercel/project.json` available. | Team, project, plan, Git connection, env-write permission and effective protection **unknown**. |
| Git | Local origin inspected; no commit/push/remote dispatch performed. | `https://github.com/guerraruy/italiano-in-pratica.git` |
| SMTP | No identified provider/account/sender or SMTP credential in checked configuration. LOCAL mail capture is not hosted SMTP. | Unselected/unverified; no email sent. |
| Preview deployment | No target configured or deployment requested. | URL **none**; protection and all hosted smoke checks **not executed**. |

Credential checks reported existence/variable names and LOCAL hostname only, never
secret contents. No broad credential-store extraction was performed. Supabase and
Vercel integrations were discovered as available but not installed/connected; they
were suggested as an access path. Browser automation host was unavailable; native
Chrome inspection verified both provider sign-in pages without signing in, creating
accounts, accepting terms or changing provider settings.

## Safe configuration prepared

`vercel.json` selects Next.js, `npm ci --ignore-scripts`, `npm run build`, Frankfurt
`fra1`, and `git.deploymentEnabled: false` for all branches. This is repository
configuration only, not proof of applied project settings. Verify the initial Git
import cannot launch an automatic build/deployment before protection is set; prefer
creating/configuring an empty project first, then connecting the repository with
automatic deployments disabled. Review existing Deploy Hooks, workflows and
integrations too. Never issue `--prod`, promote, or use a production-target build.
No migration/seed in build hooks. No new environment secrets or Supabase link files.

The existing environment contract in [production-release.md](production-release.md)
remains authoritative. Set only staging values in Vercel **Preview**: matching
HTTPS Supabase URL and public publishable key, protected server-only service key,
independent signing secret, native server gate only after SQL acceptance. Do not
copy `.env.local`, TEST/SQS/development switches or backup directories. Leave Vercel
Production configuration untouched in this session. Future Production must receive
its own distinct backend/key/signing secret and its own build, never preview JS.

Source cache review: request-scoped Supabase client; proxy applies
`private, no-store` and `Vary: Cookie`; account/admin/theory routes are dynamic;
practice/study API responses use no-store. No cache override added. Actual CDN,
RSC, ingress and redirect behavior still require hosted smoke evidence.

Before any deployment, configure Vercel Authentication **All Deployments**, with
no public protection exception, public share link or automation bypass. Verify
unauthenticated access denial for deployment, branch, stable alias and alternate
URLs, and authorized tester access. This setting also guards against an accidental
production URL exposure; it does not authorize production deployment. Assign a
stable protected HTTPS preview alias; Supabase Site URL and exact callback allowlist
must match it. The confirmation template uses `.SiteURL`. Verify effective function
duration at least 120s, PostgREST role/SQL/pool deadlines and response bounds on the
actual plan; this session does not change application timeouts.

## Content, migrations and recovery

Owner approval now covers five active public groups, 17,186 questions, 237 verbs,
30 theory documents and their metadata/revisions/dependencies. Source inventory is
[the existing manifest](evidence/release-content-2026-11-25.json); approval is in
[the Italian acceptance record](release-content-approval.md). This session checks
40/40 migration file hashes and their exact ordered inventory, plus 30/30 theory
file hashes: all unchanged. It does not recapture live educational data or claim
new linguistic review. Theory is delivered as existing traced source assets.

No educational export, hosted migration/copy/activation, target inventory,
independent restore or hosted count verification occurred. Reuse existing isolated
LOCAL migration/security/recovery evidence, but do not mislabel it hosted proof.
The exact target worksheet and route in production-release §5 must be filled first.
`supabase/config.toml` remains LOCAL-only and seed-enabled: do not use it blindly
for hosting. Use a private seed-disabled workdir and independently verified target;
never `db reset`, LOCAL reseeding, full LOCAL dumps into staging, or production writes.

Existing bounded import/export/certification and SQL activation are retained.
Ordinary reimport does not preserve original revision IDs and lineage. The current
native 15,160-question group exceeds legacy whole-document limits. An exact-ID,
content-only transfer route must preserve current pointers and required lineage,
versions, keys, declarations and certificates, including fixed study group UUID
`30000000-0000-4000-8000-000000000001`. Do not transfer test Auth identities,
profiles or attempt history. Actor references such as `edition_revisions.edited_by`,
import actor and validator initiator need a reviewed target mapping/provenance
strategy; no identity fabrication or source audit rewrite. A generic ready-to-run
hosted snapshot adapter is not established by the old disposable-only phased tools.
No new ad hoc copy path was invented in this session.

Target-specific rehearsal must prove exact content/coverage/keys, valid references,
no orphan records and expected inventory; validate membership FK before retiring
legacy FK even with empty history. Inspect native certificates and both closed gates
before activation. Take an encrypted private target backup/config snapshot and
independently restore to disposable resources with content/authorization checks.
Exclude source learner data; external SMTP/Auth settings/signing keys need separate
protected custody. Reconcile erased identities before reopening restored writers.
No destructive operation is authorized here. Recovery target is one working day,
an operational goal, not a provider SLA; entitlement/custodian/schedule and measured
restore time remain unverified. Stop and fence on identity/ledger drift or partial
copy; reconcile committed receipts before retry, use compatible app rollback or
reviewed forward recovery. Never reset the source or blindly restore over new work.

## Provider facts and cost boundary

Official documentation checked during this session:

- [Vercel all-deployment Authentication](https://vercel.com/changelog/protect-production-deployments-for-free-on-every-plan): available at no additional protection cost on every plan as of the September 2026 update. Actual team/tester entitlement and settings still need inspection; no paid protection add-on assumed.
- [Vercel Git configuration](https://vercel.com/docs/project-configuration/git-configuration): boolean `git.deploymentEnabled: false` disables Git automatic deployments. [Region configuration](https://vercel.com/docs/functions/configuring-functions/region) supports explicit function location. Frankfurt functions do not imply all CDN/log/build/provider data stays in Germany.
- [Vercel pricing](https://vercel.com/pricing): Hobby $0/month; Pro advertised $20/month plus usage/taxes and applicable seat charges. No plan selected or purchased; verify eligibility, named tester access and final quote first.
- [Supabase regions](https://supabase.com/docs/guides/platform/regions): request exact Frankfurt `eu-central-1`; general-region placement is capacity-dependent, so verify actual placement. Do not substitute another region silently.
- [Supabase pricing](https://supabase.com/pricing): Free $0, two active projects, 500 MB database each, inactivity pause; actual account slots/capacity unknown. Pro starts $25/month, first project included, additional projects from $10/month, plus usage/tax. Pro advertises seven days of daily backups. These are options, not approved spending or verified account entitlements.
- [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), [backups](https://supabase.com/docs/guides/platform/backups) and [CLI restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore): verify sender/domain and TLS, Italian templates, delivery and callback with the actual provider; free projects need independently managed exports/backup custody. Never treat a whole-database restore recipe as permission to copy LOCAL learner data.

SMTP provider/sender cost cannot be quoted before identifying the existing service
or selecting a concrete offer. Configure Italian confirmation/auth/recovery templates
where applicable. Existing app implements signup/confirmation, but README documents
no password recovery/resend endpoint; SMTP alone cannot establish an end-to-end
password recovery flow. No speculative Auth feature added or recovery success claimed.
Record this limitation for scope resolution before promising recovery to users.

No resource created and no charges incurred by this session. If resources are
missing, proposed names are `italiano-in-pratica-preview` (Supabase) and
`italiano-in-pratica` (Vercel); these are **not actual identifiers**. Production
provisioning is deferred. Before any creation, present actual organization/team,
exact region, plan, spending ceiling and cost implications for approval as required
by the current owner request. Account names cannot be inferred from Git ownership.

## Validation receipts

Node `v22.23.3`; existing lockfile/dependencies unchanged. No broad dependency audit
or update repeated; previous zero-vulnerability receipt remains historical evidence.

| Command/check | Actual result |
|---|---|
| `npm run test:unit` | Exit 1: **1,066 passed / nine failed**, 72 files, 200.58s. All failures in `dev-local.test.ts` stem from sandbox-denied `ps`; no stale-fixture collection failure. |
| `npm run test:unit -- dev-local` outside sandbox | Exit 0: **9/9**, 34.58s; isolated fake-service tests only. This is a separate rerun, not one all-green full suite or hosted/CI evidence. No tests/assertions/fixtures changed. |
| `npm run lint && npm run typecheck && npm run build && node --env-file=.env.local scripts/security-assets.mjs` | Exit 0; lint/types/build pass, **37 browser-accessible artifacts** pass private-value scan. Normal LOCAL-bound build is not a deployable staging artifact. |
| Inline Python manifest check | Exit 0; exact 40-file migration inventory / 40 hashes and 30 theory hashes match release manifest. No DB connection. |
| Inline Python official Vercel schema/config check | Exit 0; configured property names recognized; `regions == ["fra1"]` and all-Git-deployments-disabled assertions pass. Lightweight check, not provider deployment validation. |
| `./node_modules/.bin/supabase projects list --output json` | First fails sandbox telemetry write EPERM; approved retry outside sandbox exits 1: access token not provided. No project list obtained. |
| `git diff --check` | Exit 0; relative documentation links and hosting safety assertions also pass. |
| Remote manual CI / integration / E2E / restore / hosted smoke | **Not run**: no authenticated target or protected preview. Existing isolated security/history/131-case responsive evidence reused; no fresh target acceptance claimed. |

No live LOCAL browser journey, DB query, data write, reset/reseed/restore, migration,
content edit/publication or history transfer by this session. No fresh full-row
preservation comparison; this is a statement about actions performed, not proof
against unrelated background activity.

## Shortest next action and production boundary

Install/connect the Vercel and Supabase integrations, or authenticate provider CLIs
through supported protected credential storage; identify Vercel team/project,
Supabase organization/preview project and distinct production ref if already present,
plus existing SMTP provider and verified sender. Do not paste secrets into chat or
tracked files. Inspect access and quote only required missing resources before
approval. Then finish the target-bound rehearsal/transfer and all-deployment
protection, deploy Preview only, and run the small guest/account/admin/security smoke
suite from production-release §6. No need to repeat the historical viewport matrix.

Production requires a separately approved exact source/artifact and production
backend, target-specific migrations/content/backup packet, verified provider/privacy
facts and recovery responsibilities, passing protected preview and critical hosted
checks, and an explicit launch window/operator/deployment authorization. No commit,
push, production provisioning/write/deployment or promotion is granted here.
