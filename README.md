# Italiano in Pratica

Italian mobile-first application shell. Product requirements are in `SPEC.md`, development rules in `AGENTS.md`, and task progress in `IMPLEMENTATION_PLAN.md`.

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

The shell uses Server Components and system fonts; no database, external project, credentials, or font downloads are needed. Reusable Italian copy lives in `lib/strings/it.ts`. Only the error boundaries require client interaction. The home page is a preparation/empty state; catalog, practice, accounts and administration remain future work.

## Test prerequisites and isolation

Install the Playwright Chromium browser once with `npx playwright install chromium` (on Linux, system libraries may require `npx playwright install --with-deps chromium`). Playwright starts and stops its own production server at `http://127.0.0.1:3100`; keep that port free. It refuses to reuse an existing server. The five projects cover 360×800, 390×844, 768×1024, 1280×900, and 390×844 with reduced motion. Tests check Italian metadata/content, landmarks, keyboard navigation, visible focus, 44px control bounds, horizontal overflow and 404 recovery. Home/404 screenshots are attached under ignored `test-results/`; failure traces are retained there too. Use `npm run test:e2e -- shell --project=phone-360` for one viewport.

Vitest uses separate `unit` (jsdom with RTL cleanup) and `integration` (Node, sequential files) projects in `vitest.config.mts`. Neither loads the application's `.env.local`. Integration setup requires `TEST_SUPABASE_URL` to be a loopback HTTP URL and rejects hosted URLs. Database suites use separate test credentials and the disposable local schema/fixtures introduced in Task 1.4; do not reuse application or production credentials. Task 1.4 adds the local database and schema suite described below. Missing configuration/database now fails the suite; there is no empty-suite success flag.

Run local validation in this order: `npm run lint`, `npm run typecheck`, `npm run test:unit -- shell`, `npm run build`, `npm run test:e2e -- shell`. No CI workflow is added because CI execution/provider setup has not been explicitly authorized. These same commands are ready for a later authorized workflow without hosted secrets.

Accessibility checks here cover shell semantics and programmatic live-region assertions, plus browser keyboard/focus, responsive and reduced-motion checks. They do not constitute a full screen-reader or WCAG audit. There are no forms yet; the base stylesheet establishes 1rem input typography for future controls.

`next.config.ts` disables Next.js's automatic agent-rule generation so running the development server does not rewrite the project's `AGENTS.md`.

## Environment boundaries

`.env.example` contains placeholders only. Copy it to the ignored `.env.local` and supply the local URL/publishable key when needed. The current shell does not read or require Supabase configuration.

Only the Supabase URL and publishable key use `NEXT_PUBLIC_`; Next.js may inline these values into browser JavaScript, so they must be safe to share. Database access will still require RLS when implemented.

`SUPABASE_SERVICE_ROLE_KEY` is privileged and server-only. Never prefix it with `NEXT_PUBLIC_`, put it in `next.config`'s `env` option, return it in a response, or pass it to a Client Component. Any future privileged access must live in a module guarded by `import "server-only"`. Task 1.4 deliberately creates no privileged client; Task 1.5 will justify any such access. Never put credentials in the template or commit real environment files.

Compatibility choices: ESLint 9 is the newest major supported by the React/import plugins in Next.js's current ESLint configuration; npm marks this line deprecated, so revisit it when those plugins support ESLint 10. Its transitive visitor-keys dependency requires Node.js 22.13+ or 24+. TypeScript 6 is supported by the current TypeScript ESLint parser; TypeScript 7 is outside its supported range. The npm lockfile fixes the installed dependency tree.


## Disposable local Supabase (Task 1.4)

Prerequisites: the locked project-local Supabase CLI (`npm ci` installs it), and an already installed/running Docker-compatible runtime. No global CLI, system PostgreSQL installation, hosted login, project link or production credentials are required. Supabase's documented [local workflow](https://supabase.com/docs/guides/local-development) requires both the CLI and a container runtime. The first start downloads container images. Do not replace unavailable local infrastructure with a hosted database.

Create the loopback-bound Docker network once, then start/reset **only this disposable project**:

```sh
docker network create -o com.docker.network.bridge.host_binding_ipv4=127.0.0.1 italiano-in-pratica-local
npm run db:start
npm run db:reset
TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres npm run test:integration -- schema
```

`db:start` requests that network and uses the stable project ID `italiano-in-pratica`. If the network already exists, inspect/reuse it instead of recreating it; its host-binding option must be `127.0.0.1`. The network option requests loopback binding; verify actual port bindings with `docker ps` after startup. On the validation machine, CLI 2.122.0/Docker Desktop 29.8.0 still published ports on `0.0.0.0`/`[::]`, despite the correct network option, consistent with this [upstream report](https://github.com/supabase/cli/issues/1397). Do not assume loopback isolation from the network option alone; use a trusted local environment and stop the stack when finished. No system firewall/Docker configuration was changed. Ports are API **55321**, PostgreSQL **55322**, local captured email **55324**; the shadow database port is **55320**. Keep them free. Studio, Storage, Realtime, analytics and Edge Runtime are disabled because this task does not need them. Local Auth confirms emails; configurable Italian email templates are owned by Task 4.1. No email is sent to real recipients by this setup.

`npm run db:reset` is exactly `supabase db reset --local`: it destroys/recreates this local development database and replays migrations plus seed. Never add `--linked`/`--db-url`, never apply this seed to hosting, and never use real data in this project. `npm run db:stop` stops this project's stack and preserves local data. The CLI may need permission to write its per-user settings directory in restricted environments. Do not publish the local CLI status output (it includes local keys).

Tests require explicit test URLs, do not load `.env.local`, and refuse hosted URLs, non-loopback hosts, unexpected database names/users/ports, and connection URL options. Before writes the schema suite checks the synthetic quiz marker. Each test rolls back its mutations; the concurrency test also rolls back its second connection. The only reset command targets the disposable local project. Run reset twice and the schema suite again when checking reset reproducibility. `npm run test:integration` now fails if no suites exist rather than treating absent coverage as success.

### Storage decisions and boundaries

The baseline migration creates the nine SPEC Section 7 tables. `profiles.id` is a one-to-one Auth user FK, with student/pending defaults. Edition numbers are unique per quiz; revision numbers per edition; question IDs and positions per revision. JSONB stores settings, filters, metadata and options; private answer keys/explanations have their own table. SHA-256 fingerprints and origin labels on revisions preserve fixture/import provenance without another audit table or payload duplication. Import/preview/history queries must treat revision provenance as private.

Composite FKs ensure an active revision belongs to its edition, saved attempts pin their edition/revision, and answers reference both their attempt's revision and a question in that revision. Only published revisions can be active or referenced by saved attempts. Old published revisions stay published when a corrected revision becomes active; edition visibility controls availability without rewriting snapshots. Snapshot/question/key triggers reject published updates/deletes and child inserts/moves. Child writes lock the parent to serialize against publication. Drafts remain editable. There is no uniqueness restriction on grammatical slots.

Publication's database guard checks question/key presence, matching multiple-choice references and the required shuffle setting. It does **not** replace the full Zod v1 validation and coverage checks: future import/save/publication server operations must call the existing validator again. Those operations, transaction boundaries and authorization are later tasks. The database stores completed learner attempts as correct/item counts; percentage can be derived without storing a rounded value. Ordered answer rows pin question order and can preserve displayed option order. Guest attempt envelopes are deferred to Task 2.3. Caller-managed `updated_at` timestamps support later stale-draft checks. Erasure/retention handling for editor/audit identities remains an owner decision in Task 5.2; no deletion policy is invented here.

No app route uses the clients or database. All nine tables and trigger functions withhold `anon`, `authenticated` and `service_role` grants; automatic API exposure of new objects is disabled locally. There are no RLS policies, authorization helpers, callable privileged RPCs or role-provisioning workflows in this task. Task 1.5 owns deliberate grants plus restrictive policies. SQL tests use only the local database owner, whose privileges are necessary for testing constraints and are never application credentials.

`lib/supabase/browser.ts` uses the public URL/key; `lib/supabase/server.ts` is guarded by `server-only`, creates a request-scoped public-key client, and adapts Next.js cookies following the [Supabase SSR client pattern](https://supabase.com/docs/guides/auth/server-side/creating-a-client). Cookie-mutating operations require a Server Action/Route Handler; session-refresh plumbing and identity verification remain later work. Neither factory authorizes a user, uses service-role credentials, or runs until called. Database query typing can be generated from the local migration when queries are introduced; no database operations are added to the shell.

### Synthetic fixtures

`tests/fixtures/database/edition-1.json` and `edition-2.json` use the existing JSON v1 contract. Each has 12 conjugation questions (two per person for `andare`/`presente`), 16 direct unstressed pronoun questions (two per each of eight variants), and generic article questions to reach 30/40. Empty filters avoid advertising invalid mixed-category filter values; observed conjugation/pronoun groups still have complete coverage. Unit and database round-trip tests validate publication coverage with the authoritative validator. These are deliberately repetitive synthetic development data, **not** the official 50-verb dataset.

`npm run db:seed:generate` deterministically regenerates `supabase/seed.sql` from the JSON files; `npm run db:seed:check` fails on stale output. The seed creates one quiz, two independently published editions, one published and one draft revision per edition, separate public rows/keys, and a six-person saved conjugation attempt pinned to the first revision. Fixed IDs/timestamps/fingerprints make resets reproducible. Seven synthetic Auth/profile rows cover a local-only admin, two approved students (for future cross-user tests), pending/rejected/suspended students, and an unverified pending student. Emails use `example.invalid`; no passwords or usable sign-in credentials are provisioned. Approval event samples record actor, applicant, status transition and time. This is no production admin provisioning procedure.
