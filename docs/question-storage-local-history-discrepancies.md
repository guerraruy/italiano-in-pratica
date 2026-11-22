# S-QS-09C — LOCAL historical migration discrepancies

2026-11-22. **PASS for targeted discrepancy verification. Installation remains
NO-GO.** These findings support accepting two documented historical differences
under the conditions below; they do not authorize installation or certify the
whole schema/content. See [S-QS-09B transition/recovery plan](question-storage-local-transition-plan.md)
for the separate operational gates and P0–P9 sequence.

## Scope, provenance and access

Initial HEAD: `168a5067b0372ac39ae9879b84f0d031f6637993`; clean index/worktree.
Read `AGENTS.md`, `SPEC.md`, relevant S-QS-08C/final consolidation and transition,
acceptance/recovery evidence. There is no S-QS-09C entry in the implementation
plan: the owner's explicit task request supplies authority. That plan is unchanged.

Before database access, inspected relevant repository evidence and local retained
artifacts under `supabase/.temp/`, `tmp/` and matching temporary evidence names.
Recovered complete ledger statement arrays from:

- `supabase/.temp/operator-backups/impersonal-activation-20261106/before.json`
- `supabase/.temp/s-ui-02/installation/before.json` (2026-11-12T21:07:55.401Z)
- `supabase/.temp/s-conj-cap-01/installation/before.json` (2026-11-13T19:02:51.651Z)

All three contain identical rows for both migrations. Only their ledger fields
were extracted for comparison; no backup was decoded/restored and no private
learner values were printed. These are retained operator snapshots, not signed
proof of migration-time execution. Missing evidence was **current** relevant
catalog/data invariants and resolution settings, so narrow LOCAL inspection was
needed. Fresh stored rows also matched the recovered rows exactly.

Identity verified before connection: Docker context `desktop-linux`, local Unix
socket, project/workdir labels `italiano-in-pratica` and this repository;
container `supabase_db_italiano-in-pratica` (`f53aebbed236`), image
`public.ecr.aws/supabase/postgres:17.11.0.006`, matching named persistent volume.
DB binding `127.0.0.1:55322 → 5432`; Kong/API `127.0.0.1:55321 → 8000` matches
configuration and retained identity. Connections used the verified container's
local socket, database/user `postgres`. PostgreSQL system identifier
`7702122984348205093` matches the retained identity; PostgreSQL reports 17.11.
No staging, hosted, unknown or disposable database was contacted/started.

Two sessions: catalog snapshot **10:39:56.811240 UTC**, preconditions snapshot
**10:40:47.325129 UTC**. Startup `PGOPTIONS` set
`default_transaction_read_only=on`, `statement_timeout=15000`,
`lock_timeout=2000`, `idle_in_transaction_session_timeout=20000`, before connecting.
Each began `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`, asserted identity
and both read-only settings before further inspection, and ended `ROLLBACK`.
These are separate snapshots without writer fencing, not a frozen baseline.

Minimal ledger check: **28/39**, exact ordered repository version/name prefix,
nonempty statement arrays, last `20261115000000`; **11 pending**. This is identity
and sequencing evidence, not schema equivalence. The other 26 SQL arrays and the
full 09A inventory were not rechecked.

## Exact recovered differences

Compared statement arrays joined with statement delimiters against committed
files, preserving quoted function bodies. Apart from inter-statement blank lines,
the following are the complete differences. No committed migration was edited.

### `20261029070000_protected_edition_metadata.sql`

```diff
- on conflict (edition_id) do update set lifecycle_by=auth.uid();
+ on conflict on constraint edition_lifecycle_metadata_pkey do update set lifecycle_by=auth.uid();
```

This is inside `manage_quiz_edition(edition_id uuid, …)`, after its visibility
update. Table creation, provenance transfer, public-column removal, RLS/grants,
FKs, trigger installation and the rest of the function agree. Stored array:
**14 statements**.

**Arbiter:** Current `edition_lifecycle_metadata_pkey` is the sole index on the
lifecycle table: valid, ready, unique, immediate btree on exactly `edition_id`.
Its PK is validated and nondeferrable. Both spellings arbitrate the same uniqueness
guarantee **if** the historical identifier resolves as that column. The named
constraint fixes the identity directly; column inference is conditional on
resolution and the actual index set. See PostgreSQL's
[ON CONFLICT arbiter rules](https://www.postgresql.org/docs/17/sql-insert.html#SQL-ON-CONFLICT).

**Name resolution:** The parameter and column have the same name; there is no
`#variable_conflict` directive or function-local override. Current
`plpgsql.variable_conflict=error`; no database/role override for it was found.
The old inference form is therefore susceptible to PL/pgSQL ambiguity; it is not
unconditionally equivalent to the named form. Historical session settings/cached
plans and successful/failed calls are unavailable. No old mutation was invoked
or recreated to manufacture a demonstration. PostgreSQL documents
[resolution and deferred expression analysis](https://www.postgresql.org/docs/17/plpgsql-implementation.html#PLPGSQL-VAR-SUBST).

If this statement failed historically, the preceding visibility update in the
same function transaction would roll back; there is no exception handler committing
partial work. Copy uses a separate INSERT branch without this conflict clause.
Possible rejected unpublish/archive requests or unrecorded operator intent cannot
be reconstructed. Current corrected execution does not prove those requests succeeded.

### `20261030000000_flexible_groups.sql`

Stored array: **6 statements** versus repository's additional initial `DO` block.
The missing block rejects any family whose `primary_category` is one of
`grammar:reflexive-unstressed`, `grammar:reflexive-stressed`, `grammar:ne`,
`grammar:reflexive-ne`, with:

```sql
raise exception 'Categorie già utilizzate: occorre una decisione esplicita prima della migrazione.';
```

It creates/transforms nothing. The settings CHECK and category-classifier definition
otherwise agree. The **only** draft-save expression difference is:

```diff
- or (document->'edition'->'settings' - 'questionSelection') is distinct from (revision.settings - 'questionSelection')
+ or ((document->'edition'->'settings') - 'questionSelection') is distinct from (revision.settings - 'questionSelection')
```

Binary `-` binds more tightly than `->`; the old expression groups as
`document -> 'edition' -> ('settings' - 'questionSelection')`. Both subtraction
operands there are unknown string literals. A constant-only SELECT reproducing
the exact old expression on this PostgreSQL returned **42725: operator is not
unique: unknown - unknown**. A savepoint confined that expected error; the corrected
constant expression returned the expected settings object (comparison `true`).
This was SQL-expression inspection, not an application/migration test. See the
[PostgreSQL precedence table](https://www.postgresql.org/docs/17/sql-syntax-lexical.html#SQL-PRECEDENCE).

Thus these parentheses are **semantically significant**, not redundant. Under the
verified operator behavior, historical calls reaching this IF fail during analysis
of its expression, before the DELETE/INSERT/metadata UPDATE. Earlier operations in
this function are authorization checks, row reads/locks. The defect cannot silently
accept a differently validated document through this definition; no partial content
replacement can commit from it. Migration definition alone does not execute the
function or rewrite snapshots. The demonstrated failure is bounded to the recovered
definition and normal PostgreSQL operator behavior; historical operator catalogs
and every former live definition/session are not recoverable here.

Missing preflight could have permitted historical taxonomy misclassification if
collisions existed then. Current zero counts do not establish migration-time state.
Current retained-content classification checks below exclude an extant mismatch
against today's committed classifier; they cannot recover deleted content,
rejected edits or original pedagogical intent.

## Current verified preconditions

| Narrow check | Result |
|---|---|
| Lifecycle columns | `edition_id uuid NOT NULL`, optional copy-source UUID, `lifecycle_by uuid NOT NULL`; old provenance columns absent from public `quiz_editions` |
| Lifecycle FKs | All three validated/nondeferrable; edition DELETE CASCADE; source revision and actor reference expected parent PKs |
| Lifecycle security | RLS on; authenticated SELECT/INSERT/UPDATE only beyond owner; admin-only ALL policy using/checking `private.is_admin()`; no PUBLIC/anon/service grant |
| Copy guard | BEFORE INSERT OR UPDATE trigger bound correctly; exact body matches `20261031000000_permanent_group_deletion.sql`, including its scoped source-deletion exception |
| Copy-source data | 0 missing/nonpublished/wrong-family/self-group sources among nonnull retained links |
| Visibility provenance | 0 missing lifecycle rows for archived/unpublished groups retaining an active pointer |
| Management RPC | Exact body matches corrected `20261029070000`; owner postgres, invoker, empty search path, 60s timeout, only owner/authenticated EXECUTE |
| Draft RPC | Exact body matches `20261113000000_revision_capacity.sql`; same owner/invoker/path/timeout/EXECUTE boundary |
| Classifier | Exact body matches `20261114000000_imperative_conjugations.sql`; immutable, invoker, empty path, owner/authenticated EXECUTE |
| Settings CHECK | Validated, same predicate as `20261030000000`, including optional `one-per-slot`/`all-questions` and no extra keys |
| Reserved taxonomy | 0 families across the exact four reserved IDs |
| Every retained revision | 19 published + 1 draft: 0 invalid settings (NULL failures included), 0 non-array filters, 0 missing import origins or missing/malformed fingerprints, 0 revisions with question/family category mismatches |

The category check used revision-scoped EXISTS queries over metadata only, after
verifying the classifier body. It returned aggregates, no educational text.
Provenance checking establishes retained presence/fingerprint shape, not equality
to original imported bytes or restored intent. Actor referential protection is
catalog evidence, not a new scan of private profiles. No learner history, saved
answers, answer-key values, prompts or credentials were queried. Full filter
semantics, coverage and question/key/option parity belong to later independent
all-content certification; this task does not relabel them as passed. No draft
coverage claim or pedagogical certification is made.

## Disposition, residual gates and next task

**Accept these as documented historical differences conditional on fresh matching
preconditions at rehearsal/install time.** Neither difference demonstrates a current
schema/content defect requiring additive correction. No additional historical
repair or impossible reconstruction of all past calls is warranted by this evidence.
Retain the narrow taxonomy/settings/classifier/lifecycle checks in future P0;
stop for drift. Any actual defect needs separately approved additive correction
and isolated preservation/security validation. Never edit/replay historical files,
repair/stamp their ledger rows, or substitute repository SQL into authentic history.

Reviewed standard Supabase CLI **v2.122.0** source:
[up handler](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/commands/migration/up/up.handler.ts)
and [history selection](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/migration-history.ts).
Applied versions select pending files; stored names/statements/checksums are not
compared. These SQL differences do not themselves prevent pending selection.
The repository phased runner additionally checks ordered names/nonempty arrays
and source hashes; that is not live schema certification. Its `assertLedger`
requires at least the 32-entry boundary, so it is not a ready-made gateway for
this 28-entry everyday target. No CLI/database migration command was executed.
Actual binary pinning/routing and authentic-ledger acceptance remain untested.

Remaining blockers are the separate S-QS-09B gates: approved existing-LOCAL
phase gateway/package and aggregate-safe catalog capture; isolated authentic-state
standard-tool rehearsal; approved recoverable backup/restore, fences and frozen
preservation baseline; resource/headroom/deadline/RPC/cache compatibility; complete
independent companion/content certification; separately authorized installation,
reference transition and activation. Security release prerequisites remain separate.
No overall installation GO is issued.

**Recommended next independently verifiable task:** separately approve authoring
and review of the existing-LOCAL phase gateway/package, with pinned unchanged
migration/helper artifacts, authentic-history preservation and aggregate-safe
capture. Require reviewed target routing and restart/stop checks before separately
authorized isolated restore/rehearsal. Do not point disposable helpers at everyday
LOCAL. This recommendation authorizes no infrastructure, backup, mutation or next task.

## Commands, retained receipts and validation

Used targeted `rg`, reads, Git status/log, Python ledger-only extraction/diff/hash
and function-body comparison; Docker `context show/inspect`, filtered `ps` and
formatted `inspect`. Read-only query categories: identity/settings, minimal prefix,
two ledger rows, relevant constraints/indexes/columns/functions/ACL/RLS/triggers,
resolution overrides, lifecycle/taxonomy/settings/provenance/category aggregates,
and two constant expressions. No application mutation/certification/backfill call.

The two reviewed SQL files and sanitized local results are retained under ignored
`supabase/.temp/s-qs-09c/` (directory 0700, files 0600). Session command shape,
without credentials:

```sh
docker exec -i -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=2000 -c idle_in_transaction_session_timeout=20000' supabase_db_italiano-in-pratica psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -At < reviewed-query.sql
```

Both commands exited **0**; one deliberately confined **42725** diagnostic, no
unexpected query failures. Identity/read-only assertions passed in both sessions.
Ledger-row SHA-256 uses UTF-8 Python `json.dumps(row, sort_keys=True,
separators=(',', ':'))`:

- `20261029070000`: `6392dd9b690e27097a5294d2df2e917a46c70d8452dda333af91acc79ec78f22`
- `20261030000000`: `158e7759e2f5b23b83b9956bb51dbd59c4138bd3a5f8c7811806d91cedf7ac00`
- Fresh `catalog.jsonl`: `06e0317b80b61495b6d631614d57a107d5be4f0e5742df575ef227745f8a6b1a`
- `preconditions.txt`: `421458746d29c7dbded9e397545139f68d66b860feef66917c382df98244f611`

Documentation validation: `git diff --check` and explicit untracked-document
inspection/whitespace check; results recorded in the final task report. **0 tests,
builds or benchmarks run**, as required for this read-only/documentation task.
Only this document is a new Git candidate; no implementation-plan, application,
test, migration or dependency changes, commit, push or deploy. **No database writes,
migration execution, backup creation/restoration, history deletion or activation.**
