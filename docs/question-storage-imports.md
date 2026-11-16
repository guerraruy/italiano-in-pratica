# S-QS-06 — Incremental administration, dormant

The owner approved the task plan and three decisions on 2026-11-15. This is preparation, not installation or activation. Everyday LOCAL, staging and production are excluded from connections and mutations. No real conjugation file is read/imported and no published revision or saved history is changed. All mutation tests use the guarded runner's newly owned synthetic 55421/55422 stack.

## Storage and readiness

`20261115040000_incremental_question_administration.sql` adds one private table, `draft_copy_jobs`, three bounded search indexes and narrow functions. It does not replace existing guards, routines, RLS policies, constraints or FKs. Two additional restrictive authenticated INSERT policies reject legacy revision creation inside versions groups and legacy copying from versions sources; their approved-admin boolean helper exposes no content or raw storage privileges. All original policies remain unchanged. Original question/version/key data and installed migrations remain intact. No migration DML populates or switches a backend.

The job records actor, group/operation/request fingerprint, actual source revision/generation/content digest, expected current pointer, ordered declaration/question cursors, copied count, monotonic step, target generation and completion time. `complete` means an exact copy was transferred. The registry remains `versions/copying`, without verified publication digest/count/time. Batch edits invalidate derived evidence through the existing generation triggers. No summary, inventory/slot certification, validation run or publication is produced.

Public `edition_revisions.source_revision_id` retains its existing meaning: a previous published correction source in the same group. Cross-group or mutable-draft source links live in the private job/registry instead. No legacy lineage guard is weakened. An independent copy owns its destination versions; deleting/replacing a draft membership never changes or deletes an immutable version/key. Companion-aware destructive lifecycle handling remains a later activation prerequisite; these operations do not enable group deletion over populated companions.

## Functions and authorization

All JSON arguments are named `input`. Private implementations are callable only by the database owner and independently check `private.is_admin()`/`auth.uid()` against live verified approved synthetic identity. No application role receives raw table access or private-function EXECUTE, including service_role. Functions use qualified SQL, empty search paths and finite deadlines; mutations use 5s lock waits and at most 60s statements, reads 15s.

| Function | Contract |
|---|---|
| `private.qs_import_begin` | `groupId`, explicit `sourceId` (nullable for an empty existing group), expected nullable `activeRevisionId`, `operationId`; empty initial drafts additionally require title/settings. Reject existing drafts/archived targets, stale pointer, uncertified or incompatible source. Return revision, job state, step and generation. Same actor/UUID/request replays allocation; conflicting intent fails. |
| `private.qs_import_copy` | Revision, expected `step`, optional limit 1–1,000. Lock both groups in UUID order and revisions in UUID order. Copy definitions, values/labels, then questions by source position. Each page atomically commits references/content and checkpoint. Same-group copy shares exact versions; independent copy uses destination-owned exact versions. Older step replays current checkpoint without executing a new page; future step conflicts. |
| `private.qs_import_apply` | Group/revision, expected generation/pointer, operation UUID, action `append` or `edit`, raw SHA-256, origin, bounded questions/filter intent. Append accepts at most 5,000 items; edit at most 100. Atomically mutate memberships/declarations/header, invalidate derived evidence and record receipt. No full base/merged document. Edit checks each expected version internally; replacements keep logical ID and position; removal retains gaps and immutable content. |
| `public.qs_begin_draft`, `qs_copy_draft_page`, `qs_apply_batch`, `qs_edit_items` | Authenticated execution grant, then live admin authorization and a permanently closed operational boundary for this release. Return Italian inactive error, never call the private mutation implementations. No environment variable/GUC/request flag enables writes. A future change requires reviewed forward SQL. |
| `public.qs_admin_context` | Approved-admin safe revision/header/job progress/backend projection. No question bank or answer keys. Enables bounded page routing without legacy reconstruction. Missing RPC alone permits pre-installation legacy page behavior. |
| `public.qs_preview_page`, `qs_admin_metadata`, `qs_check_batch` | Approved-admin bounded content, separate declaration/value/history/coverage and incoming duplicate/prompt-warning pages. Expected generation rejects stale reads. No public practice caller gains access to drafts/keys. |
| `public.qs_import_status`, `qs_batch_receipt` | Live admin plus original actor/group/operation scope. Status returns only that actor's committed progress. Exact receipt lookup compares request hash before returning original committed generation/count; a different actor or changed intent conflicts without revealing another receipt. |
| `public.qs_export_part` | Approved-admin bounded v1 draft-import part. Uses only the current content page and relevant declarations. No unbounded export accumulator. |

Raw upload fingerprints are separate from SQL canonical request/content hashes. Immutable reuse delegates to `qs_put_question`: canonical SHA-256 v1 and exact same-group/same-ID public-and-key comparison, including option/answer order and optional presence. Hash collision fails closed. Duplicate incoming IDs or an ID already present in the target draft reject append even for identical content; only exact receipt replay is a no-op. Same prompt/different IDs remains legal and produces a paged review warning. A protected prompt digest index is only a candidate accelerator, followed by normalized text equality; it never defines identity or merges records.

Source legacy publications must already have certified companion memberships. No import RPC installs backfill helpers or silently backfills a source. Mutable versions sources require a completed copy job and unchanged generation. Generation is rechecked on each copy page; source and destination ordered count/digest parity is checked before completion. Source digest computation/final parity are explicit O(N) bounded-memory scans under finite deadlines, not constant-cost operations. Ordinary append transfers/writes only the incoming batch and narrow declaration/structural checks; it never fetches all existing prompts/keys. Existing mandatory-filter compatibility may require database membership scans, not a browser collection.

## Limits, transport and interface

`validateIncrementalBatch` uses the existing strict Zod JSON v1 structural schema, including all answer references, identity/category/selection/metadata/filter rules. It caps raw input at 2 MiB/5,000 questions and errors/warnings at 100. Draft coverage warnings inspect observed incoming blocks only; they do not expand a potentially large advertised Cartesian product in application memory. Coverage administration pages report observed and advertised conjugation blocks, actual slot counts and required persons. Complete current-rule certification remains S-QS-07.

| Operation | Bound |
|---|---|
| HTTP body and SQL batch | 2 MiB, including envelope overhead; 5,000 incoming questions |
| Item edit | 100 replacements/removals, 2 MiB |
| Reference copy | 1,000 work records/page; declaration/content pages additionally 512 KiB, historical one-item exception up to 2 MiB |
| Protected question page | 100 items and 512 KiB; one historical item up to 2 MiB, explicit failure if unrepresentable |
| Small metadata/coverage/history/warning page | 100 records/128 KiB |
| Prefix search | 120 literal characters; no SQL wildcard interpretation; membership hash predicates retain exact text rechecks |
| Export | Current bounded content page, at most 2 MiB ordinary v1 JSON; structural manifest downloaded separately |

Collections have no fixed total count/serialized-document cap. Legacy 6,000/2 MiB full-document workflows remain unchanged. Start/retry, signed context, submission, selected-attempt, study, abuse and PostgREST row limits remain unchanged. No capacity/latency claim follows from small fixtures. Full validation and source-copy parity remain O(N); membership snapshots remain O(sum of revision sizes).

`/api/admin/scalable` authorizes before work, checks same origin and admin rate quota, stream-caps the request before strict UTF-8/JSON parsing, maps provider errors into Italian and uses private/no-store responses. Preview signs actor, exact raw/normalized request intent, group/revision, action, expected generation/pointer and operation UUID with a separate HMAC domain. Confirmation revalidates the incoming batch. Exact committed receipt recovery precedes token expiry rejection; an uncommitted request still requires an unexpired authenticated preview. Item proofs bind logical ID, expected immutable version, actor and generation. Content/secondary-list cursors authenticate actor, revision/generation and exact query. No browser version or validation flag establishes authorization.

The paged admin component reuses the existing question renderer and visual item editor. Draft routes choose this adapter only for explicit versions context; pre-installation and explicit legacy contexts retain the existing workflow. Partial forks show progress/resume instead of editable content. Search/page transitions protect unsaved edits. Incoming preview questions, answer variants and warnings can be inspected in bounded pages. A failed confirmation retains exact bytes, token and operation UUID for retry. Only the operation UUID is kept in sessionStorage, never the raw upload/answers; the displayed ID and status action permit recovery after refresh. A missing/uncommitted operation requires reselecting the JSON and a fresh preview. Cancellation/closure does not undo committed batches.

Export manifests bind revision, generation, query, positions, count, exact compact UTF-8 part hash and next cursor, and identify the paged original declaration endpoint. Parts contain only relevant declarations/labels; the full ordered declarations remain separately inspectable/downloadable. A part is a draft import batch, not a standalone publication certificate. No automatic reassembly, reimport or publication is supplied.

## Verification and handoff

Use only the three `question-storage-imports*` integration suites through `scripts/test-local.mjs`, the selected unit/component suites, typecheck, scoped ESLint and whitespace/scope review. SQL functions are exercised as owner with synthetic admin claims, never by granting application roles a test bypass. Real JWT/SQL-role probes cover all learner/admin states, revocation, raw access denial and closed wrappers. Fresh replay and a small populated pre-06 forward database prove additive installation without changing original rows/security/FKs. Reuse earlier scoring/history/public secrecy evidence for unchanged code. Record actual results and failures in IMPLEMENTATION_PLAN; never infer activation success.

Browser/physical-device/computed-layout certification, volume/cost/headroom forecasts and successful activated HTTP writes remain later gates under the owner's reduced S-QS-06 validation boundary. S-QS-07 must perform complete generation/rule-bound row/declaration/coverage validation, produce matching summaries/inventory/slot counts and atomically publish only that exact generation. It must reconcile copy-job completion with registry certification without weakening immutable content or legacy parity. Before any operational writes, later review must complete companion lifecycle behavior, compatible historical FK retirement prerequisites, activation/runbook security and deployment/schema-cache checks. No such work or environment activation occurs here.


## S-QS-07 handoff (2026-11-16)

S-QS-07 now supplies separate whole-generation certification, certified summaries, transaction-bound atomic publication and explicit historical recovery. Copy/import completion still grants no publication readiness. Operational mutation wrappers remain closed; see [the publication contract](question-storage-publication.md).


## S-QS-08A lifecycle handoff

The dormant companion lifecycle implementation, source-copy rules, exact deletion impact, private authorization and remaining transport/FK gates are documented in [the lifecycle contract](question-storage-lifecycle.md). Earlier deferred-lifecycle statements describe the pre-08A boundary; operational companion mutations remain closed pending S-QS-08B and separately authorized acceptance/activation.


## S-QS-08B transport handoff

The approved double-gated service transport and remaining historical/activation
boundaries are documented in [the administration transport contract](question-storage-admin-transport.md).
Earlier closed-wrapper statements remain true for those delivered wrappers; the new
service entry point defaults to disabled and is exercised only in approved disposable tests.
