# Hosting environment execution record — 5.5-D–F

## Ongoing environment policy

LOCAL uses the repository migration baseline and can keep a smaller educational
dataset and synthetic users. Use a disposable loopback database for mutation
tests. STAGING `yphlaxjfmxznplaagmxf` is the isolated, protected hosted target
for higher-risk rehearsals with synthetic or explicitly approved data.
PRODUCTION `xeewzoqpwbycllxttmue` is authoritative for published revisions,
accounts and learner history. Keep credentials and data isolated. Educational
content and publication counts may diverge as the owner publishes in Production.
Use the [ongoing release runbook](production-release.md#ongoing-schema-migrations-and-releases)
for schema alignment, target verification, owner authorization and deployment.
The dated inventories below are execution evidence from their respective sessions.

## Complete: essential hosted staging acceptance

Staging remains protected at [staging.ruyguerra.dev](https://staging.ruyguerra.dev)
with backend `yphlaxjfmxznplaagmxf`. The authenticated Vercel dashboard
lists the staging alias on Ready Preview `dpl_7QkzR7KUmLvmb62XTnzraJhfp9KU`.
The deployed source shows the Lax recovery fix, and the 261-file deployment
package matches application commit `c0be584`. Release checkout `63df603`
adds CI and release records. The earlier, different ID came from the Vercel
Feedback iframe.

The authenticated staging administrator approved the existing verified
student. The owner completed and saved an exercise, then manually signed in
as the same approved student in a fresh Chrome Incognito session and found
the existing result with the correct score. The student had been denied
administration and private history
while pending. Earlier target verification showed the SQL gate
is enabled, attempt answers use the validated native membership foreign key,
and the protected tables and save/admin RPC grants match the expected role
boundaries. The existing published inventory is five groups and 17,186 questions.
Earlier hosted admin dashboard and protected revision reads remain accepted.
The final GitHub Actions run on `63df603` passed all three jobs. Cross-user
isolation and content administration rely on the existing passing test
evidence. No Production setup or deployment took place.
Use the [5.5-F implementation record](../IMPLEMENTATION_PLAN.md#55-f--essential-release-closure-follow-up)
for the acceptance receipts and validation commands.

## Complete: scoped hosted authentication acceptance

**PASS, 2026-11-26.** Protected Preview **`dpl_7QkzR7KUmLvmb62XTnzraJhfp9KU`**
at **https://staging.ruyguerra.dev** completes the scoped authentication package.
Owner privately reset the password and logged in; sanitized hosted request records
independently confirm **reset POST 200 / subsequent learner-login POST 200**.
Read-only Supabase confirms same **verified student / pending / zero saved
attempts**. Authenticated browser independently denies private history and admin;
clean account view retains pending notice. Earlier confirmation and Italian
confirmation/recovery provider delivery remain accepted.

Administrator identity/email verification/role/approval match provisioning evidence;
its Auth updated_at predates student tests. No credential hash read/baseline or
whole-session byte-equality claim. **11/11 core content-table full-row comparisons**
match the approved source with original actor mapping, preserving five published
groups / 17,186 questions and exact versions/keys/pointers. No administrator or
content mutation. No LOCAL/Production access, migrations, new email or suites.

**5.5-AUTH-01 is Complete; broader public release is not authorized or accepted.**
Remaining: final revision approval, outstanding agreed hosted learner-save/history
and safe admin-write smokes, distinct production configuration/data/recovery packet,
verified provider/privacy/log/backup facts and operations sign-off, explicit launch
approval followed by production-bound deployment and focused smoke/handover.
Full exact evidence/limits and commands are in the current plan. All awaiting-reset,
failed and prepared-only checkpoints below are historical and superseded.

## Authentication update deployed — hosted mail acceptance in progress

**Latest: reviewed Lax fix is now deployed to protected Preview**, READY
**`dpl_7QkzR7KUmLvmb62XTnzraJhfp9KU`**,
**https://italiano-in-pratica-preview-l40ob7h8i-guerraruys-projects.vercel.app**.
Stable **https://staging.ruyguerra.dev** maps independently to this deployment.
All Deployments Authentication/no bypass retained; 4/4 unauthenticated HTTPS
probes redirect to Vercel sign-in. Original static Production bootstrap has zero
aliases. Reviewed 261-file manifest unchanged; prior focused tests reused.

After deployment/alias/protection verification, requested **exactly one** separately
authorized recovery email. Newest provider receipt
`01a2178c-621e-723e-b9e2-0d8befa3a3b8` is **Delivered**, Italian recovery subject,
correct dedicated recipient. Owner asked to follow newest link/reset/login
privately. **Awaiting confirmation; final hosted reset/login and post-reset
pending/history/admin restrictions remain unverified.** No further resend allowed.
Provider inventory includes one additional older receipt of unverified origin;
see precise evidence in **5.5-AUTH-01**, without attributing it to this turn.
No LOCAL/Production/admin/content mutation or commit/push. Earlier prepared-only
checkpoints below are historical; final acceptance remains In progress.

**Fix prepared and validated; not deployed.** Change is limited to recovery-proof
SameSite=Lax, retaining all other proof/session/origin/replay controls. Focused
44 units, five disposable real-Auth integrations and four external-mail browser
cases at 360/390/768/1280 pass; typecheck/scoped lint/build/38-artifact scan pass.
Strict negative control reproduced the hosted failure; Lax external-mail first
navigation now displays the form and completes reset/new login with pending rules.
All owned test stacks removed. Frozen 261-file candidate is prepared under ignored
`.vercel/auth-fix-release`, one application file different from `af3c014`.

Hosted acceptance remains **Blocked** until protected Preview update and explicit
approval for **one additional recovery email** to the same dedicated student.
Both original authorized messages were used; none additional sent. Current staging
still runs `dpl_3agDipbADt9VJpWwF14u9vKXVjmZ` with the Strict-cookie defect.
No admin/content/LOCAL/Production mutation, commit or push. Detailed exact commands,
counts and sanitized log findings: current **5.5-AUTH-01** correction record.
Older “validation in progress” paragraphs below are superseded.

**Latest: hosted recovery Failed; isolated cause confirmed and narrow fix under
validation.** First Supabase OTP exchange returned 200 and created the dedicated
session; Vercel served `/nuova-password`. Recovery proof used SameSite=Strict,
which an external-mail redirect chain withholds on first reset-page request.
Cross-site browser negative control reproduces the missing form/invalid-proof
alert. Second email click returns provider 403 because first exchange consumed OTP.
No evidence establishes scanner consumption or Vercel protection as the cause.
Saved staging recovery template matches repository source.

Correction changes only recovery proof to SameSite=Lax; HttpOnly/Secure/15-minute
expiry/session-bound single-use/origin checks remain. 44 focused units, typecheck
and scoped lint pass; isolated real-Auth/browser checks in progress. Updated
protected Preview source will be prepared for review, with no third email until
explicit approval. Existing deployment still has the defect. Registration,
confirmation and both delivered messages remain accepted; new-password reset/login
and final pending preservation remain unaccepted hosted. No new hosted writes.
Earlier awaiting-private-reset checkpoint below is superseded by this failure.

Current authentication result: owner completed signup/confirmation. Independent
read-only Supabase staging check confirms **verified email / student / pending /
zero saved attempts**. Hosted account view agrees; direct history and admin URLs
deny access in Italian. No account approval or administrator mutation.

Exactly two authorized emails now appear **Delivered** in Resend: Italian
confirmation and recovery subjects, correct dedicated student recipient. Recovery
requested once through deployed UI; neutral Italian response observed. No further
emails authorized. Owner must privately complete reset/new login; post-reset
status/access and hosted log handling remain pending. No password/link captured.
Earlier pending-signup/zero-email statements below are historical. See current
**5.5-AUTH-01** evidence and private sanitized provider receipt.

Reviewed commit `af3c014d7e5d361519b2d2716601bc9bac699ac0` is deployed to
**protected Preview**, ID **`dpl_3agDipbADt9VJpWwF14u9vKXVjmZ`**, READY:
**https://italiano-in-pratica-preview-lh9hhwxy0-guerraruys-projects.vercel.app**.
Stable **https://staging.ruyguerra.dev** independently maps to this deployment.
CLI session reuse succeeds as `guerraruy`; previous credential blocker resolved.

Explicit Preview deployment and alias commands exit 0. Independent APIs verify
Preview classification/expected project, All Deployments Authentication/no bypass,
five Sensitive Preview-only variables and original bootstrap with zero aliases.
All four unauthenticated HTTPS page/API probes redirect to Vercel Authentication.
Authorized browser shows new recovery link and Italian registration form.
No application audit/suite, migration, LOCAL/production/content mutation or push.

The owner authorized exactly two messages to one dedicated student inbox. Signup
form prepared; owner must enter password/submit and follow confirmation privately.
Agent has sent zero requests so far. Delivery, verification, pending restrictions,
recovery/reset/new login and status preservation remain **pending**; provider
callback-log handling also remains unverified. Keep these distinct from completed
deployment. Current command evidence and scope are in **5.5-AUTH-01**.
Earlier blocked checkpoints below are historical and superseded.

## Authentication update deployment checkpoint (2026-11-26)

Latest owner follow-up: Chrome identity verification completed; dedicated inbox
and exactly two staging emails are now explicitly approved. CLI recheck still
exits 1, **Logged out**. Original login process exits 1:
`Not able to create ~/Library/Application Support/com.vercel.cli/auth.json (operation not permitted).`
CLI credentials were not persisted. Blocker is normal credential-store write
permission; no repeated login/deployment attempt or workaround. Zero emails sent;
hosted account/recovery/status flows remain untested. Earlier statements below
about recipient approval pending are superseded by this follow-up.

**Blocked before confirmed redeployment.** Owner authorizes protected Preview
update of committed `af3c014d7e5d361519b2d2716601bc9bac699ac0` only.
All 261 prepared upload files match that commit. Fresh project/env reads verify
All Deployments Authentication/no bypass and five Sensitive Preview-only variables;
refreshed Supabase confirms exact confirmation/recovery callbacks and existing
Resend SMTP/sender. Sending domain is Verified; no configuration changes.

The explicit Preview deployment command exits 1 without an ID. Subsequent provider
read returns 403 missing authentication token; CLI reports Logged out. Normal
reauthentication awaits the owner's Vercel identity verification. Reconcile the
actual deployment inventory before retrying. No new deployment, alias switch or
hosted authentication success is claimed. Last confirmed Preview is still
`dpl_5feB5oAg1eFSuFCDSARNpVERS5ES` at https://staging.ruyguerra.dev.

Dedicated inbox and two-message approval requested, pending: zero staging emails
sent or test accounts created/reset. All nine requested hosted authentication
steps remain untested. No token-bearing links/credentials recorded. Provider log
redaction remains to be verified. No LOCAL/production/content mutations, migrations,
commit/push or broad tests. Exact commands/results and resume gates are in
**5.5-AUTH-01** of `IMPLEMENTATION_PLAN.md`.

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

## Stable staging hostname — DNS pending (2026-11-26)

`staging.ruyguerra.dev` is registered exclusively on
`italiano-in-pratica-preview`. Vercel ownership is verified; DNS/TLS readiness is
pending. In Cloudflare `ruyguerra.dev` → DNS → Records, add **CNAME** name
**`staging`** → **`a5b3c8a136a12dfe.vercel-dns-017.com`**, **DNS only**, TTL **Auto**.
This is Vercel's actual post-registration rank-1 recommendation, not a generic
guess. No TXT challenge is required. Leave root/nameservers unchanged.

All-deployment Authentication, automatic domain assignment disabled, no Git link,
automatic Git deployments disabled and zero deployments were independently
rechecked. No production build or other project mutation. After separate Preview
deployment authorization, assign this hostname explicitly with `vercel alias set`
to the verified staging Preview deployment. Until DNS/TLS is verified, Supabase
Auth URLs remain unchanged. Intended exact staging Site URL is
`https://staging.ruyguerra.dev`, callback `/auth/conferma`; no wildcard needed.
See the current 5.5-E domain record in `IMPLEMENTATION_PLAN.md` for receipts and
remaining steps. No application tests required for this domain-only operation;
API guards and `git diff --check` pass.

## Complete: staging database setup

Owner-approved `yphlaxjfmxznplaagmxf` / `eu-west-1` (Ireland) has **40/40**
migrations applied through **28→32→40**, seeds disabled, **5** public groups /
**17,186** questions / **237** verbs, preserved IDs/revisions/keys and a real
email-verified administrator with valid mapped audit references. All **30** theory
assets remain unchanged. Exact transfer/integrity/permissions checks passed;
**zero** invalid relationships or imported attempts. SQL native gate is enabled
after acceptance; Vercel Preview flag remains unchanged. Recovery/source and live
receipts are checksum verified. LOCAL content/history/container and `.env.local`
are preserved; production untouched. No deployment, Vercel write, paid service,
commit or push during this database task. See
[completed execution and recovery](staging-connection.md).

Remaining Preview setup: Preview-only native server flag, stable Auth URL/callback,
custom SMTP/Italian email, followed by separately authorized protected deployment
and smoke acceptance. No database blocker remains. The earlier checkpoint sections
below are historical and superseded by this completion record.

## Subsequent migration preparation — owner checkpoint pending

The exact staging project remains empty after preparation. The 40-file
seed-disabled package now has a reviewed 28→32→40 exact-ID adapter/executor,
successful full-content/repeat subchecks, passing focused recovery rerun and a
private checksum-verified source recovery package. See
[current procedure/results](staging-connection.md) and the current 5.5-D record in
`IMPLEMENTATION_PLAN.md` for exact command outcomes, the corrected dump-format
comparison and limitations. Real staging admin identity/operator connection and
explicit write approval remain pending. No hosted migrations/content/activation,
deployment, production change or LOCAL mutation. This follow-up used LOCAL only
for read-only content snapshots; prior “no LOCAL connection” statements below
describe the earlier connection/configuration session. Content fingerprints,
history counts, container identity and `.env.local` hash remain unchanged.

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
