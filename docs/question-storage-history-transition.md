# Historical-reference transition proposal — S-QS-08C

2026-11-17; inspected repository baseline
`3239e364f4361f5ba186972c87f5d76abc87632d`, clean worktree and index.
**Original planning record; subsequent S-QS-08C implementation approval is recorded below.**
At planning time no database was connected to or inspected live. Findings below describe the
committed schema and effective code, not an assertion about installed environments.
This proposal supplements [historical resolution](question-storage-history.md),
[acceptance](question-storage-acceptance.md) and
[publication](question-storage-publication.md). Earlier preservation requirements
still apply to future results and all educational/account/unrelated records.
The owner exempts only exercise attempts/results already created as test data.

**Current implementation authority:** Owner approved the minimal forward transition
and disposable-only tests in the same session. Preserve existing attempts; cleanup
is unnecessary and not authorized. Final-schema helper packaging and final
educational certification are explicitly excluded and remain activation
prerequisites. Those exclusions supersede implementation steps 1/3/4 below where
they would combine that work with this task. The forward migration installs an
owner-only guarded transition; ordinary replay remains dormant. The test harness
uses only the existing supported pre-07 helper installation order in its scratch
directory, never a replacement final-schema installer or a real-environment mode.

## Current delivered implementation — Complete for disposable review

The owner approved the controlled phase-runner alternative in the same session.
S-QS-08C's scoped implementation and focused checks now pass. This supersedes the
earlier Blocked outcomes below for **owned disposable environments only**. It does
not approve normal-environment installation, final-schema backfill exceptions,
history cleanup, native activation or S-QS-09. Existing failures remain recorded.

**Final owner review / commit boundary (2026-11-21):** The owner authorizes exactly
one `feat: support phased historical storage transition` commit of the ten explicit
S-QS-08C files in IMPLEMENTATION_PLAN.md. Complete source/diff review found no
significant blocker within the owned-disposable scope. Existing passing evidence
is reused; no executable/test changes or test/build reruns were needed. Fresh
checks cover working/staged whitespace, exact ten-name staging, frozen source
bytes and preservation of all 15 unrelated dirty `content/teoria/` files. Those
educational files remain untouched and uncommitted. Earlier no-commit statements
describe previous phases and are superseded only by this narrow approval. No
environment operation, real-data cleanup, native activation, push/deploy or
S-QS-09 follows the commit.

### Delivered files and exact execution order

`scripts/question-storage/phased.ts` supplies `stagePrefix`, `backfillPhase` and
`resumePhases`; the exact `SQS08C_HISTORY=1` selector in `scripts/test-local.mjs`
composes them. There is no normal-target option. The existing `openDisposable`
endpoint/project/Docker binding/synthetic marker/database-owner checks remain
mandatory before a connection; normal LOCAL, hosted and unknown projects reject.
A session advisory lock serializes these phase operations.

1. Freeze a private manifest of the **39** reviewed migration filenames/versions/
   SHA-256 values and original helper hash. Stage only unchanged files through
   **`20261115040000`**, start one synthetic stack and apply its standard seed once.
   Its real Supabase migration ledger ends at that version, **32 entries**, with
   no S-QS-07 publication table. No helper is disguised as a migration.
2. Install unchanged `helpers.sql` atomically at that permitted boundary. Reuse its
   bounded owner-only pages, version reuse, source digest/generation checks and
   checkpoint replay. Independently certify all revisions with the existing
   TypeScript oracle, finalize through the locked SQL parity check, and independently
   reverify ready/count/digest/generation evidence. Compare original data/security
   and ledger before/after; no source rows, published identities, saved grades or
   accounts change. The final fixture has **10 legacy revisions / 288 questions**.
3. Only current complete certification plus unchanged source preservation allows
   staging the suffix. Call the **standard CLI** `migration up --local` against
   the same owned scratch workdir. It applies **`20261116000000` through
   `20261117020000`**, including S-QS-08A, and records **39 entries** in its ordinary
   `supabase_migrations.schema_migrations`. Operator code never writes/repairs that
   table. Verify every earlier ledger row remains exact, full parity/original rows
   still match and effective lifecycle/registry/publication/immutability guard
   bodies match the latest unchanged migration definitions with definer/safe-path
   attributes intact. API EXECUTE on backfill helpers remains denied. Reconnect
   and repeat: a complete ledger must skip the CLI and remain unchanged.
4. Run the focused historical suite. The new forward migration itself installs
   only dormant `private.qs_transition_history_references()`: SECURITY INVOKER,
   owner session/effective identity, empty search path, 5s lock/60s statement limits,
   no API EXECUTE. Explicit disposable invocation checks pinned references/legacy
   parity and FK definitions, adds or reuses the membership FK, validates it and
   only then retires the catalog-discovered legacy question FK in the same
   transaction. Ordinary unprepared replay keeps the original FK. All other
   ownership/revision constraints, RLS/grants and server scoring contracts remain.
5. SQL success gates one isolated production build and existing asset scan, then
   the five selected browser projects. There is no per-project SQL setup, second
   stack/database, early browser/build launch or whole-suite campaign.

The runner is a disposable-only composition, not a future live-target gateway.
Its phase functions may reconnect to the same still-owned unchanged target and
workdir; the test harness deliberately cleans all its owned resources after an
invocation. Actual deployment supervision/target approval/report retention remains
separately scoped. No code needs to authorize published INSERTs after S-QS-08A on
this correctly phased path.

### Tracking, rejection and recovery guarantees

The ordinary Supabase ledger and committed copy checkpoints are the sole applied
state. Private manifests/certificates/baselines are verification evidence, not a
second migration history or phase-success flag. File/helper drift, missing/stale
certificate, noncontiguous/missing/reordered/substituted ledger versions/names,
missing SQL records, wrong source boundary or wrong target fail closed. Unknown
later migrations cannot be silently included because the reviewed final boundary
is pinned. A partially applied prefix must be completed through the standard CLI
with the same reviewed prefix before backfill is eligible; no ledger repair or
manual application stamp is supported.

Tests commit one bounded copy page, return/disconnect and resume through a new
owner connection. Completed work is not duplicated; full rerun is identical.
They interrupt after certified suffix staging but before CLI execution; the ledger
still ends at the prefix, and the next connection safely finishes through the
standard CLI. A partially completed *suffix* is accepted only as an exact tracked
prefix, with fresh independent certification and preservation still valid; otherwise
stop. Lost acknowledgments require ledger/checkpoint inspection. Never proceed on
an incomplete backfill, rewind 08A, overwrite immutable rows or reinstall obsolete
guards. Reports/checkpoints must be kept private; owner credentials never enter
the application. The successful test harness removes scratch evidence with its
workdir, so raw per-revision receipts are not retained after these successful runs;
the actual deployment wrapper must archive them before cleanup. No missing raw
artifact is described as currently available.

### Actual acceptance evidence

Final command:

```sh
SQS08C_HISTORY=1 node scripts/test-local.mjs e2e question-storage-history-transition --workers=1
```

Final project `iip-tests-a9f8904e17a1`, exit **0**:

| Check | Actual outcome |
|---|---|
| Phase runner | **4/4**: exact stopping point, target/ledger/order denials, interrupted-page resume and idempotence, independent full certification, stale evidence/manifest rejection, safe interruption before suffix CLI. Standard CLI resume and completed-ledger no-op then verified by outer runner. |
| Historical integration | **11/11**: missing-reference atomic rejection; populated transition rollback; validated membership FK before legacy-FK retirement; original rows/security exact and repeat safe; native both-format complete/partial/blank save, replay/concurrency/conflict; actual authenticated second-session retrieval and cross-user denial; original grades/keys through new-key publication/recovery/withdrawal/archive; protected membership INSERT/UPDATE and version/key mutation refusal; valid account states/unverified/admin and forged proof/grade/identity denials; guest unsaved; synthetic account erasure and intended group cleanup preserve unrelated results/content. |
| Browser | **5/5**, 22.7s, zero failures/skips: 360/390/768/1280 and reduced motion. Real HTTP start→server grade/save→separate login/browser context→saved result, then another approved user's denial. Native publication has no legacy question rows; original raw typed responses/options persist. HTML/start payloads exclude keys/internal version UUIDs before submission. Italian/labels/focus, 16px input, 44px controls and overflow checks pass; phone/desktop screenshots reviewed. |
| Build/secrecy | Isolated build/type compilation and **36-artifact** asset scan pass. Next.js vulnerability warning remains and is not remediated. |

New isolated safety units:
`npm run test:unit -- tests/unit/question-storage-phased-runner.test.ts` **4/4**, exit 0.
Prior unchanged saved-attempt/history units **32/32** are reused, not rerun or
counted as new. `npm run typecheck`, `node --check scripts/test-local.mjs`,
`git diff --check`, and scoped ESLint of the phased module/runner, two integrations,
shared fixture, browser and safety-unit files pass. `git diff --exit-code --
supabase/migrations` confirms every **tracked** migration remains unchanged; the
new historical-operation installer is the only new migration. No scorer, runtime
application code, UI, dependency, grant or existing helper/guard was changed.

Failed iterations remain failures and are not summed into passing coverage:
initial sandbox startup (`9dc7db613de1`) ran no tests; the first real prefix run
(`d1eda8bb7a0a`) passed 3/4 and exposed a negative-test error-text expectation,
corrected without weakening the boundary check. The isolated safety-unit file
initially loaded a file URL under jsdom (0 tests); Node environment passed 4/4.
The next real run (`bb380b23f0d3`) passed runner 4/4 and history 9/10: its fixture
tried invalid approved→pending/rejected transitions. Corrected to separate valid
pending/rejected users plus legitimate suspension/reactivation. Selected rerun:

```sh
SQS08C_HISTORY=1 node scripts/test-local.mjs integration tests/integration/question-storage-history-transition.test.ts -t 'preserves default-deny'
```

`de9fb7b6451d`: **1/1**, nine then-existing cases filtered out, no build. The later
`9856d8e5c1c5` run passed runner 4/4 and history 11/11, but Next.js stopped the build
at its advisory before browsers. The same-command final retry passed all gates.
A test-only BigInt literal/target mismatch was fixed before successful typecheck;
the browser helper sends only its actual email/password DTO. No security or
product behavior was changed to make a test pass. Repeated initialization was
required by failure cleanup and the framework stop; no volume benchmark or broad
suite was run.

### Remaining activation prerequisites and final boundary

No final-schema backfill exception is needed for the tested fresh chronological
path. It **does not establish** that the unknown current LOCAL or hosted state
can use that path: a database already beyond 08A with missing companions requires
separately reviewed final-schema authorization, never guard rollback or attempt
deletion. Future S-QS-09 must approve its real-target gateway and exact deployment
package/manifest, inspect installed ledger/catalog/companions, retain private
certificates/backups, maintain source/lifecycle/attempt-writer freeze and old-writer
fencing, verify actual RPC/schema cache/compatible release/forward recovery, and
meet remaining S-QS-08 functional/security/resource/provider/headroom requirements.
No capacity/hosted/physical-device/full assistive-technology certification follows
from these small checks. The Next.js advisory remains a separate release-security
concern and no dependency update was authorized/performed.

All six run IDs have zero remaining matching containers/volumes; exact label and
volume-name inspection shows only unrelated/main volumes retained. No everyday
LOCAL/staging/production connection or mutation occurred. Existing real attempts,
educational content and accounts are untouched; no historical cleanup was needed.
All deletions/changes in tests were explicitly synthetic lifecycle/erasure fixtures
inside the disposable stack. No real conjugation import, normal native activation,
staging/commit/push/deployment or S-QS-09. Combined Git state: **2 modified tracked
files / 8 new files, empty index**. Stop for owner review.

## Earlier implementation and investigation history

### Phased approval: deployment-sequencing preflight stop (2026-11-17)

The owner subsequently approved chronological disposable preparation, forward
replay and renewed historical acceptance **conditional on reproducing the phase
boundary during S-QS-09**. Static inspection of the actual runner and installed
CLI establishes a missing deployment mechanism. Per that explicit stop condition,
no chronological fixture change, migration/helper/security change or runtime test
is implemented/executed in this follow-up. S-QS-08C remains Blocked, not Complete.

**What the current tooling actually supports:**

- `scripts/test-local.mjs` copies the complete migration directory and seed into
  one scratch workdir, then calls `supabase start`. Migration and seed are enabled
  in `supabase/config.toml`; the existing helper-only scratch migration runs
  before 07, but fixture seed/backfill still happens after the complete chain.
  The corrected once-only integration stage prevents repeated setup, not this
  ordering problem.
- `scripts/local-supabase.mjs` wraps start/reset/stop/check. It has no forward
  migration phase, backfill pause, target-version assertion or certification gate.
  `scripts/dev-local.mjs` explicitly supervises existing services without migration
  or seed; it is not an installation orchestrator. Reset is destructive and cannot
  be used to create a phase boundary on populated LOCAL.
- The documented normal installation command is `supabase migration up --local`,
  historically guarded by verifying that only the intended migrations were pending
  (README's impersonal installation procedure). With the current repository it
  cannot be assumed to stop before 07/08A when later files are also pending.
- Inspected installed CLI help (`v2.122.0`): `migration up` applies pending files
  and exposes no target-version/stop-after/backfill-hook option. Global `--version`
  displays the CLI version; it is **not** a migration cutoff. `db push` likewise
  lacks a cutoff (its dry-run is inspection, not a pause); `start` has no phase
  option. `--include-all` is not a cutoff and must not be used as a workaround.
  `--workdir` allows a separately prepared migration directory, but no reviewed
  artifact currently constructs/verifies a safe immutable prefix or resumes its
  real migration ledger across phases.
- The existing backfill CLI's `openDisposable` permits only an owner-verified
  `iip-tests-<12 hex>` database on 55422 with the synthetic marker. It deliberately
  refuses everyday LOCAL 55322 and hosted targets. Its reusable SQL/certification
  contracts do not constitute an approved real-environment adapter. Do not remove
  its guards or call around them to manufacture deployment support.

Therefore **the standard current full-directory execution cannot safely reproduce
the pause as it stands**. This is a tooling/approval prerequisite, not a reason to
weaken S-QS-08A or change migration history. It would be misleading to accept a
hand-replayed synthetic fixture as a validated future deployment procedure.

**Smallest proposed alternative, requiring separate owner approval:** Package a
manifest-controlled phased operator wrapper around the unchanged CLI and existing
owner-only backfill/certifier. Use a private staging workdir containing byte-exact
reviewed migration files; never move/rename/edit committed files or fake/repair
ledger entries. Keep existing disposable endpoint refusals intact; any real-target
adapter must have its own reviewed explicit environment/owner allowlist, approval
manifest and credential handling. No owner credential enters application code.
No such wrapper, real-target adapter or security-sensitive SQL is authored here.

The proposed reproducible sequence has these exact boundaries:

| Phase | Immutable boundary and required gate |
|---|---|
| P0 — inspect/freeze | Explicit target identity/owner/version and real ledger/schema inventory; compare all applied versions and installed definitions against approved source hashes. Protected restorable backup and complete content/history/account/admin/security fingerprints; compatible server/RPC/cache inventory. Freeze/drain content/import/publication/lifecycle and attempt writers across all phases. No reset, seed, migration repair, automatic catch-up or native activation. |
| P1 — legacy-compatible prefix | A staging manifest contains every already-applied source file plus only approved pending files through **`20261115040000_incremental_question_administration.sql`** (S-QS-06). Foundation **`20261115010000`** must be present. **`20261116000000_generation_bound_publication.sql`** and every later file are absent from this phase manifest. Verify ledger reaches that exact expected prefix and `private.publication_receipts` is absent before installing the old helper artifact. |
| P2 — owner-only backfill | Atomically install the existing reviewed `helpers.sql`; verify owner, helper EXECUTE revocations, effective source-match guards, unchanged RLS/grants and byte fingerprints. Use existing bounded page/checkpoint/digest/generation logic to copy every retained legacy revision including source-derived memberships/keys/declarations, with no source edit/backend switch/history deletion. Run independent all-revision certification and locked SQL parity/finalization; require complete zero differences, matching source digest/generation/count, original-data preservation and zero saved-answer anti-joins. A completed copy alone does not pass this gate. |
| P3 — remaining forward chain | Only after P2 passes, extend the same reviewed manifest with the exact approved suffix starting at **`20261116000000`**, including **`20261116010000`**, lifecycle **`20261116020000`**, transport **`20261116030000`**, document **`20261117000000`**, attestation **`20261117010000`** and draft historical-operation installer **`20261117020000`**. The last file remains uncommitted/unaccepted; it is not currently deployable authorization. Inspect the actual approved suffix at execution time; never silently include newer files. Verify ledger, source/companion preservation, effective lifecycle/publication guards, role denials and original-result resolution. From here missing published companions must not be inserted through old helpers. |
| P4 — historical transition | Separately approved owner invocation of the dormant operation: inspect existing FKs, validate membership FK and only then retire the legacy-question FK atomically, with saved-reference/group/owner and original-grade checks. Keep ordinary lifecycle protection fully effective. This phase is **not executed or validated by this follow-up**. Resume native saved-attempt/second-session/isolation acceptance only after the phased prerequisite is proven in disposable resources. No native-backend activation follows automatically. |

P1 intentionally pauses **before 07**, earlier than the final 08A deadline, because
the existing installer expressly refuses after 07. An alternative pause immediately
before 08A is safe only when previously installed helper/guard definitions are
already verified; it is not a general installer path. All pages retain 500-row/
512-KiB ordinary bounds and the existing one-item exception, 5s locks/60s statements;
the 15s historical save/read limits remain unchanged.

**Failure, restart and recovery contract:** Before each phase, recheck exact target,
ledger prefix, installed definitions, preservation and maintenance freeze. A failed
DDL/page transaction rolls back its own work; already committed earlier migrations/
pages remain installed. If migration acknowledgment is lost, inspect its ledger and
schema before retrying; never stamp success manually. An unchanged page restarts
through the existing generation/checkpoint replay path without duplicate versions
or memberships; complete ready legacy copies are parity-checked no-ops. Private
reports are unique mode-0600 artifacts, not overwritten. Source drift, conflicting
companions, unexpected ledger entries, missing certification or stale approval
stops before P3/P4. Partial legacy copies must be completed/certified under the
earlier guard before proceeding; do not apply 08A over unresolved copies and then
try to resume missing published inserts.

Across a process restart, keep writers frozen and recover from the committed ledger,
checkpoints and original preservation baseline, not by replaying every phase
blindly. After 08A, do not reinstall old helper guards or rewind migrations; if new
companions are needed, stop for separately reviewed final-schema authorization.
After any native saves, recovery requires a compatible forward build and the
membership reference model; do not restore the legacy FK unless its anti-join is
zero and a separate recovery operation is approved. Whole-database restore is an
explicit exceptional recovery decision, not the default restart policy.

**Applicability to an existing populated LOCAL:** No live connection was made, so
its current ledger, helpers and companion completeness are **unknown**. A populated
database still before 07 can in principle use P1/P2 without resetting/reseeding,
after the proposed wrapper/adapter and environment-specific operation are reviewed
and rehearsed. A database between 07 and 08A can use existing exact helpers if
already installed and still effective; if absent, the old installer must refuse.
A database already at/after 08A cannot replay earlier phases in place: if complete
certified companions already exist, verify them and review the remaining path; if
missing, the chronological procedure cannot repair that state. That case needs
separately approved final-schema helper/backfill authorization. Do not assume a
particular case from past ledger counts, delete attempts, roll back security DDL
or reset/rebuild LOCAL to make the sequence fit. Hosted targets require the same
actual inventory plus their separate installation/deployment approval.

**Current approval gate and evidence:** Approve the smallest phase-wrapper/manifest
and target-adapter proposal, or separately scope final-schema backfill authorization
if the intended environment has already crossed the boundary. Neither exists as a
validated operational artifact today. Then rehearse the same orchestration on one
small populated disposable database before runtime historical acceptance. Existing
snapshot/once-only-setup/persistence assertions stay intact. No SQL/integration or
five-project browser test is rerun while this deployment gate is unresolved; the
earlier 32 units/type/lint/build/secrecy evidence is reused only within its recorded
scope. Native save, cross-session isolation, original-grade and FK-retirement results
remain unproven. Final content certification, final-schema packaging where needed,
broader S-QS-08 acceptance and provider/backup/headroom/RPC/writer-fence/forward-recovery
requirements still block S-QS-09. The Next.js advisory remains separate; dependencies
were not changed.

Only the plan/report are edited in this follow-up. Installed CLI **help only** was
read; the first help attempt failed on a sandboxed telemetry-file write, then the
same help commands succeeded with tool approval. No database/service command or
remote migration dry-run was invoked. `git diff --check` passes. No record cleanup,
guard/privilege/FK change, real data access, native activation, real conjugation
import, stage/commit/push/deploy or S-QS-09 execution occurred. Combined Git state
remains two modified tracked files/five new files with an empty index. Stop for
owner review of the deployment-sequencing alternative.

### Follow-up diagnosis and isolated fixture corrections (2026-11-17)

**Investigation complete; S-QS-08C implementation remains Blocked.** The owner
authorized static investigation and isolated test-fixture corrections only.
Existing failure traces and committed SQL are sufficient; this follow-up starts
no database/container, executes no migration/backfill/FK operation and reruns no
build/browser/integration/unit suite. The prior 32 passing unit checks remain
reused evidence, not new results. Earlier execution details below remain intact.

**Exact rejection path:** `copyLegacy → copyRevision → copyBatch` invokes
`select private.qs_bf_page($1,$2,$3,$4,$5)` (`tool.ts:45–52`). That owner-invoker
helper enters `private.qs_bf_batch`; after reading the legacy source and creating
or reusing its matching immutable version/key, the first missing question
membership takes this statement (`helpers.sql:279–283`):

```sql
insert into private.revision_question_memberships
  (revision_id,edition_id,question_id,version_id,type,position,
   category,verb,tense,polarity,person,pronoun_variant,subtopic)
values (target,source.edition_id,item.question_id,version,item.type,item.position,
        item.metadata->>'category',item.metadata->>'verb',item.metadata->>'tense',
        item.metadata->>'polarity',item.metadata->>'person',
        item.metadata->>'pronounVariant',item.metadata->>'subtopic');
```

The foundation's `qs_child_guard` BEFORE ROW trigger is attached to memberships
and both filter-declaration tables (`20261115010000…:576–580`). Its effective
function body is the S-QS-08A replacement (`20261116020000…:155–167`): after
source-idle and revision-lock checks, a published target raises the recorded
`23514 / Contenuto della revisione pubblicata immutabile`. This is the published
branch, not the distinct active-source-copy `55006` branch, not RLS denial, not an
FK failure and not execution of the new historical-transition function. Declaration
INSERTs would encounter the same protection later; the question-membership INSERT
comes first on this path. A failed page statement rolls back that page's registry,
version/key and membership writes together; earlier committed pages/revisions are
not implicitly rolled back.

**Invariant and authorization:** The guard preserves the immutable published
membership/declaration set and its group/ID/version identity, alongside source-copy
stability and controlled lifecycle deletion. Database ownership is not a general
published-write exception. `qs_bf_page` and `qs_bf_batch` check `qs_bf_owner()`:
session user must own `private.revision_storage`, with role `none` or that owner.
The helper installer revokes every `qs_bf_*` function from PUBLIC/anon/authenticated/
service_role and verifies function ownership. The recorded path reached the child
trigger after those owner checks, source digest/checkpoint checks and version
construction; thus owner authorization was established. No missing grant should
be added. In the final guard, `qs_bf_source_match` is never consulted for this
INSERT, even when it would match.

**Order and contract compatibility:** The scratch helper migration
`20261115235959_history_fixture_helpers.sql` is installed before S-QS-07, correctly
respecting the old installer's post-07 refusal. That installer provides the
already-approved narrow exception `INSERT AND qs_bf_source_match(...)`: only an
owner, legacy/copying registry and exact source-derived membership/declaration
may populate a published revision. S-QS-07 replaces the registry guard while
retaining owner-only legacy readiness/parity checks. S-QS-08A then replaces the
child guard without that INSERT exception. Ordinary seed and the main test's
`copyLegacy` run only **after the entire chain**, so the early installer does not
establish a final-schema backfill path. Reinstalling it later would both violate
its refusal and restore obsolete guards; it is not a solution.

The backfill reads legacy questions/keys and published revision headers; it does
not UPDATE/DELETE those educational rows or existing immutable versions/memberships.
It creates/reuses immutable versions and keys, adds missing exact memberships and
normalized declarations, and advances private registry checkpoints/parity evidence.
It is therefore more than a SELECT, even though it preserves source content.
An already approved pre-08A trusted operation exists; no committed final-schema
INSERT authorization exists. S-QS-08A's retained legacy **readiness attestation**
branch is not membership-creation authorization. Its `lifecycle_intents` supports
only delete/unpublish/archive; neither that intent nor a new draft copy may be
repurposed to add references to an old published revision.

The draft S-QS-08C migration does not replace/call `qs_child_guard` or perform
membership backfill: it locks/reads existing references and performs guarded FK
DDL. There is no direct guard override in that migration. Its test prerequisite
incorrectly assumed early helper installation permitted late backfill. The new
membership FK must still coexist with S-QS-08A's existing answer→attempt deletion
before companion deletion; that is statically consistent but runtime acceptance
remains unproven. This is a missing composition/prerequisite contract, not evidence
that the lifecycle guard should permit ordinary published mutations. Deleting
attempts would not change the rejected membership INSERT.

**Smallest recommended correction, proposed only:** For the synthetic chronological
rehearsal, prepare legacy source/history and populate/independently certify its
companions with the unchanged approved helpers **before S-QS-08A**, then replay the
remaining committed migration bytes in order. The final-schema tests should read
those ready references, not create missing published companions afterward. An
already-ready `qs_bf_batch` only asserts parity/returns (lines 261–263). Keep the
same runner-owned stack and ordinary application credentials; arrange the scoped
test bootstrap so source seed runs once, not twice. Compare source rows, saved
history, published memberships and all effective lifecycle guards across forward
replay. This fixture-order change has not been implemented or executed here and
needs owner approval of the revised rehearsal. It requires no new production
migration, helper authorization, guard replacement or grant.

Final-schema backfill for a real environment is a **separate prerequisite**, not
proved by chronological tests. If the owner later requires insertion of missing
companions after S-QS-08A, approve a separate final-schema helper/forward-migration
contract first. The minimum security contract would be:

- Reuse owner-only `qs_bf_page`/batch, exact source reconstruction/parity and
  generation/digest checks; immutable source freeze and existing family→group→revision
  locks, source-idle checks, bounded pages and finite deadlines remain mandatory.
- Permit only missing source-equal INSERTs into memberships/filter definitions/
  values for the selected `legacy/copying` revision. Never UPDATE/DELETE published
  references/content, repoint a version, switch backend or mark partial content ready.
- If authority must be restricted to the checked page entry point, use a private
  default-deny, owner-only transient page intent bound to transaction ID, revision/
  group, source digest, request generation and exact page/phase bounds. The entry
  point establishes it after locked checks; the child guard also requires the
  existing exact source-match predicate. Remove intent on success; exceptions roll
  it back. No GUC, client claim, API-role privilege or permanent enable flag grants
  authority; absence/stale/foreign/replayed intent fails closed.
- A new forward migration must compose this narrowly reviewed branch with the
  effective S-QS-08A lifecycle function, preserving all other branches, dimensional
  checks and statement invalidation/registry/publication hooks. Do not replay the
  obsolete installer, change committed migration bytes, skip triggers or expose
  keys. Registry readiness still requires full independent parity, separately from
  any new-content publication certification.

This is a proposal for separate review, not an implemented authorization mechanism
or a requirement to add an intent table to S-QS-08C. The simpler chronological
fixture route is recommended for this task; final-schema packaging stays deferred.

**Independent test findings and corrections made:**

1. `qs_lifecycle_digest` is a real aggregate created by S-QS-08A (`…:54–56`).
   Aggregates have `pg_proc` rows, but `pg_get_functiondef` rejects them. The new
   snapshot now conditionally calls that function only for nonaggregates and also
   captures complete `pg_proc` attributes and `pg_aggregate` metadata. Aggregate
   preservation is retained rather than omitted. This failure is independent of
   backfill: it also blocked the secondary forward database after its earlier
   backfill/replay had already completed.
2. The earlier run did **not** start five Supabase stacks. There were three
   top-level runner attempts (sandbox startup failure, security-advisory build
   stop, actual test run). Inside the actual stack, each of five Playwright project
   hooks saw the absent success fixture and spawned the same integration suite,
   recreating its secondary database and Auth fixtures. Those repetitions were a
   separate orchestration defect. The scoped runner now invokes integration once,
   before build/browser execution, and propagates its failure to normal cleanup.
   Browser beforeAll only checks that fixture exists and never launches a suite.
3. All five browser cases failed in that common beforeAll; their journey/assertions
   did not execute. They are downstream failures, not five diagnosed UI regressions.
4. The previously passing lifecycle case could use a failed save and still find
   zero child rows after deletion. `saveNative` now requires `persistence='saved'`
   before returning, so that case cannot pass vacuously. No assertion was weakened.

These are test-only corrections. The production migration, helpers and lifecycle
guards are unchanged during this investigation. They remove independent fixture
defects but **do not resolve** the late-backfill blocker.

**Verification and next approval gate:** Scoped ESLint on the four affected
test/harness paths, `node --check scripts/test-local.mjs` and `npm run typecheck`
all pass (exit 0); `git diff --check` passes. **0 runtime tests run** in this
investigation. No disposable fixture is necessary to re-prove the exact rejection
already shown by source and prior traces; no new native-save/FK/history/RLS pass
is claimed. Snapshot SQL and runner fail-fast behavior still need focused runtime
verification later. No dependency update; the Next.js advisory remains a separate
release-security concern.

After owner approval, the smallest next check is one tiny chronological disposable
fixture (two both-format questions, one pre-existing legacy saved attempt), existing
helper/parity setup before S-QS-08A and exact forward preservation afterward. Verify
snapshot aggregate capture, owner/role denials and that late unapproved published
INSERTs still reject, with **no FK retirement** in this diagnostic check. Confirm
the runner stops once on injected setup failure without starting a build/browser
process. Only after that prerequisite passes, and renewed approval covers the
previously stopped transition, run the selected native-save/cross-session/FK checks;
start with one HTTP/browser case, not a matrix. Do not combine final-schema helper
work or actual environment activation with that rehearsal.

Owner decisions: approve the fixture-only chronological correction/rehearsal, or
separately scope final-schema backfill authorization first. No lifecycle-security
change, FK retirement, cleanup, native activation or real-environment access is
authorized now. No historical/educational/account data was deleted or modified in
this follow-up, and everyday LOCAL/staging/production remain untouched. Git scope
remains two modified tracked files and five new files, empty index, no commit/push/
deploy. S-QS-09 remains unstarted.

The draft forward migration
`supabase/migrations/20261117020000_historical_reference_transition.sql` installs
`private.qs_transition_history_references()`. It does not execute a cutover during
normal replay. The operation is owner-only SECURITY INVOKER with no API EXECUTE,
finite source/history locks, saved-reference checks, exact FK-definition checks,
add/validate-before-retire ordering and atomic rollback. It deletes no rows and
changes no grading/server/history signatures, RLS, content or native-backend gate.
It is **not validated for operational use** and must not be installed elsewhere.

The synthetic rehearsal discovered that the supported helpers-before-07 ordering
alone is insufficient after S-QS-08A. The effective `private.qs_child_guard` in
`20261116020000_companion_lifecycle.sql:155–167` rejects every insert into a
published revision, including the legacy backfill source-match inserts permitted
by the earlier helper guard. `copyLegacy → qs_bf_page` therefore fails with
`23514 / Contenuto della revisione pubblicata immutabile`. The owner explicitly
required stopping on unexpected integrity conflicts. No guard/constraint bypass,
cleanup, final-schema helper packaging or further implementation was attempted.

Separately, the new snapshot helper incorrectly requests `pg_get_functiondef`
for the `qs_lifecycle_digest` aggregate. Initial/secondary preservation tests fail
before reaching transition assertions. Native fixtures are never established,
causing cascading failures; the passing lock/lifecycle case does not assert a
successful save and is not native-history evidence. The migration function was
installed in disposable replay, but successful membership FK validation, legacy
FK retirement, original-result and cross-session/isolation acceptance remain
**unproven**, not passed.

Actual commands/results:

- `npm run test:unit -- tests/unit/saved-attempts.test.tsx tests/unit/history.test.tsx`:
  **32/32 pass**, exit 0. These are unchanged-contract regressions.
- `npm run typecheck`: exit 0 after a test-hook overload correction. Scoped ESLint
  of the four new/modified TS/JS test/harness paths passed before the later
  snapshot-constraint query addition. Final disposable build type compilation
  and the existing **36-artifact** asset-secrecy scan pass.
- `SQS08C_HISTORY=1 node scripts/test-local.mjs e2e question-storage-history-transition --workers=1`:
  initial sandbox startup failed before tests; escalated run stopped at the
  framework security advisory before tests; next run built/scanned but **all
  five browser projects failed in setup**, exit 1. The beforeAll hook mistakenly
  reran the failed integration suite for each project: **9 failed/1 passed per
  invocation, five invocations**, not distinct coverage. No browser journey
  reached its assertions. Attempted interruption was sandbox-blocked and the
  runner finished before the escalated interrupt. Move integration setup to a
  once-only fail-fast runner phase before a future approved rerun.

Next.js 16.4.3 reported a known vulnerability, including on the successful retry;
dependencies remain unchanged and this is not security remediation. No full
suite, benchmark or unaffected scoring/Auth campaign was run.

The successful runners cleaned their own stacks. Exact-project container and
labeled-volume checks show none for `iip-tests-31c165537500`,
`iip-tests-5d07de64a1a9` and `iip-tests-32ade4b43e7e`. Everyday LOCAL, staging and
production were never connected to or modified. No existing history cleanup,
real content import, real native activation, staging/commit/push/deploy or
S-QS-09 occurred. Full preservation assertions remain blocked by the test helper
failure; absence of a live connection is not presented as a live hash audit.

Owner review is required for the fixture prerequisite: potentially prepare and
certify tiny synthetic legacy content before applying the later lifecycle
migration, then replay forward, without modifying effective guards or taking on
excluded final-schema packaging. Also correct the snapshot/orchestration defects
before another scoped run. These corrections are identified, not implemented
after the stop. Final content certification, final-schema helper packaging,
remaining S-QS-08 acceptance and S-QS-09 stay separate. HT-01–06 are not complete.

## Recommendation and scope

Keep the existing tables, RPC signatures, signed context and logical question IDs.
Add and validate the existing proposed membership FK, then retire only the legacy
question FK in a guarded, separately approved operation. A saved answer pins
`(revision_id, question_id)` to an immutable membership and hence its exact native
`version_id`. A redundant version column, answer snapshot table, polymorphic
reference or legacy mirror is unnecessary.

An approved empty-history start removes the obligation to preserve or migrate old
test results. **It does not materially simplify the FK design or eliminate content
backfill/parity work.** Existing code needs no attempt-row transformation even if
history is retained: the same reference pair already exists. Cleanup is therefore
optional, not a technical prerequisite. Prefer the empty-history route if the
owner wants a clean test baseline, but do not spend effort building a historical
ETL or require deletion to make the implementation pass. Both retained-history
and empty-history rehearsals can use tiny fixtures.

## Inspected contracts and dependencies

| Contract | Effective source and consequence |
|---|---|
| `public.attempts` | `20261028000000_minimal_schema.sql`: UUID PK; `user_id → profiles.id ON DELETE CASCADE`; `(edition_id, revision_id) → edition_revisions(edition_id, id) NO ACTION`; unique `(id, revision_id)`; filters/timestamps/item and correct counts. `attempt_published_revision` rejects nonpublished references. |
| `public.attempt_answers` | Same migration: PK `(attempt_id, question_id)`, unique attempt position; `(attempt_id, revision_id) → attempts(id, revision_id) ON DELETE CASCADE`; **blocking** `(revision_id, question_id) → public.revision_questions(revision_id, question_id) NO ACTION`. Stores raw response, correctness and option order. Discover the generated constraint name from the catalog; never guess/truncate it. |
| Native reference chain | `20261115010000_question_storage_foundation.sql`: membership PK `(revision_id, question_id)`; composite group/revision FK to `private.revision_storage`; composite group/version FK to `private.question_versions`; matching protected `question_version_keys`. Guards check logical ID/type/group, key completeness and immutable content. Published memberships cannot be repointed. |
| Proposed replacement FK | `scripts/question-storage/historical-references.sql`: named `attempt_answers_membership_fk`, same reference pair → private membership PK, default `NO ACTION`, initially `NOT VALID`. It is **not installed by ordinary migration replay**. No attempt/answer `version_id` column currently exists. |
| Trusted grading/save/detail | Effective definitions in `20261115020000_historical_question_resolution.sql`: `get_attempt_grading_items`, `save_graded_attempt`, `get_my_attempt` use private `qs_attempt_items`/`qs_version_attempt_items`. Older migrations are superseded. Versions require ready, published, complete exact references; never use today's pointer or fall back to legacy. |
| Server identity and scoring | `lib/attempts/{envelope,submit,persistence}.ts`: verify HMAC/session/expiry and exact selected IDs/options; server scorer uses pinned protected keys. Eligible learner ID is signed at issuance and matched to current verified identity at submission. SQL save rechecks approved student, verified Auth identity and erasure exclusion under profile→Auth locks. |
| History and RLS | `20261028010000_rls_foundation.sql`, `20261104000000_learner_history.sql`, effective approval helper in `20261104020000_account_erasure.sql`: own attempts/answers SELECT requires approved verified learner and `auth.uid()` ownership; no client history writes, including admins. Detail/list/progress RPCs independently enforce ownership; detail returns stored correctness/counts plus original content. `lib/history/queries.ts` checks consistency without regrading. |
| Privileged boundary | Save and grading EXECUTE are service-only; service role has no direct application-table grants. SQL save accepts trusted server correctness rather than independently implementing the TS scorer. Preserve this composition: never expose the RPC through a client-score/account-ID forwarding route. History uses the authenticated user's client, not a privileged generic read. |
| Other dependencies | Repository migrations declare only `attempt_answers` as an inbound FK to attempts, and no inbound FK to answers. Group deletion/lifecycle impact hashes and deletion order use both tables (`20261031000000`, `20261031010000`, `20261116020000`). Erasure cascades profile→attempt→answer. List/progress aggregate these rows; no separate saved-result table exists. Abuse counters and erasure requests are not exercise-result rows and must be retained. |

Catalog inspection must also discover environment-only FKs, triggers, views,
functions and external consumers before any real cleanup. Source search cannot
prove their absence. Stop on unexpected dependencies rather than extending deletion.
Do not invoke group deletion or account erasure to clean exercise history: both
delete records outside this authorization.

## Minimum implementation and transition order

1. Prepare a final-schema-compatible **owner-only helper installer** for the
   existing backfill/certification functions. The current `helpers.sql` refuses
   when `private.publication_receipts` exists and contains an older registry-guard
   replacement. Do not remove that refusal or run the old installer on the final
   schema. Reuse reviewed helper bodies with an explicit allowlist, preserve the
   effective S-QS-07+ guards/ACL/RLS/deadlines and verify forward preservation.
   S-QS-07 already supports owner-only legacy parity attestation when these
   helpers exist. If further production guard changes are necessary, stop for
   separate review. This packaging gap remains even with zero attempts.
2. Prepare a separate guarded owner operation for add/validate/retire, extending
   the S-QS-04 checks without changing its old add/validate contract silently.
   Keep data-dependent FK cutover outside automatic migration replay; unpopulated
   fresh replay/seed and ordinary legacy saves must continue to work. No ordinary
   migration may blindly drop the old FK or add the new one before backfill.
   Installation DDL must be repository-owned, explicit and auditable.
3. In an eventual approved maintenance window: install compatible server/resolver
   release and verify actual RPC signatures/schema cache; freeze content,
   publication, lifecycle and attempt writes, drain in-flight saves. Populate and
   independently certify retained legacy revision companions using existing
   bounded tooling. Require complete all-revision inventory/generations/digests,
   exact content/key parity and source freeze, not merely empty answer anti-joins.
   Old signed guest contexts still reference retained published revisions.
4. If separately approved, clean only the frozen test-attempt manifest below.
   Recheck preservation and references. Add the membership FK while the legacy
   FK remains; validate it and inspect exact definition/actions/`convalidated`.
   Every future insert is checked even during `NOT VALID`. Empty history makes
   validation cheap, not optional. Require no missing membership/version/key or
   mismatched group/ID/type references.
5. Retire exactly the inspected legacy question FK in a short transaction only
   after the validated replacement, locked rechecks and explicit FK-retirement
   approval. Retain answer→attempt, attempt→revision and user→profile FKs,
   every PK/unique/CHECK, published guards, content/key FKs, triggers and RLS.
   Never use `CASCADE` DDL or disable constraints/triggers/RLS. Verify postcondition
   catalogs and preservation before releasing maintenance.
6. Rehearse native save and original-result retrieval on synthetic resources.
   No production TypeScript, scorer, envelope or DTO change is expected: existing
   dual-backend resolution is already present. Change server code only for a
   demonstrated focused failure within this contract; broader fixes return for
   approval. No new database grants or RLS policies are expected.

Keep 5s lock waits, 60s per DDL/maintenance statement and existing 15s save/read
limits. Acquire the established source/lifecycle/membership freeze locks before
attempt/answer locks, preserving the existing group/revision and profile→Auth
orders; capture the exact lock list in implementation and test contention. Hold
the external freeze across separately committed add/validate/retire phases.

## Legacy/native behavior at activation

Before transition, retain pre-registry/copying legacy dispatch and ordinary fresh
replay. During the frozen transition all retained legacy content receives certified
companions. After retirement, **every saved answer, legacy or native, requires a
membership**. Existing legacy published snapshots may still resolve legacy content
with certified parity; native publications resolve immutable versions directly.
Both use the same saved-answer FK. Do not mirror native questions into legacy rows.

Activation must prevent any unbackfilled legacy revision from becoming newly
savable: fence old writers and route subsequent publication/correction to the
certified native path, or provide separately reviewed synchronous companion
certification before permitting a legacy publication. This proposal chooses the
former, simpler activation prerequisite. New unregistered legacy saves fail closed
after FK retirement; that failure is a safety net, **not accepted functional parity**.
Do not release activation while normal workflows can create that state. Rehearse
retained legacy saves/old guest contexts and native saves together. S-QS-09 owns
actual cutover/fencing and remains unstarted.

A key correction creates a new version/membership in a new published revision.
Original saved answers keep their old pair, keys, prompt/options/order, raw text,
correctness and aggregate grade; history never regrades. New attempts use the new
publication. Guest attempts remain signed and unsaved, including those issued
before publication changes. A guest attempt is not retroactively attached to a user.

## Optional cleanup: exact scope, safeguards and recovery

The proposed deletion set is **all rows in `public.attempts` explicitly captured
and approved in a frozen pre-transition manifest**, and exactly their child rows
in `public.attempt_answers`. Capture IDs, row counts and full-row fingerprints;
classify them as the owner's pre-existing disposable test history. Do not use a
timestamp alone, assume a live count from old reports, or delete attempts created
after approval. Any new or unclassified row requires a renewed scope review.
No actual environment IDs/counts have been collected in this planning session.

Child-first order: matching `attempt_answers`, then manifest `attempts`.
Parent deletion would cascade, but explicit child-first execution makes expected
counts auditable. No other table is a deletion target. Preserve quizzes, groups,
every revision/question/key/membership/version/declaration/certificate/import
record, profiles/Auth accounts/sessions, approval/lifecycle records, counters,
erasure state and migration ledger. No `TRUNCATE`, reset/reseed or broad cascade.

Before execution, owner must approve the environment identity, exact manifest,
counts, backup/restore plan and the two destructive actions (history cleanup and
FK retirement) separately from permission to develop/rehearse. Refuse stale
manifest/schema fingerprints, unknown inbound references/triggers, new learner
activity, uncertified content, incompatible servers or missing backup. Everyday
LOCAL/staging/production each need their own explicit installation/cleanup
authorization; none is granted here.

Capture a protected restorable backup of the two affected tables and constraint
definitions, tied to environment/migration/source hashes. Validate restoration on
a disposable copy. In one bounded cleanup transaction, lock and recheck the
manifest, remove children/parents, verify expected counts/zero remaining scoped
rows and unchanged nonhistory fingerprints, then commit; rollback on any mismatch.
DDL retirement is a separate short transaction after successful add/validation.
Rehearse forced failure before commit and timeout rollback for both operations.
No deletion SQL is supplied by this planning document.

Before commit, transaction rollback restores rows/DDL. After cleanup commit,
recover only the approved table rows from the protected backup while writes stay
frozen (parents then answers), subject to FK validity and owner approval; a full
database restore could overwrite unrelated work and is not the default. After
native saves exist, re-adding the legacy FK generally fails because native rows
have no legacy question. Keep a compatible forward recovery build and membership
FK; never roll back to a legacy-only server, delete new results, or fabricate
legacy questions. Re-adding the old FK is eligible only while every answer passes
its anti-join, after an explicitly approved maintenance rehearsal.

## Read-only preflight and verification query shapes

These are review queries for future approved inspection, not executed evidence.
Run against an explicitly identified target; retain private results outside Git.

```sql
-- Exact outgoing and incoming FKs, including unexpected external schemas.
select conrelid::regclass as child, confrelid::regclass as parent,
       conname, convalidated, pg_get_constraintdef(oid) as definition
from pg_constraint
where contype = 'f' and
  (conrelid in ('public.attempts'::regclass, 'public.attempt_answers'::regclass)
   or confrelid in ('public.attempts'::regclass, 'public.attempt_answers'::regclass));

select tgrelid::regclass, tgname, pg_get_triggerdef(oid)
from pg_trigger
where tgrelid in ('public.attempts'::regclass, 'public.attempt_answers'::regclass)
  and not tgisinternal;

select 'attempts' as relation, count(*) from public.attempts
union all select 'answers', count(*) from public.attempt_answers;

-- Expect zero after certification, before and after FK retirement.
select count(*) as missing_membership
from public.attempt_answers a
left join private.revision_question_memberships m
  on (m.revision_id, m.question_id) = (a.revision_id, a.question_id)
where m.revision_id is null;

-- Used only to assess whether restoring the legacy FK is still possible.
select count(*) as native_only_answers
from public.attempt_answers a
left join public.revision_questions q
  on (q.revision_id, q.question_id) = (a.revision_id, a.question_id)
where q.revision_id is null;
```

Also verify answer→attempt and attempt→group/revision/owner anti-joins; the full
membership→version→key group/ID/type chain; published membership immutability;
manifest IDs/full rows before deletion and zero remaining manifest IDs afterward.
Independently compare all nonhistory table row hashes/counts and schema/ACL/RLS/
function/trigger fingerprints. Allowlist only the named FK/helper catalog changes;
backup hashes and aggregate reports must not expose keys/emails/responses.

## Focused acceptance after approval

Use one guarded runner-owned stack (`iip-tests-<12 hex>`, loopback 55421/55422),
tiny mixed-format grammar fixtures: one legacy publication, two native revisions
of one group with changed keys, an unrelated group, two verified approved learners
and existing account-status negatives. Two to four questions per revision suffice;
no real conjugation import or large fixture. Use legitimate private fixture
publication/certification, never guard overrides. App tests receive ordinary
service credentials, never SQL-owner credentials. This is synthetic rehearsal,
not real backend activation.

| ID / requirement | Mandatory verification and expected result |
|---|---|
| HT-01 — cleanup/reference integrity; FR-10/12, AC-14 | Populated forward rehearsal, exact manifest cleanup, failed transaction rollback, unrelated/account/content hashes unchanged; validated membership FK and only legacy FK removed. Invalid/missing/wrong-revision/group/logical-ID references fail atomically with no parent leftovers. Version/membership/key mutations fail. Fresh replay without cutover still supports ordinary legacy saves. |
| HT-02 — save answers/grades; FR-04/05/10/12, AC-08–10/13 | Real server submission of native text and choice items stores exact owner/revision/order/raw answers/options/counts/correctness. Complete, partial and all-blank cases; ignored/forbidden forged scores/account IDs, altered HMAC/session/selected IDs/options rejected. Equal replay/concurrent delivery creates one complete attempt; conflicting delivery rejected with original rows intact. |
| HT-03 — original result; FR-08/10, AC-04/13 | Save revision A, publish corrected B, fetch A with original keys and stored grade unchanged; new B attempt uses B keys. Include retained history through withdrawal/archive/recovery using existing small lifecycle fixtures. Old signed guest A grades A. No current-pointer substitution. |
| HT-04 — cross-device/isolation; FR-09–12, AC-11–14 | Two independent authenticated contexts for the same approved user list/detail/progress the same saved result without original attempt cookie/local state. A second approved user sees neither rows nor detail; guessed IDs cannot disclose keys. Pending/rejected/suspended/unverified/admin/erasing identities cannot read/write learner history. Suspension/erasure during save cannot resurrect it. Raw private tables/helpers denied to real API roles; direct history writes denied. |
| HT-05 — guest/legacy/native; FR-01/04/05/10, AC-01/07–10/12/13 | Guest and ineligible-user public practice still grades without saving; retained legacy with certified companions saves/retrieves through the same contract; native-only rows succeed without legacy mirrors. Pre-submit HTML/Flight/API/context/assets contain no protected markers/version UUIDs; corrections appear only after submit. Retry remains fresh/current and saved A remains unchanged. |
| HT-06 — operational recovery; FR-10/12, AC-04/14 | Exact add/validate/retire idempotence and conflicting-name/definition rejection, stale certificate/manifest refusal, lock timeout and interrupted cleanup/DDL rollback, compatible forward recovery. Intended group deletion and account erasure remove their native answers while unrelated histories/content/accounts survive; reuse existing lifecycle helpers and run only affected cases. |

Reuse recorded S-QS-04 scoring/normalization/old-context/RLS evidence, 08A lifecycle
and 08B transport evidence where unchanged; counts overlap, never sum them as new
coverage. New success tests must compose actual route→server scorer→save→own-history,
not only owner SQL. A compact Playwright scenario must sign in again in a second
browser context, retrieve the native result and deny the other user. Run the
affected result/history flow at 360/390/768/1280px with existing accessibility,
Italian text, focus, input/touch/overflow and reduced-motion checks. Reuse existing
UI components; no redesign. SQL-role probes supplement, not replace real JWT/HTTP.

Proposed new files: guarded transition/helper artifacts under
`scripts/question-storage/`, one small fixture, one focused integration suite and
one focused native-history browser spec. Extend existing tests only where affected.
After approval, proposed commands (new test paths do not yet exist):

```sh
node scripts/test-local.mjs integration tests/integration/question-storage-history-transition.test.ts
node scripts/test-local.mjs e2e question-storage-history-transition --workers=1
npm run test:unit -- tests/unit/saved-attempts.test.tsx tests/unit/history.test.tsx
npm run typecheck
git diff --check
```

Use scoped ESLint on actual changed TypeScript files and the existing isolated
browser build/asset-secrecy gate. Add focused transition safety-unit coverage if
new CLI parsing/manifest validation requires it. Finalize exact paths/selectors
before execution; no broad `test:local`, volume benchmark or unrelated suite.
Rerun a single failure first. Keep existing runner resource safeguards; one small
integration run and one browser build/matrix, zero paid resources. Initial estimate:
**1–2 engineering days** (roughly 4–8h tooling/helper work, 3–6h focused tests/docs),
**20–45 minutes machine validation**, not a measured promise or token quota.
Stop for review if certification packaging requires broader guard changes.

## Approval and activation handoff

Approve S-QS-08C development and disposable rehearsal first, explicitly including
retirement/cleanup **only of synthetic fixtures**. Actual cleanup and FK retirement
each require subsequent explicit owner approval of a concrete environment-specific
manifest, operation and recovery plan. Neither approval enables native storage in
everyday LOCAL/hosted environments. No stage/commit/push/deploy is included.

S-QS-09 remains blocked on this task's passing evidence, final-schema helper
packaging/content certification, actual compatible deployment/RPC/cache inventory,
writer fencing/cutover packaging, remaining S-QS-08 application/security/query and
small twenty-revision correctness gaps, plus environment-specific resource,
backup/headroom and recovery approval. Bulk 64k timing is informational/deferred,
not a reason to begin optimization. This plan resolves only historical references;
it does not mark S-QS-08 complete or authorize S-QS-09.
