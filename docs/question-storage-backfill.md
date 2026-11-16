# S-QS-03 — Disposable backfill and parity operations

This is preparation for the immutable storage architecture, **not activation**. The owner approved the task-specific plan and owner-only operational helper SQL on 2026-11-15. The foundation migration remains unchanged. No new migration, relation, column, FK, application route, resolver or public RPC is introduced.

Only disposable synthetic Supabase resources are authorized. Everyday LOCAL, staging and production are prohibited, including read-only connection attempts. The executable refuses endpoints other than `postgresql://postgres:…@127.0.0.1:55422/postgres`; it also requires an explicitly named `iip-tests-<12 hex digits>` Docker project, verifies its actual port binding/project label before connecting, checks the synthetic seed marker and verifies database ownership. It never reads `.env.local` or discovers credentials. Existing test guards remain unchanged.

## Privileges and SQL installation

`scripts/question-storage/helpers.sql` is an operational artifact, outside `supabase/migrations`. Install **atomically**, through the tool's `install` action, in the freshly owned disposable database only. Do not run it as individual autocommit statements. The installation transaction preserves the existing migration ledger and changes only these two foundation function bodies: `qs_child_guard`, `qs_registry_guard`. Their existing owners, SECURITY DEFINER attributes, empty search paths, deadlines and revoked EXECUTE grants remain intact.

New `private.qs_bf_*` helpers use **SECURITY INVOKER**, qualified static relations and empty search paths. No new definer privilege is required. PUBLIC, anon, authenticated and service_role have no EXECUTE grants on any new helper and no new table privileges. The only authorized execution identity is the owner of `private.revision_storage`, currently `postgres` in the disposable fixture, with session identity and effective role both matching that owner. There is no separate migration role grant. Provisioning another role is outside this task. SQL-owner credentials stay in the operator environment, never client payloads or reports.

Helpers:

- `qs_bf_owner`: checks session owner and effective-role selection, including calls through the existing definer guards.
- `qs_bf_document`, `qs_bf_digest`, `qs_bf_declarations`: source reconstruction, streaming source/provenance digest and ordered declaration records.
- `qs_bf_source_match`: proves exact source parity before any permitted published companion INSERT. It requires a legacy/copying registry. Published companion UPDATE/DELETE remains forbidden.
- `qs_bf_batch`: bounded source-derived population, version reuse, conflict checks and atomic checkpoint updates.
- `qs_bf_page`: generation-bound page execution/replay. A stale, already committed request returns the current checkpoint with `processed=0,replayed=true`; it does not execute the next page.
- `qs_bf_assert_equal`, `qs_bf_finish`: locked, independent SQL parity enforcement before recording legacy parity readiness. The offline certifier does not use these helpers as its comparison oracle.

No bypass GUC, trigger disabling, RLS disabling, dynamic caller SQL, constraint removal, immutable-version repair or application-role privilege expansion exists. The operational catalog-ACL revocation loop uses only discovered `qs_bf_*` signatures. All content SQL uses fixed qualified names.

## Future S-QS-09 installation and helper retirement

This section defines a future review gate, not authorization to install into a real environment. S-QS-09 must obtain separate environment-specific owner approval and rehearse an exact, versioned installer against the final S-QS-04–08 schema. The current CLI remains disposable-only; do not bypass its endpoint/project guards. Do not blindly replay this task's `helpers.sql` after later tasks have refined the same guard functions: the activation installer must preserve their reviewed backend-aware behavior. Record the approved artifact fingerprint, target database/owner, original function definitions/ACLs and installation outcome; install atomically with the source freeze and finite deadlines described above. Verify owner identity, all helper EXECUTE revocations, unchanged table grants/RLS, safe search paths and application-role denials before running backfill.

The default post-backfill policy is to **retain the helpers secured**: ownership remains with the explicitly authorized database owner; PUBLIC, anon, authenticated and service_role retain no EXECUTE privileges, and no owner credentials are placed in the application. Retain private reports and registry evidence. The revised `qs_child_guard` and `qs_registry_guard` call `qs_bf_*` functions, so dropping helpers while these bodies remain installed would break ordinary trigger execution. Revoke application access rather than removing dependencies blindly; owner access is controlled through operator credentials and operational authorization.

Optional removal requires separately reviewed forward SQL and a disposable rehearsal: first replace dependent guard bodies with the final secure backend-aware implementations, preserving immutability, certified readiness and compatible legacy behavior; then inspect both function bodies and catalog dependencies, and drop only the explicit reviewed helper signatures with `RESTRICT`. Never use `CASCADE`, disable triggers, restore obsolete S-QS-02 guards over an activated schema, delete migration evidence/content, or alter application grants to make removal succeed. Recheck the resulting trigger dependencies, ACLs/RLS and legacy/history behavior before completing the S-QS-09 maintenance window. This task supplies no live installer or removal command.

## Execute, resume and certify

Use Node 22.23 or another project-supported Node version with TypeScript stripping. Supply `SQS03_DATABASE_URL` privately, through the disposable runner/operator environment; never put credentials in command arguments or documentation. The guarded integration runner remains the supported automated way to create and remove synthetic resources; no persistent service or new runner mode is added.

For an already owned, verified disposable stack, use a **fresh report filename on every invocation**:

```sh
node --experimental-strip-types scripts/question-storage/tool.ts install iip-tests-0123456789ab /private/tmp/sqs03-install.json
node --experimental-strip-types scripts/question-storage/tool.ts backfill iip-tests-0123456789ab /private/tmp/sqs03-copy.json
node --experimental-strip-types scripts/question-storage/tool.ts certify iip-tests-0123456789ab /private/tmp/sqs03-certify.json
node --experimental-strip-types scripts/question-storage/tool.ts finalize iip-tests-0123456789ab /private/tmp/sqs03-finalize.json
```

The project name above is illustrative; use the exact newly owned project's label. These commands intentionally fail without the explicit disposable URL, ownership and Docker identity. They do not create or adopt a database. Helpers must already be installed for population/finalization. `certify` itself reads raw legacy and companion tables and can diagnose missing population without SQL reconstruction helpers.

`backfill` enumerates all revisions by UUID, not just active publications. Each revision's questions follow original positions, including gaps, with stable case-sensitive IDs. Versions reuse only exact same-group/question/public-and-key content through S-QS-02's collision-refusing primitive. Declaration definitions, values and optional labels retain their distinct original orders, including absent versus empty labels. Registry operation identity is the existing revision UUID, bound to the original full source digest. Internal version UUID allocation is intentionally not deterministic; logical content, ordering, reuse and progress are.

Each page writes at most 500 question/declaration work records and 512 KiB of canonical content. An individual historical item may occupy one page by itself, up to 2 MiB; larger items fail without truncation. Version/key/member writes and the checkpoint commit atomically. Use `copyBatch` or `qs_bf_page` for single bounded steps; a long-running CLI can be interrupted between steps and restarted with the same `backfill` command and a new report path. PostgreSQL rolls back an interrupted transaction; committed checkpoints remain. Lost acknowledgments are safe. An exact page replay uses its original request generation; the next request uses the current generation. No receipt/table or competing progress model is introduced.

Freeze editing, publication and group lifecycle operations for the selected source during a run, especially drafts. Each batch locks family → group → revision → registry, rechecks the entire original source fingerprint and rejects drift. The digest includes full stored header, settings, declarations, provenance, group/family identity/lifecycle rows and every original public/key row. An operator's freeze declaration is not accepted as integrity evidence. Ordinary legacy data remains authoritative.

`certify` opens a repeatable-read, read-only snapshot and independently queries the raw source and target. It uses its own TypeScript canonicalizer, reconstruction, exact field comparison and SHA-256 computation, never the writer's document/digest/parity helper. It checks missing/extra source and target IDs, ordering, public fields, options and option order, correct references, every accepted alternative and its order, explanations, metadata, grammatical membership projections, group ownership, matching protected key identities, canonical hash/version, ordered declarations/labels, registry source drift and all saved-answer membership references. Per-row dimension/type equality implies equal grammatical slot/type/category inventories; count agreement alone cannot pass. SQL constraints and the final locked helper independently enforce referential integrity. The original upload fingerprint remains provenance; it is not confused with the canonical stored-content hash.

`backfill` also certifies, but leaves registry state `copying`. `finalize` reruns independent certification and then calls the locked SQL attestation with its source digest and exact target generation. The SQL guard recomputes full parity, rejects stale evidence, and records `state=ready` with count/digest/time. **Backend remains `legacy` throughout.** No source revision/status/active pointer changes, no publication-rule certificate, no automatic regrading, no new-backend read/write, and no attempt FK changes occur.

## Outputs and recovery

Successful operational commands emit versioned JSON, a short Italian console summary and a `.txt` summary. Copy/certify/finalize also write `.before.json` and `.after.json` preservation baselines: counts and SHA-256 digests of all original public/private/Auth tables, plus a security/schema digest. Companion tables are excluded from the original-row baseline. Existing report paths are never overwritten; all files use mode 0600. These are private integrity artifacts: they contain protected source digests but no raw answers, prompts, credentials or version UUIDs. Keep their directory private. Console output never contains protected hashes.

The parity report records scope (`all` or one revision for programmatic diagnosis), complete/equivalent flags, checked revisions/questions, total mismatch count, up to 100 safe code/path/identity examples, per-revision source/generation evidence and original-data preservation evidence. A selected-revision certificate does not certify unselected revisions. Exit 0 requires complete equivalence and baseline preservation; mismatch/incomplete/error exits nonzero. Installation emits an installation JSON receipt only. Failures produce a concise private failure report with a safe SQL/error code when the output path is available; provider exceptions and answer-bearing SQL details are never printed. An abrupt OS kill may prevent a report, so the committed database checkpoint is the recovery authority.

- Interrupted transaction: restart; no half-version/key/member/checkpoint survives.
- Already committed page or completed unchanged run: verified no-op/replay; versions and memberships are not duplicated.
- Hash collision, conflicting protected key, inconsistent membership or declaration: fail closed; no silent overwrite, conflict-ignore repair or immutable row deletion.
- Source missing/drift or target alteration: certification fails, readiness is refused. Do not replace the original baseline or accept a new fingerprint over partial mismatching content.
- Changed legacy draft after parity: ordinary header editing invalidates readiness back to `copying`; retained evidence is no longer current. Legacy content remains editable. Direct source-row changes are independently detected by the source digest; `ready` is point-in-time evidence, never a perpetual assertion of a mutable source.
- Restart after **unchanged** partial completion is supported. A changed source or conflicting existing companion requires owner review. No automatic destructive reset is supplied. In disposable tests, build a fresh owned fixture/stack for a new source baseline; any cleanup/restart of retained conflicting content needs a separately reviewed operation. Published companions/immutable versions are never repaired in place.

## Limits and S-QS-04 handoff

Population payloads and writes are bounded. Full source-fingerprint rechecks and the final locked SQL parity scan are intentionally O(N) over each legacy revision, streamed without a whole-bank JSON aggregate and bounded by the existing 60s statement/5s lock deadlines. This favors exact legacy preservation over maximum throughput. No throughput/hosted capacity claim is made. A revision exceeding the deadline blocks preparation; do not extend timeouts or activate it. Independent content reads use one question per query, allowing the historical single-item exception without accumulating a bank in application memory. Reports retain bounded examples, but per-revision evidence and catalog/security inventories scale with revision/schema count. There is no large-volume benchmark in this task.

Certification proves equality to **stored** legacy data, not linguistic correctness or original upload byte equality (JSONB already discards source object ordering/whitespace). Historical publications are not republished under current pedagogical rules. Current source rows/provenance and saved histories remain intact. Companion-aware permanent deletion, compatible dual resolver, selective readers/summaries, new-backend validation/publication and all activation remain later tasks; do not populate real environments before those lifecycle gates pass.

S-QS-04 must obtain separate approval, refresh complete all-revision certification after any legacy edits, establish a final mutable-source write/lifecycle freeze and consume only current parity evidence. It must implement/test compatible grading/save/history resolution **before** any membership FK addition/validation/cutover. Preserve signed old guest contexts, stable IDs, option order, raw answers and original grades. No FK or backend switch is authorized by this report or by `ready`.


## S-QS-07 handoff (2026-11-16)

S-QS-07 refines the registry/derived/publication guards while preserving already installed secured legacy parity helpers. The old installer now refuses before replacing functions when S-QS-07 tables exist; it must not overwrite later guards. Fresh replay needs no operational helper installation. S-QS-09 must supply a separately reviewed final-schema installer. See [the publication contract](question-storage-publication.md).
