# S-QS-09D — Offline LOCAL package and safety review gate

**PARTIAL: authoring available; operational gateway blocked. Installation NO-GO.**
No database execution entry point is supplied. This package cannot grant installation
or native activation. The owner's 09D request authorizes authoring/static validation;
there is no 09D task entry in `IMPLEMENTATION_PLAN.md`. That file and `SPEC.md` are
unchanged. Dependencies: accepted 09C checkpoint
`2949e27b00e4e11baefe543c753c5779daf0d162`, 09B's reviewed phase requirements,
and completed disposable 08C/08 acceptance. Their evidence is reused, not rerun.

The intentionally isolated module `scripts/question-storage/local-package.ts`
imports neither a DB driver nor subprocess utilities. It does not import the
disposable runner, discover credentials, start resources, or implement backfill.
The separate lock pins migration/helper/tool/config/dependency/document bytes and
CLI version 2.122.0. It is a source manifest, **never an applied-state ledger**.
Changing pinned artifacts requires review and a newly reviewed lock, not automatic
acceptance. The actual CLI binary/image/runtime/recovery-build hashes still need
operational evidence. A matching package-lock version is not binary verification.

## Offline operator commands

These commands access repository files only; neither contacts Docker or a database:

```sh
node --experimental-strip-types scripts/question-storage/local-package.ts check
node --experimental-strip-types scripts/question-storage/local-package.ts prepare /private/tmp/iip-09d-review-UNIQUE
```

Use a new owner-controlled directory. Existing destinations are refused. Output
directories are 0700; files 0600. Failed preparation can leave partial output:
retain/inspect it and use a new destination. No automatic cleanup or overwrite.
The output contains 32 byte-exact SQL files in `review-prefix`, seven in
`withheld-suffix`, flattened `pinned-support` artifacts and `review-manifest.json`.
There is deliberately **no** `supabase/config.toml` or executable workdir routing.
Do not rename these directories into a live CLI workdir. Preparing the withheld
files for review does not expose them to CLI execution or approve their use.

`reviewPhase(inventory, input, now)` is a pure strict-JSON checklist validator for
one phase. It checks a freshly observed target against its approved target record,
artifact/ledger/baseline/fence bindings, the immediately preceding phase receipt,
the exact phase approval record and required evidence references. It always returns
`execution: NO-GO`. No phase advances automatically. Phase 7/native activation is
not accepted. This is **not an operational authorization verifier**: SHA-256
references are not signatures or proof of evidence contents. Fabricated synthetic
records can pass structural review; they can never enable execution here.

Target records require the exact repository/project, local Unix Docker endpoint,
`desktop-linux` context, named DB container, pinned PostgreSQL image, database and
owner, system identifier from 09C, and loopback DB/API endpoints 55322/55321.
Container ID, volume and image digest must match the separately approved record.
Any identity change requires fresh inspection and a reviewed package change.
Neither historical identity nor a matching port establishes the current target.
Fresh observations are limited to five minutes, with no future timestamps; this
is a conservative review-record limit, not a transactional fence or TOCTOU proof.

## Phase inputs, approvals and hard stops

The task's phase numbers below differ from 09B's P0–P9: recovery readiness is
included in preflight; optional cleanup is excluded completely.

| Phase | Permitted future operation, only after separate authorization | Mandatory reviewed evidence / stop |
|---|---|---|
| 0 Preflight | Read-only target and frozen-state verification | Exactly 28 authentic ordered versions/names, nonempty statement arrays; last `20261115000000`; no native schema. Fresh 09C checks, complete preservation baseline, approved tested backup/recovery, persistent writer fence and drained requests, isolated routing/CLI proof, capacity and deadline compatibility. |
| 1 Prefix | Standard CLI only, unchanged files through `20261115040000` | Four pending files only, exact 28→32 prefix; initial 28 rows unchanged. Transactional effects, source and security match; no publication receipts. |
| 2 Companions | Existing owner-only `install` then bounded `copyRevision` | Exactly 32 rows and effective pre-07 guards. All retained revisions, including drafts/superseded publications. Checkpoint/source digest/generation rechecked. Default 500 records/512 KiB per page; historical one-item exception ≤2 MiB. No fixture's two-row sizing, whole-run transaction or new backfill. |
| 3 Certification | Existing independent `certify`, locked `finish`, fresh independent certification/readiness | Scope `all`, exact revision manifest, complete/equivalent, zero mismatches; ordered fields/options/keys/accepted alternatives/explanations/settings/declarations/provenance and source digests/generations match; ready legacy registry and unchanged source. A question count or publication coverage report is insufficient. |
| 4 Suffix | Standard CLI only, seven unchanged files `20261116000000`–`20261117020000` | Fresh phase-3 evidence required before suffix staging. Exact ledger 32→39; initial rows unchanged; final guards/ACL/RLS and content parity match. Missing companions past boundary stop; never reinstall old guards. |
| 5 References | Independently validate native membership and saved-reference graph; separately approved owner transition | Full membership→version→key/group/type chain, exact catalog/dependencies and all retained answers checked. Dormant `qs_transition_history_references` adds/reuses and validates replacement FK before retiring only the discovered legacy FK, atomically. Verify validated catalog postconditions. Any conflict/orphan stops. |
| 6 Post-installation | Explicitly scoped compatibility/preservation verification | 39-row ledger; effective schema/security/RPC signatures/cache/deadlines and compatible app, source preservation and reference postconditions verified. Backend stays legacy/native disabled. Keep writers fenced while activation is deferred. |
| 7 Activation | Excluded | Requires separate owner authorization, reviewed activation change and operational/security release gates. Successful installation is insufficient. |

Every phase requires reverified preflight evidence and explicit authorization bound
to the phase, exact package, target, observed ledger, frozen baseline, fence and
previous receipt. Receipt references must be privately retained/reviewed; they are
not a second ledger. Unknown schema/history, missing approvals, stale/missing
certification, unfenced writers, uncertain transactions, failed preservation,
resource/deadline/cache/privilege incompatibility or failed recovery readiness stop.

Fresh 09C evidence must verify the current lifecycle columns/old-column absence,
PK/index/FK validation and bindings, copy guard, ACL/RLS, corrected management and
draft RPCs (owners/config/signatures), classifier, validated settings CHECK,
four reserved taxonomy IDs, lifecycle/copy-source/provenance integrity and settings,
filters and category consistency across **every** retained revision. Preserve and
quote-compare authentic ledger SQL, including the two accepted historical differences
`20261029070000` and `20261030000000`. Conditional acceptance is not whole-schema
equivalence. Never rewrite/replay/stamp history or infer a corrective migration.
`inspectLedger` verifies ordering and original-row preservation only; semantic and
authentic-history checks require the separately reviewed evidence.

Preserve all educational/Auth/profile/approval/admin/unrelated data with protected
per-table hashes and ordered per-revision baselines. Historical 09A counts are not
gate constants. Attempts/answers are disposable but are neither deleted nor assumed
to reference disposable questions. Any deletion prerequisite stops this path and
requires a separate exact deletion manifest/authorization; no cleanup API exists.

## Reuse, interruption and recovery

The existing `tool.ts` algorithms, helper SQL and dormant transition remain the
future execution primitives. Disposable `openDisposable`, `phased.ts` and harness
guards remain unchanged. No bypass or LOCAL URL flag is added. `captureLegacy`
now uses 08C fixture's aggregate-safe CASE, complete pg_proc/pg_aggregate metadata
and trigger bindings. This narrow change is statically checked only. Its catalog
digest contains OIDs and is suitable for same-target snapshots; it is **not** a
semantic restored-schema comparator. Compare restored signatures, names, owners,
ACLs, definitions, aggregate support functions and trigger bindings separately.

After interruption, reverify identity, fence, actual ledger, catalogs, source
baseline and database checkpoints/receipts. Prefix/suffix may resume through standard
CLI only from an exact approved contiguous prefix with unambiguous atomic effects;
at the verified completed boundary do not invoke CLI again. Never repair/stamp or
manually replay SQL. Companion pages are generation/digest-bound and resumable;
retain committed pages and inspect the checkpoint before retry. Certification may
be rerun on the frozen state; finalization must be reconciled against registry
readiness, then independently recertified before suffix. Do not infer DB progress
from the offline review files.

For lost acknowledgments inspect real committed checkpoints, operation UUID/actor/
payload receipts, source generations and ledger/schema postconditions before any
retry. Reference-transition idempotence requires matching validated FK postconditions;
conflicting definitions or ambiguous partial DDL require manual forward resolution.
HTTP cancellation only aborts the caller/transport; PostgreSQL can continue and
commit. Preserve finite DB session/outer deadlines (60s maintenance/5s lock, 15s
applicable reads/saves, finite connection/pool waits) and the 80s admin caller
budget. Do not assume CLI session settings survive each migration; prove them in
rehearsal. Earlier committed phases do not roll back with later failures.
After native saves, preserve new results and use compatible forward recovery;
never restore the legacy FK blindly, fabricate legacy mirrors or rewind the ledger.

## Remaining gateway blockers and separately authorized rehearsal

There is no reviewed/proven existing-stack workdir routing adapter yet. Supplying
an executable adapter now would treat untested `--workdir` routing as operational
proof. No backup/restore recipe, recovery budget/custodian/retention, persistent
fencing implementation or measured resource reserve has been approved/proved for
this target. Boolean claims or unit fixtures cannot resolve these gaps. Therefore
09D delivers the offline package/review portion only and stops before live gateway
implementation. No database calls are hidden behind a dry-run switch.

A separately authorized isolated rehearsal must:

1. Approve protected authentic-state export/backup and restore method, scope,
   retention/custodian, recovery budget and isolated resources. Include Auth/private/
   ledger/roles/sequences/config/external dependencies; disable outbound side effects.
2. Pin/review the exact executable CLI/runtime/images, staged routing adapter and
   compatible app/forward-recovery build. Prove routing cannot touch everyday ports/
   volumes or initialize/adopt another stack. Preserve authentic old ledger SQL.
3. Prove persistent ingress/API/direct-writer fences, draining, operator advisory
   locking, bounded DB/CLI/connect/pool waits and numerical disk/WAL/temp/headroom
   reserves (09B requires ≥30% disk plus separate working space). Capture quiescent
   backup/baselines; verify isolated restore and semantic schema/security parity.
4. Rehearse this exact phased sequence on the isolated authentic restored state,
   including interruptions/lost acknowledgments, unchanged initial ledger rows,
   all-revision independent certification, final aggregate-safe capture, validated
   reference transition and forward recovery. Retain protected per-phase/per-revision
   receipts before scratch cleanup. Tiny unit fixtures are not operational proof.
5. Obtain separate owner decisions for any revealed drift/additive repair. Rehearsal
   success still does not authorize everyday LOCAL installation, FK retirement,
   history cleanup, native activation, educational imports or deployment.

Static validation for this authoring scope: focused Vitest unit file, Node syntax/
offline inventory check, scoped TypeScript/ESLint and `git diff --check`. No live
SQL parse/execution, migration campaign, browser/full app suite, infrastructure,
backup, restore, certification workload or performance measurement is warranted.
