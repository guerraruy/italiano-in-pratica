# Italiano in Pratica

Italian mobile-first grammar practice application. Product requirements are in `SPEC.md`, development rules in `AGENTS.md`, and task progress in `IMPLEMENTATION_PLAN.md`.

## Local development

Use Node.js 22.22.2+ in the 22.x line, 24.15+ in the 24.x line, or 26+, and npm 10 or newer. The testing dependencies require these runtime versions. `.node-version` selects the already installed Node.js 22.23.3 used for validation (`fnm use` if using fnm). Install the locked dependencies with `npm ci`, then run `npm run dev` and open <http://localhost:3000>.

Commands:

- `npm run lint` — ESLint with Next.js/TypeScript rules; warnings fail the check.
- `npm run typecheck` — generate Next.js route types, then check strict TypeScript without emitting JavaScript.
- `npm run build` — production build.
- `npm start` — serve an existing production build locally.
- `npm run test:unit -- shell` — Vitest/React Testing Library shell tests in jsdom; omit `-- shell` to run all unit tests.
- `npm run test:integration -- <suite>` — isolated Node-based Vitest integration suites (see prerequisites below).
- `npm run test:e2e -- shell` — Playwright shell tests against the existing production build; run `npm run build` first. Omit `-- shell` for all E2E tests.

The shell uses Server Components and system fonts; no database, external project, credentials, or font downloads are needed. Reusable Italian copy lives in `lib/strings/it.ts`. Only the error boundaries require client interaction. The home page links to the public catalog at `/catalogo`; practice, accounts and administration remain future work.

## Test prerequisites and isolation

Install the Playwright Chromium browser once with `npx playwright install chromium` (on Linux, system libraries may require `npx playwright install --with-deps chromium`). Playwright starts and stops its own production server at `http://127.0.0.1:3100`; keep that port free. It refuses to reuse an existing server. The five projects cover 360×800, 390×844, 768×1024, 1280×900, and 390×844 with reduced motion. Tests check Italian metadata/content, landmarks, keyboard navigation, visible focus, 44px control bounds, horizontal overflow and 404 recovery. Home/404 screenshots are attached under ignored `test-results/`; failure traces are retained there too. Use `npm run test:e2e -- shell --project=phone-360` for one viewport.

Vitest uses separate `unit` (jsdom with RTL cleanup) and `integration` (Node, sequential files) projects in `vitest.config.mts`. Neither loads the application's `.env.local`. Integration setup requires `TEST_SUPABASE_URL` to be a loopback HTTP URL and rejects hosted URLs. Database suites use separate test credentials and the disposable local schema/fixtures introduced in Task 1.4; do not reuse application or production credentials. Task 1.4 adds the local database and schema suite described below. Missing configuration/database now fails the suite; there is no empty-suite success flag.

Run local validation in this order: `npm run lint`, `npm run typecheck`, `npm run test:unit -- shell`, `npm run build`, `npm run test:e2e -- shell`. No CI workflow is added because CI execution/provider setup has not been explicitly authorized. These same commands are ready for a later authorized workflow without hosted secrets.

Accessibility checks here cover shell semantics and programmatic live-region assertions, plus browser keyboard/focus, responsive and reduced-motion checks. They do not constitute a full screen-reader or WCAG audit. The catalog uses associated native select labels and the base stylesheet establishes 1rem form typography.

`next.config.ts` disables Next.js's automatic agent-rule generation so running the development server does not rewrite the project's `AGENTS.md`.

## Environment boundaries

`.env.example` contains placeholders only. Copy it to the ignored `.env.local` and supply the local URL/publishable key when needed. The shell builds without Supabase configuration; catalog requests require the public URL/key and a running local database.

Only the Supabase URL and publishable key use `NEXT_PUBLIC_`; Next.js may inline these values into browser JavaScript, so they must be safe to share. Database access is subject to the explicit grants and RLS in the Task 1.5 migration.

`SUPABASE_SERVICE_ROLE_KEY` is privileged and server-only. Never prefix it with `NEXT_PUBLIC_`, put it in `next.config`'s `env` option, return it in a response, or pass it to a Client Component. Privileged access must live in a module guarded by `import "server-only"`. No privileged application client is introduced in Tasks 1.4–1.5; Task 2.4 adds only the restricted grading RPC/client described below; later persistence must justify its own minimal grants. Never put credentials in the template or commit real environment files.

Compatibility choices: ESLint 9 is the newest major supported by the React/import plugins in Next.js's current ESLint configuration; npm marks this line deprecated, so revisit it when those plugins support ESLint 10. Its transitive visitor-keys dependency requires Node.js 22.13+ or 24+. TypeScript 6 is supported by the current TypeScript ESLint parser; TypeScript 7 is outside its supported range. The npm lockfile fixes the installed dependency tree.


## Disposable local Supabase (Task 1.4)

Prerequisites: the locked project-local Supabase CLI (`npm ci` installs it), and an already installed/running Docker-compatible runtime. No global CLI, system PostgreSQL installation, hosted login, project link or production credentials are required. Supabase's documented [local workflow](https://supabase.com/docs/guides/local-development) requires both the CLI and a container runtime. The first start downloads container images. Do not replace unavailable local infrastructure with a hosted database.

Use the project launcher; do not run bare `supabase start`/`db reset`. It gives every Docker published port an explicit `127.0.0.1` host IP, including temporary reset containers. Its Docker shim exists only on the child CLI's PATH; no global Docker settings or firewall rules change.

```sh
# First use only. If it already exists, inspect/reuse it; do not recreate it.
docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 italiano-in-pratica-local
docker network inspect italiano-in-pratica-local --format '{{json .Options}} {{.EnableIPv6}}'
npm run db:start
npm run db:check
docker ps --filter label=com.supabase.cli.project=italiano-in-pratica --format '{{.Names}} {{.Ports}}'
# Proceed only with explicit 127.0.0.1 bindings and no :: / 0.0.0.0 publications.
npm run db:reset
TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres npm run test:integration -- schema
TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres npm run test:integration -- rls-foundation
# Always stop after validation; local data volumes are preserved.
npm run db:stop
docker ps -a --filter name=italiano-in-pratica --format '{{.Names}} {{.Ports}}'
```

The existing network is an IPv4 bridge (`172.19.0.0/16`, IPv6 disabled) with `com.docker.network.bridge.host_binding_ipv4=127.0.0.1`. The launcher checks those binding/family settings, the project ID, and configured/effective bindings on existing project containers before start/reset. It refuses unsafe pre-existing containers. Its shim adds an explicit loopback address to CLI port publications and rejects non-loopback mappings, automatic publication and host networking. Post-operation checks stop the stack on an unsafe binding. The shim is only for the locked Supabase CLI's Docker commands, not a general-purpose Docker wrapper.

**Diagnosed limitation:** On Docker Desktop 4.92.0 / Engine 29.8.0, an inert sleep-only probe with `--network italiano-in-pratica-local -p 55320:5432` produced `0.0.0.0` and `::` publications despite the correct bridge option. The same probe with `-p 127.0.0.1:55320:5432` produced only `127.0.0.1`. This isolates the observed problem to runtime handling of implicit/default bindings; its deeper internal cause is unconfirmed. Supabase CLI 2.122.0's [container argument builder](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/db-bootstrap/docker-create-args.ts) emits an unspecified host IP, so `--network-id` alone did not solve it. Docker documents [default bridge bindings](https://docs.docker.com/engine/network/drivers/bridge/#default-host-binding-address) and [explicit loopback publication](https://docs.docker.com/engine/network/port-publishing/). The project launcher uses the latter; no global workaround is needed.

**Verified isolation (2026-10-28):** `docker inspect` and `lsof` showed API **55321**, PostgreSQL **55322**, and captured mail **55324** bound exclusively to IPv4 loopback. Auth (9999) and PostgREST (3000) had no host publications. Studio, Storage, Realtime, analytics, Edge Runtime and the pooler are disabled. TCP probes reached the three published services at `127.0.0.1` and failed at the host LAN IPv4 address, `::1`, and every listed non-loopback IPv6 address. No external-machine probe was available; explicit bindings and host probes are the recorded evidence. Do not infer safety from startup success alone: rerun binding/socket checks after runtime/CLI changes. Other trusted local host processes and project bridge containers can still connect.

`db:reset` runs `supabase db reset --local --network-id italiano-in-pratica-local` through the same launcher. It destroys/recreates only this disposable development database and replays migrations plus seed. Never use hosted/linked reset flags or real data. Shadow port **55320** is reserved and receives explicit loopback mapping if used. Local Auth requires email confirmation; configurable Italian templates belong to Task 4.1. Captured mail never sends to real recipients.

The CLI may need permission to write per-user settings in restricted environments. The launcher suppresses CLI output because status includes local privileged keys; on failure it requests stack shutdown and writes private diagnostics to ignored `supabase/.temp/local-cli.log` with mode 0600. Inspect it privately; never share/commit it. No dependencies, hosted login, production credentials, system infrastructure or global configuration are added.

Tests require explicit test URLs, do not load `.env.local`, and refuse hosted URLs, non-loopback hosts, unexpected database names/users/ports, and connection URL options. Before writes the schema suite checks the synthetic quiz marker. Each test rolls back its mutations; the concurrency test also rolls back its second connection. The only reset command targets the disposable local project. Run reset twice and the schema suite again when checking reset reproducibility. `npm run test:integration` now fails if no suites exist rather than treating absent coverage as success.

### Storage decisions and boundaries

The baseline migration creates the nine SPEC Section 7 tables. `profiles.id` is a one-to-one Auth user FK, with student/pending defaults. Edition numbers are unique per quiz; revision numbers per edition; question IDs and positions per revision. JSONB stores settings, filters, metadata and options; private answer keys/explanations have their own table. SHA-256 fingerprints and origin labels on revisions preserve fixture/import provenance without another audit table or payload duplication. Import/preview/history queries must treat revision provenance as private.

Composite FKs ensure an active revision belongs to its edition, saved attempts pin their edition/revision, and answers reference both their attempt's revision and a question in that revision. Only published revisions can be active or referenced by saved attempts. Old published revisions stay published when a corrected revision becomes active; edition visibility controls availability without rewriting snapshots. Snapshot/question/key triggers reject published updates/deletes and child inserts/moves. Child writes lock the parent to serialize against publication. Drafts remain editable. There is no uniqueness restriction on grammatical slots.

Publication's database guard checks question/key presence, matching multiple-choice references and the required shuffle setting. It does **not** replace the full Zod v1 validation and coverage checks: future import/save/publication server operations must call the existing validator again. Those operations, transaction boundaries and authorization are later tasks. The database stores completed learner attempts as correct/item counts; percentage can be derived without storing a rounded value. Ordered answer rows pin question order and can preserve displayed option order. Guest attempts use the signed, session-bound envelopes documented under Task 2.3 below. Caller-managed `updated_at` timestamps support later stale-draft checks. Erasure/retention handling for editor/audit identities remains an owner decision in Task 5.2; no deletion policy is invented here.

Task 2.1 catalog routes now use the request-scoped public-key server client for published reads. Task 1.4 initially withheld every application-role grant; the subsequent Task 1.5 migration adds deliberate grants and RLS described below. Automatic API exposure of new objects is disabled locally. SQL tests connect as the disposable local database owner and switch to `anon`/`authenticated` for permission probes; owner credentials are never application credentials.

`lib/supabase/browser.ts` uses the public URL/key; `lib/supabase/server.ts` is guarded by `server-only`, creates a request-scoped public-key client, and adapts Next.js cookies following the [Supabase SSR client pattern](https://supabase.com/docs/guides/auth/server-side/creating-a-client). Cookie-mutating operations require a Server Action/Route Handler; session-refresh plumbing remains later work; Task 1.5 adds identity verification in the separate authorization helpers. Neither factory authorizes a user, uses service-role credentials, or runs until called. Database query typing can be generated from the local migration when queries are introduced; catalog database operations live separately in `lib/catalog/queries.ts`.

### Synthetic fixtures

`tests/fixtures/database/edition-1.json` and `edition-2.json` use the existing JSON v1 contract. Each has 12 conjugation questions (two per person for `andare`/`presente`), 16 direct unstressed pronoun questions (two per each of eight variants), and generic article questions to reach 30/40. Empty filters avoid advertising invalid mixed-category filter values; observed conjugation/pronoun groups still have complete coverage. Unit and database round-trip tests validate publication coverage with the authoritative validator. These are deliberately repetitive synthetic development data, **not** the official 50-verb dataset.

`npm run db:seed:generate` deterministically regenerates `supabase/seed.sql` from the JSON files; `npm run db:seed:check` fails on stale output. The seed creates one quiz, two independently published editions, one published and one draft revision per edition, separate public rows/keys, and a six-person saved conjugation attempt pinned to the first revision. Fixed IDs/timestamps/fingerprints make resets reproducible. Seven synthetic Auth/profile rows cover a local-only admin, two approved students (for future cross-user tests), pending/rejected/suspended students, and an unverified pending student. Emails use `example.invalid`; no passwords or usable sign-in credentials are provisioned. Approval event samples record actor, applicant, status transition and time. This is no production admin provisioning procedure.


## Authorization foundation (Task 1.5)

**Validated locally (2026-10-28):** Both migrations applied through the loopback-enforcing reset procedure. Schema integration passed 13/13; RLS integration passed 20/20; unit tests passed 114/114. The stack was stopped afterward and all project ports were confirmed closed. See `IMPLEMENTATION_PLAN.md` for exact commands, the initial failures and correction evidence.

The migration enables RLS on all nine tables, removes inherited application grants, restricts future postgres-created public objects by default, removes the migration owner’s global default PUBLIC function-execution grant, and prevents application roles creating objects in `public`. Database owners remain trusted migration/provisioning principals; RLS does not constrain owners or other privileged PostgreSQL operators. Service-role table access remains withheld; Task 2.4 adds only its dedicated RPC/client.

| Resource | Guest | Student | Verified, approved administrator |
|---|---|---|---|
| Quizzes/editions/questions | Only currently published, selectable content | Same public access for every account state | Read/edit content, subject to immutable published snapshots |
| `published_revisions` | Explicit safe columns of active published revisions | Same | Same projection; full revisions available separately |
| Revisions/provenance/keys | Denied | No rows | Read/edit drafts; published data remains immutable |
| Profiles | Denied | Own row only when verified and approved | Read operational profiles; update student approval status only |
| Attempts/answers | Denied | Own rows only when verified and approved; no direct writes | No learner-history access or writes |
| Approval events | Denied | No rows | Read; status trigger writes actor/time/transitions |
| Own account status RPC | Denied | Own role/status/verification only, including pending accounts | Own role/status/verification only |

The [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security) distinguishes grants from policies and warns that owner-executed views bypass RLS. `published_revisions` intentionally uses a security-barrier, owner-executed projection with an explicit column list and active-edition/published-status predicates: direct revision access stays admin-only, and editor/provenance columns never enter the view. It accepts no parameters. No other application view is introduced. Private security-definer functions use an empty search path, fully qualified object names, and explicit execution grants. Their schema is outside the local API's exposed schemas. The only public RPC is an invoker wrapper for the caller's own status; it accepts no account ID and returns no email/name/history. The integration suite checks the function/view inventory and negative calls. PostgreSQL’s [default privilege rules](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html) require removing the owner’s global PUBLIC EXECUTE default: a schema-local revoke cannot remove that grant. Explicit per-function grants then expose only the intended helpers.

`lib/auth/authorization.ts` is server-only. `getCurrentUser()` validates the request with Auth `getUser()`; `getCurrentAccount()` obtains fresh database status using the same request-scoped public-key client. `requireAdmin()` and `requireApprovedLearner()` check verified email, live approval and the stored role. No caller account IDs, metadata roles or cached session claims authorize access. `AuthorizationError` provides consistent Italian messages and status 401/403/503 without provider details. Future handlers must catch it, return appropriate private/no-store responses and invoke a guard for each protected operation. No protected routes, login/session-refresh UI, grading or history writes exist here.

New Auth identities get a student/pending profile through a trigger that ignores signup metadata. Seed generation explicitly upserts the seven owner-managed synthetic profiles after that trigger, preserving the existing fixture identities. Ordinary callers cannot insert/delete profiles, update role/name/identity, forge scores or write audit records. Admin status changes reject unverified approval and admin targets, and automatically record the authenticated actor/time. Out-of-band owner changes intentionally remain privileged; the seed supplies its own synthetic audit events.

### Out-of-band admin provisioning procedure

This is a runbook, not authorization to provision hosting or a real administrator. Use a trusted database-owner SQL connection and a separately verified, known Auth identity. Never use signup metadata, browser SQL, a client-editable profile or a public RPC for provisioning. After checking the selected UUID against the intended verified Auth user, run a transaction such as:

```sql
begin;
-- Replace the placeholder with the independently verified identity UUID.
update public.profiles p set role='admin', approval_status='approved', updated_at=now()
where p.id='<verified-auth-user-uuid>'::uuid
  and exists (select 1 from auth.users u where u.id=p.id and u.email_confirmed_at is not null)
returning p.id, p.role, p.approval_status;
-- Verify exactly the intended row before committing; otherwise rollback.
commit;
```

Keep the provisioning actor/time in the operator's private change record. The synthetic local admin remains passwordless and is not a production identity. Normal administrative approval uses the authenticated public-key client, column-limited profile update and automatic audit trigger; it cannot provision another admin. Later publication operations must still run the authoritative server validator before mutation; database structural checks do not prove grammatical completeness.

With the safely started stack above, reset and run:

```sh
npm run db:reset
TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres npm run test:integration -- rls-foundation
TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres npm run test:integration -- schema
```

RLS tests simulate gateway-validated identities by setting transaction-local roles/claims from the disposable database owner. This privileged test mechanism is unavailable to ordinary API callers; it is not a JWT-signature test. Each status receives a real private record before testing, so denied reads prove filtering. All mutations roll back. Task 2.1 additionally tests anonymous HTTP catalog reads and HTML/RSC/script answer absence. Correction-stage, authenticated HTTP/JWT and account UI checks belong to later tasks.


## Public catalog (Task 2.1)

Routes: `/catalogo`, `/catalogo/[slug]`, and `/catalogo/[slug]/[edition-number]`. All are public Server Components. GET query parameters `level`, `category`, and `topic` combine exact filters, with a reset link and Italian empty state. The overview links directly to each published edition; no attempt or active start control exists yet. Loading, safe retryable errors and 404 recovery reuse the shell states.

Reads use the existing request-scoped Supabase public-key client and RLS, explicit published visibility, and the existing `published_revisions` safe view. Only public quiz fields, edition numbers/current revision titles and question metadata are requested. Metadata pages supply categories and exact stored-pool counts; counts are not future attempt sizes. Details restrict reads to the requested quiz slug. Reads are dynamic per request, without a persistent catalog cache. No answer-key query, privileged client, migration, fixture edit or dependency is introduced.

Filter options come only from visible data: `quizzes.level`, category metadata on current published questions (reserved pronoun IDs use existing Italian labels), and an optional nonblank string `catalog_metadata.topic`. The last is a read convention for the existing JSONB field, not a new column or import-contract extension. Current fixtures contain no topic, so no topic control appears. Categories are combined per quiz across its visible editions; filtering discovers quiz families and does not filter/select questions. The sequential queries favor the small MVP catalog; a large catalog may later justify a measured query optimization.

Start/check/reset with the guarded loopback procedure above. Supply `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the app/Playwright process. For the catalog HTTP integration suite, also supply `TEST_SUPABASE_URL`, `TEST_DATABASE_URL`, and `TEST_SUPABASE_PUBLISHABLE_KEY` (the local **public anonymous/publishable** key only). Never use service-role credentials. Do not print/share the CLI's full status output, which also includes private credentials.

Run `npm run test:integration -- catalog`, then `npm run build` and `npm run test:e2e -- catalog`. Run integration and browser suites sequentially: catalog integration tests temporarily change only the two synthetic editions' visibility and restore it in `finally`; browser tests need those editions published. Unit rendering/filter tests are in `tests/unit/catalog.test.tsx`. Playwright covers all five configured viewport/motion projects and saves catalog, quiz and edition screenshots under ignored `test-results/`. Always run `npm run db:stop` after validation.

## Trusted public attempt start (Task 2.3)

`POST /api/attempts/start` accepts JSON `{ "editionId": "<published edition UUID>", "filters": {} }`. Filters use the existing metadata keys and arrays of exact values (AND across keys, OR within a key). Omitted keys are unrestricted; empty arrays cannot start. Duplicate values, unknown keys, invalid persons/variants and extra root properties are rejected. Revision IDs, question lists, scores and correctness data are never accepted. A successful response (201) contains `envelope`, `attemptId`, `edition` (ID/number/title), `revisionId`, validated `filters`, Unix-second `createdAt`/`expiresAt`, and ordered `questions` using the existing `PublicQuestion` model. Multiple-choice options are already in display order. Errors are safe Italian messages with 400/403/404/413/415/503 statuses. Responses use `private, no-store`; no cross-origin access is granted.

The route reads only explicit public columns through the existing public-key request client, RLS and `published_revisions` projection. It checks edition visibility even for an authenticated administrator, pages the entire current immutable question pool, then rechecks the active revision/visibility before selection. A concurrent publication/visibility change can cause a safe retryable failure; once the final check succeeds, that revision is pinned. There is no arbitrary attempt question cap. The 64 KiB **request-body** limit bounds filter input while streaming; it does not limit the response/question count. Selection reuses Task 2.2: six per verb/tense group, eight per reserved pronoun category (32 for all four), all eligible other grammar questions, and independent question/option shuffling. No answer keys, explanations or import/audit data are queried or returned.

Set server-only `ATTEMPT_SIGNING_SECRET` to 32 cryptographically random bytes encoded as 64 hex characters (generation command in `.env.example`). Every instance needs the same secret. Missing/invalid configuration fails closed with an Italian 503; the shell/build still work without it. Rotation invalidates outstanding envelopes. Do not prefix this variable with `NEXT_PUBLIC_`, log it or commit its value.

`lib/attempts/envelope.ts` uses Node HMAC-SHA-256 with separate attempt/session domains and timing-safe comparisons. The versioned signed (not encrypted) envelope includes a unique attempt UUID, edition/revision IDs, validated filters, selected question IDs in order, option IDs in display order, creation/expiration times, and a keyed session binding. It contains no answers, explanations or raw session cookie. Only trusted start code issues envelopes; future submission code must call `verifyAttempt` before using any envelope field and then fetch/validate the exact immutable revision/selected items. IDs or scores copied outside the envelope are not authoritative.

The anonymous session is an unrelated random 256-bit value in an **HttpOnly, SameSite=Strict, Path=/** browser-session cookie (no Max-Age/Expires). Production uses **Secure** and the `__Host-iip-session` name; local HTTP development uses `iip-session`. Valid existing cookies are reused, so starting another attempt does not invalidate earlier ones. A missing/malformed cookie is replaced only after a successful start. Same-origin Origin and Fetch Metadata checks reject cross-site browser starts; callers without Origin may use JSON. The future UI should await its initial start response before another start, so concurrent first requests do not race to establish different cookies. Browser session restoration may preserve session cookies; expiry is independently enforced by the signed timestamps.

Attempts expire **exactly two hours after creation**, without sliding renewal or clock-skew grace. Future-issued, modified, expired or wrong-session envelopes are rejected. Existing envelopes remain verifiable until expiry after correction, unpublication or archive; new starts always resolve the current published revision. This verification never broadens public RLS to old revisions. Task 2.4 must introduce narrowly scoped trusted key/revision access for grading, including old/hidden revisions; no schema/policy change or privileged client is introduced here.

Envelopes are reusable during their lifetime: no server-side anonymous history, revocation list or single-use guarantee is added. Task 2.4 can safely grade the same immutable selection again; Task 4.3 must enforce idempotency for saved attempts using the attempt UUID. Retry integration remains Task 2.6: the existing selector accepts verified prior question IDs for its different-order fallback; the start API currently accepts only edition/filters and never accepts an unverified previous question list. Full rate limits remain Task 5.1. Task 2.4 adds final submission/grading below; no quiz UI exists yet.

Run `npm run test:integration -- attempt-start` with the same explicit local API/database variables plus `TEST_SUPABASE_PUBLISHABLE_KEY` set to the local anonymous key. It exercises the actual route handler with an anonymous real PostgREST client, and tests the signed context server-side. The suite creates an owner-managed temporary synthetic edition (expanded four-category pronouns plus 1,005 general questions); its owner-only cleanup removes only its fixed fixture IDs, bypassing immutability triggers for teardown. Never point it at a hosted database. Run the guarded startup/check/reset procedure above and always stop afterward.

## Completed server grading (Task 2.4)

`POST /api/attempts/submit` accepts only `{ "envelope": "<signed start envelope>", "answers": [{ "questionId": "stable-id", "answer": "learner response" }] }`. Both question formats use string answers; multiple-choice strings are exact option IDs. Unknown properties, client scores/correctness/account/revision fields, duplicate/foreign/missing answers, non-string/blank answers and invalid option IDs are rejected. Every selected item requires a nonblank response before any corrections can be returned. Response input order is immaterial; results follow signed question order. Text normalization reuses NFC, trim, whitespace collapse and Italian locale case comparison; accents and apostrophe forms remain significant, and alternatives must be explicitly accepted.

The handler verifies the original anonymous cookie, HMAC, structure and two-hour expiry, validates the entire answer set, then reads the original published immutable snapshot. Corrections published after start, unpublication and archive do not change existing grading. No active-revision lookup, snapshot mutation, account identity or history write occurs. Repeated valid submissions with the same answers return the same deterministic result until expiration; different complete responses can be graded again. There is no replay-prevention database.

The browser-safe `AttemptResult` type in `lib/attempts/result.ts` contains `total`, `attempted`, `correct`, unrounded `percentage`, and ordered `items` with `questionId`, `type`, original `answer`, `correctAnswers`, `correct`, and optional `explanation`. `correctAnswers` is a one-element option-ID array for multiple-choice (resolve its label from the original public options), or the explicitly accepted strings for text-input. UI labels remain the future Italian results screen's responsibility. Failed responses contain only a safe Italian `error` and never corrections. Success is HTTP 200; invalid input/session/envelope is 400, cross-origin 403, excessive body 413, wrong media 415, and unavailable grading/configuration 503. All use `private, no-store` and `Vary: Cookie, Origin`; submission neither creates nor renews cookies.

Transport input is bounded while streaming to **2 MiB UTF-8**, with at most **5,000 answers** and **10,000 UTF-16 code units per answer**. These are submission resource bounds, not selection rules; unusually large signed attempts can exceed the transport bound and must start a smaller filtered attempt. The 5,000-item bound matches the default import capacity. The existing start-body limit remains 64 KiB. Distributed per-IP/session rate limits remain Task 5.1, required before public release; this task is local implementation/review only.

The new migration adds only `get_attempt_grading_items(pinned_edition, pinned_revision, selected_questions)`: a read-only, fixed-search-path SECURITY DEFINER projection executable exclusively by `service_role`, with no service-role application-table grants. It checks edition/revision ownership and published status, returns only requested question/key fields in requested order, and never consults current visibility. Anonymous/authenticated roles cannot execute it, and no public policies are widened. `lib/supabase/grading.ts` creates an isolated server-only, nonpersistent client without user cookies using `SUPABASE_SERVICE_ROLE_KEY`; the handler calls this RPC only after envelope and answer validation. Returned rows are checked against the signed question/type/option selection before using the existing scorer. Never use this client for ordinary public reads, expose its credential, or return the RPC's database-shaped rows. No runtime response/key/secret logging is added.

For `npm run test:integration -- grading`, use the guarded local start/check/reset procedure, then supply `TEST_SUPABASE_URL`, `TEST_DATABASE_URL`, `TEST_SUPABASE_PUBLISHABLE_KEY`, and **local-only** `TEST_SUPABASE_SERVICE_ROLE_KEY` explicitly. Capture CLI credentials privately; do not print full status output. The suite passes the disposable service credential into the tested server environment temporarily and restores it afterward. It uses a scoped temporary synthetic edition with original/corrected revisions and removes only those IDs in owner-only teardown. Stop local services after validation. No hosted credentials/resources or learner history are involved.

## Mobile practice (Task 2.5)

Published edition pages now offer anonymous practice. Available filter options derive on the server from that edition's actual public question metadata, including editions without declared filter controls. Known metadata keys use central Italian labels, with reserved pronoun labels mapped to Italian. Empty dimensions are omitted. Each native select offers one value or unrestricted selection; combine filters as needed. Incompatible/partial groups are rejected by the existing start API with Italian guidance. The browser never receives the full pool or runs a selector: it renders the trusted start DTO and preserves question/option order.

The shared `QuestionControls` renders single-choice radios and complete typed answers as plain text. `Practice` owns only local React state, one question at a time, answer progress, previous/next navigation and a review list with editable learner responses and explicit unanswered markers. Text is preserved verbatim; browser autocorrection, spelling correction and capitalization are disabled. Enter in the text input does not navigate or submit. A separate review action precedes final confirmation; every item must have a nonblank text response or a valid option ID. Requests are locked while in progress, and failed starts/submissions show safe Italian messages. Failed submissions retain the same envelope and answers for retry; no browser score is calculated.

Submission sends only the original envelope and stable question-ID/string-answer pairs to `/api/attempts/submit`. The success branch calls `setResult(await response.json() as AttemptResult)` and retains the entire response in React state without projecting, sorting or discarding fields. The original `PublicAttempt` also remains in state. Task 2.6 can render `correct`, `total`, `attempted` and `percentage`, plus each ordered item's `answer`, `correct`, `correctAnswers` and optional `explanation`, directly from this retained response without a second submission. The server returns `items` in the signed original attempt order; match `questionId` to retained prompts/options, resolving multiple-choice correct/learner option IDs to their original labels. The submitted branch and expiry effect do not clear this data while the component remains mounted. This task displays only an Italian received/corrected confirmation. It does not render scores, corrections or retry, write guest history, or change database policy/schema.

Controls are vertical on phones, at least 44px high for primary touch actions, with 16px inputs, visible keyboard focus, native radio/select semantics, progress and error live regions, and focus moved to the question/review/completion heading after navigation. Existing reduced-motion styles apply; no animation was added. All visible/assistive copy is Italian.

**Unfinished-attempt limits:** answers and the envelope exist only in this mounted page. Refresh, tab closure, browser back/forward or route changes can discard them. The page explains this before and during practice, registers a native `beforeunload` warning, and asks for confirmation on link clicks. Browser-provided unload text is controlled by the browser and follows its language; mobile OS termination and some history/programmatic navigations cannot reliably be intercepted. There is no persistence/resume guarantee or automatic replacement attempt. The two-hour expiry is displayed as a policy and checked locally; the server remains authoritative. Expired/invalid sessions keep answers visible, disable submission, and explain that the learner must explicitly return to the catalog for a new test. A network response lost after server grading can be safely retried under the existing deterministic replay contract.

Validate with `npm run test:unit -- question-controls` and `npm run test:e2e -- practice`, plus lint/typecheck/build, full units and the existing `attempt-start`/`grading` integration suites. Use the guarded local launcher and explicit local keys described above. Playwright needs server-side `ATTEMPT_SIGNING_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` as well as the public local configuration. Tests use real local starts/grading for the happy path and intercepted failures for offline/expiry UI. They verify six conjugation/eight pronoun questions, preserved option order/answers, deliberate submission, keyboard behavior, page/target bounds, 16px inputs, leave confirmation, and protected-field/fixture-explanation absence from actual initial HTML/RSC/scripts/pre-submit responses across all five viewport/motion projects. Screenshots under ignored `test-results/` cover filters, both question types and review. These focused Chromium/programmatic checks do not replace a real screen-reader or full WCAG audit. Always stop local services after validation.
