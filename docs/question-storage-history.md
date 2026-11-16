# S-QS-04 — Historical reference compatibility

This is disabled-backend preparation. The owner approved the task-specific plan and three decisions on 2026-11-15. Development and mutation tests use disposable synthetic resources only. No everyday LOCAL, staging or production installation, backend activation or legacy FK removal is authorized.

## Migration and identity

`20261115020000_historical_question_resolution.sql` adds two private bounded resolver functions and replaces the content lookup in the existing grading, save and own-history RPCs. Existing public signatures, DTOs, table grants, RLS, ownership, saved rows and FKs remain intact. The grading RPC gains a finite 15s statement setting; save/history retain their existing 15s statements and save retains its 5s lock wait. No operational helper is installed by the migration.

An answer still identifies its question through `(revision_id, question_id)`. The proposed additional FK targets that same pair in `private.revision_question_memberships`; its immutable membership identifies the exact `version_id` and protected key. No version column is added to an attempt, answer, signed envelope or public response. Logical question IDs remain case-sensitive authored strings. An internal version UUID supplied as a logical ID cannot select that version. Versions are shared only for exact same-group/same-ID content, including all accepted alternatives and explanations.

Resolution selects a single backend from the pinned revision:

- No registry: explicit pre-registry legacy behavior.
- `legacy/copying`: legacy content remains authoritative during population; incomplete companions are never substituted.
- `legacy/ready`: verify every requested companion against the original public/key fields and position; then return original legacy content. Missing/conflicting certified references fail explicitly.
- `versions`: require ready attestation and complete, same-group/ID/type membership→version→key resolution. Never fall back to legacy or today's publication. This branch remains dormant: existing registry, header and pointer guards are unchanged and cannot activate it.

`private.qs_version_attempt_items` is the shared protected primitive. Database-owner tests may call it on a certified published legacy revision without switching its backend. This is an ordinary private resolver, not a flag, test grant or authorization bypass. PUBLIC, anon, authenticated and service_role have no EXECUTE grant on either private helper and no raw companion access. Public grading remains service-only after server signature/session/selection verification; history remains approved verified student plus `auth.uid()` ownership. Possession of a question/version/revision identifier grants no authority.

Historical lookup never depends on active pointer/visibility. Preserve prompts/options/keys/explanations, every accepted answer in its original order, raw learner answers, attempt order and stored correctness/counts. The scorer and normalization remain unchanged; history does not regrade. Direct, partial and entirely unanswered submissions retain every selected item. Save eligibility, erasure exclusion, genuine option validation and exact replay/conflict handling remain unchanged. Anonymous attempts remain signed and unsaved.

## Additive FK operation

`historical-references.sql` contains only the additional `NOT VALID` FK. It is an operational artifact outside the migration chain: applying it on fresh replay before backfill would reject legitimate new legacy saves. Never execute it directly. `historical-references.ts` supplies separately callable `add` and `validate` phases, with exact existing-constraint checks and no drop operation.

Only the guarded disposable endpoint/project/seed/database owner accepted by S-QS-03's `openDisposable` is supported. No `.env.local` discovery or live installation mode exists. For an already owned test stack, supply `SQS04_DATABASE_URL` privately and use unique private report filenames:

```sh
node --experimental-strip-types scripts/question-storage/historical-references.ts add iip-tests-0123456789ab /private/tmp/sqs04-add.json
node --experimental-strip-types scripts/question-storage/historical-references.ts validate iip-tests-0123456789ab /private/tmp/sqs04-validate.json
```

The example project is illustrative; the actual runner-owned name must match. These commands do not create/adopt a stack. Use the approved S-QS-03 installer/backfill/finalizer first, retaining its owner-only helpers and complete independent certification. A ready row alone is insufficient authorization for DDL.

Each phase independently certifies **all** revisions, then takes finite source/lifecycle/membership/key/declaration table SHARE locks and rechecks inventory, source digests, generations, ready legacy attestations, exact SQL parity and saved-answer anti-joins before DDL. Locks stop source creation/editing/publication/deletion during that phase. Keep the external maintenance window across both phases: no new legacy content between them. Existing saves to populated immutable revisions can continue except during the short FK DDL lock. Save uses its existing group/revision key-share then profile→Auth locks; resolution is read-only. The transition uses table locks rather than introducing a competing row-lock order.

`add` retains the original FK and adds `attempt_answers_membership_fk` with default `NO ACTION`, initially unvalidated. `validate` separately executes `VALIDATE CONSTRAINT`. `NOT VALID` still checks every new insert; missing memberships must reject the entire save, without leaving a half-attempt. Each phase uses 5s lock waits and 60s statements; contention aborts/rolls back, never extends deadlines. Source drift, missing references, uncertified scope or a same-named different FK aborts without repair. Repeated exact add/validate is safe. Reports are exclusive-create mode 0600, omit raw keys/version IDs and never print SQL/provider exceptions.

Fresh certification after deliberate approved DDL needs its own preservation baseline: the three changed RPC definitions/private functions and new FK are intentional catalog deltas, not original-row drift. Keep a separate migration before/after comparison; do not modify S-QS-03's oracle to conceal unexplained changes. Certification remains point-in-time equivalence to stored source data, not linguistic validation. Source changes with incompatible retained companions require owner review, as in the S-QS-03 runbook.

The original FK remains mandatory in this task. Consequently version-only history cannot yet be persisted. Removing that FK requires a later explicit owner approval and maintenance rehearsal after compatibility deployment, complete certification and validated additive FK. No such command or rollback/drop script is supplied. Keep original rows and signing secrets; recovery cannot use a legacy-only application once future version-only histories exist.

## Validation and remaining gates

Focused suites cover pre-registry/copying/ready legacy history, old guest envelopes, two revisions with changed keys/alternatives, complete/blank saved answers and original grades, owner-only immutable reads, invalid references, role denial, closed activation, populated forward replay, independent certification, FK add/validation, atomic orphan rejection, concurrent/replayed saves and bounded transition lock contention. Fixtures never disable RLS, triggers or constraints. A secondary disposable database restores platform Auth definitions without platform owner/ACL clauses, matching the established S-QS-02/03 rehearsal limitation; real-role probes run separately against the runner-owned platform database.

Successful published **versions-backend** dispatch remains a S-QS-07/08 gate: testing it now would require opening a forbidden readiness/publication path. S-QS-05 must retain these signatures and logical IDs when implementing selective readers, keep version IDs/hashes protected, and leave activation/write gates closed. Later tasks must reconcile version readiness certificates with generation-pinned publication, integrate lifecycle operations and perform the full old/new guest/history rehearsal. No capacity, hosted latency, responsive-layout or physical-device certification is implied by this SQL-only change. One existing desktop browser security case is additionally run for actual pre-submit HTML/Flight/network/asset secrecy, without a UI redesign or broad browser suite. Exact focused results and remaining limitations are recorded in IMPLEMENTATION_PLAN.md.


## S-QS-07 handoff (2026-11-16)

S-QS-07 privately rehearses certified versions publication and original-revision grading without altering this resolver or removing the original FK. Certified publications share unchanged immutable versions; recovery creates a fresh draft and never rewrites original attempts/grades. See [publication and recovery](question-storage-publication.md). Version-only saved history remains explicitly gated on separately authorized FK retirement.
