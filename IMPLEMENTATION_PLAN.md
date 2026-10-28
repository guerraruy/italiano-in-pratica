# Italiano in Pratica — Implementation plan

## 1. Project overview

Build a small Italian grammar practice application: visitors select a published quiz edition, practice without registration, and receive reliable corrections after submission. Administrators import and correct content without redeployment. Verified, manually approved learners may save private results across devices.

`SPEC.md` defines product requirements; `AGENTS.md` defines development rules. This plan covers the complete specified MVP, not its deferred features. Approval of this document does not authorize starting every task, provisioning services, paid usage, commits, pushes, or deployment. Execute only the task explicitly authorized next.

Baseline inspected: only `SPEC.md` and `AGENTS.md`; no application, package manager configuration, tests, database, or Git repository exists. All commands below are proposed future validation commands, not executed checks or evidence that tooling exists.

## 2. Guiding principles

- Prioritize study, a short catalog-to-practice journey, and mobile usability over architectural sophistication.
- Use Italian (`it-IT`) for every application string, quiz content, error, accessibility label, and configurable email. Use the official name and tagline from the specification. Technical documentation/code may be English.
- Use one Next.js App Router/React application, strict TypeScript, Tailwind CSS, Supabase Auth/PostgreSQL, Zod, and Vercel. Prefer Server Components for reads and Client Components only for interaction; use Server Actions or Route Handlers for trusted writes/grading.
- Separate rendering, quiz logic, persistence, and authorization. Proposed directories: `app/`, `components/`, `features/quiz/`, `features/admin/`, `lib/supabase/`, `lib/validation/`. Use local React state; no extra backend, monorepo, generalized CMS, or speculative abstractions.
- Validate every write on the server. Keep private keys/explanations out of public question data, browser bundles, HTML, and RSC/API payloads until completed-test grading. Authorized admin preview is a separate protected path.
- Preserve independent editions, immutable published revisions, and historical grades. Publish explicitly; never silently overwrite content or regrade history.
- Introduce focused tests with each feature, not only during hardening. Keep CI to the same useful checks developers run locally.

### Validation command contract

Task 1.1 establishes npm with a lockfile unless a different package manager is explicitly chosen before bootstrap. Task 1.2 establishes these scripts; selectors are planned suite names to create in the owning tasks:

| Command | Purpose |
|---|---|
| `npm run lint` | Source linting using the installed supported toolchain |
| `npm run typecheck` | Strict TypeScript check |
| `npm run build` | Production build and server/client boundary verification |
| `npm run test:unit -- <suite>` | Vitest / React Testing Library targeted tests |
| `npm run test:integration -- <suite>` | Vitest integration tests against an isolated local Supabase database |
| `npm run test:e2e -- <suite>` | Playwright selected complete flows |
| `supabase db reset --local` | Rebuild disposable local schema and fixtures; never target production |

Run lint/typecheck for changed source and the targeted tests named below; build for framework/server-client changes and milestone gates. Use `npm ci` for reproducible later validation after dependencies exist. No command here authorizes installation now. Local Supabase tooling/runtime prerequisites must be documented when introduced; never silently replace local tests with production tests. CI should not require production secrets or a hosted project.

## 3. Milestone summary

| Milestone | Outcome | Tasks |
|---|---|---:|
| M1 — Foundation | Italian mobile shell, test harness, validated content contract, database and security base | 5 |
| M2 — Public practice | Complete guest study flow against local published fixtures | 6 |
| M3 — Quiz administration | Secure import, editing, editions, publication, and correction history | 6 |
| M4 — Optional accounts | Verification/approval, private attempt persistence and history | 4 |
| M5 — Production readiness | Abuse/privacy controls, security and usability evidence, release preparation | 5 |
| **Total** | **Complete MVP; all tasks initially Not started** | **26** |

M2 uses development-only validated fixtures so public practice can be reviewed before the content administration UI exists. Fixtures are not a permanent content-management mechanism or production content approval.

## 4. Detailed implementation tasks

### M1 — Foundation

#### 1.1 — Bootstrap the application

- **Objective/scope:** Initialize the single Next.js App Router application with React, strict TypeScript, Tailwind, focused directories, and environment-variable boundaries. Choose supported versions at execution time.
- **Dependencies:** Approved plan and explicit task authorization.
- **References:** FR-12, FR-13; AC-09, AC-16 (foundation).
- **Deliverables:** Minimal runnable shell, lockfile, lint/typecheck/build scripts, ignored local secrets, documented environment template without credentials.
- **Acceptance:** Local development and production build work; browser-safe Supabase configuration is distinguished from server-only secrets; no unnecessary libraries or services.
- **Validation:** `npm run lint`, `npm run typecheck`, `npm run build`; inspect built client assets for secret placeholders/server-only modules.
- **Status:** Complete.
- **Completion evidence (2026-10-28):** Bootstrapped Next.js 16.4.3 App Router, React 19.3.1, strict TypeScript 6.0.3 and Tailwind 4.3.3 with npm lockfile, minimal Italian Server Component shell/404, lint/typecheck/build scripts and placeholder-only `.env.example`. Validation used the already installed Node.js 22.23.3 selected in `.node-version`: `npm run lint`, `npm run typecheck`, and `npm run build` all exited 0. The final build also passed with `SUPABASE_SERVICE_ROLE_KEY=IIP_BOOTSTRAP_SERVER_ONLY_CANARY`; Python inspection of 12 production client assets and 3 prerendered HTML files found no canary, private variable name, secret placeholder or unused Supabase configuration, and confirmed generated Tailwind utilities. `npm run dev -- --hostname 127.0.0.1 --port 3100` plus local HTTP checks returned 200 with Italian home metadata/content and an Italian 404 for a missing page. Ignore rules and lockfile versions were checked; `git diff --check` passed and `SPEC.md`/`AGENTS.md` remain unchanged.
- **Limitations:** ESLint 9.39.5 is the newest major compatible with Next.js's current React/import lint plugins, but npm marks that line deprecated; revisit when upstream supports ESLint 10. TypeScript 7 is outside the current parser's supported range. Node.js 22.12 is insufficient for a transitive lint dependency; use the documented runtime. The sandbox blocks macOS FSEvent watching, so the successful local development smoke ran with approved escalation. Disabled automatic Next.js agent-rule generation to preserve `AGENTS.md`. No Supabase/Vercel integration, test harness, features, commits or deployment; Task 1.2 and later tasks remain Not started.

#### 1.2 — Italian mobile shell and essential test harness

- **Objective/scope:** Add the Italian app shell, central strings, semantic navigation, loading/error/empty states, and minimal Vitest/RTL/Playwright plus integration-test configuration. Add a small CI workflow only when a Git remote/CI provider is authorized; document the same local checks meanwhile.
- **Dependencies:** 1.1.
- **References:** FR-13; AC-15, AC-16.
- **Deliverables:** Reusable accessible controls, responsive layout, test scripts from Section 2, isolated test environment setup, shell smoke tests.
- **Acceptance:** Correct branding and `lang="it"`; no English user-facing fallback; legible controls at 360px/390px/768px/desktop, keyboard focus, roughly 44px touch targets and 16px input text where feasible.
- **Validation:** `npm run test:unit -- shell`; `npm run test:e2e -- shell`; inspect these widths plus reduced-motion mode and error announcements. Infrastructure tests remain minimal.
- **Status:** Complete.
- **Completion evidence (2026-10-28):** Confirmed Task 1.1 complete and a clean initial Git tree. Added the responsive Italian shell with semantic header/navigation/main/footer, keyboard skip link, central `lib/strings/it.ts`, preparation/empty state, polite loading state, safe retryable route/root error boundaries, and Italian 404 recovery. Kept the catalog, exercises, accounts, administration and services out of scope. Added minimal Vitest/RTL and Playwright dev dependencies, separate jsdom unit/Node integration projects, loopback-only integration setup, and all Section 2 npm test entry points. README documents local prerequisites and commands; no CI workflow because CI/provider execution was not explicitly authorized. Raised the supported Node floor to match current jsdom (22.22.2+/24.15+/26+); validation used the existing Node 22.23.3/npm 10.9.9. Existing locked package versions/metadata were preserved.
- **Validation:** `npm run lint`, `npm run typecheck`, `npm run build`, and `git diff --check` passed (exit 0). `npm run test:unit -- shell` passed all 4 component tests, including Italian loading/error live regions, safe error text, keyboard retry, empty-state semantics and 404 destination. `npm run test:e2e -- shell` passed 15/15 tests against a production build across 360×800, 390×844, 768×1024, 1280×900 and reduced-motion 390×844: Italian metadata/branding, single main landmark, no horizontal page overflow/clipped links, minimum 44px link dimensions, visible keyboard focus, skip link and 404 keyboard recovery. Visually inspected retained home/404 screenshots at all four required widths: readable wrapping/spacing and visible focus without clipping. Screenshots remain under ignored `test-results/`. Direct `node --experimental-strip-types tests/integration/setup.ts` checks with isolated environment values rejected missing/hosted URLs (exit 1) and accepted loopback HTTP (exit 0). Final review added `--passWithNoTests` to the integration npm script: `npm run test:integration` now reports no test files and exits 0 without Supabase. A temporary integration suite with an intentional assertion failure still exited 1; it used only a loopback URL for setup validation, made no database connection, and was removed after the check. Re-ran `npm run test:unit -- shell` (4/4 passed), `npm run lint`, `npm run typecheck`, and `git diff --check` (all exit 0). Empty-suite success is not evidence of database coverage; future integration suites retain their setup guard and normal failure behavior.
- **Assumptions/limitations:** The current empty home is an explicit preparation state, not a catalog/data query. No forms exist yet; base control text is 1rem (16px at default settings). Chromium initially was absent, then macOS sandbox restrictions blocked browser startup; browser installation and successful E2E execution required approved escalation. Live-region behavior is verified programmatically; no real assistive-technology/full WCAG audit or other browser engines were tested. Local Supabase/database/authorization tests await their owning tasks; no hosted resources, migrations, commits, pushes or deployment. Task 1.3 remains Not started.

#### 1.3 — Formal JSON contract and dataset validation

- **Objective/scope:** Write `QUIZ_SCHEMA.md` and versioned Zod schemas matching SPEC Section 6. Distinguish public question projections from protected answer/explanation models. Define draft versus publication validation of question-pool coverage, separately from later attempt selection.
- **Dependencies:** 1.1 (complete); Task 1.2 also confirmed complete. Resolve the contract questions in Section 8 that affect validation.
- **References:** FR-02, FR-03, FR-07, FR-12; AC-05, AC-06, AC-09, AC-17.
- **Deliverables:** Documented version 1 contract, server validator, Italian path-based errors, configurable size/question limits, valid/invalid synthetic Italian fixtures.
- **Acceptance:** Reject unsupported versions/types, duplicate question/option IDs, invalid keys/references/filter values and malformed content. Every declared complete verb–tense pool must cover all six conjugation persons, and every declared reserved pronoun category must cover all eight variants. Multiple questions per person/variant are allowed with unique IDs, without requiring equal counts. Warn on missing draft coverage and block incomplete publication. Preserve existing 6/32-question datasets, validate expanded pools and support a synthetic 50-verb dataset without claiming official content. Unrelated grammar categories have no special six/eight-slot completeness rule. Document later one-per-slot sampling without implementing the engine.
- **Validation:** `npm run test:unit -- import-schema`; malformed/oversized JSON, the specification's incomplete sample, missing coverage despite excess questions, repeated question/option IDs, invalid options/metadata/filters, inert script-like text, complete 6/32-question fixtures and expanded 12/18/40/160-question pools. Run lint, typecheck, build, full unit suite and `git diff --check`.
- **Status:** Complete.
- **Resolved specification conflict (2026-10-28):** The initial implementation passed 63 schema tests/67 total tests, but the requested expanded-pool review was blocked by SPEC Section 6's one-question-per-person import requirement and Section 5.2's dataset-count wording. The owner then explicitly authorized the minimal amendment. SPEC Sections 5.2/6 now distinguish at-least-one coverage from standard attempt sizes; AC-05/AC-06 retain their IDs and require random one-per-slot sampling (six conjugation questions, eight per pronoun category, 32 across four). JSON schema version/shape are unchanged. The final owner-authorized consistency review also clarified AGENTS: imported pools may have multiple questions per slot, publication requires coverage, and the later engine samples one per slot before shuffling. Standard attempt sizes remain six/eight/32. The refinement blocker is resolved.
- **Implementation evidence (2026-10-28):** Added server-only Zod v1 validation, Italian field-path errors, browser-safe metadata/public question types, explicit public/protected projections, documentation and synthetic tests. Structural validation checks both question types, stable unique IDs, answer references, nonblank content, strict fields and filter membership. Completeness now checks presence instead of exact count. Advertised verb × tense filters still declare all selectable combinations; observed combinations are also checked without filters. The four pronoun categories use documented IDs and eight separate variants. Missing coverage warns in drafts and blocks publication. `shuffleQuestions: false` likewise warns in drafts and fails publication; options remain configurable. Import defaults remain 2 MiB UTF-8/5,000 questions with trusted-server overrides.
- **Validation evidence (2026-10-28):** `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:unit -- import-schema` (74/74), `npm run test:unit` (78/78 including the existing shell suite), and `git diff --check` all passed (exit 0). Added 11 expanded-pool test cases and updated the former repeated-person/variant rejection tests: complete 12/18-question conjugation pools; unequal slot counts; separate coverage across two verbs/two tenses; a 40-question pronoun category; 160 questions across four categories; a 40-question pool still missing one variant; draft warnings/publication rejection for missing coverage with and without filters; continued duplicate-ID rejection in both modes; and no special coverage rule for unrelated categories. Existing 6/32-item fixtures, exact SPEC sample, documented payloads, answer/filter/type validation, import limits, protected projections and inert React text tests still pass. Changed in this refinement: `SPEC.md`, `QUIZ_SCHEMA.md`, `IMPLEMENTATION_PLAN.md`, `lib/validation/import-schema.ts`, `tests/fixtures/import-schema.ts`, `tests/unit/import-schema.test.tsx`; existing package changes were preserved. The original implementation also verified Next's `server-only` boundary by a temporary Client Component import: the expected build rejection occurred, the probe was removed and the normal production build passed. The expanded-pool refinement retains the same boundary and projection code.
- **Final documentation/commit review (2026-10-28):** Reviewed all Task 1.3 changes and aligned only the relevant AGENTS pool/attempt wording. Confirmed JSON v1 compatibility, expanded-pool acceptance, incomplete-publication rejection, original six/32-question fixture compatibility, Complete status and Task 2.2 sampling requirements. Re-ran `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:unit` (78/78, including 74 schema cases), and `git diff --check`; all passed (exit 0). The owner authorized exactly one local commit, `feat: add versioned quiz JSON validation`, containing only Task 1.3 files and necessary documentation/dependency updates. No later-task implementation, extra dependency installation, push or deployment.
- **Assumptions/limitations:** The documented Cartesian advertised-filter convention is unchanged; every advertised verb/tense pair requires coverage. Admin review must establish linguistic accuracy/Italian prose. Synthetic fixtures are not official content; no official 50-verb list was invented. Original dependencies are Zod 4.6.7 (promoted from the existing lockfile) and `server-only` 0.0.1; no dependencies added by this refinement. No actual sampling/shuffle/scoring engine, UI, persistence, migrations or Supabase/Vercel connections. The owner explicitly authorized one local Task 1.3 commit after final verification; no push or deployment is authorized. E2E/RLS workflows await their owning tasks. Task 1.4 and later implementation work remain Not started.

#### 1.4 — Minimal schema, Supabase clients, and local fixtures

- **Objective/scope:** Add repository SQL migrations and isolated local Supabase setup. Keep browser and server clients separate; use JSONB for validated option/metadata payloads where simpler.
- **Dependencies:** 1.1, 1.3; explicit authorization for any needed local tooling, never implicit hosted provisioning.
- **References:** FR-06, FR-08, FR-09, FR-10, FR-11, FR-12; AC-02, AC-04, AC-09, AC-14 (foundation).
- **Deliverables:** `profiles`, `quizzes`, `quiz_editions`, `edition_revisions`, `revision_questions`, `revision_answer_keys`, `attempts`, `attempt_answers`, `account_approval_events`; migration-backed constraints/indexes; local seed/reset instructions. Store import origin/fingerprint in revision audit metadata unless a separate table is justified.
- **Acceptance:** Profiles map 1:1 to Auth users; edition numbers are unique per quiz, revisions per edition, and question IDs per revision. Active revision belongs to its edition; attempts/answers reference their exact content. Published snapshots including keys cannot be mutated. Seeds include two editions of 30/40 items, drafts, private keys, and synthetic role/status identities; none provision a production admin.
- **Validation:** `supabase db reset --local`; `npm run test:integration -- schema`; verify uniqueness, foreign keys, published immutability, reset reproducibility, and private/public storage separation.
- **Status:** Complete.

- **Completion evidence (2026-10-28):** Confirmed 1.1/1.2/1.3 Complete and a clean starting Git tree. Added one SQL baseline migration for all nine SPEC tables, composite content/history FKs, scoped uniqueness/check constraints and targeted indexes. Published snapshot/question/key triggers reject edits/deletes/inserts/moves and serialize child edits against publication through parent locks. Active revisions and saved attempts must reference published revisions. Kept all API-role table/function grants withheld and disabled automatic local API exposure; no Task 1.5 policies, authorization helpers, privileged client or application queries were added. Browser and server public-key client factories are separate; the server module is guarded by `server-only` and uses request cookies. Added repository-local Supabase configuration, deterministic seed generator/consistency check, JSON v1 fixtures and setup documentation.
- **Fixtures/dependencies:** One synthetic quiz with independent 30/40-question editions, each with a published revision and editable draft; separate private keys, complete expanded conjugation/pronoun groups, revision origin/SHA-256 fingerprints, a six-person saved conjugation attempt and four sample approval events. Seven passwordless synthetic Auth/profile identities cover a local-only admin, two approved students, pending/rejected/suspended states and an unverified pending student. No official 50-verb dataset or production admin provisioning. Installed exact runtime dependencies `@supabase/supabase-js` 2.118.0 and `@supabase/ssr` 0.12.7; dev dependencies `supabase` 2.122.0, `pg`/`@types/pg` 8.23.1. npm installation audits reported zero vulnerabilities; no system infrastructure was installed.
- **Validation:** `./node_modules/.bin/supabase db reset --local` passed repeatedly, including two resets of the final six-person-attempt fixture. `TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres npm run test:integration -- schema` passed 13/13, repeated after reset. Tests cover Auth/profile relationships, statuses, edition/revision/question uniqueness, active-revision ownership/status, immutable published snapshots/keys, draft editing, publication key consistency, historical revision/grade references, private/public storage separation, withheld grants and concurrent edit/publication locking; stored editions round-trip exactly to their source JSON and fingerprints and pass the existing publication validator. When the saved fixture was refined from one to six responses, one negative test initially encountered duplicate IDs instead of the intended missing-question FK; restricting that probe to one answer resolved it, and the final suite passes. `npm run test:unit` passed 83/83; `npm run lint`, `npm run typecheck`, `SUPABASE_SERVICE_ROLE_KEY=IIP_TASK14_PRIVATE_CANARY npm run build`, `npm run db:seed:check`, and `git diff --check` passed. A temporary Client Component import of the server client produced the expected Next.js `server-only` build rejection; removed the probe and rebuilt successfully. Inspected 15 production client JS/HTML files: no private canary, privileged variable name, protected answer column or fixture provenance marker. Expected-failure probes refused hosted API/database URLs and database URL options before connecting. No feature E2E or RLS-policy tests were run: no UI/database feature or Task 1.5 policy exists in this scope.
- **Assumptions/limitations:** JSONB structure beyond core database checks and grammatical publication coverage continue to require the authoritative server Zod validator in later write/publication tasks. Saved attempts store correct/item counts, with percentage derived later; timestamps are caller-managed. Full session refresh, identity verification, privileged operations and generated query types accompany their owning tasks. Editor/audit identity erasure remains an explicit Task 5.2 owner decision. Docker Desktop 29.8.0 was already running; the project-local CLI needed sandbox escalation for per-user settings. The documented loopback-network option was set correctly, but CLI 2.122.0 still published ports on all host interfaces on this machine (upstream issue linked in README); this material runtime limitation is documented and this project's stack is stopped after verification, preserving data volumes. No hosted connection/resource, system configuration change, Task 1.5 implementation, commit, push or deployment. `SPEC.md`, `AGENTS.md` and `QUIZ_SCHEMA.md` remain unchanged.

- **Final review/commit authorization (2026-10-28):** Reviewed the complete Task 1.4 changes, including untracked clients, migration/configuration, synthetic JSON, seed generator/output and tests; existing lockfile package entries are unchanged. Confirmed all nine tables, edition independence, immutable published snapshots/keys, pinned historical references, public/private storage separation and server-only client boundary. Fixture identities use reserved `example.invalid` addresses with no passwords; source credential-pattern checks passed. Intentional reproducible SQL seed source is included; build output, local Supabase state, Docker/runtime artifacts and environment secrets remain excluded. Re-ran `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:unit` (83/83), `npm run db:seed:check`, and `git diff --check`; all passed (exit 0). Reviewed prior reset and 13/13 integration evidence without rerunning the database. `docker ps -a --filter name=italiano-in-pratica` returned no project containers: the stack remains stopped, with no service restart or networking changes. The port-binding limitation remains clearly recorded in README and this task. Task 1.4 remains Complete; Task 1.5 remains Not started, with no RLS policies implemented. The owner explicitly authorized exactly one local commit, `feat: add Supabase schema and local fixtures`; no push, deployment or hosted resources are authorized.

#### 1.5 — Authorization and RLS groundwork

- **Objective/scope:** Establish server session/role helpers and restrictive RLS for all tables, with public published-content reads and narrowly scoped trusted grading/admin access.
- **Dependencies:** 1.4.
- **References:** FR-09, FR-10, FR-11, FR-12; AC-09, AC-11, AC-12, AC-14.
- **Deliverables:** Policies, server-only privileged client if justified, out-of-band admin provisioning procedure, role/status integration fixtures and tests. Ordinary profile creation must not accept privileged fields.
- **Acceptance:** Guests see only published public fields. Students cannot discover drafts/keys or other users' data; own private access requires approval. Only verified users can be approved. Client writes cannot elevate role/status, forge scores, or edit published content. Auth state messages may use a safe server projection without granting pending users access to protected profile/history tables.
- **Validation:** `npm run test:integration -- rls-foundation`; exercise direct anonymous/authenticated queries and forged writes for every role/status, not just UI guards. Check views/RPCs do not bypass intended policies.
- **Status:** Complete.
- **Implementation evidence (2026-10-28):** Added `20261028010000_rls_foundation.sql`: RLS on all nine tables, explicit operation grants, current-published public reads and a safe revision projection, admin-only content/draft/key access, verified/approved own-profile/history reads, no client history/score/role/audit writes, private authorization helpers and a parameterless own-status RPC. Signup creates only student/pending profiles; approval checks verification, protects admin targets and audits authenticated status changes. No service-role client or application grants are needed yet. Added server-only Auth-validated user/account/admin/learner helpers with Italian authorization errors, helper unit tests and 20 direct SQL RLS cases using all existing synthetic identities plus transactional private records. Adjusted schema grant assertions and synthetic seed upserts for automatic profile creation. README records boundaries, deliberate safe-view behavior, owner-only admin provisioning and networking limitations.
- **Initial validation (before isolation was resolved):** `./node_modules/.bin/supabase db reset --local` exited 1 (`ResetLocalDbNotRunningError`). With `TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres`, `npm run test:integration -- rls-foundation` exited 1 (ECONNREFUSED, all 20 tests skipped) and `npm run test:integration -- schema` exited 1 (ECONNREFUSED, all 13 tests skipped). These are blocked checks, not passing integration evidence. `npm run test:unit` passed 97/97, `npm run lint`, `npm run typecheck`, `SUPABASE_SERVICE_ROLE_KEY=IIP_TASK15_PRIVATE_CANARY npm run build`, `npm run db:seed:check`, and `git diff --check` passed (exit 0). Inspected 15 built browser JS/HTML files: no private canary, privileged variable name, private answer-column names, fixture provenance or private status-helper marker. No credentials or private learner data were added to browser assets. No new UI/E2E flow is implemented; shell E2E was not rerun, and prior 1.2 evidence is retained.
- **Blocker resolution / final validation (2026-10-28):** Diagnosed Docker Desktop 4.92.0 / Engine 29.8.0 (`desktop-linux` context) using inert sleep-only containers, with no database listener: an unspecified host IP published `0.0.0.0`/`::` despite the existing bridge’s loopback option; explicit `127.0.0.1` published only loopback. Supabase CLI 2.122.0 source emits an unspecified host IP; the prior `--network-id` attempt selected the correctly configured network but could not force explicit bindings. The deeper runtime cause is unconfirmed. Added a project-local launcher/Docker shim and npm start/reset/stop/check scripts; all publications explicitly use loopback, unsafe mappings/host networking/automatic publication fail, and configured/effective project bindings are checked before and after operations. No global Docker/firewall settings or extra service/infrastructure changed. Existing network: IPv4 bridge `172.19.0.0/16`, IPv6 disabled, `host_binding_ipv4=127.0.0.1`.
- **Actual network evidence:** Started five project containers. Docker inspect and host `lsof` showed only `127.0.0.1:55321`, `127.0.0.1:55322`, and `127.0.0.1:55324`; Auth/PostgREST have no host-published ports; Studio and other unused services remain disabled. TCP probes succeeded on IPv4 loopback and failed on LAN IPv4, IPv6 loopback and all listed non-loopback IPv6 addresses. No external-machine probe was available. Temporary inert probes were removed. Explicit bindings resolve the observed exposure for this project; other local processes/project bridge containers remain trusted. README records a reproducible guarded procedure and checks after runtime changes.
- **Database findings/fixes:** `npm run db:reset` succeeded twice through the guarded launcher; database migration history confirms `20261028000000` and `20261028010000`, with RLS enabled on all nine application tables. Initial schema run passed 13/13; initial RLS run passed 18/20 and exposed (1) retained learner JWT claims in a test after SQL role reset and (2) PostgreSQL’s global PUBLIC EXECUTE default surviving a schema-local revoke. Corrected the test to make the status change as the admin identity and tightened the migration owner’s global default function privileges; no RLS was weakened. Reapplied the corrected migration using local reset. Final `TEST_SUPABASE_URL=http://127.0.0.1:55321 TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres npm run test:integration -- rls-foundation` passed **20/20**, and the same environment with `npm run test:integration -- schema` passed **13/13**. Direct database probes cover public/draft/key boundaries, all statuses, verification, cross-user isolation, forged metadata/role/status/score writes, admin access/audit, function/view restrictions, future object defaults and published immutability.
- **Final source/security checks:** `npm run db:seed:check`, `npm run test:unit` (**114/114**, including 17 port-isolation cases and existing shell/helper/schema-validator tests), `npm run lint`, `npm run typecheck`, `SUPABASE_SERVICE_ROLE_KEY=IIP_TASK15_VALIDATION_CANARY npm run build`, and `git diff --check` passed. Inspection of 15 built browser JS/HTML assets found no canary, privileged variable name, private answer columns, fixture provenance/status-helper markers or database connection string. New launcher files contain no real credentials; CLI status is suppressed and any failure diagnostics are ignored/private. Prior shell E2E evidence remains under 1.2; no UI changed and E2E was not rerun.
- **Cleanup/scope:** `npm run db:stop` succeeded; no project/probe containers remain, and ports 55320/55321/55322/55324 refused TCP connections on IPv4 loopback, LAN IPv4 and IPv6 loopback. Unrelated pre-existing containers were preserved. No hosted resources/production access, global networking changes, Task 2.1 implementation, commit, push or deployment. Admins have operational profile/status-audit access, not blanket learner-history access. Future trusted grading/persistence still needs separately scoped access; full session refresh/UI/HTTP-JWT lifecycle testing belongs to later route tasks.
- **Final review/commit authorization (2026-10-28):** Reviewed the complete tracked/untracked Task 1.5 diff: policies/grants, restricted functions/view, server-only identity/status guards, test/fixture changes, project-local loopback launcher and milestone evidence. No blocking findings or launcher refactor. Re-ran `npm run lint`, `npm run typecheck`, `SUPABASE_SERVICE_ROLE_KEY=IIP_TASK15_COMMIT_REVIEW_CANARY npm run build`, `npm run test:unit` (114/114), `npm run db:seed:check`, and `git diff --check`; all passed (exit 0). Reviewed existing successful schema 13/13 and RLS 20/20 evidence without restarting services. Docker inspection found no project/probe containers. Scanned all 15 candidate source/document files for private-key/token patterns and runtime/environment artifacts; none found. The reproducible synthetic SQL seed is source, not a database dump/runtime artifact. Inspected 15 built browser JS/HTML assets with no private canary/protected markers. Authoritative documents, Supabase config and lockfile remain unchanged. Task 1.5/M1 remain Complete; Task 2.1 remains Not started. Preserved the limitation that networking was verified locally without an independent external-machine probe. The owner authorized exactly one local commit, `feat: add authorization and RLS foundation`; no push/deployment or hosted operations.

### M2 — Public practice

#### 2.1 — Public catalog and edition overview

- **Objective/scope:** Build Server Component catalog/detail screens with topic/level/category filtering and explicit edition selection.
- **Dependencies:** 1.2, 1.4, 1.5.
- **References:** FR-01, FR-06, FR-13; AC-01, AC-02, AC-15, AC-16.
- **Deliverables:** Published-content queries, Italian catalog/overview, selected edition title, useful empty/error states.
- **Acceptance:** No login required; the 30- and 40-question editions remain separately selectable; unpublished/draft/archived content is absent from new public selection. Avoid extra dashboard steps.
- **Validation:** `npm run test:integration -- catalog`; `npm run test:e2e -- catalog`; check direct URLs and filtered empty states at planned widths.
- **Status:** Complete.

- **Completion evidence (2026-10-28):** Confirmed M1 and dependencies 1.2/1.4/1.5 Complete, read the four governing documents, and started from a clean Git tree. Added Italian Server Component routes `/catalogo`, `/catalogo/[slug]`, `/catalogo/[slug]/[edition]`, home/navigation entry points, GET filters/reset, independent 30/40-question edition links/counts, direct URL/404 handling and shared overview components. Loading and safe retryable errors reuse the existing shell states. No attempt/start action or later-task functionality is implemented.
- **Data/access:** Existing request-scoped public-key Supabase client, RLS-protected quiz/edition/question metadata reads and the existing safe `published_revisions` view; explicit public field lists/current published IDs, with no private revisions, keys, prompts or provenance in the catalog DTO. Quiz and question-metadata reads are paginated; detail reads restrict the quiz slug. Categories derive from current published question metadata, level from the quiz, and optional topic from a nonblank existing `catalog_metadata.topic` string. Current fixtures have no topic value, so no topic filter is displayed. This read convention does not extend JSON v1 or add a column. Catalog filters discover quiz families; counts describe stored pools, not future attempt sizes. Reads remain dynamic per request. No migration, RLS change, fixture change or dependency was needed.
- **Validation:** `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:unit` (**119/119**), `npm run test:integration -- catalog` (**6/6**), `npm run test:e2e -- catalog` (**10/10**), `npm run test:e2e -- shell` (**15/15**), and `git diff --check` passed (exit 0). Integration used explicit loopback test API/database URLs and the local anonymous API key, testing actual PostgREST discovery/counts, filtering, unpublished/archived siblings, all-hidden empty catalog, draft/key/private-table denial and Italian provider-error translation. Temporary visibility mutations restore only the two synthetic editions in `finally`; database/browser suites were run sequentially for final evidence. Browser journeys cover anonymous home/catalog/quiz/edition navigation, independently selected versions, direct URLs, unknown editions/quizzes, filters/reset/empty results, Italian content, no account cookie or misleading start button, and answer/provenance field plus private explanation absence from captured HTML/RSC/scripts. A separate scan of **12 production browser JavaScript assets** found none of the private answer/explanation/provenance/privileged-variable markers.
- **Responsive/accessibility evidence:** Catalog, quiz overview and edition controls passed bounds/no-horizontal-overflow, minimum 44px target, associated native select labels, minimum 16px select typography and visible keyboard-focus checks at **360×800, 390×844, 768×1024, 1280×900**, plus reduced-motion 390×844. Visually reviewed catalog, overview and edition screenshots across the four widths: readable Italian wrapping, vertical mobile selection and no clipped controls. Screenshots remain ignored under `test-results/`. Shared unit tests retain polite loading, safe error live-region/retry and 404 checks. This is focused Chromium/programmatic accessibility evidence, not a full assistive-technology/WCAG audit.
- **Local runtime and resolved validation issues:** The initial sandboxed launcher failed; the approved escalated guarded start/reset succeeded. `db:check`, Docker inspect/port listing and host `lsof` verified five project containers with only `127.0.0.1:55321/55322/55324` publications and no IPv6 publications. TCP probes reached those ports on IPv4 loopback and failed on host non-loopback IPv4/IPv6 and IPv6 loopback; no external-machine probe was available. The initial provider-error probe timed out on SDK 503 retries; a non-retried 400 error now tests the translation deterministically. The initial sandboxed browser run could not launch Chromium; approved escalation resolved that. The first permitted browser run exposed a test using programmatic focus after pointer navigation; switching to keyboard modality correctly verifies `:focus-visible`. Final suites pass. Guarded shutdown preserves local volumes; no hosted resources or system networking changes.
- **Files/limitations:** Added three catalog route files, `components/catalog.tsx`, `lib/catalog/{catalog,queries}.ts`, and catalog unit/integration/E2E suites. Updated home/shell navigation, Italian strings, shell expectations, README and this task record. Sequential queries favor the small MVP catalog; large-scale query optimization is deferred pending measured need. Official content is still absent; fixtures remain synthetic. `SPEC.md`, `AGENTS.md`, `QUIZ_SCHEMA.md`, schema/policies, package files and later task statuses are unchanged. No commit, push or deployment. Stop at Task 2.1.

- **Final review/commit authorization (2026-10-28):** Reviewed all 16 tracked/untracked Task 2.1 files, published-only public-key/RLS queries and safe view, anonymous direct navigation, independent editions, filter/empty/missing-topic behavior, Italian copy, mobile evidence and absence of an active start control. Fixed one category-label edge case: arbitrary valid IDs matching inherited object properties now remain plain text, covered by a focused regression test; corrected README's outdated no-forms statement. Final `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:unit` (**120/120**) and `git diff --check` passed (exit 0). Reviewed prior catalog integration **6/6**, catalog E2E **10/10**, shell E2E **15/15** and four-width/reduced-motion evidence; these suites were not rerun for commit review. No service restart was needed, and Docker inspection found no project containers. Candidate source/document credential-pattern/artifact checks and the 12-script production browser marker scan passed. No blocking findings remain. Task 2.1 stays Complete; Task 2.2 stays Not started. The owner explicitly authorized exactly one local commit, `feat: add public quiz catalog and edition pages`, containing only Task 2.1 source/tests/documentation. Missing topic/official content and the focused accessibility/query-scale limitations above remain; no new feature, schema/dependency change, hosted resource, push or deployment.

#### 2.2 — Pure selection, shuffle, normalization, and scoring logic

- **Objective/scope:** Implement small testable quiz functions independent of rendering/persistence; keep protected scoring inputs in server-only composition.
- **Dependencies:** 1.3.
- **References:** FR-02, FR-03, FR-04, FR-05; AC-05, AC-06, AC-07, AC-10.
- **Deliverables:** Filter/selection functions, injectable-random-source shuffle, typed-answer normalizer and deterministic scoring functions.
- **Acceptance:** Filter before shuffle; no unselected category/tense leakage; zero selections cannot start. After filtering, randomly sample one question per required slot from the available pool, regardless of stored pool size or uneven slot counts. A standard conjugation attempt has exactly six questions: `io`, `tu`, `lui/lei`, `noi`, `voi`, `loro`. A standard pronoun attempt has eight questions per selected category: `io`, `tu`, `lui`, `lei`, `noi`, `voi`, `loro (maschile)`, `loro (femminile)`; all four categories yield 32. Do not substitute another slot for missing coverage; apply incomplete-selection safeguards. Pin sampled stable IDs to the attempt through Task 2.3. Shuffle options by stable IDs; avoid immediately repeated order when possible. Trim/collapse whitespace and compare case-insensitively in Italian without ignoring accents/apostrophes; accept only enumerated variants. Score correct/total × 100 without weighting.
- **Validation:** `npm run test:unit -- quiz-logic`; deterministic seeded tests for 0/1/many items, permutations and no mutation; 6/32-item attempts from minimum and expanded pools, one-per-slot sampling with an injected random source (including uneven counts), no unselected-item leakage, all supported question types, accent/apostrophe/gender cases, and percentage boundaries. No statistical/flaky randomness assertions.
- **Status:** Complete.
- **Completion evidence (2026-10-28):** Confirmed dependency 1.3 and Task 2.1 Complete, read SPEC/AGENTS/this plan/QUIZ_SCHEMA in full, inspected existing metadata/schema/public projections/fixtures and started from a clean Git tree. Added `lib/quiz/selection.ts`, `random.ts`, `normalization.ts`, `scoring.ts` and `tests/unit/quiz-logic.test.ts`. Filtering uses existing exact metadata identifiers (AND across dimensions, OR within values); omitted dimensions are unrestricted and empty arrays select nothing. Selection blocks empty/unknown/incomplete selections, samples one per required slot from minimum/expanded/uneven pools, and retains all eligible general grammar questions once. Mixed pools use the existing structurally disjoint metadata groups: conjugations by verb/tense, reserved pronouns by category, everything else as general grammar. Explicit verb/tense selections require every selected Cartesian combination; without explicit filters, observed groups are checked. No new vocabulary, schema fields or attempt-size limits.
- **Randomization/scoring decisions:** Injectable `[0, 1)` sources drive sampling and Fisher–Yates; invalid source output fails clearly. Retry calls resample from scratch and accept previous stable question IDs; if shuffling repeats the preceding sequence, a bounded first-pair swap ensures a different order when possible. Repeated sampled questions remain allowed. Question/option shuffle booleans remain independent; `false` question shuffling is supported for draft logic only (publication already requires `true`). Selection clones public fields/options/metadata with an allowlist, preserving IDs and omitting accidental protected extras. Normalization applies Unicode NFC, trims/collapses whitespace and lowercases with `it-IT`; canonical Unicode equivalents match without accent removal or apostrophe substitution. Only enumerated alternatives match. Multiple-choice option IDs compare exactly. Scoring uses trusted protected keys, ignores extraneous client correctness/score properties, rejects duplicate/foreign response IDs and duplicate keys, and returns per-item flags, total/attempted/correct counts and unrounded percentage. Missing/blank responses score incorrect; completed-submission enforcement remains Task 2.4. Zero-question scoring throws an Italian error rather than returning NaN or inventing a percentage.
- **Validation evidence:** `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:unit -- quiz-logic` (**69/69**), `npm run test:unit` (**189/189**) and `git diff --check` passed (exit 0). Tests cover each filter dimension, combinations/empty results, 6/18/30-question conjugation pools, multiple verbs/tenses and synthetic 50-verb capacity, 8/32/160-question pronoun pools, uneven slots, missing slots/absent combinations, mixed/general grammar, all six controlled three-item permutations, independent option shuffling/stable answer IDs, retries including singleton/constant-source cases, seeded reproducibility, frozen-input immutability, protected-field omission, normalization/enumerated alternatives, both scoring types, forged score flags, percentage boundaries/fractions and zero-item rejection. No statistical tests or database-backed grading tests.
- **Boundary validation/limitations:** `scoring.ts` and the existing answer-key/schema module retain `import "server-only"`; browser-safe selection/randomization/normalization have no protected runtime imports. A temporary Client Component importing both scoring and the schema was rejected by `npm run build` (expected exit 1, explicit server-only violations and browser/SSR import traces for both modules). Removed the probe; normal production build passed. Inspection of all 12 production browser JavaScript assets found no `correctOptionId`, `acceptedAnswers`, scoring-function or probe markers. Unit tests mock the framework guard only for execution. Inputs to pure selection/scoring must already be structurally validated and keys fetched from trusted exact-revision storage; authorization, revision pinning, submission validation, UI and persistence remain later tasks. No new dependencies, migrations/RLS changes, service startup, hosted resources, commits, pushes or deployment. SPEC/AGENTS/QUIZ_SCHEMA unchanged; Task 2.3 remains Not started. No unresolved Task 2.2 blocker.

- **Final review/commit authorization (2026-10-28):** Reviewed the full tracked/untracked Task 2.2 changes: filter-before-sampling/shuffling, one-per-person/variant coverage, expanded and uneven pools, general grammar retention, stable IDs, retry freshness/order fallback, immutable inputs, trusted-key server-only scoring and deterministic tests. No blocking findings. Per the owner's explicit request, added minimal Unicode NFC normalization and two regression cases for canonically equivalent grave/acute accents in both accepted/learner answer directions, including uppercase/whitespace. Meaningful accents and apostrophe distinctions still differ; no diacritic stripping, compatibility normalization or fuzzy matching. Also injected a controlled source into the singleton retry test. No authoritative-document conflict; import validation still preserves original text. Re-ran `npm run lint`, `npm run typecheck`, `npm run build`, `npm run test:unit -- quiz-logic` (**71/71**), `npm run test:unit` (**191/191**) and `git diff --check`; all passed (exit 0). Retained the prior explicit negative server-only build-probe evidence; no protected import/guard changed. Task 2.2 remains Complete; Task 2.3 remains Not started. The owner authorized exactly one local commit, `feat: add quiz selection and scoring logic`, limited to the four logic modules, quiz-logic tests and this completion evidence. No dependency change, database-backed grading, UI, later task, push or deployment.

#### 2.3 — Trusted attempt start and public question delivery

- **Objective/scope:** Start guest attempts on the server, fixing edition/revision, selected questions, and order without sending keys. Use a short-lived signed attempt envelope bound to an anonymous session as the proposed minimal no-guest-history design.
- **Dependencies:** 1.5, 2.1, 2.2; confirm in-flight attempt policy in Section 8.
- **References:** FR-01, FR-03, FR-04, FR-12; AC-01, AC-05, AC-06, AC-09.
- **Deliverables:** Validated start endpoint/action, explicit public DTO, server-only signing/verification, documented expiration policy.
- **Acceptance:** Only selectable published content can start; the browser cannot replace revision/question IDs/order or request hidden keys. Reject empty/invalid complete selections. Signed envelope contains no answers or revealing explanations; historical pinned revision remains valid according to the documented policy.
- **Validation:** `npm run test:integration -- attempt-start`; test forged/expired envelopes, missing/extra question IDs, unpublished IDs, six-person selection, and public response projections. `npm run build` to inspect the server/client boundary.
- **Status:** Complete.

- **Completion evidence (2026-10-28):** Confirmed 1.5/2.1/2.2 Complete and the 2.1/2.2 commits (`ca97a8c`, `67c9f92`), read the four governing documents, inspected selection/public models/catalog/schema/RLS/integration setup, and began from a clean Git tree. Added `app/api/attempts/start/route.ts`, focused server-only `lib/attempts/{start,validation,envelope,errors}.ts`, and `tests/integration/attempt-start.test.ts`; documented configuration/protocol in README and `.env.example`. No dependencies, database migrations/policies, privileged client, quiz UI, grading or authentication screens were added. Start accepts only an edition UUID and strict metadata filters, rejects client revision/question/score fields, resolves the active published revision through explicit public-key/RLS reads, paginates the entire public pool, rechecks edition visibility/revision, and reuses Task 2.2 sampling/shuffling with the existing allowlisted `PublicQuestion` model. Six-person conjugation, eight-per-category/32-pronoun and unrestricted eligible general grammar behavior are preserved, including expanded pools. Multiple-choice option order is pinned by stable IDs.
- **Signing/session/expiration decisions:** Node HMAC-SHA-256 with domain separation, a required server-only 32-byte hex `ATTEMPT_SIGNING_SECRET`, canonical base64url signatures and timing-safe verification. Versioned envelopes pin unique attempt UUID, edition/revision, validated filters, ordered question/option IDs, creation/expiry and a keyed session binding; no answers, explanations or raw session value. Random 256-bit anonymous session cookie is HttpOnly/SameSite=Strict/Path=/, browser-session lifetime; production adds Secure and `__Host-`, local HTTP uses `iip-session`. Valid cookies are reused. Exact two-hour non-sliding expiry; future-issued/expired/modified/wrong-session contexts fail. Signature/structure/time/session verification remains valid through publication, unpublication or archive until expiry; new starts always resolve live content. No anonymous history or single-use/revocation store; verification is replayable within that lifetime. Rotation invalidates outstanding attempts. Future grading must verify the envelope before trusted exact-revision reads; Task 2.4 owns narrowly scoped historical key access, and 4.3 owns saved-attempt idempotency. Future UI must await the first start response to avoid concurrent cookie initialization races. README records these limits, request-body 64 KiB streaming bound (not an attempt question cap), no-store responses and same-origin checks.
- **Actual validation:** `npm run lint`, `npm run typecheck`, `npm run build` (with server-only signing/service-key canaries), `npm run test:unit` (**191/191**), `npm run test:integration -- attempt-start` (**34/34**, final run after origin correction), and `git diff --check` all passed (exit 0). The integration command used explicit `TEST_SUPABASE_URL=http://127.0.0.1:55321`, `TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55322/postgres`, and the local anonymous `TEST_SUPABASE_PUBLISHABLE_KEY` captured privately from CLI status. Actual anonymous PostgREST reads and route-handler requests cover independent editions/current published revisions, replacement revision pinning, exact six-person attempts from 12 questions, 8/16/32 pronoun attempts from 160 questions, all 1,005 general questions across API pages, option order, malformed/empty/incomplete filters, missing/draft/unpublished/archived editions, forged question/revision/score fields, modified/malformed envelopes, signed invalid structure, timestamps/expiry boundary, session isolation, hidden key API denial, response projection, safe service failures, missing signing configuration, body/media/origin checks. Temporary owner-managed synthetic edition/revisions are removed by scoped teardown; existing fixtures remain intact.
- **Failures resolved / HTTP security evidence:** Initial integration run passed 32/33 and exposed a test filter error (article group has text-input questions); corrected the multiple-choice test to use the pronoun group, then added published revision rollover coverage. The first production HTTP smoke exposed NextURL loopback normalization (`127.0.0.1` becomes `localhost`) rejecting a legitimate same-origin start. Compared Origin to the actual Host/protocol instead, added loopback/protocol regression checks, and reran lint/typecheck/build/integration successfully. Final temporary `next start --hostname 127.0.0.1 --port 3100` smoke passed: anonymous HTTP 201 with exact revision/six questions, production Secure/HttpOnly/__Host cookie and reuse, private/no-store, cross-origin 403. Inspected its API response/decoded envelope and eight home/catalog/edition HTML/RSC responses against private field names, actual fixture explanations and runtime secret canaries; no hits. Scanned **15 production browser JS/HTML assets** for signing/privileged secrets, protected answer fields and signing implementation markers; no hits. Server-only guards remain on all new security/data modules; no protected keys are queried by this operation.
- **Local isolation/cleanup and scope:** Sandboxed CLI start/reset/status failed; approved escalated retries of the documented guarded launcher and private local status capture succeeded. `npm run db:check`, Docker port listing and host `lsof` confirmed five project containers, publications only on **127.0.0.1:55321/55322/55324**, no IPv6/public-interface bindings. `npm run db:reset` applied existing migrations/seed successfully. Final `npm run db:stop` succeeded; no project containers remain, production HTTP server stopped, and loopback ports **3100/55320/55321/55322/55324** refused connections. No hosted resources, external-machine networking probe, UI/viewport/E2E suite or final grading tests were used; no UI was added. Production proxy/HTTPS hosting remains unverified locally. SPEC/AGENTS/QUIZ_SCHEMA unchanged. No Task 2.3 blocker remains; **Task 2.4 remains Not started**. No commit, push or deployment.

- **Final review/commit authorization (2026-10-28):** Reviewed the full tracked/untracked Task 2.3 diff, governing documents, public-key/RLS queries, strict start schema, immutable revision/selection pinning, stable question/option IDs, expanded-pool selection and prior **34/34** integration plus production HTTP/HTML/RSC security evidence. No blocking findings or implementation changes. Confirmed anonymous access, explicit current published-edition checks, session-bound HMAC signatures, tamper/expiry/session rejection, two-hour expiry, production Secure/HttpOnly/SameSite=Strict/__Host cookies, origin checks, no protected response fields/secrets or sensitive runtime logging, and no schema/RLS/dependency changes. The envelope has the edition/revision, ordered question/option IDs, filters, UUID and timestamps required for future trusted grading; historical key access and submission validation remain Task 2.4. Re-ran `npm run lint`, `npm run typecheck`, `npm run build` with server-only canaries, `npm run test:unit` (**191/191**) and `git diff --check`; all passed (exit 0). A temporary Client Component importing all four new attempt modules caused the expected build rejection for `server-only`; removed the probe and rebuilt successfully. Scanned **15** production browser JS/HTML assets with zero signing/protected-answer/privileged-key/probe markers, and scanned candidate files for credential patterns and new runtime logging with no findings. Reviewed prior integration/HTTP results without restarting Supabase; Docker inspection confirms no project containers. Remaining documented limits are replay until expiry, cookie-initialization concurrency and unverified hosted HTTPS/proxy behavior. Task 2.3 remains Complete; Task 2.4 remains Not started. Owner authorized exactly one local commit, `feat: add secure anonymous quiz attempts`, containing only the route, four attempt modules, integration tests, `.env.example`, README and this plan evidence. No push or deployment.

#### 2.4 — Server submission and final grading

- **Objective/scope:** Validate a completed submission against its trusted attempt, fetch the pinned private keys, grade on the server, and return correction details only now.
- **Dependencies:** 2.2, 2.3.
- **References:** FR-04, FR-05, FR-12; AC-08, AC-09, AC-10.
- **Deliverables:** Submission schema/handler and authoritative result DTO; no guest history persistence requirement.
- **Acceptance:** Validate all selected items and reject incomplete/duplicate/foreign responses. Ignore/reject client scores, correctness flags, user IDs, and revision substitutions. Use the original immutable revision even after a correction publishes. Trusted server score determines later persistence.
- **Validation:** `npm run test:integration -- grading`; test valid multiple-choice/text answers, incomplete/tampered submissions, pinned-revision grading, provider failure translation, and no correction exposure before successful submission.
- **Status:** Not started.

#### 2.5 — Mobile question interaction

- **Objective/scope:** Render both question types with local React answer state, visible progression, filters before start, and deliberate final submission.
- **Dependencies:** 1.2, 2.3, 2.4.
- **References:** FR-02, FR-03, FR-13; AC-01, AC-05, AC-06, AC-08, AC-15, AC-16.
- **Deliverables:** Shared question components, attempt screen, Italian validation and empty/incomplete selection warnings.
- **Acceptance:** One question at a time or compact readable progression; large controls, mobile keyboards, back/next navigation preserve answers. Enter cannot accidentally submit an incomplete test; reasonable navigation-loss warning. No per-answer corrections or explanation preloading. Incomplete conjugation content cannot be presented as a complete test.
- **Validation:** `npm run test:unit -- question-controls`; `npm run test:e2e -- practice`; exercise both types, keyboard use, answer preservation, zero results, and 360px/390px/768px/desktop.
- **Status:** Not started.

#### 2.6 — Results, retry, and guest journey proof

- **Objective/scope:** Show final score, attempted count, percentage, learner/correct responses and explanations; start a fresh shuffled retry.
- **Dependencies:** 2.5.
- **References:** FR-01, FR-04, FR-05, FR-13; AC-01, AC-07, AC-08, AC-15, AC-16.
- **Deliverables:** Italian results/retry screens and complete guest flow E2E tests.
- **Acceptance:** Guest completes either question type without signup; corrections appear only after submission. Retry keeps the selected edition/filters but resets answers and creates a new attempt; choose a different order when possible. Results are accessible on small screens.
- **Validation:** `npm run test:e2e -- guest-journey`; `npm run test:unit -- results`; controlled randomness verifies retry freshness/permutation without assuming infinite unique sequences.
- **Status:** Not started.

### M3 — Quiz administration

#### 3.1 — Secure admin sign-in and dashboard

- **Objective/scope:** Add Supabase email/password sign-in/session handling and protected Italian admin navigation. Reuse this auth foundation for later learner signup.
- **Dependencies:** 1.2, 1.5.
- **References:** FR-07, FR-08, FR-11, FR-12, FR-13; AC-14, AC-15, AC-16.
- **Deliverables:** Login/logout, admin dashboard/list, server guards on every admin read/write, local out-of-band admin test identity.
- **Acceptance:** Only provisioned admins access admin content/keys. Direct endpoint requests are protected; no user-editable admin flag. Failed/expired login and provider errors appear in Italian without secrets.
- **Validation:** `npm run test:integration -- admin-auth`; `npm run test:e2e -- admin-auth`; guest/student denial, forged role claims, logout and stale sessions.
- **Status:** Not started.

#### 3.2 — JSON import into drafts and protected preview

- **Objective/scope:** Support upload or paste, authoritative validation, explicit new-edition versus existing-edition revision action, and protected draft preview.
- **Dependencies:** 1.3, 1.4, 3.1, 2.5.
- **References:** FR-07, FR-12, FR-13; AC-03, AC-09, AC-17.
- **Deliverables:** Italian import/report UI, transactional draft persistence, provenance/fingerprint, shared-renderer admin preview including protected keys.
- **Acceptance:** No silent identifier collision/overwrite; invalid structure cannot persist as valid content. Incomplete drafts clearly warn and cannot publish as complete. Configured payload limits are enforced server-side; imported HTML/scripts stay plain text. Preview is never publicly cacheable or accessible.
- **Validation:** `npm run test:integration -- import`; `npm run test:e2e -- import-preview`; malformed/oversized imports, duplicate edition action, precise error paths, partial drafts, unauthorized preview and script-like content.
- **Status:** Not started.

#### 3.3 — Visual draft editor

- **Objective/scope:** Edit prompts, choices/keys, accepted answers, explanations, metadata and filters in focused forms; add/remove questions without source changes.
- **Dependencies:** 3.2.
- **References:** FR-07, FR-08, FR-13; AC-03, AC-15, AC-16, AC-17.
- **Deliverables:** Italian editor with stable IDs, server validation, draft save and refreshed preview.
- **Acceptance:** Both formats are editable on mobile; invalid references/empty answers show field errors. Save affects drafts only, and edits cannot mutate published snapshots. Prevent accidental concurrent draft overwrites with a simple version/timestamp check.
- **Validation:** `npm run test:unit -- editor`; `npm run test:integration -- draft-edit`; `npm run test:e2e -- editor`; edit each supported field, invalid saves, stale save conflict, and narrow-screen controls.
- **Status:** Not started.

#### 3.4 — Explicit publication and independent editions

- **Objective/scope:** Final-validate and publish drafts atomically, updating only the chosen edition's active revision and making public reads fresh without redeployment.
- **Dependencies:** 3.3, 2.1.
- **References:** FR-06, FR-07, FR-12; AC-02, AC-03, AC-17, AC-18.
- **Deliverables:** Publish action, revision audit actor/timestamp, cache invalidation/read strategy, publication tests.
- **Acceptance:** Two editions with 30/40 items remain separately playable. Failed validation leaves live content unchanged; incomplete advertised six-person sets cannot publish. Concurrent publication cannot create duplicate revision numbers or a partial public snapshot.
- **Validation:** `npm run test:integration -- publication`; `npm run test:e2e -- publish-editions`; import/edit/publish in a running app then discover/play both editions without restarting/rebuilding it; test invalid and concurrent publish.
- **Status:** Not started.

#### 3.5 — Published corrections and revision history

- **Objective/scope:** Create a draft from a published revision, correct it, explicitly republish, and inspect basic revision history.
- **Dependencies:** 3.4, 2.4.
- **References:** FR-08, FR-12; AC-04, AC-08, AC-18.
- **Deliverables:** Correction workflow, immutable history list/detail, regression tests for pinned attempts; stored-history verification completed in 4.3.
- **Acceptance:** Draft edits leave live content unchanged. New attempts use the corrected revision; already started attempts retain their pinned revision under the agreed policy. Old published questions/keys/audit remain inspectable only by authorized admins. No automatic grade recalculation or rollback engine.
- **Validation:** `npm run test:integration -- revisions`; `npm run test:e2e -- corrections`; begin an attempt, publish a changed key, submit against the original revision, and verify a new attempt receives the new revision without a deployment.
- **Status:** Not started.

#### 3.6 — Copy, unpublish, and archive editions

- **Objective/scope:** Copy an edition into a new independently numbered edition draft; add/remove questions; provide explicit unpublish/archive controls.
- **Dependencies:** 3.5.
- **References:** FR-06, FR-08, FR-12; AC-02, AC-04, AC-18.
- **Deliverables:** Italian edition lifecycle controls and server operations with minimal audit metadata.
- **Acceptance:** Copy never mutates its source; edition numbers stay unique. Unpublish/archive hides content from new public starts without deleting revision/history records. Other editions stay playable; existing attempts/history follow the documented visibility policy.
- **Validation:** `npm run test:integration -- edition-lifecycle`; `npm run test:e2e -- edition-lifecycle`; verify direct public URLs, source independence, numbering collision, and preserved references after archive.
- **Status:** Not started.

### M4 — Optional accounts

#### 4.1 — Registration and verified learner sessions

- **Objective/scope:** Extend auth with optional registration, email verification/callback, Italian pending/rejected/suspended states, and learner session handling.
- **Dependencies:** 3.1, 1.5, 2.6.
- **References:** FR-09, FR-12, FR-13; AC-11, AC-12, AC-15, AC-16.
- **Deliverables:** Signup/verification/status pages and configurable Italian Auth email templates; safe status projection from server.
- **Acceptance:** New accounts start pending with no private-history privilege; approval requires verified email. Unverified/pending/rejected/suspended people can still practice publicly. Callback/redirect handling rejects unsafe destinations and errors are Italian.
- **Validation:** `npm run test:integration -- learner-auth`; `npm run test:e2e -- registration`; use isolated local email capture/test verification rather than live user emails; cover verification failures, all account states and guest continuation.
- **Status:** Not started.

#### 4.2 — Account approval administration

- **Objective/scope:** Add pending queue and approve/reject/suspend/reactivate actions with server verification and audit.
- **Dependencies:** 4.1.
- **References:** FR-09, FR-11, FR-12, FR-13; AC-11, AC-12, AC-14, AC-15, AC-16.
- **Deliverables:** Italian mobile-usable approval UI, constrained status transitions, actor/timestamp events.
- **Acceptance:** Only admins act; unverified accounts cannot be approved. Ordinary student operations cannot demote/suspend admins. Status changes take effect on the next protected request, including existing sessions; public practice remains available unless abuse-limited.
- **Validation:** `npm run test:integration -- account-approval`; `npm run test:e2e -- account-approval`; forged actor/status, non-admin calls, duplicate/concurrent action, suspension of an active session, and audit accuracy.
- **Status:** Not started.

#### 4.3 — Persist authoritative learner attempts and answers

- **Objective/scope:** Atomically save completed attempts/item results for approved learners, deriving identity from the session and score from trusted grading.
- **Dependencies:** 4.2, 2.4, 3.5.
- **References:** FR-04, FR-08, FR-10, FR-12; AC-04, AC-10, AC-12, AC-14.
- **Deliverables:** Persistence integration, idempotent submission handling, own-data RLS regression tests.
- **Acceptance:** Pending/rejected/suspended users cannot read/write protected history; their guest practice still works. Retries are separate attempts; repeated network delivery of one submission does not duplicate records. Store original revision and per-item answers/results without recalculating old grades after corrections. Do not backfill guest history implicitly.
- **Validation:** `npm run test:integration -- saved-attempts`; manipulate score/account/revision, repeat submission, simulate failure between attempt/answers, suspend before submit, and correct content after a stored attempt. Verify old grade and original item data remain intact.
- **Status:** Not started.

#### 4.4 — Personal history and basic progress

- **Objective/scope:** Read-only private history, original attempt detail, and simple performance by quiz; support the same approved account on multiple devices.
- **Dependencies:** 4.3.
- **References:** FR-10, FR-12, FR-13; AC-04, AC-12, AC-13, AC-14, AC-15, AC-16.
- **Deliverables:** Italian history/progress pages and authorized original-revision result retrieval.
- **Acceptance:** Only the owner sees saved results; a second browser session sees the same completed attempts. Historical detail uses the original revision/results even after correction/archive. No advanced analytics, rankings, or synchronization of unfinished attempts.
- **Validation:** `npm run test:integration -- history`; `npm run test:e2e -- history`; two isolated browser contexts for the same approved user, another user's direct IDs, revoked approval, empty history, archived edition and narrow screens.
- **Status:** Not started.

### M5 — Production readiness

#### 5.1 — Abuse limits and operational error handling

- **Objective/scope:** Add basic per-IP/session limits for signup, anonymous grading, and sensitive writes; bounded requests and safe Italian failures. Reuse PostgreSQL/available platform controls instead of adding a service by default.
- **Dependencies:** 3.6, 4.2; settle multi-instance limiter details before public release.
- **References:** FR-04, FR-09, FR-12, FR-13; AC-09, AC-12, AC-16.
- **Deliverables:** Documented thresholds/windows, cleanup rules and trusted IP handling; practical signup bot challenge if justified, safe logs and error responses.
- **Acceptance:** Limits work across Vercel instances; no memory-only production limiter or per-question CAPTCHA. No secrets, answer keys or unnecessary learner responses in logs; retries/provider outages fail clearly without corrupting state.
- **Validation:** `npm run test:integration -- abuse-controls`; `npm run test:e2e -- error-states`; test threshold/reset, forged IP headers, session changes, unauthorized writes and Italian outage feedback. Bot challenges, if used, use test configuration.
- **Status:** Not started.

#### 5.2 — Privacy, retention, and account erasure

- **Objective/scope:** Document minimal collected data/purposes and retention; provide Italian privacy information and a usable account deletion/erasure workflow.
- **Dependencies:** 4.4; obtain owner decisions on retention and privacy text.
- **References:** FR-10, FR-12, FR-13; AC-12, AC-14, AC-16; SPEC Section 8.
- **Deliverables:** Privacy/help UI, documented retention schedule, authenticated erasure workflow/runbook, appropriate cascade/anonymization behavior for audit records.
- **Acceptance:** No public email exposure or default marketing/tracking. Erasure removes private learner data and Auth identity as defined without breaking published content/audit integrity; required exceptions are explicit. Do not present implementation checks as legal certification.
- **Validation:** `npm run test:integration -- privacy-erasure`; `npm run test:e2e -- privacy`; prove ownership checks, removal of attempts/answers/profile, session revocation and no collateral deletion of another user's data/content.
- **Status:** Not started.

#### 5.3 — Full security and historical-integrity regression

- **Objective/scope:** Consolidate security evidence across actual routes, RLS, bundles, and content/account lifecycles; fix only discovered gaps.
- **Dependencies:** 3.6, 4.4, 5.1, 5.2.
- **References:** FR-04, FR-06, FR-08, FR-09, FR-10, FR-11, FR-12; AC-04, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14.
- **Deliverables:** Final role/status access matrix results and security regression evidence.
- **Acceptance:** Direct database/API attacks cannot read keys/drafts, cross-user records or admin data; tampered identities/scores never persist. Inspect actual initial HTML, RSC responses, network traffic, public queries and built client chunks using unique private-key/explanation fixture markers (ordinary visible choice text may also be a correct answer). No secret credentials in browser artifacts. Private caches do not leak across sessions.
- **Validation:** `npm run test:integration -- security`; `npm run test:e2e -- security`; `npm run build` plus client-artifact inspection. Repeat pinned/stored-revision correction, suspension, cross-user and forged-submit cases against the complete system.
- **Status:** Not started.

#### 5.4 — Complete-flow mobile, accessibility, and Italian audit

- **Objective/scope:** Verify guest, admin, registration/approval and saved-history journeys end to end with representative datasets and failure states.
- **Dependencies:** 5.3.
- **References:** FR-01 through FR-13; AC-01 through AC-18 (release regression).
- **Deliverables:** Playwright journey coverage, viewport evidence, manual accessibility/language review and focused fixes.
- **Acceptance:** Key flows work at 360px, 390px, 768px and a recorded desktop width (proposed 1280px), without overflow/clipped controls. Check touch size, 16px inputs, keyboard/Enter/focus, labels/headings, screen-reader error/results announcements, contrast and reduced motion aiming at WCAG 2.2 AA. Inspect admin errors, configurable emails, metadata and accessibility strings for Italian; a string search alone is insufficient. Official dataset checks remain blocked until content is supplied, not silently replaced by synthetic proof.
- **Validation:** `npm run test:e2e -- journeys`; run all viewport projects; manual keyboard/screen-reader, contrast and Italian review. Reconfirm six conjugation items, 32 pronoun items, 30/40 editions, retry, correction timing, and no-redeploy import/correction workflows.
- **Status:** Not started.

#### 5.5 — Production configuration and deployment preparation

- **Objective/scope:** Prepare release instructions/configuration for Vercel and one Supabase project, without provisioning or deploying unless separately authorized.
- **Dependencies:** 5.4 and all milestone gates passed; explicit external-operation approval for any hosted verification.
- **References:** FR-01, FR-07, FR-09, FR-12, FR-13; AC-01, AC-03, AC-09, AC-11, AC-16, AC-18.
- **Deliverables:** Environment inventory, migration/release runbook, Auth redirect/email configuration checklist, secure admin bootstrap, cache/rate-limit settings, backup/restore and application rollback procedure, release evidence and outstanding blockers.
- **Acceptance:** Local/production secrets are separated; no automatic production deployment. Clean build/tests are reproducible; release instructions preserve published data and historical grades. Hosted email, redirect, RLS and guest smoke checks have an owner and require authorized infrastructure. If no deployment is authorized, record hosted verification as pending and do not claim the application is live or fully production-verified.
- **Validation:** `npm run lint`, `npm run typecheck`, `npm run test:unit`, `supabase db reset --local`, `npm run test:integration`, `npm run build`, `npm run test:e2e`; review runbook and environment names without printing secrets. Only after separate authorization, execute hosted smoke checks and record actual results.
- **Status:** Not started.

## 5. Dependencies and execution order

Default order: **1.1 → 1.2 → 1.3 → 1.4 → 1.5 → 2.1 → 2.2 → 2.3 → 2.4 → 2.5 → 2.6 → 3.1–3.6 → 4.1–4.4 → 5.1–5.5**. Each arrow describes sequencing, not permission to continue automatically. Individual task dependency lists are authoritative if reordering is approved.

- Contract validation precedes database fixtures and import; authorization precedes any public database access or admin endpoint.
- M2 completes against isolated fixture data; it does not depend on the admin import UI or optional learner registration.
- Admin login precedes learner signup so content administration can be delivered first; both share Supabase session helpers.
- Historical persistence follows trusted grading and revision publication; verify stored-history invariants when M4 adds saved results.
- No publicly exposed preview/release before basic abuse controls. M1–M4 gates are local review gates, not production launch authorization.
- Service creation, paid calls, Git initialization/remote setup, commits/pushes and deployment require explicit authorization when relevant. A local environment prerequisite failure is a blocker to report, not permission to use a hosted database.

## 6. Requirements traceability matrix

Implementation tasks include their own focused tests. The validation column identifies the primary proof, with final security/usability regression in 5.3/5.4. All references below are identifiers from `SPEC.md`; none are new product requirements.

| Requirement | Implementing tasks | Primary validating tasks / method |
|---|---|---|
| FR-01 | 2.1, 2.3, 2.5, 2.6 | 2.6 guest journey; 5.4 E2E |
| FR-02 | 1.3, 2.2, 2.5 | 2.2 logic; 2.5 component/mobile E2E |
| FR-03 | 1.3, 2.1, 2.2, 2.3 | 2.2 selection/permutations; 2.3 integration |
| FR-04 | 2.2, 2.4, 2.6 | 2.4 tampering/correction tests; 5.3 security |
| FR-05 | 2.2, 2.6 | 2.6 results/retry tests |
| FR-06 | 1.4, 2.1, 3.4, 3.6 | 3.4 30/40 edition E2E; 3.6 copy/archive |
| FR-07 | 1.3, 3.2, 3.3, 3.4 | 3.2 import errors; 3.4 no-redeploy E2E |
| FR-08 | 1.4, 3.3, 3.5, 3.6, 4.3 | 3.5 revision tests; 4.3 old saved grades |
| FR-09 | 1.5, 4.1, 4.2 | 4.1 verification; 4.2 approval tests |
| FR-10 | 4.3, 4.4 | 4.3 persistence; 4.4 two-session history |
| FR-11 | 1.5, 4.2 | 4.2 transitions/audit; 5.3 revoked access |
| FR-12 | 1.4, 1.5, 2.3, 2.4, 3.1, 4.3, 5.1, 5.2 | 1.5 RLS; 5.3 full access/payload audit |
| FR-13 | 1.2, 2.5, 2.6, 3.1–3.3, 4.1, 4.2, 4.4 | 5.4 Italian/accessibility/viewport review |
| AC-01 | 2.1, 2.3–2.6 | 2.6 guest browse-to-results E2E |
| AC-02 | 1.4, 2.1, 3.4, 3.6 | 3.4 simultaneously play 30/40 editions |
| AC-03 | 3.2–3.4 | 3.4 import → preview → edit → publish E2E |
| AC-04 | 1.4, 3.5, 4.3, 4.4 | 3.5 pinned attempt; 4.3 original saved grade |
| AC-05 | 1.3, 2.2, 2.3, 2.5 | 1.3 pool coverage; 2.2 sample exact six from minimum/expanded pools; 5.4 E2E |
| AC-06 | 1.3, 2.2, 2.5 | 1.3 variant coverage; 2.2 sample 32 items/eight per selected category from minimum/expanded pools; 5.4 |
| AC-07 | 2.2, 2.6 | 2.2 seeded permutations; 2.6 fresh retry E2E |
| AC-08 | 2.4–2.6 | 2.4 incomplete-submit denial; 2.6 correction timing |
| AC-09 | 1.3–1.5, 2.3, 2.4, 3.1 | 5.3 HTML/RSC/API/database/bundle inspection |
| AC-10 | 2.2, 2.4, 4.3 | 2.4 forged score; 4.3 stored server result |
| AC-11 | 1.5, 4.1, 4.2 | 4.1 unverified/pending cases; 4.2 approval |
| AC-12 | 1.5, 4.1–4.4 | 4.2/4.3 revoked private access plus guest E2E |
| AC-13 | 4.3, 4.4 | 4.4 same account in isolated browser contexts |
| AC-14 | 1.5, 3.1, 4.2–4.4 | 5.3 direct cross-user/admin RLS/API attacks |
| AC-15 | 1.2, 2.1, 2.5, 2.6, 3.1–3.3, 4.1, 4.2, 4.4 | 5.4 all named flows at 360px/390px plus wider sizes |
| AC-16 | 1.2 and every UI task | 5.4 language audit including errors/admin/aria/email |
| AC-17 | 1.3, 3.2–3.4 | 3.2 path errors; 3.4 invalid publication blocked |
| AC-18 | 3.4–3.6 | 3.4/3.5 running-app import/correction with no rebuild |

No FR or AC is deferred from the MVP. Official content verification and hosted environment checks may remain blocked pending inputs/authorization; this is not a waiver of coverage. Deferred features are listed in Section 8.

## 7. Milestone acceptance gates

| Gate | Objective evidence required |
|---|---|
| M1 | All 1.x tasks complete; lint/typecheck/build, shell/schema tests, local reset and RLS-foundation integration pass. Public/private data boundaries and pending-account behavior demonstrated. |
| M2 | All 2.x tasks complete; guest plays both formats and both fixture editions without login; exact-six and 32-item selection, retry, final-only grading, payload separation and mobile E2E pass. Review a working local study flow. |
| M3 | All 3.x tasks complete; admin imports/edits/publishes new independent editions without rebuild, invalid publication fails, corrections preserve old snapshots/pinned attempts, copy/unpublish/archive and unauthorized access tests pass. |
| M4 | All 4.x tasks complete; verified approval flow, rejection/suspension restrictions, atomic authoritative storage, original historical results, cross-user isolation and cross-session history pass. |
| M5 | All 5.x code/documentation work complete; full local validation and language/accessibility/security reviews recorded; no unexplained failures. Official dataset verification and authorized hosted smoke checks must pass before declaring full production acceptance. Without hosted authorization, mark release preparation complete but hosted verification/launch pending. |

**M1 review (2026-10-28): Complete — local foundation gate.** All Tasks 1.1–1.5 are Complete. Final local reset, schema integration (13/13), RLS integration (20/20), full units including shell tests (114/114), lint/typecheck/build and asset inspection passed. Public/private boundaries, safe pending status and verified/approved protected access are demonstrated by direct SQL role/status cases. Task 1.2’s 15/15 mobile/reduced-motion shell E2E and visual evidence remain applicable; no UI changed in 1.5. Docker binding/socket evidence and successful shutdown are recorded under 1.5. This is a local review gate, not production/deployment acceptance or authorization to begin Task 2.1.

Each gate records exact commands, environment/fixture version, results and manual observations. A passing local gate never implies deployment approval. Fix failures in the authorized task or report the next required task; do not silently widen scope.

## 8. Risks, assumptions, and unresolved decisions

No direct conflict between `SPEC.md` and `AGENTS.md` was found. The documents leave the following choices open; proposed defaults below are planning assumptions, not changes to requirements.

| Issue | Proposed approach / decision needed | Resolve by |
|---|---|---|
| Official exercise content is absent: intended 50 verbs, tense coverage and original question sets are not supplied. | Task 1.3's owner instructions supplied the four pronoun category names; their IDs/labels are documented in `QUIZ_SCHEMA.md`. Obtain owner-reviewed official exercise content separately. Synthetic fixtures prove validation behavior only. | Final content verification before M5 acceptance |
| JSON exposes `shuffleQuestions`, but behavior requires shuffling every new attempt. | Resolved in 1.3: retain the boolean; `false` warns in drafts and is rejected at publication with Italian feedback. Published MVP quizzes require `true`; options remain configurable. | Resolved in 1.3; engine verification in 2.2/2.6 |
| Contract does not define how a complete conjugation set is declared. | Resolved in 1.3: advertised verb/tense filter values declare complete combinations (Cartesian product); observed metadata combinations are checked too. After the authorized SPEC amendment, completeness means at least one question per required person/variant; extra unique-ID questions are valid. Draft warnings become publication errors. Attempt sampling belongs to 2.2. See `QUIZ_SCHEMA.md`; JSON v1 shape is preserved. | Resolved in 1.3 |
| Missing vs blank answers, percentage display rounding and Unicode equivalence are unspecified. | Propose requiring a nonblank response for every item before submission; store correct/total, round only the displayed percentage. Normalize Unicode representation if needed, but never strip accents/apostrophes or accept unlisted apostrophe variants. Confirm and test these choices. | 2.2–2.4 |
| Attempts spanning correction/unpublication/archive, session expiry or approval changes need an explicit policy. | Resolved in 2.3: HMAC-signed, anonymous-session-bound envelopes with exact two-hour non-sliding expiry; pinned revisions remain valid after visibility/publication changes, replay allowed until expiry without anonymous persistence. See Task 2.3/README. Suspension must revoke saving/history immediately while allowing guest grading; retention/erasure must preserve required revision references. | Resolved in 2.3; recheck 2.4/3.6/4.3 |
| Pending users need to see status while profile RLS restricts private data. | Use a minimal trusted server status projection; do not broaden own-profile read policies to unlock protected data or trust stale client claims. | 1.5/4.1 |
| Import limits, rate thresholds and distributed limiter implementation are not specified. | Import bounds resolved in 1.3: configurable trusted-server defaults of 2 MiB UTF-8/5,000 questions. Production rate limits remain open: prefer a small atomic PostgreSQL counter or available platform control; account for multiple Vercel instances, trusted IP extraction, minimal data retention and cleanup. Justify any additional paid service before seeking authorization. | Import limits resolved in 1.3; production abuse design in 5.1 |
| Import audit storage and revision concurrency are unspecified. | Prefer revision audit metadata/fingerprint and transactional unique revision numbering; use a simple stale-draft check instead of collaborative editing infrastructure. | 1.4/3.3/3.4 |
| Local database runtime and hosted resources are absent. | Document local Supabase CLI/runtime requirements when authorized. Hosted project creation, credentials, admin identity and Vercel setup require explicit authorization. Git initialization and CI provider setup are separate decisions. | 1.1/1.4; hosted setup before 5.5 smoke checks |
| Privacy retention periods, erasure handling of audit identities, and owner/legal details are not supplied. | Obtain concrete owner decisions; document and test them. Keep logs/import fingerprints minimal and private. No invented legal guarantee or default tracking. | 5.2 |
| Configurable Italian Auth emails and production redirects require real environment checks. | Prepare templates locally; verify provider configuration and delivery only with authorized resources/test recipients. Do not send unsolicited email or mark hosted checks passed locally. | 4.1/5.5 |

Deferred per SPEC Sections 5/13: additional question types, automatic historical regrading, global question-bank deduplication, advanced analytics/recommendations, gamification, social/groups, in-app AI generation, offline PWA/sync, payments, automatic approval at scale and multilingual UI. One-click revision rollback is also deferred because history inspection and explicit correction publication satisfy the MVP. Simple per-quiz progress remains in scope.

## 9. Progress-tracking conventions

- Every task starts **Not started**. Use **In progress**, **Blocked**, or **Complete** only when supported by actual work; record the blocker or completion evidence beside the task. Blocked is not complete.
- Start only the currently authorized task after reading both authoritative documents and inspecting files/Git status. Reconfirm prerequisites and the task's assumptions; stop if a required product decision is unresolved.
- Record changed files, actual validation commands/outcomes, manual checks and unresolved risks. Do not mark tests passed unless executed; distinguish not run, environment-blocked, failed and passed.
- A task is complete only when its acceptance criteria and required checks pass, or an explicit owner decision records an allowed scope change. Track authorized hosted operations separately from local work.
- At task end, report results and stop. Do not automatically begin the next task, install unrelated tooling, initialize services, commit, push, deploy or incur paid API usage. Preserve unrelated work and the authoritative documents.
