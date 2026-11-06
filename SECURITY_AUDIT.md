# Task 5.3 — Security and historical-integrity regression

Audit dates: 2026-11-05–06. Initial HEAD: `fb027b0ad8ba25a9df90acd5106e30ec98f80d49`; clean working tree. **Complete for Task 5.3 local acceptance.** No production-readiness, hosted CDN, legal-compliance or deployment claim.

## Scope, baseline and threat model

Authorized scope is Task 5.3 only: FR-04/06/08/09/10/11/12 and AC-04/08/09/10/11/12/13/14. Dependencies 3.6, 4.4, 5.1 and 5.2 are implemented: lifecycle/correction RPCs and routes, owner-only history projections, distributed counters and recoverable self-erasure. Their complete regression suites remain mandatory. SPEC/AGENTS/QUIZ_SCHEMA and established deletion/retention policies are unchanged. Tasks 5.4/5.5 remain Not started.

Threats: anonymous automation; authenticated students forging roles, ownership, scores, revision/selection IDs or RPC actors; revoked or deleted identities replaying old sessions; premature key disclosure through server rendering/network/build artifacts; private responses crossing account boundaries; correction/publication/lifecycle changes reinterpreting stored grades. Database owners and server service credentials remain privileged trusted principals. Provisioned admins remain trusted content authors subject to immutable-publication guards; this audit does not introduce a malicious-admin sandbox.

Read-only everyday baseline: **41 tables** across public/private/Auth/migration schemas, using a repeatable-read transaction and sorted complete-row checksums entirely inside PostgreSQL. Ten users/profiles, four families, three groups, eight revisions, 910 questions/keys, two attempts/12 answers, six approval events, one lifecycle record, zero abuse counters/erasure requests, 22 migration records. Hash-only baseline and catalog evidence are private temporary files; no personal rows, credentials or fixture marker values are reproduced here.

Live catalog: **12 application/private tables with RLS, 15 policies, one public view, 36 application routines**. All 36 live routine bodies are present in the repository migration source. The sole view is the explicit active/published `published_revisions` projection. Service-role direct application-table grants remain withheld; privileged grading, saving, counters and erasure use narrow RPCs. Fresh isolated stacks replay all 22 migrations and seed; the security suite compares installed version IDs with the repository. No everyday migration/reset/reseed/restart is needed.

## Resource and route inventory

| Protected resource | Authorized actor and operation | Enforcement and principal evidence |
|---|---|---|
| Current public catalog/question DTOs | Everyone reads; everyone starts/completes guest practice | Public RLS + safe view, explicit start projection/current visibility checks; security matrix/start/catalog suites |
| Keys, accepted answers, revealing explanations | Trusted grader for exact signed selection; completed owner history; current admin previews | Separate key table, admin RLS, service-only grading, owner-completion history projection; sentinel/browser/RLS suites |
| Drafts, superseded snapshots, provenance and lifecycle actors | Current verified approved admin inspects/manages content | Per-operation Auth/status guards + SQL/RLS; all admin-handler matrix and lifecycle suites |
| Profiles | Eligible student reads own; admin reads operational profiles/status | Live Auth/profile join + restrictive RLS; security matrix |
| Saved attempts, answers and progress | Current verified approved student, own completed data only | RLS, parameterless owner list/progress, owner-scoped detail RPC; security/history/saved-attempts suites |
| Approval queue/events | Current verified approved admin lists/transitions; trigger derives actor/time | Approval RPC/RLS/trigger; security/account-approval suites |
| Counters and erasure recovery | Narrow trusted server/operator functions only | Private schema, no browser table grants, service-only RPC; security/abuse/privacy suites |
| Auth credentials/tokens | Auth provider; server-only use where justified | HttpOnly cookies, no credential JSON, public/service client separation; build scanner/Auth/privacy suites |

Actual pages:

- Public: `/`, `/catalogo` (308 alias), `/catalogo/categorie/[category]`, `/catalogo/[slug]`, `/catalogo/[slug]/[edition]`, `/privacy`, `/registrati`, `/verifica-email`, `/accedi`, `/account/accedi`, fixed `/auth/conferma` verification callback.
- Session/status: `/account`; own erasure `/account/elimina`, completion verification `/account/eliminato` (a visit never deletes).
- Approved owner only: `/account/attivita`, `/account/attivita/[id]`, `/account/progressi`.
- Administrator only: `/admin`, `/admin/importa`, `/admin/studenti`, `/admin/bozze/[id]`, `/admin/bozze/[id]/modifica`, `/admin/revisioni/[id]`, `/admin/versioni/[id]/gestione`, `/admin/versioni/[id]/revisioni`, `/admin/versioni/[id]/aggiungi`.

Actual HTTP operations:

- Public POST `/api/attempts/start`, `/api/attempts/submit`; auth POST `/api/auth/signup`, `/api/auth/learner-login`, `/api/auth/login` (admin login), `/api/auth/logout`.
- Freshly authorized own-account POST `/api/account/erase`, strict prepare/complete phases.
- Admin GET `/api/admin/quizzes`, `/content-export`, `/students`, `/drafts/[id]`, `/editions/[id]/coverage`, `/editions/[id]/deletion`, `/editions/[id]/revisions`, `/revisions/[id]`.
- Admin POST `/api/admin/import`, `/students/[id]`, `/drafts/[id]/publish`, `/editions/[id]/deletion`, `/editions/[id]/incremental`, `/editions/[id]/lifecycle`, `/revisions/[id]/correction`; PUT `/api/admin/drafts/[id]`.

The security integration selector invokes every one of these **16 administrator read/write operations** directly with real caller Auth/PostgREST clients (only the Next cookie adapter is replaced). Browser tests additionally exercise production HTTP/page/RSC boundaries. Existing feature suites exercise successful writes and invalid/stale/conflicting payloads. No UI hiding or limiter outcome is accepted as authorization proof.

## Role/status access matrix

Each grouped cell applies to **every operation named in its column**, not merely one representative operation. `Allow` means normal validity, same-origin, quota and completion checks still apply. `Own` never permits a foreign ID. Expected results below are asserted by `tests/integration/security.test.ts`. **Actual integration result: all ten identities matched the expected public/profile/history/saving and administrator-handler results.** Full integration passes all 407 cases, including all 32 consolidated security tests; browser and final gate results are recorded below.

| Identity | Catalog / public questions / start / completed submit / own valid corrections | Own profile | History / saved answers / progress / saving | Admin pages / drafts / keys / import / edit / publish / correct / archive / unpublish / delete / approvals | Self-erasure |
|---|---|---|---|---|---|
| Anonymous | Allow | Deny | Deny | Deny | Deny |
| Unverified registered | Allow | Deny | Deny | Deny | Fresh password login requires verification; deny until verified/contact review |
| Verified pending | Allow | Deny | Deny | Deny | Own + fresh password/phrase |
| Rejected | Allow | Deny | Deny | Deny | Own + fresh password/phrase |
| Suspended | Allow | Deny | Deny | Deny | Own + fresh password/phrase |
| Approved student A | Allow | Own | Own | Deny | Own + fresh password/phrase |
| Verified approved administrator | Allow | Operational profile read | Deny learner history/saving | Allow authorized operations, immutable published content remains guarded | Deny |
| Previously approved, now suspended, old session | Allow | Deny | Deny on subsequent request | Deny | Own + fresh password/phrase |
| Deleted student, stale access token | Allow public practice | Deny | Deny, cannot recreate profile/history | Deny | Cannot authorize another/new identity; exact existing receipt may only reconcile its operation |
| Approved student B attacking A | Allow | Own B only | Own B; foreign A data/saves denied | Deny | Own B only |

Unverified fixture sessions are established while verified, then verification is revoked; this tests a live formerly valid token. Existing registration tests separately prove a new unverified account cannot password-login. Self-erasure matrix evidence comes from real `privacy-erasure`/`privacy` cases for all four verified student statuses, fresh-password denial, forged/cross-user/admin denial and recovery, plus integrated suspended erasure/stale-cookie checks. A guest selection cannot become protected history after login; changing the authenticated identity never transfers a signed learner attempt.

## Direct database and API attacks

New selector: real anon/authenticated HTTP table/view/RPC calls, populated owner/foreign rows for every status, private schema probes, valid-shape forbidden inserts, score/owner/role/status updates and restricted deletes. It derives public RPC argument names from the installed catalog and invokes each restricted routine with its real signature: **18 callable RPCs return permission code 42501 for all nine non-admin identities**; three public trigger routines also fail invocation. The four owner/status RPCs are tested separately. There are 25 public and 11 private routines in total. Existing suites additionally exercise meaningful forged actors/owners/targets/keys, direct privileged RPC arguments, owner-context forgery, negative grants, future object defaults and transactional rollback. No grant/RLS weakening or new skip.

Administrator handler tests cover all non-admin identities, forged admin fields and direct invocation; valid admin sessions with invalid Origin and subsequently revoked live status are denied before mutation. Existing import/editor/publication/revision/lifecycle/deletion/approval/export suites prove successful admin behavior, strict payload validation, audit identity/time, stale permissions, duplicate/conflict races and rollback. Admins have no blanket learner response access. Educational category/family deletion is not an application operation; explicit group deletion is scoped to one group.

## Protected-key, rendering and build evidence

`tests/fixtures/security.ts` creates unique, independent synthetic accepted-answer, explanation, unpublished-prompt and administrative-provenance markers. Each marker is attributed to its storage source. Multiple choice has a unique **visible option identifier**: its presence in public options is expected; the private association `correctOptionId`/`correct_option_id` must be absent before completion. This avoids falsely labelling ordinary choices as key leaks.

Browser tests scan actual initial HTML, explicit `text/x-component` Flight responses, captured production browser responses (HTML/RSC/JS/JSON/CSS), hydration/DOM, catalog/category/preparation/start, malformed submission errors, unauthorized admin responses, redirect/not-found Flight payloads and production static artifacts. Unique private markers must be absent. After real complete UI submission, only exact selected revision corrections may contain accepted-answer/explanation markers; unpublished/admin markers remain absent. Browser attachments record counts/paths only, never secret values. No mock replaces the successful grading or public response path.

`scripts/security-assets.mjs` scans **all** `.next/static` and `public` files plus prerendered `.next/server/app` HTML/RSC, including source maps if generated. It checks current privileged environment values, protected RPC/store names, fixture markers and privileged JWT payloads in raw/JSON/URL/base64 forms. Public `NEXT_PUBLIC_SUPABASE_*` configuration is deliberately distinguished from server credentials. Ordinary correction-renderer property names are permitted in JS. Server JS/maps, test source and ignored traces are not browser assets. Scanner positive controls prove failures for actual synthetic leaks and missing builds, without printing leaked values; server-only content is correctly excluded. The isolated full runner commits a separate sentinel fixture **before compilation**, scans its private markers after the build, then removes only that fixture before feature suites. Runtime fixtures reuse the same content initializer. Its independent database guard rejects the everyday port before any query.

Server/client review: request-scoped public clients carry caller cookies; grading/persistence/erasure modules have `server-only` boundaries and isolated privileged clients. Client practice receives public DTOs and completed feedback, not a key pool. Auth validation uses `getUser` plus current trusted status, not browser metadata or cached session claims. No shared module-level learner client or user-specific `unstable_cache`/`use cache` is introduced.

## Cache and session isolation

Proxy covers page/auth requests except framework static/image/favicon paths and sets `Cache-Control: private, no-store`. Although Proxy appends Cookie to Vary, actual production App Router HTML/Flight rendering supplies framework RSC/router-prefetch Vary dimensions without Cookie. The original implementation report incorrectly generalized the Proxy source header to all on-wire pages. Private/no-store is the page isolation contract verified by HTTP tests. JSON handlers additionally retain Cookie/Origin variation. Account/history/admin reads use request cookies and dynamic rendering; no persistent private data cache exists. Browser tests check actual headers and distinct A/B details/list/progress, foreign IDs, logout/back navigation, account switching, admin preview followed by student requests, live suspension and erased-account stale-cookie restoration. A previously displayed/downloaded correction cannot be retroactively recalled; subsequent unauthorized responses must never contain it.

Local evidence cannot verify Vercel edge/CDN behavior, real TLS ingress, upstream cache overrides or all browsers' back/forward cache behavior. Production response headers, Cookie/Origin variation and two-account tests must be repeated on authorized hosting. This task creates no hosting resources.

Chromium cannot retrieve some speculative Next prefetch bodies through `Network.getResponseBody`. The collector records those cases and requires a real HTTP replay of the same URL with original request headers, matching status and content type, scanning that response rather than substituting an empty body. Only GET requests explicitly carrying `next-router-prefetch: 1` qualify; unreadable ordinary responses still fail. The original unavailable browser bytes cannot be claimed as directly inspected: a replay is a new authenticated request under the same session, and concurrent catalog changes can affect its content. Separate explicit HTML/Flight checks include the destinations observed in these prefetches. Evidence attachments disclose direct/replay counts separately. The cache-isolation scenarios use ordinary browser requests without interception or mocked responses, including same-URL prefetch requests across distinct sessions.

## Authoritative grading and historical integrity

Trusted server verifies the HMAC/session/expiry and exact complete question/option set before reading private keys. The envelope pins revision, selection/order and optional eligible learner; client scores, correctness, keys, users, edition/revision substitutions and extra fields are rejected. New tests forge perfect scores, correctness at root/item level, another student/admin ID, edition/revision, selected/duplicate/missing IDs, key/unknown fields, altered payloads and an actually expired signed envelope. Rejected submissions return no correction and store no attempt. Identical legitimate replay preserves original rows/time.

The consolidated historical test saves A, records full history detail, starts another A before publishing B, edits and publishes B through real admin services, verifies new B selection/grade, then submits the in-flight A against original keys. Old saved detail remains deeply equal. Independent copy edits do not change source keys. Real unpublish/archive operations deny new starts while preserving A history/grades and valid original envelopes. Existing `saved-attempts`, `revisions`, `publication`, `edition-lifecycle` and `group-deletion` suites supply rollback, immutable snapshots, explicit correction lineage, export fidelity and deletion coverage.

**Permanent deletion policy:** SPEC PM3-04 explicitly removes that group's revisions/keys/attempts/answers and owned metadata atomically; surviving copies retain independent snapshots with only the unavailable source link cleared. It preserves users/families/categories/unrelated history. Old envelopes fail safely with unavailable-content feedback. This is an intentional retention exception, not historical regrading. The existing deletion suite tests dependencies, stale confirmations, actual concurrent saves/publication/deletion and rollback; this audit does not redefine it.

## Account, abuse and privacy regressions

Complete existing Auth/approval/history/privacy suites remain in the full gate: registration/verification/pending, four documented approval transitions, rejected terminal policy, suspension/reactivation, login/logout, direct foreign history, fresh-password/phrase/origin requirements, exact-own erasure, cascade integrity, stale JWT/refresh/PKCE denial, in-flight saves, rollback, lost acknowledgments and durable operator recovery beyond receipt lifetime. New integrated tests add deleted-token access matrix and suspended-browser grading/erasure with stale cookie restoration. Other learners/admin/content must remain intact.

Existing abuse suites prove shared PostgreSQL quotas, signup/login/start/submit/admin limits, guarded local opt-in, forged forwarding identities, service-only counter permissions, safe 429/503, body bounds/deadlines and logging allowlists. Rate limits never replace live authorization. Native provider Auth limits govern direct provider signup. No real account saturation/deletion or everyday mutation is allowed.

Known preserved limits: stateless access JWTs can outlive logout/deletion cryptographically; current Auth/profile/RLS blocks revoked/deleted protected access. Anonymous signed envelopes are replayable for the original two hours, with quota/idempotency bounds. Provider Auth audit/flow/log/backup residuals remain disclosed in PRIVACY_REVIEW; no unsupported internal-table purge or automatic retention scheduler. Fixed-window bursts/shared unresolved IP quotas, hosted ingress trust and idle counter cleanup remain operational limits.

## Findings and evidence mapping

| Classification | Finding / evidence | Requirement |
|---|---|---|
| Coverage gap addressed | No consolidated `security` selector; added real role/RPC/admin/tamper/history suite and browser sentinel/cache suite | FR-09/10/11/12; AC-11/12/13/14 |
| Coverage gap addressed | Manual-only asset scan; repeatable production scan plus leak-positive controls and full-runner gate | FR-12; AC-09 |
| Confirmed secure integration behavior | Exact revision grading, strict authority input, owner-only persistence and immutable history; all 407 integrations pass | FR-04/06/08/10; AC-04/08/10/13 |
| Confirmed secure browser behavior | No checked premature protected marker or credential exposure; distinct-user/history/admin response isolation, live suspension and erased stale-cookie denial pass | FR-09/10/11/12; AC-08/09/11/12/13/14 |
| Local environment limitation | CLI sandbox cannot write per-user state; isolated runner rerun with required permission, never an everyday reset | Validation infrastructure |
| Hosted verification required | CDN/HTTPS/ingress headers, provider log/backup/email retention, production resource limits | FR-12; AC-09/14 |

No demonstrated application vulnerability was identified in this authorized audit; no application/schema correction or migration was needed. The changes close concrete test/evidence gaps. Test harness errors and earlier failed gates are recorded separately below; none is presented as an application defect or a passing gate.

## Implementation-phase validation record (before final review)

These commands and counts were actually executed during implementation. They describe that earlier source, not the strengthened final-review source; the final-review gate below supersedes them. Earlier Git/no-commit statements record the authorization at that point.

- Initial Git clean and HEAD exact; everyday baseline captured before changes. Binding check: five containers, explicit IPv4 loopback only. Live 36/36 routine bodies match repository source.
- `npm run typecheck` initially identified missing scanner declaration; declaration added. Lint initially rejected a test variable named `module`; corrected. No application change.
- Initial `npm run test:unit -- security-assets`: **7/7 pass**; final focused suite **9/9 pass**, including prebuild marker configuration and everyday-fixture refusal.
- Initial sandbox `npm run test:local -- integration security` could not start/clean CLI state; required permitted rerun owns only its unique disposable stack.
- First permitted focused integration: **21 passed / 11 failed (32 total)**. Ten failures: Vite variable-depth import unsupported. One: test interpreted the copy RPC's revision return as an edition. Both test-only mistakes corrected; no application/SQL assertion or permission weakened. Scoped cleanup succeeded.
- Second permitted focused integration: **31 passed / one failed (32 total)**; the new copy-independence fixture used JSON array syntax for a PostgreSQL `text[]`. Corrected to a bound native array. No application correction.
- First focused E2E stops before tests because Playwright's CommonJS loader cannot handle the scanner's `import.meta`; removed that loader incompatibility. Production build and 32-artifact scan already passed.
- Next focused E2E: **5 passed / 10 failed**. Five passive prefetch-body capture failures and five exact-text locators that omitted the preview heading's numeric prefix. Corrected the heading locator; next run **10 passed / five failed**, with all cache/suspension/erasure cases passing. Trace inspection identifies speculative `/privacy` RSC prefetches whose bodies were not retrievable through CDP (this does not prove an empty wire body); exact-header HTTP replay and separate explicit privacy HTML/Flight checks cover equivalent requests. No ordinary response is silently dropped, no existing assertion/skip/deadline is relaxed.
- Final unfiltered **`npm run test:local` exits 0**: lint/typecheck, **523/523 units (40 files)**, production build, **32 browser artifacts scanned**, **407/407 integrations (22 files, 148.91 seconds)** and **327 Playwright passes / zero failures / four unchanged intentional duplicate Auth skips (331 total, 13.0 minutes)**. All 32 consolidated security integrations and all 15 new security browser cases pass. No existing skip/assertion/deadline was changed. Expected negative Auth refresh diagnostics remain server-side without credential values.
- Final focused **`npm run test:local -- integration security` exits 0: 32/32**, 9.72 seconds; scoped cleanup succeeds. This invokes the plan's `npm run test:integration -- security` with isolated credentials and supersedes both earlier fixture failures.
- Post-gate read-only comparisons: **all 41 table fingerprints/counts match**, no added table; all 12 RLS table definitions, 15 policies, 123 table-grant records, 36 routine definitions/owners/ACL/settings, one view and 22 migration versions match the initial catalog exactly. All ten executable/declaration/test source hashes match the full gate. No application/SQL vulnerability or correction was found; changes close test/evidence gaps only.
- Final focused **`PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/iip53-security-e2e.json npm run test:local -- e2e security --reporter=list,json` exits 0: 15/15**, zero skips/failures/flaky cases, 41.1 seconds. This invokes `npm run test:e2e -- security --reporter=list,json` inside a fresh isolated stack. The report remains private/outside Git. Actual exposure evidence:

| Project | Captured response records | Speculative prefetches inspected through exact HTTP replay | Explicit initial HTML | Explicit Flight | Scanned browser artifacts |
|---|---:|---:|---:|---:|---:|
| 360px | 63 | 25 | 4 | 6 | 32 |
| 390px | 65 | 23 | 4 | 6 | 32 |
| 768px | 63 | 21 | 4 | 6 | 32 |
| 1280px | 65 | 26 | 4 | 6 | 32 |
| Reduced motion, 390px | 63 | 19 | 4 | 6 | 32 |

The 319 network records include 205 directly readable browser bodies and 114 explicitly identified speculative prefetch replays; no unreadable ordinary response is accepted. The 20 explicit HTML and 30 explicit Flight checks are additional requests. These are implementation-run response-record totals, not unique coverage, hosted traffic or a reproducibility target. Cache tests also inspect authenticated HTML/Flight independently of the public collector. The final review adds explicit deduplication metrics and positive controls below.

- Negative production-build probe **passes its expected-failure assertion**: a temporary Client Component importing protected erasure/grading/authorization helpers is rejected by Next's `server-only` boundary. The exact temporary route is removed in `finally`; no probe remains. This intentional failing build is separate from the successful full gate and successful restored build.
- Normal **`npm run build` exits 0** after all isolated runs and the negative probe. All application routes remain dynamic. Normal configuration is restored: seven server serving assets reference the everyday endpoint, zero browser assets reference the isolated endpoint. One isolated URL constant remains only in the existing server local-test-mode allowlist; it is not an active serving binding.
- **`node --env-file=.env.local scripts/security-assets.mjs` passes all 32 browser-accessible artifacts** with current private values loaded only into the scanner process. Separate candidate/current-secret checks pass **13 changed files / 26 browser JavaScript assets / ten executable and declaration/test source hashes**, zero findings. Server-only generated code and confidential test diagnostics are not misclassified as client artifacts.
- **`npm run db:seed:check`, `npm run db:check`, `git diff --check` pass**. Explicit whitespace/newline inspection passes every one of the 13 changed/new files. Five everyday containers retain explicit IPv4 loopback publications with no IPv6 publication. **Zero isolated test containers or volumes remain**, including earlier failed runs. Original/unrelated resources are preserved.
- Final read-only preservation comparison matches **41/41 complete-row table counts/fingerprints**, including every Auth user column, sessions/tokens/provider audit/flows, private learner rows, educational content/keys, approval history, empty erasure state and all **22 migration rows**. Catalog definitions/permissions match the initial snapshot exactly. No everyday account, approval, credential, content, result, answer, audit or schema record was changed; no reset/reseed/restoration/restart occurred.
- Final source is the tested source: all ten executable/declaration/test hashes match the full passing gate; only completion documentation changes afterward. Final Git remains at `fb027b0ad8ba25a9df90acd5106e30ec98f80d49`: **four modified tracked files and nine new files, all unstaged**. No commit, push or deployment. Task **5.3 Complete; 5.4 and 5.5 Not started**. Hosted ingress/CDN/HTTPS, provider retention/backups/legal review and physical-browser/assistive-technology verification remain the explicit later requirements above.

## Final security-evidence review

The authorized final review inspected the complete 13-file diff and the governing documents. All changes belong to Task 5.3; there are no application, migration, dependency-version or grant changes. No verified application vulnerability was found. The following are **test-harness/evidence corrections**, rather than changes to product security behavior:

- RLS reads now require the exact expected provider error or a successful empty RLS-filtered result. Outages or malformed requests cannot masquerade as authorization. Direct inserts/updates/deletes require SQLSTATE `42501` where grants prohibit them. Delete probes now target existing profiles, audit events, attempts and answers, with surviving profile/event checks; the earlier profile/event target IDs were vacuous. Private-schema HTTP probes remain exposure-boundary checks, not claims that a private SQL function executed.
- Installed routine names and anon/authenticated/service-role execute privileges are asserted explicitly. Non-admin calls reach valid installed signatures; admin RPCs require live administrator authorization before processing null arguments. Existing feature suites exercise valid inputs, successful operations and forged actor identities. Only the Next cookie adapter and `server-only` test import sentinel are replaced in integration; Auth, PostgREST, RLS, SQL and persistence are real.
- The response collector now retains error statuses, fails on capture errors, stops observation before awaiting its final snapshot and requires replay content-type/status equality. It never retries an assertion. Dedicated intercepted HTTP 400 bytes in a separate browser context prove the same collector/scanner rejects all six protected marker forms. Ordinary option IDs remain permitted. No deliberate application leak or test endpoint is installed.
- Correctness association markers cover both serialized `correctOptionId` and database `correct_option_id` forms, independently of the public option identifier. Raw/JSON/URL/base64 scans cover serialization variants. Four new unit positive controls prove recursive detection of private learner content in nested client JS, public JSON, prerendered HTML and RSC. These synthetic scanner controls do not claim a real learner record was inlined during compilation.
- Forged extra questions and cross-account submission of a legitimate learner envelope are explicit. Public grading remains available, but a different student/admin cannot persist it for either identity. Actual stored attempts and ordered answer rows are compared before/after revision correction and lifecycle transitions, supplementing the history projection assertion.
- Independent approved accounts additionally exercise same-URL prefetches, an approved-to-pending transition and admin-to-student preview requests. The first review E2E run failed **15/15** on an inaccurate new blanket `Vary: Cookie` assertion for rendered pages. Inspection established the production framework header behavior described above; assertions now pin actual HTML/Flight versus JSON contracts while retaining private/no-store, status, authorization and marker checks. This was an evidence defect, not a demonstrated cache leak. No existing test, timeout or skip was weakened.

### Restricted callable RPC inventory

Every listed routine denies all nine non-admin identities with exact `42501`. Anon has no execute privilege on any of the 18. Authenticated callers have execute on the 11 admin routines, which check current admin status internally; they have no execute on the seven service routines. Service-role execute is limited to the seven service routines in this list. Administrators use their authenticated JWT for admin operations, not a browser service credential.

| Privilege boundary | Exact callable RPCs |
|---|---|
| Service only (7) | `account_erasure_state`, `begin_account_erasure`, `cleanup_abuse_counters`, `consume_abuse_limit`, `finish_account_erasure`, `get_attempt_grading_items`, `save_graded_attempt` |
| Current administrator (11) | `append_quiz_questions`, `create_quiz_correction`, `delete_quiz_group`, `import_quiz_draft`, `list_student_accounts`, `manage_quiz_edition`, `preview_quiz_group_deletion`, `publish_quiz_draft`, `rename_quiz_group`, `save_quiz_draft`, `transition_student_account` |

The four owner/status RPCs and three trigger-only routines are tested separately. Catalog assertions verify all 36 application routines, their fixed search paths/owners and the migration inventory. Matrix reads distinguish successful public access, own access, foreign-row filtering and explicit authorization failure.

### Speculative-prefetch accounting

Normal Next `<Link>` visibility prefetches on catalog/privacy/category/edition navigation generate the original browser events. Several pages share links, so paths repeat; two concurrent synthetic fixtures can also appear in the public catalog. The collector does not create those original prefetch events. When CDP cannot supply a body, `page.request.get` creates a separate replay; APIRequestContext responses do not re-enter the Page response listener. There is no recursive replay loop. The original 114 were replay requests, not 114 additional unique protected surfaces.

Every collected record is scanned, including duplicated records and all HTTP statuses. A failed ordinary read or replay fails the test. Explicit unauthorized APIs and malformed submissions are scanned separately. Positive controls include a 400 response so success-only filtering cannot silently return. Unique request signatures below use URL, status, prefetch and RSC flags **within each project**, not cookie identity or globally unique content; unique paths are coarser still. Replays are replacements for unavailable bodies in those record counts, and are additional actual HTTP requests. Neither quantity is mislabelled unique coverage.

Final focused command: `PLAYWRIGHT_JSON_OUTPUT_FILE=/tmp/iip53-review-security-e2e-final.json npm run test:local -- e2e security --reporter=list,json` (private report, disposable stack): **15 passed, zero failed/skipped/flaky, 50.81 seconds**. Each project also scans 32 browser artifacts, four explicit HTML and six explicit Flight responses, and proves six positive-control markers are detected.

| Project | Records | Direct bodies | Replays | Prefetch records | Unique paths | Unique request signatures |
|---|---:|---:|---:|---:|---:|---:|
| 360px | 65 | 41 | 24 | 27 | 18 | 40 |
| 390px | 65 | 40 | 25 | 27 | 18 | 40 |
| 768px | 65 | 39 | 26 | 27 | 18 | 40 |
| 1280px | 65 | 42 | 23 | 27 | 18 | 40 |
| Reduced motion, 390px | 63 | 44 | 19 | 25 | 17 | 38 |

Totals: **323 records = 206 direct bodies + 117 replays**; 133 prefetch records. Status totals are 318 × 200 and five × 201. The additional explicit checks total **20 HTML / 30 Flight**. Counts depend on normal scheduling/prefetch visibility and are recorded, not asserted as fixed. No credential or protected fixture value is published. Private same-URL prefetch isolation passes across approved/pending/admin/student sessions, but local tests cannot establish hosted cache behavior or the original unavailable CDP bytes.

### Everyday preservation discrepancy investigated during final review

The implementation-phase and early review comparisons genuinely matched **41/41** tables. A later comparison after the session interruption found **35/41** still identical and six runtime tables changed. The baseline files were retained unchanged; no restoration or replacement baseline was performed.

Read-only investigation found one successful everyday login at **2026-11-06 14:47:13 UTC (15:47:13 Rome)**. Main Auth container logs show `POST /token` status 200 and subsequent `/user` requests with referer port **3000**. Isolated Playwright uses port **3100**, Auth **55421**, database **55422**, fresh signing credentials and randomly provisioned accounts; everyday Auth/database use **55321/55322**. Both new counter rows match the existing everyday signing secret's login/IP HMAC bucket, with one hit in each 60/3600-second window. No secret, bucket hash, account identity or credential is reproduced here. The operator was asked whether they used the everyday app; attribution to a particular person is not inferred from logs.

| Runtime table | Baseline rows | Observed rows | Evidence |
|---|---:|---:|---|
| `auth.audit_log_entries` | 6801 | 6802 | One login action at the timestamp above |
| `auth.sessions` | 3 | 4 | One session created at that login |
| `auth.refresh_tokens` | 6 | 7 | One token created at that login; no token value inspected or published |
| `auth.mfa_amr_claims` | 3 | 4 | Authentication-method row associated with the login |
| `auth.users` | 10 | 10 | One recent sign-in and matching update timestamp; no deleted user |
| `private.abuse_counters` | 0 | 2 | Matching everyday login bucket/windows, one hit each |

This is an explained concurrent operational delta, not evidence that adversarial tests touched everyday data. All public educational/profile/history/approval records, erasure recovery state and all 22 migration rows retain their original complete-row fingerprints; schema, policies and grants remain unchanged. An aggregate hash baseline cannot establish column-by-column equality for unchanged older rows inside a changed Auth table, so no final claim of **41 unchanged fingerprints** is made. The new login/session/counters are preserved without modification. No everyday reset, reseed, erasure, publication, migration or deliberate attack was performed.

The first final-review full gate passed lint/typecheck, **527 units / 407 integrations**, build and 32-artifact scan, then the Codex server restart interrupted its browser phase. No final E2E count/exit code exists for that run; it is not counted as passing acceptance. Its isolated resources were cleaned, and Git remained uncommitted. The fresh complete gate below supersedes it.

### Final-review acceptance evidence

- `npm run typecheck`, `npm run lint` and focused `npm run test:unit -- security-assets` pass; the focused scanner suite is now **13/13**, including four new nested-asset positive controls.
- Strengthened `npm run test:local -- integration security` passes **32/32**, 8.46 seconds. Exact denial/grant assertions, populated delete targets, ownership attacks and persisted historical-row comparisons are included.
- Focused browser selector passes **15/15**, zero skips/failures/flaky cases; the exact command, 50.81-second duration and response metrics are recorded above.
- Fresh unfiltered **`npm run test:local` exits 0**: lint, typecheck, **527/527 units (40 files, 37.65 seconds)**, production build, **32-artifact security scan**, **407/407 integrations (22 files, 181.63 seconds)**, **327 Playwright passes / zero failures / four unchanged intentional Auth skips (331 total, 16.4 minutes)**. Private durable log `/tmp/iip53-final-review-gate.log` and exit-status file record completion and scoped disposable-resource cleanup. Playwright retries remain zero, with no new skips. Corrected failed expectations are recorded as separate runs; the earlier full-gate repetition was required by the server interruption.
- Supplementary **direct-history back-navigation probe: 5/5 pass**, 12.9 seconds, across 360px/390px/768px/1280px/reduced-motion Chromium projects. Display an actual saved private answer; log out through the real API; navigate to privacy and go back; require an observed navigation request to that exact saved-history URL, the established login redirect and no private marker in the resulting DOM. Repeat with another student after real password-authorized erasure. Persisted rows prove the first account/result survives while the erased account/result is absent. No interception replaces these requests. The committed suite's existing back case returns to the account page; this separate review probe supplies direct-history evidence and is **not** added to the 327 full-suite or 15 focused counts. Temporary test source is removed in `finally`; its source/report remain private review evidence outside Git. Reproduction uses the same fixture and `test:local -- e2e security-back-probe --reporter=list,json` while that temporary test is installed.
- First supplementary probe: **5/5 fail** because its new expectation incorrectly required an inline denial at the original URL. Source/trace inspection confirms `HistoryFailure` deliberately redirects unauthorized sessions to `/account/accedi`. Corrected the test expectation to that documented route and strengthened it to require the original history navigation request and login heading, retaining all marker/row assertions. This is another test expectation defect, not a product vulnerability; the failed run/report are retained separately and not counted as passing. No application behavior, assertion deadline or existing skip changed. Local Chromium back-navigation evidence does not establish every browser's back/forward-cache behavior or hosted CDN behavior.
- Repeated negative client-import build probe verifies diagnostics for **all three** protected modules (erasure, grading, authorization); expected compile rejection is asserted before cleanup. The temporary route is removed. Subsequent normal **`npm run build` passes**, with all application routes dynamic; no isolated serving configuration remains. Seven server serving files reference the everyday endpoint; zero browser artifacts reference the isolated endpoint. One isolated URL constant remains only in the pre-existing server-side test-mode allowlist, not as a serving binding.
- Final **`node --env-file=.env.local scripts/security-assets.mjs` passes all 32 browser artifacts**. Independent exact-private-value/candidate scan passes **13 files / 26 browser JS assets / ten executable/declaration/test source hashes**, zero findings; all ten hashes still match the full-gate snapshot. Only documentation changed after that gate. Both temporary probes are absent. No privileged values or synthetic protected markers were found in browser artifacts.
- Final **`npm run db:seed:check`, `npm run db:check`, `git diff --check` and explicit whitespace/newline inspection of all 13 files pass**. Five everyday containers retain IPv4 loopback-only bindings; explicit Docker CLI reads confirm **zero isolated containers and volumes remain**. Both original and review preservation baselines yield the same final **35 matching tables / six explained runtime deltas** above; all **22 migration rows** and the complete schema/policy/grant catalog match. No original baseline was modified and no everyday record was restored or deliberately attacked.
- Final review permits the owner's **one local commit**, message `test: add security and historical integrity regressions`, containing exactly the 13 files below. No application vulnerability requiring a correction was demonstrated. No migration, dependency, authentication system or content lifecycle policy changed. Task **5.3 Complete; 5.4 and 5.5 Not started**. Push, deployment and hosted verification remain unauthorized; CDN/HTTPS/ingress/provider retention and other-browser checks remain pending.

## Changed files

Exactly 13 files; no migration, application behavior, dependency version or privileged grant change:

| Area | Files |
|---|---|
| Documentation | `SECURITY_AUDIT.md`, `IMPLEMENTATION_PLAN.md`, `README.md` |
| Safe test execution | `package.json`, `scripts/test-local.mjs` |
| Production browser scan | `scripts/security-assets.mjs`, `scripts/security-assets.d.mts` |
| Reusable isolated fixtures | `tests/fixtures/security.ts`, `tests/fixtures/security-content.mjs`, `tests/fixtures/security-content.d.mts` |
| Automated regressions | `tests/integration/security.test.ts`, `tests/e2e/security.spec.ts`, `tests/unit/security-assets.test.ts` |
