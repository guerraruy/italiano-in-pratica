# S-QS-09B — LOCAL migration package and recovery plan

2026-11-22. **READY FOR OWNER REVIEW — planning evidence reconciled; migration
package remains NO-GO for installation.** Document completeness is not operational
readiness or permission to execute.
Planning only. All proposed commands and operations below are **NOT AUTHORIZED
FOR EXECUTION**. No database connection, backup, rehearsal, mutation or activation
was performed. This document does not authorize S-QS-09C.

## Authority and evidence

Reviewed `AGENTS.md`, `SPEC.md`, S-QS-08C and final S-QS-08 consolidation in
`IMPLEMENTATION_PLAN.md`, [history transition](question-storage-history-transition.md),
08F1/08F2 operational evidence in [acceptance](question-storage-acceptance.md),
and the relevant migration, phased-runner, backfill and recovery source.
HEAD is the accepted S-QS-08 checkpoint
`2d1a37519d51f2724d60475f7cd3431bc1d96013`; initial worktree/index were clean.
No S-QS-09A/B task entry exists in `IMPLEMENTATION_PLAN.md`; this owner's explicit
S-QS-09B request defines the planning scope. The plan remains unchanged as requested.
Final consolidation supersedes older disposable-acceptance Blocked records; it
does not satisfy real-target gates. No documentation conflict changes product behavior.

The owner's supplied S-QS-09A Codex report findings establish the following
**historical inspection results**, not a fresh S-QS-09B inspection:

| Inventory snapshot | Reported value |
|---|---|
| Ledger | 28/39; last `20261115000000`; exact identifier/name prefix; 11 pending from `20261115010000` to `20261117020000` |
| Storage | Legacy present; native absent; pre-S-QS-07/08A boundary, so missing companions are expected |
| Educational data | 23,936 questions and corresponding keys; 20 revisions (19 published, one draft); five groups; six quiz families |
| Existing constraints | All 17 inspected application FKs validated; saved-answer FK still targets legacy revision/question pair |
| Disposable history | Ten attempts, 126 answers, owner-confirmed test data |
| Users | Ten Auth users and ten profiles; preserve both |
| SQL comparison | 26/28 matched after ignoring outer whitespace/comments while preserving quoted bodies; two discrepancies detailed below |

These findings support applicability of the phased route **in principle** and
resolve the earlier missing-report-summary gate. Raw ledger SQL, exact expression
diffs and exhaustive catalog evidence are still absent; no provenance explanation
or full schema-equivalence certification is claimed. The comparison was normalized,
not byte identity. A fresh authorized identity/state preflight remains mandatory;
the historical counts and observations cannot prove that LOCAL is unchanged.

## Historical ledger assessment and installation blocker

| Migration | Material repository effects and required comparison |
|---|---|
| `20261029070000_protected_edition_metadata.sql` | Creates/moves lifecycle provenance into `edition_lifecycle_metadata`, RLS/grants/policy, copy-source FK/trigger, drops public provenance columns, replaces copy/withdraw/archive RPC. Compare table structure/data movement, old-column absence, constraints, trigger binding, ACL/RLS and function attributes, not only function bodies. Later `20261031000000` replaces the copy guard; `20261116020000` replaces management dispatch. Those replacements cannot prove earlier structural/data equivalence. |
| `20261030000000_flexible_groups.sql` | Taxonomy-collision precondition, revision-settings CHECK allowing selection policy, category classifier and draft-save RPC. Classifier is later replaced through `20261114000000`; draft save through `20261113000000`. Foundation uses the classifier directly. Compare current definitions/attributes, exact settings constraint and existing taxonomy/settings validity. A later function match does not establish the original precondition or constraint outcome. |

**`20261029070000`: conditional arbiter equivalence, not historical identity.**
09A reports stored `on conflict (edition_id)` versus repository
`on conflict on constraint edition_lifecycle_metadata_pkey`; the inspected live
`manage_quiz_edition` body matched the corrected repository definition. Under the
committed schema, the immediate primary key covers exactly `edition_id`: if the
column form resolves unambiguously to that column and infers that same valid
unique index, both arbitrate the same row and perform the same actor update.
However, this PL/pgSQL function also has an `edition_id` parameter. The inferred
target can encounter variable/column ambiguity; the named constraint avoids that
ambiguity. Do not describe the historical forms as unconditionally interchangeable.
Resolution settings/directives, missing/renamed/changed or deferrable PK, invalid
or additional incompatible inferred indexes, or schema drift invalidate the
equivalence assumptions. PostgreSQL documents [arbiter inference](https://www.postgresql.org/docs/17/sql-insert.html#SQL-ON-CONFLICT)
and [PL/pgSQL ambiguity handling](https://www.postgresql.org/docs/17/plpgsql-implementation.html#PLPGSQL-VAR-SUBST).

The live-body match reduces current RPC risk; it does not make the ledger SQL
identical or prove historical calls succeeded. A failed statement need not imply
partial committed changes; nor can present data reconstruct every intended past
operation. Check current PK/index/trigger/ACL/RLS definitions and provenance
integrity, plus effective function signature/attributes, before accepting this
disposition. The supplied facts do not establish a need for additive repair.

**`20261030000000`: omitted safety check and unresolved expressions.** 09A reports
the stored SQL omitted the taxonomy-collision `DO` block and differed in historical
draft-save parentheses. The block only rejects pre-existing families using
`grammar:reflexive-unstressed`, `grammar:reflexive-stressed`, `grammar:ne` or
`grammar:reflexive-ne`; it neither creates schema nor transforms rows. The reported
zero collision count means the repository check would have passed **at inspection
time**, materially reducing current taxonomy risk. It cannot establish the count
when the original migration ran or prove no prior misclassification occurred.

The live `save_quiz_draft` body matched `20261113000000`, so the old expression
text is no longer the inspected execution path. Parentheses may be redundant or
may change operator grouping, null handling and validation; exact stored text is
needed to decide. The repository migration defines the function without calling
it or rewriting snapshots. Persistent effects would arise from historical calls
that accepted/rejected different documents, not from definition alone. Later
replacement does not revalidate or repair previously saved/published settings,
filters, category membership, questions or keys, or recover rejected work. Check
all retained revisions, not just today's draft/active pointers. Current structural
validity cannot prove past author intent, and backfill parity cannot certify that
a historically incorrect validation decision was pedagogically correct.

Missing structural/security/provenance effects or current invalid data block
installation. An uncertain historical detail alone does not justify rewriting
content: record residual provenance uncertainty and seek owner disposition where
evidence cannot resolve it. Never replay old migrations, edit their files,
repair/stamp the ledger, substitute historical SQL in the package or bypass checks.

`phased.ts::assertLedger` checks ordered versions/names and nonempty statement
arrays; it does **not** compare recorded SQL to repository SQL. Source/staged-file
SHA-256 checks and preservation of existing ledger rows are separate checks.
Therefore its disposable pass is not proof of historical SQL equivalence.

The recorded CLI v2.122.0 supports the staged-workdir `migration up --local` route,
without a stop-after option. Read-only review of its [up handler](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/commands/migration/up/up.handler.ts)
and [history selection](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/migration-history.ts)
now establishes that the reviewed upstream path reads applied **versions**, sorts
local versions and selects pending files. Missing applied versions and files
inserted before the last applied version reject on the normal path. It does not
compare stored names/statements/checksums or diff the live schema against replay.
The repository wrapper adds name/nonempty-statement checks and artifact hashes;
neither layer independently establishes schema/data equivalence.

Consequently the reported exact 28-version prefix is compatible with this pending
selection algorithm: the two SQL differences alone do **not** require history
repair or block version selection. This source conclusion is not an executed
LOCAL/binary compatibility pass. Pin/verify the actual executable and routing,
check effective schema/data preconditions, then rehearse the authentic preserved
ledger with standard tooling on an isolated restored copy under separate approval.
The [apply path](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/migration-apply.ts)
also handles transaction modes/session resets; the future package must verify
actual per-file atomicity and outer deadlines rather than assume operator session
settings survive the CLI. Existing disposable evidence does not prove this target's
operational behavior. Rejecting authentic history, drift or ambiguous partial DDL
requires a stop, not acceptance of any CLI repair suggestion.

Exact remaining discrepancy/preflight evidence, reusing existing private artifacts
first and otherwise requiring separately authorized read-only LOCAL access:

1. Authentic ordered ledger export and the two complete stored statement arrays;
   quote-preserving diff identifying the precise draft-save expressions. Retain
   provenance as unknown unless independently evidenced.
2. Current lifecycle PK/unique-index validity/immediacy, column/FK/trigger bindings,
   old public-provenance-column absence, function signatures/owners/config/ACLs,
   policies/RLS; zero orphan lifecycle actors/copy sources and valid same-family
   source relationships under applicable lifecycle semantics.
3. Repeat the exact four reserved-category checks; verify effective classifier
   against `20261114000000`, draft save against `20261113000000`, settings CHECK
   definition/validation and every retained revision's settings, declarations,
   question/key/option references and category consistency. Report draft coverage
   warnings separately from invalid published data; never silently repair either.
4. Fresh target/ledger/schema/FK and complete content/user preservation baselines,
   unexpected dependency inventory, plus pinned CLI/runtime/config identities.
   No supplied count substitutes for these artifacts or all-content certification.

Installation GO requires reviewed dispositions for both diffs, no material current
schema/data divergence, authentic unchanged ledger accepted by the pinned standard
path in approved isolated rehearsal, and all pre-installation recovery/fencing/
compatibility controls below. Then follow P0–P8 sequentially without skipping gates.
Future content certification occurs at P4, installed validation at P8; GO to start
installation does not assert those later phases passed, and each phase must stop
until its own exit gate passes. Activation remains separately authorized.
If live semantics are deficient, propose a **separately
approved additive repair** with isolated preservation/security tests. No repair is
currently demonstrated necessary or supplied. Its ordering, hashes, counts and
rehearsal must replace this 39-file package before execution approval.

## Proposed phased sequence and gates

Every row is **NOT AUTHORIZED FOR EXECUTION**. A receipt records target identity,
source/CLI/image/config hashes, phase, timestamps, actual ledger/checkpoints,
before/after evidence and sanitized outcome. Keep raw private evidence outside Git.

| Phase | Exact operation | Required exit evidence |
|---|---|---|
| P0 identity/state | Fresh endpoint→Docker container/project/volume binding; DB/system identity, database/session/effective owner, PostgreSQL version; full ledger/catalog/content/dependency inventory. Expected config project `italiano-in-pratica`, API loopback 55321, DB loopback 55322; bind actual identity, never trust ports alone. Pin all 39 migration files, helpers, certifier, app/recovery build, CLI and runtime. | Authentic 28-row prefix, reviewed discrepancy disposition, no native schema/unknown changes, complete retained revision manifest. Drift requires review, never automatic catch-up. |
| P1 recovery readiness | Approve protected backup method/scope/retention and isolated restore verification; establish fences, drain requests, capture the final quiescent backup and baselines. Any earlier backup is provisional until matched to the frozen state. | Verified recoverability, source freeze, no unknown active writers/transactions; sufficient disk/WAL/temp and connection headroom. |
| P2 prefix | Stage unchanged first 32 files only, using a reviewed LOCAL package bound to the existing stack. Standard CLI applies the four files below, with no start/reset/seed. | Exactly 32 entries through `20261115040000`, original 28 rows unchanged; `private.publication_receipts` absent; expected schema/ACL/RLS and source baselines preserved. |
| P3 companions | Atomically install unchanged reviewed pre-07 `helpers.sql` through the future approved owner gateway. Copy **all retained revisions**, drafts and superseded publications included, using generation/digest-bound committed pages. | All questions/keys/declarations have exact companions; original rows/security/ledger preserved except explicit reviewed helper changes. Backend remains legacy. |
| P4 independent certification | Run independent TypeScript raw-source/target comparison for scope `all`, then locked SQL finalization, then fresh independent readiness/parity verification. | Complete/equivalent, zero mismatches, exact revision inventory, source digest/generation/count, ready legacy registry, source preservation; retain private per-revision receipts. Not a new-content publication certificate. |
| P5 suffix | Expose the seven exact suffix files below only after P4; standard CLI applies remaining files. | Exactly 39 entries; original ledger rows unchanged; independent content parity still exact; effective latest guards/attributes, helper API denials and approved RPC definitions verified. No missing published companions may now be inserted using obsolete guards. |
| P6 optional test history cleanup | Only after separate exact-manifest deletion approval; otherwise leave the ten rows intact. Rebaseline history explicitly after cleanup. | Exact approved IDs/counts removed atomically; unrelated history and all nonhistory data unchanged. No historical ETL required. |
| P7 reference transition | Inspect full membership→version→key/group/type chain and saved references, then separately approved owner call to dormant `private.qs_transition_history_references()`. | In one transaction, add/reuse and validate `attempt_answers_membership_fk` **before** retiring only the discovered legacy question FK. Verify `convalidated`, exact definitions/actions, other constraints and preservation. Empty history does not waive validation. |
| P8 installed compatibility | Refresh PostgREST schema cache and verify actual selected RPC signatures/permissions/deadlines; verify compatible app dispatch, retained legacy reads/grade/save and native interfaces using approved isolated fixtures. LOCAL smoke scope must be separately approved; no real educational import/publication. | Guest practice/study, pinned grading/retry, private own history and cross-user/status denial, pre-submit secrecy, Italian errors and future native save integrity supported. Keep native write/storage activation closed. |
| P9 activation boundary | Owner reviews installed receipts, recovery readiness, security release prerequisite and the exact native activation/fencing change. | Separate explicit activation authorization. Installation, FK retirement and passing checks do not authorize activation. |

Exact pending order (no additions or substitutions):

| Prefix: 28 → 32 | Suffix: 32 → 39 |
|---|---|
| `20261115010000_question_storage_foundation.sql` | `20261116000000_generation_bound_publication.sql` |
| `20261115020000_historical_question_resolution.sql` | `20261116010000_certification_coverage_performance.sql` |
| `20261115030000_selective_question_retrieval.sql` | `20261116020000_companion_lifecycle.sql` |
| `20261115040000_incremental_question_administration.sql` | `20261116030000_operational_admin_transport.sql` |
| | `20261117000000_bounded_certification_documents.sql` |
| | `20261117010000_page_attestation_contributions.sql` |
| | `20261117020000_historical_reference_transition.sql` |

Proposed command shape, **NOT AUTHORIZED FOR EXECUTION**, and unusable until the
LOCAL workdir/target binding has been reviewed and rehearsed:

```sh
# NOT AUTHORIZED FOR EXECUTION — same bound workdir, first prefix, later suffix.
supabase migration up --local --workdir <approved-existing-LOCAL-phase-workdir>
```

Supabase alone writes its ordinary ledger. No direct DDL replay, `--include-all`,
ledger repair, synthetic helper migration, reset, seed or full-directory catch-up.

## LOCAL package requirements, not implementation

Keep `openDisposable`, synthetic project/seed restrictions and the test runner
unchanged. Do not pass everyday LOCAL to them or repurpose harness startup/cleanup.
A future separately approved LOCAL gateway must bind the pre-existing project's
identity/owner/volume and approved manifest before connecting; use private
credentials without ambient URL discovery, an operator advisory lock, finite
connection/statement/lock waits and a persistent maintenance fence across restarts.
Staged workdir routing to the **existing** stack must be proved, not inferred from
`--workdir`; it must never create/adopt an unintended stack or clean its volumes.

Retain immutable source/helper/tool hashes, authentic old ledger snapshots and
reviewed discrepancy evidence without changing that ledger. Validate actual
installed definitions/effects. Use normal bounded backfill pages (500 records /
512 KiB; existing one-item historical exception ≤2 MiB), not the disposable
phase fixture's `copyRevision(..., 2)` sizing. Each committed page must be
recoverable independently; no whole-run transaction or automatic mutation retry.

`tool.ts::captureLegacy` calls `pg_get_functiondef` on all catalog routines; after
the suffix introduces `qs_lifecycle_digest` aggregate this can fail. The historical
test fixture already uses aggregate-safe snapshots, but that does not fix the
operator function. Future packaging must reuse/adapt reviewed aggregate-safe
catalog capture (including `pg_aggregate`, function attributes and trigger bindings)
and establish semantic restored-schema comparisons without assuming OIDs survive
restore. Retain evidence before any scratch cleanup. No gateway or snapshot fix is
implemented here; both require an approved implementation/rehearsal task.

## Preservation and disposable-history boundary

Preserve users/Auth, profiles/roles/approvals, groups/families/categories, all
revisions including the draft and superseded publications, original IDs/order,
prompts/options/metadata, every accepted alternative/key/explanation, selection
settings, declarations/labels, provenance/lineage, pointers, lifecycle/audit,
limiter/erasure state and unrelated data. No deduplication, educational rewrite,
republishing, regrading or real conjugation import. Version sharing must preserve
exact same-group/logical-ID content and keys, not merely equal counts.

Baseline all original application/private/Auth rows with deterministic per-table
counts/hashes plus per-revision ordered source fingerprints. Record settings,
provenance, active pointers and schema/security catalogs separately. Compare source
rows at every phase; allowlist only intended additive companion/helper/migration
effects. Counts and zero saved-answer anti-joins alone cannot certify 23,936 items.

The ten attempts/126 answers may be excluded from preservation obligations, but
deletion is optional and separately authorized. Freeze an exact ID/full-row hash
manifest; no timestamp-only or whole-table assumption. New/unclassified history
blocks that cleanup. Discover inbound/outbound FKs, triggers, views/functions and
external consumers from the actual catalog. Repository dependencies include
answer→attempt, answer→legacy question, attempt→revision/group/profile,
profile/account-erasure cascades and lifecycle deletion/impact/progress readers.
No known repository table references answers; verify environment-only dependencies.
Delete approved children then parents in one bounded count-checked transaction;
never use group deletion/account erasure, truncate or cascade to obtain this result.
Preserve every user, group, educational row and unrelated operation record.

No special legacy-attempt migration is needed: existing pairs already identify
revision/question membership. If retained, check them with the existing certifier.
Future genuine results must retain raw responses/order, original keys/revision,
stored grade, replay integrity and private owner/status authorization. Native-only
saves must work without fabricated legacy question rows.

## Backup, maintenance and operational compatibility

Before any mutation, approve a restorable consistent database backup including
application/public/private/Auth data, migration ledger, schema/functions/triggers,
RLS/ACLs/owners, sequences and required role/extension metadata. Inventory any
Storage objects or other external dependencies; database dumps alone do not cover
external bytes. Securely retain matching runtime/config/image versions and secret
recovery references. Do not assume a default CLI dump includes Auth/private data
or role credentials. Select the exact supported export/restore recipe in the
future package, document exclusions and prove them acceptable before installation.

Use owner-only directory access (0700), files 0600, encryption and separately
protected keys; never Git, public logs or browser payloads. Hash artifacts and
retain at least two independently accessible protected copies through acceptance
and the owner-approved recovery window. Owner must choose retention duration,
custodian, recovery-point objective (final frozen snapshot) and recovery-time
budget. Test decryption and full restore on isolated resources with no everyday
ports/volumes or outbound email/webhooks. Verify schema/security, counts/content
hashes, Auth usability and compatible app behavior, including sequence state;
dump success alone is insufficient. This has **not** been verified for LOCAL.

Fence ingress and every writer: all Next.js processes/old builds, admin scripts,
Studio/direct SQL, background jobs and Auth/signup/approval/erasure operations
that affect baselines. Stop new starts/saves and mutations with Italian maintenance
feedback; block direct API access that could bypass the app. A UI switch or
operator advisory lock alone is insufficient. Drain already accepted operations,
inspect active transactions/locks, and resolve receipts/checkpoints before the
final baseline. Do not kill requests then assume rollback. Preserve in-progress
browser responses where possible; old signed contexts remain valid only for their
existing two-hour lifetime and pinned revision. Expired contexts restart normally;
never attach guest attempts retroactively. Keep fences across all phase commits,
operator crashes and uncertainty. Do not silently relax RLS or grant API access.

| Compatibility preflight | Required evidence before enabling traffic |
|---|---|
| SQL/PostgREST deadlines | Effective outer RPC timeout hoisting on the actual PostgREST version/settings, 60s admin/5s lock limits and applicable 15s reads/saves. Direct operator sets session deadlines **before** statements; function-local settings alone do not prove outer enforcement. Scoped enforcement test needs separate isolated approval. |
| App/connection resources | Native admin caller's 80s per-RPC abort, finite connect/pool acquisition wait, hosting duration covering SQL plus transport, measured configured connection limits/reserved learner capacity; avoid parallel bulk writers. HTTP abort does not cancel SQL reliably. |
| Cache/signatures/ACLs | Verified schema-cache reload completion, exact RPC overloads/arguments and grants, safe search paths/definer attributes, private raw keys/helpers denied to anon/authenticated/service as contracted; service-only scoring/save and verified approved-admin transport remain restricted. |
| Runtime/storage | Docker/daemon/bridge and pinned images available; free host/VM/volume disk, WAL and temp headroom includes backup, restore workspace and companion/index growth. Record sizes and a conservative numeric reserve/stop threshold in the future package; no unmeasured expansion factor or capacity claim here. No automatic prune/restart/reconfiguration. |
| Application | Pin compatible dual-backend resolver/history/scoring code and forward recovery build. Verify legacy behavior during dormant installation; no legacy-only rollback after native results exist. Next.js security advisory resolution is a separate prerequisite before activation/release. |

Learner responsiveness takes precedence over administrative throughput. One
bounded operation at a time, pauses between committed pages and operational
resource checks are preferred. Multi-minute workflows are acceptable with bounded
recoverable calls; do not extend learner timeouts or restart volume campaigns.

After membership-FK retirement, newly published legacy revisions without companions
cannot save results. Therefore keep legacy content/publication writers fenced
until approved native dispatch is active, or retain maintenance. Do not reopen a
normal workflow that can create unbackfilled savable revisions. If activation is
deferred, an explicitly reviewed read/practice-only service mode may be considered;
its implementation and approval are not supplied here.

## Interruption, recovery and stop rules

| Observed state | Safe next action, after rechecking identity and fences |
|---|---|
| Partial prefix | Inspect authentic ledger **and** catalogs. If an exact approved prefix with consistent transactional effects, standard CLI completes only the staged prefix. Untracked/ambiguous DDL stops. |
| Interrupted backfill/finalization | Inspect committed generation/checkpoint, source fingerprint and readiness. Reuse exact generation-bound replay; earlier committed pages remain. Re-certify before suffix. Do not infer progress from a file flag. |
| Suffix staged, uncertain CLI completion | Re-read ledger/schema and preservation/certification. Resume only a consistent exact suffix prefix via standard CLI; at 39 verified entries, no CLI invocation. Missing companions after 07/08A require separate final-schema authority, never old-guard restoration. |
| Lost cleanup/FK acknowledgment | Query scoped IDs/full-row hashes and FK definitions/validation. Determine commit versus rollback before any next mutation. The FK helper's verified idempotence is usable only after matching its postconditions; never repeat uncertain deletion blindly. |
| Lost app RPC response | Resolve exact UUID/payload/actor receipt or committed copy/validation checkpoint. Publication/deletion/visibility require authorized live status resolution. No replay of uncertain non-idempotent operations. |
| Failure after native saves | Preserve native memberships/FK and new results; use compatible forward recovery. Re-adding legacy FK is unsafe when any native-only answer exists. Do not fabricate mirrors or delete new history. |

Transaction rollback protects only uncommitted work, not earlier phases. Whole-DB
restore needs separate explicit approval, an isolated verified backup and a plan
for any post-backup genuine data; it must not overwrite new learner work silently.
Optional history-only restoration requires parents before answers and current FK
validity, under separate approval. Migration down/ledger rewind is not recovery.

Operational stop: identity/manifest/ledger drift; unresolved SQL discrepancy;
unproved backup/restore; incomplete/stale content certificate; unexpected schema,
dependency/privilege or source changes; conflicting FK; missing helper/guard parity;
unfenced writer/in-flight uncertain transaction; insufficient disk/WAL/temp/pool
reserve; timeout/cache/RPC incompatibility; unknown genuine history; learner
integrity/secrecy failure. Leave maintenance active, archive private diagnostics,
and request a reviewed forward resolution. Do not auto-reset, repair, delete or
activate to make a gate pass.

## Verification coverage and owner decisions

Existing disposable proof is reused: S-QS-08C has 4 safety units, 4 runner and 11
historical integrations, five viewport/reduced-motion browser cases, build/secrecy
checks; 08F1 proves shortened PostgREST enforcement/rollback and 80s caller behavior;
08D/E/F2 and final consolidation cover their stated retention, native interface and
learner resource scopes. These are not fresh LOCAL checks or retained raw LOCAL
certificates. No further bulk performance campaign is needed.

| Requirement mapping | Future gate and verification method |
|---|---|
| FR-06–08/12; AC-02–04/17/18 | P0–P5 all-revision exact content/provenance/selection/declaration parity and immutable guards; retained source fingerprints and independent certificate. |
| FR-04/05/10/12; AC-04/07–10/13/14 | P7 FK catalog/anti-joins, isolated pinned-grade/raw-answer/replay save and own-history/cross-user probes; retain original-result evidence. |
| FR-01–05/09–13; AC-01/05–16 | P8 approved focused guest/filter/study/retry/history/status/secrecy smoke; reuse unchanged disposable selection/mobile/accessibility evidence rather than broad reruns. Any UI change returns for its required viewport validation. |
| Recovery, ledger and operational acceptance | Exact staged standard-CLI rehearsal of authentic discrepancy state; isolated restore verification; interrupted phase/lost-ACK checks, real target configuration/cache/deadline and resource receipts. None passed for LOCAL by this task. |

Owner decisions, separately scoped: (1) review this disposition of supplied 09A
findings and authorize only the missing raw-expression/catalog read-only checks;
(2) approve exact LOCAL package/gateway authoring
and isolated rehearsal, including aggregate-safe capture and standard CLI ledger
compatibility; (3) approve any demonstrated additive repair independently;
(4) approve backup/isolated restore resources, retention and recovery budget;
(5) approve exact LOCAL maintenance/install/backfill/certification window;
(6) optionally approve deletion of the frozen ten-attempt manifest;
(7) approve validated FK retirement; (8) separately approve native activation after
security/compatibility gates. Restore, hosted work, educational imports,
dependency upgrades, commits, push and deployment each remain outside this scope.

**Recommended next independently verifiable task:** resolve the exact historical
draft-save expression diff and current catalog/data preconditions in evidence
items 1–3. Deliver a classified expression comparison and pass/fail matrix, no
mutations or repairs. Reviewing retained 09A exports needs no new LOCAL access;
if those exports are unavailable/incomplete, this task requires separately approved
**read-only LOCAL access** for exactly the missing evidence. A later fresh identity/
state preflight remains mandatory regardless. Upstream pending-version selection
is now understood; proving the pinned binary/LOCAL routing and authentic-ledger
rehearsal belongs to separately approved package work. Do not begin S-QS-09C or
gateway implementation automatically. Installation remains NO-GO on unresolved
raw-expression/current-effect evidence, unimplemented LOCAL packaging, unperformed
target rehearsal and real-target backup/restore/fencing/operational gates.

Planning validation: document/source review only; no tests/builds/browser suites,
benchmarks, certification workloads or infrastructure startup. Real environments
remain untouched. No implementation-plan or other project file is changed.
