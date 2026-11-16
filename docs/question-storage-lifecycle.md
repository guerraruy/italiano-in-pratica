# S-QS-08A — Dormant companion lifecycle

`20261116020000_companion_lifecycle.sql` completes private lifecycle composition without enabling operational companion mutations. No historical FK, existing migration, backend selector or educational record is rewritten by installation. S-QS-08B must supply reviewed authenticated transport; S-QS-09 still owns separately authorized environment installation/activation.

## Operations

- `private.qs_delete_group(group, fingerprint, 'ELIMINA', legacy_only)` locks the affected family/group/revision graph, rechecks the live administrator and complete impact fingerprint, blocks unfinished external source copies, then deletes only the selected group's content/history and companions. All cleanup and source detachment share one transaction. Public `delete_quiz_group` permits only legacy-only groups in this release; companions return an Italian inactive error.
- `private.qs_allocate_group(input)` creates one unpublished same-family group, protected provenance and draft/job using the existing import/fork engine. Required source group timestamp/current publication, requested number/title and actor-bound operation UUID are immutable request intent. Exact replay returns the original destination; changed intent or a numbering collision rejects atomically. Source schema/settings/import provenance and exact question/option/answer order survive. `qs_import_copy` retains bounded pages and destination-owned immutable versions. Partial copies remain noneditable and unpublished.
- `private.qs_allocation_status(input)` accepts only source group/operation UUID and returns the original actor's compact allocation progress, or null. The job retains a protected allocation-source audit UUID/hash independently of the nullable live source reference, permitting recovery after source deletion. It adds no source FK or raw application-role access.
- `private.qs_manage_group(input)` withdraws a published group or archives a nonarchived group using the existing expected timestamp/pointer contract. It retains the pointer, published revision status, content and history. Group visibility hooks invalidate draft certification. New starts/catalog/study access disappears; pinned grading and historical corrections remain available through their existing trusted boundaries. There is no unarchive, automatic cancellation or pointer rollback.

## Impact and source protection

The deletion state returns compact counts and a deterministic SHA-256 fingerprint from one statement snapshot. It hashes every original and companion dependency, including inbound source links, generations, jobs, validation checkpoints and immutable receipts. Fixed-size row hashes are sorted/folded; no entire question/key/history JSON collection is accumulated. This remains O(N) work with finite deadlines, not a constant-time or large-volume performance claim.

Logical question counts use each revision's explicit backend (legacy when absent), so backfilled legacy questions count once. Physical owned versions/keys are separate, including retained unused versions. Existing active-or-latest revision selection is preserved. Distinct destination groups count once; unfinished external copies are a separate blocker. Responses contain no answer keys, learner rows, version UUIDs or content hashes. The existing private admin confirmation fingerprint remains permitted.

Copy creation/pages and source mutations use the existing family → sorted groups → sorted revisions lock order. Deletion discovers affected groups, locks their families/groups and rejects an expanded inbound reference set before proceeding. Active jobs block destructive source operations and mutable-source edits. Completed jobs are distinguished from registry `copying`, which also describes an uncertified or edited draft.

Legitimate source deletion clears only completed external copies' live source IDs in registry/job/lifecycle metadata. It retains digests, source generation/count, request identity, audit, destination versions/memberships/certification and attempts. Both job/registry source IDs become null together, preserving future certification compatibility. Withdrawal/archive do not require detachment because their source revisions remain present. No source is silently cancelled or cross-group version shared.

## Authority and failure

A private default-deny `lifecycle_intents` relation binds operation, actor, target, transaction and expected visibility/pointer or deletion fingerprint. Only independently authorized private lifecycle routines create intents, after locks/checks. Operation-specific guards permit exact deletion/detachment or visibility transitions; published pointer changes still require the separate generation-bound publication intent. Pointer clearing is reserved for explicit deletion. Caller GUCs, old receipts, direct table edits and client actor IDs cannot supply authority.

Ordinary immutable updates/deletes, sealed validation mutations and raw private reads remain denied. Account-erasure actor-null exceptions remain intact. Failure rolls back rows, source links and transient intent; success removes the intent. Deadlocks/lock timeouts abort safely, and changed impact requires a new preview. The established owner-invoker context remains only for legacy guards, alongside the new private intent checks for companions.

Permanent group deletion remains the existing sole history-removal exception. Unpublish/archive and independent copying preserve historical grades. Native versions-only saved attempts still encounter the original retained question FK: no legacy mirroring or FK retirement is provided here.

## Interface and acceptance boundary

Deletion previews show logical counts, separate physical version/key counts and an Italian active-copy blocker. Typed confirmation cannot submit while blocked. Copy forms retain only the operation UUID in sessionStorage for uncertain-response recovery and replace it when allocation fields change. Existing draft progress rendering is reused; native mutation routes remain inactive. Server composition accepts injected transports only outside the operational adapter; no owner credential or test transport enters Next.js.

Focused synthetic disposable tests cover cleanup states, source independence, allocation/replay/status, live-role denials, contention, rollback and populated forward preservation. Responsive checks concern the changed impact/confirmation interface and existing affected lifecycle journeys, not activated native administration. Exact commands, counts, failed iterations and limits are recorded in IMPLEMENTATION_PLAN.md. No 64k/100k benchmark, live-content action, everyday LOCAL connection or hosted activation is part of this work.


## S-QS-08B transport handoff

The approved double-gated service transport and remaining historical/activation
boundaries are documented in [the administration transport contract](question-storage-admin-transport.md).
Earlier closed-wrapper statements remain true for those delivered wrappers; the new
service entry point defaults to disabled and is exercised only in approved disposable tests.
