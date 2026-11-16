# S-QS-07 — Dormant certification and atomic publication

This is backend preparation for owner review, not installation or activation. Operational import/edit/fork/certification/publication/recovery wrappers remain closed. No runtime flag, caller GUC, application owner credential or test grant opens them. Only the guarded runner's disposable synthetic databases are authorized; everyday LOCAL, staging and production are excluded. No original FK is removed and no existing registry backend is switched.

## Certification protocol

`20261116000000_generation_bound_publication.sql` reuses the existing private validation, summary, inventory and slot tables. It adds generation-scoped `certification_progress`, immutable `certification_pages` request receipts and immutable `publication_receipts`. All have default-deny RLS and no raw application-role grants. Actor references permit account erasure without deleting content or making an erased actor claimable.

Private operations are owner-composition only; every entry independently checks the live verified approved admin and locks family → groups → revisions → registry/run. Mutations retain 5s lock waits and 60s statement deadlines; status reads use 15s. These functions are not callable by anon, authenticated or service_role.

| Private operation | Contract |
|---|---|
| `qs_cert_begin(input)` | Revision, exact generation and expected active pointer. Requires a sole, nonarchived draft with a consistent completed copy job. Initializes or resumes the supported `question-storage-v1` run. Import completion never grants readiness. |
| `qs_cert_page(input)` | Revision/generation and optional limit 1–500. Returns the exact next protected header/declaration/question/coverage page plus step/hash. No browser bank reconstruction. |
| `qs_cert_attest(input)` | Same target/limit, exact step/page hash and bounded safe server-Zod errors. Independently reconstructs the page and SQL checks. Commits checkpoint, digest, errors and derived contributions together. Replayed steps require the original request hash and return current progress without another page. |
| `qs_publish(input)` | Revision/generation, exact `ruleVersion` and expected pointer; ≤16 KiB, no document/keys. Requires a sealed complete certificate and matching ready summary/registry evidence. |
| `qs_import_begin(input)` recovery action | Explicit `recovery:true`, selected retained published same-group source and expected current pointer. Ordinary correction still requires the current source. Certified versions publications are valid immutable copy sources; `qs_import_copy` retains bounded resumable reference copying. |

`lib/validation/revision-certification.ts` applies the original strict question Zod schema to every protected question and the existing header schemas plus bounded normalized declaration schemas. It never invokes a whole-revision validator or treats a batch's missing coverage as complete validation. SQL checks the full collection's immutable references/hashes, group/ID/type/dimensions, metadata/declaration membership, policy, shuffle, unused declarations and complete coverage. Existing constraints independently reject duplicate logical IDs/positions, malformed options/keys, hash collisions and label ambiguity. No constraints, triggers or RLS are disabled.

`lib/admin/scalable-publication.ts` provides bounded trusted-server page composition with an injected transport and a closed operational publication adapter. It contains no database-owner credentials. Future service transport must perform server admin authorization before the service-only attestation boundary; its operational RPC stays closed here. Private disposable tests use the same Zod validator and the real private SQL implementations. Visible administration and legacy publication code are unchanged.

Each page contains ≤500 work units and ordinary protected content ≤512 KiB (conservative SQL envelope budget 520,000 bytes), with one historical item up to 2 MiB. Unrepresentable items fail explicitly. Collections have no fixed total question/serialized-document ceiling. Existing upload, attempt, context, submission and PostgREST limits remain unchanged. Generation and phase cursors are strict; the database reconstructs page identity rather than trusting browser claims.

## Certified summaries and digest

The traversal covers every normalized declaration, every ordered membership/version/key, observed coverage blocks and all advertised verb×tense combinations, including wholly absent pairs. Imperative always checks both four-person polarities and exclusions; personal forms retain six persons; impersonal forms require exactly one candidate; original pronouns retain eight distinct minimum slots, independent of candidate counts. Reflexive/ne policies and all-questions semantics are preserved.

Question pages increment actual metadata inventory counts for all seven supported dimensions, including the derived unassigned-subtopic sentinel. Coverage pages produce exact candidate counts and required block size for every required slot, including zeros. A complete summary stores total questions, selected-All count, engine and the current generation/rule/digest. Conjugation selected-All counts slots; legacy pronouns count eight slots per subject; all-questions pronouns and independent groups count all distinct questions. All verbs remain in one logical group.

Digest v1 starts with SHA-256 of UTF-8 `question-storage-v1`; each ordered record advances `SHA256(previous_bytes || UTF8(canonical(record)))`. Header and normalized declaration records preserve optional presence and ordering. Question digest records bind position, stable ID and protected immutable content hash; coverage records bind exact slot/count evidence. Canonicalization is the existing byte-sorted SHA-256 v1 contract. Page identity hashes additionally cover exact bounded protected content, phase/cursor and exhaustion. This is distinct from legacy source parity and fork-copy digests. Page size does not change the complete-generation digest.

Only zero-error completion after every phase/count check seals the validation/summary and marks the versions draft ready. Current complete-generation derived rows and progress are guarded against modification. Membership, declaration, revision header/settings/provenance, material family header and group pointer/visibility edits invalidate drafts through database hooks: advance generation, demote to copying, clear verified evidence, fail prior certificates and mark summaries incomplete. No immutable question is copied or reconstructed merely to invalidate certification. New certification rebuilds derived evidence; old failed-run errors/checkpoints remain private audit records.

S-QS-05 public readers require complete matching summary generation/rule/count/digest; partial/stale derived work is not public. Catalog summaries and inventories contain no keys, explanations, protected version UUIDs, hashes or audit data.

## Publication intent and recovery

The private publisher creates its receipt only after post-lock authorization, complete certificate/summary/registry checks and a live initiating-admin check. Receipt binds the current PostgreSQL transaction ID, authorized actor, target revision, generation, certificate tuple/rule/digest, expected old pointer and publication time. A valid certificate alone grants no publication authority. The narrow boolean `public.qs_publication_guard(uuid)` lets the existing invoker snapshot trigger distinguish this path without raw private-table grants; only authenticated eligible admins can inspect a versions decision. It returns no educational content.

In the same transaction the publisher freezes revision publication/audit fields and changes the group pointer/visibility. Registry/header/snapshot/pointer guards enforce the exact intent; no caller-set flag is accepted. Final publication checks the sealed certificate and summary in bounded work, without copying content/memberships or rescanning the collection. Prior publications and attempts remain unchanged. Two administrators sharing an expected pointer serialize; after one commits the other conflicts. Public readers see the old or new complete MVCC snapshot; multi-request readers retain existing publication-token checks.

A failure before or after the pointer statement rolls back revision, pointer and receipt together; no partial publication or surviving success receipt is possible. The previous pointer remains authoritative and the draft/certificate remains available for explicit retry if unchanged. A killed certification page leaves the previous committed checkpoint; unchanged pages resume and exact lost-ACK delivery does not double-count. Ordinary validation failures retain bounded Italian field-path errors (up to 1,000 examples plus total count), never answers/provider text. A failed transaction cannot audit itself durably: caught errors must be retained as protected operator reports outside that transaction; abrupt process termination can prevent a report, leaving checkpoints and explicit database failure codes as the recovery authority. No claim of a durable rolled-back failure INSERT is made.

`public.qs_validation_status(input)` is an approved-admin, no-key bounded audit read: exact revision/generation, phase/step/counts and ≤100 error examples/128 KiB per page. It cannot certify or publish. The four operational wrappers remain closed; the validation-page wrapper is service-only and also closed.

Recovery is a new hidden draft from an explicitly selected retained same-group published snapshot, using the existing resumable copy protocol. Same-group copy shares exact immutable versions. Source publication and existing histories do not change. Fresh current-rule certification and explicit publication are mandatory; a historical snapshot that fails today's rules stays unpublished as a recovery draft. There is no backwards pointer flip or automatic educational repair.

## Helper coexistence and remaining gates

A pre-07 installation of the secured legacy parity helpers remains supported: the new registry guard preserves independent owner-operated legacy parity attestation. Fresh replay needs no operational helper installation. The old helper installer now refuses before any function replacement if S-QS-07 tables exist, so it cannot silently restore obsolete closed guards. Future S-QS-09 installation requires a separately reviewed final-schema installer; the refusal is not permission to bypass it.

Version-only saved history remains blocked by the retained original FK; grading of privately published synthetic versions and original legacy saved history can be tested without removing it. Real activation still requires complete legacy parity, additive-FK validation, separately authorized original-FK retirement and companion-aware lifecycle safety. S-QS-08 owns capacity/latency/large-declaration, activated HTTP/browser/mobile/accessibility acceptance and outstanding minor UI reruns. No capacity claim follows from these small fixtures. S-QS-09 alone performs separately approved environment installation/activation. No real content, backend activation, staging or deployment is authorized here.


## Deferred companion lifecycle ownership

Companion lifecycle completion means integrating the existing management operations with both stores: accurate logical-question versus physical-version deletion impact/fingerprints; guarded `ELIMINA` cleanup of companion jobs, receipts, validation, declarations, memberships and owned versions/keys in dependency order; active-copy/source-reference handling; and compatible independent-copy, withdrawal and archive dispatch. It does not authorize garbage collection, historical pruning or automatic regrading. Same-group recovery and immutable reference copying are already implemented in S-QS-06/07.

These remaining management operations are not certified for operational versions collections. Existing companion foreign keys/immutability guards prevent legacy deletion from partially removing such data; native visibility changes that require a fresh publication intent fail closed. The closed operational wrappers and absence of live versions activation make this an activation prerequisite, not a missing S-QS-07 certification/publication guarantee. Legacy-only management remains unchanged.

No approved later task currently owns executable lifecycle-completion changes. S-QS-08 owns acceptance and activation-runbook review, with no blanket schema-change authorization; it must identify the necessary lifecycle work and return it to a separately reviewed, owner-approved implementation task. S-QS-09 owns environment installation/activation and must remain blocked until that lifecycle task and its preservation/security checks pass. Neither task's milestone implicitly authorizes that implementation, FK retirement or environment mutation.


## S-QS-08A lifecycle handoff

The dormant companion lifecycle implementation, source-copy rules, exact deletion impact, private authorization and remaining transport/FK gates are documented in [the lifecycle contract](question-storage-lifecycle.md). Earlier deferred-lifecycle statements describe the pre-08A boundary; operational companion mutations remain closed pending S-QS-08B and separately authorized acceptance/activation.


## S-QS-08B transport handoff

The approved double-gated service transport and remaining historical/activation
boundaries are documented in [the administration transport contract](question-storage-admin-transport.md).
Earlier closed-wrapper statements remain true for those delivered wrappers; the new
service entry point defaults to disabled and is exercised only in approved disposable tests.
