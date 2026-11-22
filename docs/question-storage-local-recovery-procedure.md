# S-QS-09F — Protected recovery and maintenance procedure

2026-11-22. **READY FOR OWNER REVIEW (procedure only). LOCAL installation NO-GO.**

**PLANNED ONLY — NOT AUTHORIZED FOR EXECUTION** applies to every command shape,
numbered step and operational action in this document. Nothing here is an execution
approval. No backup, restore, fence, resource measurement or migration was performed.
S-QS-09D and S-QS-09E remain PARTIAL; the offline package must still return NO-GO.

## Authority and reused evidence

The owner's S-QS-09F request authorizes this document only. There is no S-QS-09F
entry in `IMPLEMENTATION_PLAN.md`; its older blanket “S-QS-09 unauthorized” records
describe prior scopes, not a conflicting task definition. No plan update is made.
Reuse completed disposable S-QS-08/08C evidence and the accepted
[09B phase/recovery contracts](question-storage-local-transition-plan.md),
[09C discrepancy disposition](question-storage-local-history-discrepancies.md),
[09D package](question-storage-local-package.md) and
[09E preflight](question-storage-local-operational-preflight.md).
Initial Git worktree/index were clean at `c1c3ef55d7fc384fc116bda2fa6789e7bdc110ab`.

Repository inspection: `supabase/config.toml`, `package.json`, local Supabase/Docker
launchers, `scripts/dev-local.mjs`, disposable runner, attempt start/grade/save,
Auth, abuse-limit and admin mutation modules. No full protected restore utility
or general maintenance fence exists. Do not reuse disposable startup/cleanup against
LOCAL. `dev:stop`, supervisor shutdown and local launcher failure handling can stop
the DB stack; they are unsuitable as the maintenance entry mechanism below.

09E observations are historical: CLI 2.122.0 (Node shim/Darwin x64 hashes recorded
there), 51 locked artifacts matched, PostgreSQL 17.11, 28 migrations, native absent,
DB/API loopback 55322/55321, project `italiano-in-pratica`, named DB volume and
image `public.ecr.aws/supabase/postgres:17.11.0.006`. Approximately 6.69 GiB VM
available RAM and 25.1% host free disk are neither current facts nor capacity proof.
Do not repeat 09A–09E investigations; later authorized checks refresh only gate
evidence and drift-sensitive facts. Historical ledger differences remain accepted
conditionally on 09C's matching current preconditions, without repair/replay.

## 1. Backup choice, coverage and custody

**PLANNED ONLY — NOT AUTHORIZED FOR EXECUTION**

Use the pinned source image's PostgreSQL 17.11 `pg_dump` custom-format **whole
database** archive, including database creation metadata, plus `pg_dumpall
--roles-only` and a protected configuration/external-dependency recovery manifest.
This is simpler than a physical cluster/PITR framework for this controlled frozen
LOCAL transition. It is not continuous recovery; WAL archiving was off in 09E.
Do not use a public-schema-only dump, content export, seed, JSON snapshot or raw
copy of a running Docker PGDATA volume as the recovery backup.

| Capture | Required coverage and independent check |
|---|---|
| Whole `postgres` archive, no schema/table/data exclusions | Public/private/Auth and other installed schemas, tables/data, large objects, sequences, schema objects, functions/triggers, types, constraints/indexes, ownership, ACL/default privileges, RLS/policies, extensions and database settings/ACLs. Include `supabase_migrations.schema_migrations` with authentic names and complete SQL arrays, not repository replacements. Check archive TOC against the frozen catalog; extension-owned objects require matching installed extension binaries. |
| Roles-only SQL | All role attributes, memberships and role settings, including service/Auth/owner roles and credential verifiers where permitted. Preserve privilege semantics; no `--no-owner`/`--no-acl` shortcut. Verify export authority can read the required credentials; missing verifiers block Auth recovery claims. Treat this file as a secret. |
| Protected dependency manifest | Exact image ID/digest, PostgreSQL/extension versions and available libraries, encodings/locales/collations, database/role settings, tablespaces, effective config and include paths, HBA/ident, preload libraries, mounts and service configuration. Capture database-role settings not otherwise present in archives. Record both original and maintenance HBA/restart state separately. Retain compatible app/recovery build, CLI/shim/runtime/package hashes and 09C evidence. |
| Non-database dependencies | Inventory every mount/volume, all non-template databases and external consumers. Config disables Storage, Realtime, edge runtime and analytics; that does not prove absence of retained objects. Check actual Storage object bytes, uploaded files, Vault/encryption dependencies, Auth signing/encryption keys, SMTP/template configuration and external jobs/webhooks. Preserve required bytes/config/secrets separately under the same freeze, with checksums and recovery references. Do not print their values. |

Preserve users/password hashes/identities/sessions and authentication state;
profiles, admin roles, approval status/audit; families/groups/categories/settings;
**every** draft, current and historical educational revision; ordered questions,
options, keys, alternatives, explanations, declarations/settings; publication states,
active pointers, provenance, correction/copy lineage; limiter/erasure and unrelated
operational records. Include the ten attempts and 126 answers in the backup by
default. Their preservation migration is unnecessary, but their deletion remains
unauthorized. Historical counts are not current gate constants.
The owner classifies those attempts/answers as disposable test history; that
classification neither permits deletion nor applies to future genuine history.

If another non-template database contains relevant records, archive it separately
under the same fence; roles and cluster dependencies span databases. Unexpected
tablespaces require an approved isolated path mapping and capacity allocation;
do not replay source filesystem paths or assume `--roles-only` backs them up.
Unresolved external bytes, secrets, extension dependencies or other-database jobs
block declaring the set complete. Retaining an image alone does not retain runtime
secrets. An owner-approved encrypted configuration bundle must be recoverable
without the current app or container surviving.

1. Approve custodian, absolute destination and independent recovery-copy location,
   encryption/key recovery method, retention date, recovery-time budget and zero
   application-data loss objective for the final frozen snapshot. Use existing
   owner-approved encryption tooling; selecting/proving that tooling is a gate,
   not permission to install a framework. Keep keys outside backup media.
2. Destination must be owner-only (directory 0700, files 0600, restrictive umask),
   encrypted, outside Git, app-served paths, cloud sync and shared temporary space.
   Count plaintext staging/decryption and encrypted copies in capacity. Do not put
   URLs/passwords in argv, shell history or public logs. Restrict Docker access too.
3. Enter and prove the persistent fence/drain in §4. Keep DB running; serialize
   operators. Capture a frozen catalog, all-table counts/digests, sequences and
   ordered all-revision manifest before backup. Freeze roles/config/external writes
   too: separate database/global captures are not inherently one snapshot.
4. After fresh source identity assertion, invoke matching tools through the exact
   verified source container's Unix socket as OS/database user `postgres`. Shapes:
   `pg_dump --format=custom --create --username=postgres --dbname=postgres` and
   `pg_dumpall --roles-only --username=postgres`. Stream binary stdout directly to
   unique private `.partial` files; stderr goes to private logs, never the archive.
   Bind actual container ID, socket, no ambient PG variables/service file, finite
   connection/lock/SQL/outer budgets agreed in preflight. No TCP/default routing.
   These shapes are not runnable host wrappers; the future execution manifest must
   name the approved container, destination and budgets before approval.
5. Require successful exits, byte lengths, no missing/excluded data and matching
   post-capture frozen baselines. List the archive with matching `pg_restore --list`;
   record tool/version, timestamps, target identity, object coverage and SHA-256s.
   TOC readability is only preliminary integrity, not a restore pass.
6. Encrypt and verify decryption/checksums; mark the completed set immutable/read-only
   under owner custody. Retain two independently accessible encrypted copies, with
   hashes/manifest independently protected against replacement. A second file on
   the same disk is not an independent recovery copy. Preserve logs privately;
   report only aggregate outcomes and evidence references.
7. Retain both copies through migration acceptance and the separately approved
   recovery window; do not expire the last known-good copy during partial recovery.
   Owner must set an actual date and authorize eventual disposal. Failed capture:
   mark `.partial` unusable, retain diagnostics, never promote/overwrite an earlier
   good set. Stop on ENOSPC, tool failure, source drift or fence loss. Reconcile
   ongoing dump/backend activity before retry. Cleanup of exact failed staging
   files requires the approved custody manifest; no broad temporary-file cleanup.

An earlier rehearsal backup is provisional. Final installation requires a fresh
fenced backup with a successful independent restore check of **that backup**, or
an explicitly reviewed equivalence proof covering all rows/config/external data.
Any intervening legitimate write invalidates the frozen-state binding.

## 2. Independent restore acceptance

**PLANNED ONLY — NOT AUTHORIZED FOR EXECUTION**

Use one new, explicitly authorized, **networkless** PostgreSQL container with a new
empty named volume, pinned to the same PostgreSQL image digest and extension set.
No Supabase startup/reset/seed is needed for the database restore. Approve exact
`iip-09f-restore-<unique>` container/volume labels and private workdir beforehand.
No published ports, no everyday network attachment, no host networking, Docker
socket mount, source PGDATA mount or application dotenv. `docker exec` to this
exact container's Unix socket is the only restore route. Do not use a host DB URL,
55322, 55422, `--local`, `--linked` or the existing disposable harness as a shortcut.

1. Fail if any proposed target resource exists. Before restoring, independently
   inspect container ID, image, labels, newly created volume/mount source, network
   mode, no published ports, PostgreSQL identity and empty target catalog. Compare
   against a **denylist** of everyday container/volume/system IDs plus an allowlist
   of this task's resources. Target system identifier must differ from LOCAL.
   Repeat identity/mount checks before every destructive target-only action.
2. Initialize the empty cluster with the pinned image's `initdb`, a distinct
   `iip_restore_bootstrap` superuser and local socket access confined to the container;
   no host authentication/listening. Explicit initialization/server invocation must
   bypass automatic Supabase init/seed scripts. Prove image permissions, extension
   availability and approved preload/config dependencies first. The bootstrap role
   must not collide with a backed-up role. Source `postgres` must not be precreated
   as a cluster role: roles-only SQL must restore it without “already exists” errors.
3. Verify/decrypt an independent recovery copy to approved private staging. Inspect
   roles SQL and archive TOC for required coverage and source-dependent paths/jobs.
   Execute roles SQL with matching `psql -X -v ON_ERROR_STOP=1` as the bootstrap role,
   then restore each database with matching `pg_restore --create --exit-on-error`
   connected initially to `template1`. Drop only the initialized empty target
   `postgres` database before restoring source `postgres`; assert its emptiness and
   task identity first. No `--clean` against an arbitrary endpoint. Preserve owners
   and privileges. Capture exit status/private logs; **any error fails acceptance**.
   Restore is not assumed atomic with `--create`; a failed target is quarantined,
   not accepted after ignoring duplicate-role/object errors. Retry on new resources.
4. Apply approved database-role settings/config dependencies and external bytes to
   isolated destinations only. Never replay source HBA, mail URLs, subscriptions,
   foreign servers or job schedules as live connectivity. Start with background job
   preload workers disabled and keep networkless isolation; verify internal jobs
   cannot mutate the restored baseline. Record isolation overrides separately from
   recovered configuration. Missing safe initialization/config mapping blocks work.
5. Compare semantic catalogs: schemas/types/columns, functions/signatures/owners/
   settings, aggregate support functions, triggers, extensions, policies/RLS,
   grants/default privileges, constraints/index validity and exact FK actions and
   validation state. Ignore cluster-specific OIDs/physical file layout, not security
   differences. `captureLegacy`'s OID-bearing digest is not a cross-cluster comparator.
6. Compare every preserved table's count and deterministic full-row digest, sequence
   value/is_called state, authentic ordered ledger rows/SQL arrays and roles/settings.
   Allowlist only the extra isolated bootstrap role and documented isolation settings;
   source-role attributes, memberships and grants must still match exactly.
   Use stable key ordering and a documented canonical serialization, explicit NULL,
   types and UTF-8 handling; unordered aggregate hashes are insufficient. Tables
   without keys need a sorted multiset digest preserving duplicates. Keep private
   row/digest evidence encrypted; public report has aggregates only.
7. Independently compare every revision's ordered IDs/options/keys/alternatives/
   explanations/settings/filters/provenance, draft and historical states and active
   pointers against the frozen source manifest. Representative category/group/user
   counts and reference anti-joins supplement, never replace, all-table/all-revision
   fingerprints. Validate all expected constraints and no orphan content, Auth,
   profile, approval or saved references. Unexpected invalid constraints stop.
8. Verify Auth schema/identity/password/session preservation and secret recovery;
   never log a real credential or require changing a real user's password. Database
   restore proves data recovery, not live Auth/mail or application compatibility.
   A later separately authorized isolated full-stack check must prove existing
   controlled-account login/session compatibility and own-history/access denials,
   with no outbound mail/webhooks and no source routing. If that evidence is missing,
   record Auth operational usability unverified; do not claim full recovery ready.
9. A second review of manifest/logs/parity results records PASS/FAIL, copy hash,
   identities, duration/peaks, exceptions and exact evidence paths. Fail on any
   unexplained difference; no repair/reseed to conceal preservation failures.
10. Retain protected receipts before cleanup. Cleanup allowlist contains only exact
    task-owned container/volume/workdir IDs; verify labels/mounts again and obtain
    the cleanup authorization bundled with the isolated-resource approval. No global
    prune, wildcard project stop or backup-copy deletion. Failure artifacts remain
    quarantined until the owner decides their retention; LOCAL stays untouched.

## 3. Capacity worksheet and hard stops

**PLANNED ONLY — NOT AUTHORIZED FOR EXECUTION**

The observed **25.1% host free space fails the required 30% minimum**. Do not lower
or waive it. No backup/restore/rehearsal may start using that observation as capacity
approval. Remediation requires separate owner approval; no pruning/deletion/resize
is included. Docker's virtual free space cannot compensate for missing host backing.

In a separately authorized bounded read-only preflight, record timestamp, bytes,
filesystem/device and allocation limits for host repo/tmp, Docker sparse-disk backing
file/filesystem, Docker VM data volume, each named volume/tablespace and backup and
recovery-copy destinations. Suitable measurements: `df -Pk <approved-path>`,
allocated versus apparent Docker disk-image size/max size, Docker volume/mount
inventory and VM filesystem free space. Never count APFS purgeable/reclaimable,
thin provisioned or Docker-reclaimable bytes as guaranteed free space. Account for
shared physical devices once in the allocation map, rather than granting each
logical mount an independent reserve.

| Input to measure, not infer | Purpose |
|---|---|
| Full cluster/PGDATA allocated bytes, all DB/table/index/TOAST/large-object and tablespace sizes, existing WAL/temp and volume allocation | Distinguish logical database size from physical and external footprint. 09E's ~37.8 MiB `pg_database_size` is not dump/restore/peak usage. |
| Compressed archive, globals/config/external bytes; plaintext/encrypted copy overlap | Destination/staging/recovery-copy reservation. Initially use an owner-reviewed conservative measured physical bound; actual backup bytes refine the restore gate. No guessed compression ratio. |
| Isolated restore physical cluster/index size, restore temp, WAL peak, decryption and verification outputs | Measure on the separately approved restore, with preallocated conservative bounds and stop monitoring; do not start without initial reserves. |
| Companion version/key/membership/index growth for all retained revisions, certification working files/temp, migration index-build peak, WAL generation/retention and cleanup lag | Measure on an authorized authentic-state isolated phased rehearsal. Include legacy/native coexistence and 30-day revision/WAL growth as required by the storage plan. No bulk benchmark or invented fixed expansion factor. |
| Host/VM available RAM, swap/pressure, container limits/peaks, shared memory, concurrent host/apps and PostgreSQL workers/connections | Allocation is not availability. `work_mem` multiplies per operation/worker; maintenance memory and parallel restore/index workers add demand. Use serial dump/restore/phase operations initially. |

For each real capacity domain `d`, record total usable capacity `C[d]`, available
bytes `F[d]`, maximum **additional simultaneous** allocations `A[d]`, protected
recovery/cleanup reserve `R[d]` and approved uncertainty margin `U[d]`. Build a
phase-by-phase allocation table (capture, encrypt/copy, restore, prefix, backfill,
certification, suffix/references, recovery); `A` is the maximum phase sum, including
coexisting backup copies/restored cluster, WAL, temp, growth and retained diagnostics.
Do not subtract existing PGDATA twice: it is already reflected in `F`.

Pass only if current `F/C >= 0.30` and projected
`F - A - R - U >= 0.30 * C` for the host and Docker storage capacity domains;
require the same conservative headroom for backup/restore destinations. This keeps
30% free **in addition to** working/recovery reservations. Track Docker sparse-file
growth against both VM maximum and host physical free bytes. Owner approves actual
numeric `A/R/U`, monitoring intervals and an earlier warning watermark; unknown
inputs mean NO-GO, not zero. Recompute at every phase boundary and before another
page when growth approaches the approved budget. Stop before consuming the reserve;
account for WAL/temp still growing after caller cancellation.

Memory pass: both host and VM measured available memory, after concurrent workload
allowances, must cover measured/approved peak incremental DB + restore/migration +
verification demand and a numeric recovery margin. Check container/cgroup and shm
limits independently. Sustained pressure, OOM, growing swap or unexplained peaks
stop the operation; 6.69 GiB once observed is insufficient. No absolute byte minimum
or sufficient-capacity conclusion is available yet. Capacity measurement, approved
remediation and subsequent peak verification are separate gates.

## 4. Persistent fence, draining and maintenance exit

**PLANNED ONLY — NOT AUTHORIZED FOR EXECUTION**

Select a full LOCAL maintenance outage, leaving PostgreSQL/volume intact. Service
stops alone cannot fence direct privileged clients. Proposed database control is a
reversible **persisted first-match HBA allowlist**, with all existing nonoperator
sessions drained/terminated, plus persistent application/service start inhibition.
Do not use RLS, default read-only, browser closure, an advisory lock or a temporary
UI toggle as the fence. Privileged Docker/host custodians can bypass any such
control: require exclusive owner/operator custody and no competing privileged
operator; inability to establish that trust boundary stops work.

1. Owner approves the maintenance window, exact service/process/job list, HBA plan,
   drain budget, cancel/terminate authority and restart/exit recipe. Create a private
   durable maintenance record binding target/package/backup, original HBA/config
   hashes/permissions, service restart policies, process identities and operator.
   Interrupted execution must leave maintenance active; no trap/finally auto-reopen.
2. Discover **all** writers: Next dev/start instances and supervisors, other checkouts,
   terminals/admin scripts, Studio, direct SQL/service-role clients, Auth, REST/Kong,
   poolers, external tools, schedulers, replication/subscriptions, pg_cron/pg_net and
   workers in every database, plus other host/container users. 09E's two idle clients
   and worker names do not establish job absence. Unknown writer => stop.
3. Block new app/API ingress first, with an independently served Italian maintenance
   response where applicable: “Manutenzione in corso. Riprova più tardi.” Use 503,
   no-store and Retry-After. Notify local users before entry; retain browser answers
   where possible. Fence new starts/submissions, login/signup/session refresh,
   confirmation callbacks, erasure, approvals, imports/edits/appends, correction
   forks, rename/copy/delete/visibility/category changes, publication and certification
   mutations. Anonymous start/grade and study paths also write abuse counters;
   authenticated grades call `save_graded_attempt`. No allegedly read-only app
   instance is admitted without proving its entire path is write-free.
4. Stop accepting requests at every ingress; stop/disable restart of all approved
   app supervisors and API/Auth/REST/job services, recording original policies.
   Existing `unless-stopped` policies and manual `dev:local` restarts require explicit
   inhibition. Do not signal the current dev supervisor blindly: its cleanup stops
   DB. A separately reviewed maintenance implementation must detach/stop only the
   application without triggering stack cleanup; if impossible, stop for review.
5. Persist an HBA file allowing only Unix-socket `postgres` via peer authentication
   from the container OS `postgres` operator, then rejecting every other local/TCP
   connection, including IPv4/IPv6 and replication. Remove/bypass earlier includes
   or broader rules; preserve the original file securely. The actual `hba_file`
   location/mount and restart persistence are currently unverified. Require it to
   survive PostgreSQL/container/daemon restart without an entrypoint overwriting it;
   no container recreation/adoption during the window. Validate syntax and effective
   reload from a retained operator connection before dropping recovery access.
   HBA rejects new connections only, not existing sessions or internal workers.
   Before activation, prove both a fresh operator socket connection and a restricted
   OS-level file-repair route under exclusive operator custody. If install/reload
   fails, keep ingress/services inhibited and start no migration. If the fence or
   operator route later fails, stop phase work; use the retained connection or
   reviewed OS-level repair route to restore the restrictive maintenance rules,
   then revalidate access, denials and committed state. Never fall back to broad
   trust rules or automatic restoration of traffic. If repair cannot be proved safe,
   retain the outage and obtain a separately reviewed recovery plan. Failure to
   remove the fence safely also leaves the outage in place until resolved.
6. Drain tracked requests within an owner-approved finite budget based on actual
   server/SQL/pool/CLI deadlines; no arbitrary sleep proves drain. Observe active
   transactions, idle-in-transaction sessions, locks, queued work, prepared
   transactions and receipts until resolved. Cancel then, only if authorized,
   terminate remaining known writer backends; wait for rollback/commit completion.
   Never assume HTTP/CLI timeout or process exit cancelled SQL. Prepared transactions
   or unknown outcomes require separate resolution, not automatic rollback.
   Disable discovered internal jobs/replication workers by an approved reversible
   recipe: HBA does not stop them. Retain only named operator sessions.
7. Prove the fence by denied reconnects from app, API/Auth, service-role/direct DB,
   IPv4/IPv6/replication routes and nonoperator socket roles; verify no residual
   clients/jobs or queued mutations and stable row/generation/sequence baselines
   across the agreed observation interval. Restart-persistence proof belongs in
   an independently authorized isolated fence verification before migration rehearsal,
   not an unapproved LOCAL restart. A permissions-inspection
   failure (09E could not read file settings) requires approved OS-level inspection,
   not a privilege escalation assumption. Retain sanitized denial evidence.
8. Before backup and **each** migration phase/page group, recheck identity, maintenance
   record, effective HBA hash/rules, disabled jobs/services/restart state, absence of
   nonoperator sessions, frozen baseline, resource budgets and previous receipt.
   Serialize operators with the existing advisory-lock contract in addition to the
   fence. Lost operator session must not remove HBA or restart services.
9. Standard CLI phases need a separately reviewed, tested operator-only connection
   exception: an exact role/database/source-address/authentication tuple with a
   protected operator route and finite deadlines. **No broad localhost/trust exception**
   or reopening REST is permitted. The future gateway task must resolve and prove
   this tuple/routing against the pinned CLI before owner approval; current socket-
   only fence deliberately prevents CLI installation. Restrict exception lifetime
   to that phase, reject ambient routing and verify removal afterward. If exclusive
   reachability cannot be demonstrated, keep NO-GO rather than weakening HBA.
10. Fence loss, unexpected session/job, identity/source drift, capacity/deadline
    failure or uncertain mutation => stop initiating work, preserve evidence and
    reconcile committed state while maintenance stays active. Re-establishing the
    fence does not retroactively validate the backup/certificate.
11. Exit only with a separate owner decision on verified receipts/preservation,
    compatible app/RPC/cache/deadlines and recovery readiness. Remove operator CLI
    exception; restore exact approved original HBA/config and service policies in
    controlled order, verifying no unintended privilege delta. Admit services only
    after compatibility validation; probe denied public keys/private history paths
    and allowed controlled flows under separately approved smoke scope. Remove the
    durable maintenance state last. Retain rollback recipe to re-fence on failure.

No general reopening is approved here. In particular, after membership-FK transition,
legacy publication can create revisions without companions and break saves. Keep
content/publication and other incompatible writers fenced while native activation
is deferred; absent a separately implemented/proven restricted mode, keep the whole
outage. Native activation requires its own authorization. Never restore access
automatically on crash, partial recovery or the apparent success of one phase.

## 5. Recovery decisions and migration boundaries

**PLANNED ONLY — NOT AUTHORIZED FOR EXECUTION**

On interruption, stop new actions, retain maintenance, then inspect actual target
identity, sessions/transactions, authentic ledger **and catalogs**, source fingerprints,
generation/checkpoints, operation UUID + actor + payload receipts and FK validation.
Evidence files are not an applied-state ledger. Wait for a running backend to resolve;
ambiguous committed state blocks retry. Supabase CLI remains the sole migration-ledger
writer; no repair/stamp/manual SQL replay, reset/reseed or old-guard reinstallation.

Use 09D phase numbers: 0 recovery/preflight; 1 prefix (09B P2); 2 companions (P3);
3 certification (P4); 4 suffix (P5); 5 references (P7); 6 compatibility (P8).
Optional 09B P6 deletion is excluded by default. Each phase has its own approval.

| Failure/state | Permitted recovery proposal after separate phase authority |
|---|---|
| Interrupted backup | Partial artifact is not recoverable evidence. Resolve dump activity, validate fence/source/capacity, create a new set with new names. Keep previous verified copies. No migration starts. |
| Failed isolated restore | Quarantine target/logs; diagnose completeness, roles/extensions/config and parity. Re-export only with backup approval if needed. Rehearse on new empty isolated resources; never “test” restore into LOCAL. |
| Lost HTTP/CLI acknowledgement | Inspect committed ledger/schema or exact receipt/checkpoint before retry. Caller abort is not rollback. No blind replay of publication/deletion/other non-idempotent calls. |
| Partial prefix | Only an exact contiguous approved 28→32 prefix with matching atomic catalog effects permits standard CLI forward completion from a first-32-files-only workdir. Original 28 rows/SQL arrays stay unchanged. At 32, do not rerun completed work. Unknown DDL/ledger mismatch stops for reviewed resolution. |
| Interrupted companions | At exactly 32 and verified pre-07 guards, inspect source generation/digest and committed checkpoints; resume existing bounded 500-row/512-KiB pages (one-item historical exception ≤2 MiB). No whole-run transaction or new backfill algorithm. Preserve prior pages. |
| Incomplete/stale certification/finalization | Independently certify **every retained revision**, including drafts and superseded publications, against exact source and companion manifest. Require zero mismatches, locked finish and fresh independent ready/parity evidence. Determine whether finish committed from registry/checkpoints, then recertify. Source drift invalidates prior evidence; do not stage suffix. |
| Partial suffix | Only complete fresh phase-3 evidence and exact contiguous 32→39 ledger/catalog state permit standard CLI forward resume. At verified 39, no CLI invocation. Missing companions after 07/08A cannot be filled by old helpers; separate final-schema proposal or isolated recovery is required. |
| Failed reference validation or lost FK acknowledgement | Preserve legacy FK until replacement membership→version→key/group/type chain and all retained answers validate. Inspect actual FK definitions and `convalidated`. Only the dormant approved operation may add/reuse/validate replacement before retiring the catalog-discovered legacy FK atomically. Matching postconditions establish completion; conflicts/orphans stop. Empty history does not waive the FK gate. |
| App/RPC/cache/deadline incompatibility | Remain fenced; use a reviewed compatible forward build/config correction with separate authority. No native activation or legacy-only downgrade after native results exist. Recheck preservation and security before any reopening. |
| Corrupt/lost source data, failed preservation with no approved safe forward repair, or unreconstructable phase effects | Require restoration of the verified protected backup **into new isolated resources**, full parity and owner recovery review. Retain original volume/evidence. Do not overwrite LOCAL or attempt ledger rewind. |

Safe forward recovery requires known committed state, unchanged source, complete
prerequisites and a reviewed compatible operation. Unknown state is a stop, not
proof that restore or retry is safe. Whole-database recovery/cutover needs a separate
owner approval identifying the replacement target, routing/secret recovery, fences,
lost-data reconciliation and recovery budget. If writes occurred after backup,
preserve them independently before any cutover; never silently discard genuine
learner work. After native saves keep the membership model and new history; no
fabricated legacy mirrors or automatic legacy-FK restoration. No down migrations.

The ten test attempts/126 answers do not require historical ETL or deletion. If a
future phase demonstrates a deletion prerequisite, stop for an exact ID/full-row
hash manifest and catalog dependency review: answer→attempt, answer→legacy question,
attempt→revision/group/profile, account-erasure cascades, lifecycle/progress readers
and environment-only references. Only separately approved child-first bounded atomic
deletion with exact count checks may proceed; no group deletion, erasure, TRUNCATE
or cascade shortcut. Preserve all other records and rebaseline explicitly.

## 6. Evidence gates, owner choices and smallest next task

**PLANNED ONLY — NOT AUTHORIZED FOR EXECUTION**

Before later migration rehearsal, retain protected evidence for: approved custody
and two-copy recovery; actual successful restore/parity and secret recovery; Auth
operational usability or its explicitly outstanding full-stack check; numerical
capacity worksheet and threshold remediation; tested persistent fence/drain and
operator-only routing; exact artifact/executable/image/config/app hashes; current
09C preconditions and authentic ledger preservation; bounded connection/pool/SQL/CLI
deadlines; cache refresh/signature/ACL behavior. Missing evidence keeps the relevant
gate closed. Rehearsal itself must prove these operational properties with authentic
restored history, interruption/lost-ACK handling, all-revision independent
certification and validated reference transition; restore alone does not prove them.
The unresolved Next.js advisory remains a separate security prerequisite before
native activation/release; documentation approval and a successful restore do not
resolve or waive it. No dependency remediation is authorized here.

Traceability: §1–2/5 protect FR-06–12 and AC-02–04/08–14/17–18 through semantic,
all-row/all-revision and security/ledger comparisons. §3–4 protect availability of
FR-01–05/09–13, AC-01/05–16 through capacity, denied-writer/drain and subsequent
separately scoped compatibility evidence. This planning task executes none of those
operational checks and adds no new product behavior.

Each row below needs **separate explicit owner approval**; no blanket authorization
or automatic advance. Approvals identify exact scope/resources/package, evidence,
time window, operator and stop/cleanup conditions.

| Gate | Decision/evidence required |
|---|---|
| Read-only capacity/maintenance prerequisite inspection | Narrow measurements from §3, effective HBA/config persistence, writer/job inventory and approved control mapping; no content exports or mutations. |
| Resource remediation | Specific storage/memory action after measurements; no implied cache clearing, prune, deletion or resize. |
| Writer-fence implementation | Review exact persisted controls, dev-supervisor handling, HBA/recovery access, internal-worker and restart proof plan. |
| Writer-fence activation | Specific maintenance window, allowed operator routes, drain/cancel/termination authority and exit/recovery plan; implementation approval alone cannot activate. |
| Backup creation | Coverage, actual destination/copies/key custody/tooling, custodian, retention date, RPO/RTO and numeric reserves; fence/drain already proven. |
| Isolated restore verification | Exact new identities/storage and cleanup manifest, safe image initialization/config/role handling, no-network proof, parity and secret-recovery checks. Full-stack/Auth validation must be explicitly included or separately approved. |
| Migration execution-gateway implementation | Pin exact CLI route/exception/deadlines, phase staging, target guards and receipts; do not weaken disposable helpers. |
| Isolated migration rehearsal | Authentic verified restore plus resource/fence/routing proof; interruption/certification/reference/cache/deadline acceptance. No everyday installation. |
| Actual LOCAL prefix installation | Fresh frozen backup/restore, all gates and exact four pending files, 28→32 only. |
| Companion backfill and certification | All-retained-revision manifest, bounded pages, independent certify/finish/recertify; no automatic suffix. |
| Suffix installation | Fresh certification and exact seven files, 32→39 only. |
| Reference validation/transition | Independent graph/FK validation, explicit owner invocation and validated postconditions; suffix approval alone cannot retire FK. |
| Optional historical test-data deletion | Exact separately reviewed deletion manifest/dependencies; no prerequisite by default. |
| Native storage activation | Separate reviewed activation/compatibility/security decision; installation is insufficient. |
| Maintenance exit or exceptional recovery/cutover | Explicit verified state/compatible writer set or isolated-restoration replacement plan; never implicit on success/error. |

Unresolved facts/owner choices: actual destination/encryption/key recovery and
retention/RTO; numerical disk/WAL/temp/growth/memory reserves and remediation;
external bytes/tablespaces/other databases/jobs; permission to inspect effective
HBA/config and its persistence; precise app-only supervisor shutdown/start inhibition;
internal-worker controls; standard CLI's exclusive operator route; isolated image
initialization/config mappings and Auth usability check scope. These must be resolved
and reviewed **before** their dependent execution approval, never improvised mid-run.

**Smallest next independently verifiable task:** separately authorize one bounded
read-only capacity and maintenance-control prerequisite inspection only. Deliver a
byte-based allocation worksheet, 30%-threshold PASS/FAIL, exact writer/control/HBA
persistence map and remaining owner choices, without backup, service changes or
DB mutation. Reuse 09E identity/history findings; refresh only needed facts. Stop
for owner review. Resource remediation and fence implementation/activation then
remain independent approvals before protected backup and isolated restore.

Documentation validation for S-QS-09F: full new-file inspection, whitespace/final
newline/NUL checks and `git diff --check`; no tests/builds/browser suites/benchmarks.
Only this document changes. No database/infrastructure access or modification,
backup/export/restore, fencing, migration, deletion or activation occurred. The
initial planning task created no commit; the owner's subsequent final-review
approval permits exactly one documentation-only commit, with no push/deploy.
