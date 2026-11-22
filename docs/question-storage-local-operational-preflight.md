# S-QS-09E — LOCAL operational preflight

2026-11-22. **PARTIAL. Migration installation remains NO-GO.** Read-only
operational inspection supports a minimal future gateway design, not an executable
gateway or restore readiness. S-QS-09D remains PARTIAL. No backup, isolated stack,
migration, certification or application workload was run.

Authority: the owner's explicit 09E request. `IMPLEMENTATION_PLAN.md` has no 09E
entry (nor the preceding 09A–D entries); its generic 09 activation scope does not
authorize this operation. This is the same documentation discrepancy recorded in
09B–D. The current request supplies the narrower inspection/report scope and
explicitly prohibits editing the plan. No product requirement conflict was found.
Initial HEAD was `19dfd5943aa532451a5268dfd8e6cf639bc49844`; worktree/index clean.
Read AGENTS/SPEC, relevant final 08/08C plan evidence, 09B transition plan, 09C
discrepancies, 09D package, offline module and relevant existing runner utilities.
Reuse their findings; this report does not recertify historical SQL or content.

## CLI and routing

**Verified:** CLI reports **2.122.0**. Repository runners invoke the absolute
`node_modules/.bin/supabase` path, a symlink to
`node_modules/supabase/dist/supabase.js`. This Node shim selects
`node_modules/@supabase/cli-darwin-x64/bin/supabase` on this machine unless
`SUPABASE_CLI_BINARY_OVERRIDE` is supplied. No `supabase` executable is on the
ordinary shell PATH. Node is **v22.23.3**; the native executable reports bundled
Bun **v1.4.2** in its startup error. File SHA-256:

- Shim: `21d25b4bfb1870db0aaf0963c028b10d0b0b431485f119abd704c1396c7991e6`.
- Native: `c43560a43c6f81761415788044846fcae968ff7d600c90a43b7d259cbab1f049`.

Package and optional platform package versions are pinned to 2.122.0; dependency
resolution is locked. This is reproducible version selection, not full executable
attestation: 09D's lock does not bind these installed binary/runtime bytes. A future
gateway must additionally pin/review the actual executable, shim, Node, any sidecar,
Docker/images and compatible app/recovery build. Avoid PATH/npx/download fallback.
The version-only command first failed under sandboxing because CLI startup tried
to write a user-level telemetry preference. An approved unchanged escalated retry
reported the version successfully. Version inspection is therefore not completely
filesystem-side-effect-free; no database/infrastructure change resulted.

**Verified static routing facts:** reviewed tagged primary CLI source:
[migration up](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/commands/migration/up/up.handler.ts),
[resolver](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/db-config.layer.ts),
[hostname](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/hostname.ts),
[settings](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/config/command-settings.service.ts),
[config overrides](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/db-config.toml-read.ts),
and [backend selection](https://github.com/supabase/cli/blob/v2.122.0/apps/cli/src/command-internal/stack-backend.ts).
These are source conclusions, not a runtime migration-routing proof:

- Explicit `--local` selects the local branch; a saved project link alone does
  not select the linked branch. Conflicting target flags are rejected. For the
  legacy Docker backend, local resolves the configured port and local service
  hostname, database/user `postgres`. The experimental stack backend resolves a
  different runtime connection. Pin/reject that backend choice explicitly.
- Workdir controls config/migration discovery; implicit ancestor search,
  `SUPABASE_WORKDIR`, config overrides/project dotenv files, service-hostname and
  Docker endpoint overrides can change effective routing. `--local` alone is not
  a target-identity guard. Reject remote/link/URL/project-ref flags, arbitrary extra
  arguments and inherited SUPABASE/PG/Docker/proxy/profile overrides; supply an
  allowlisted environment and private reviewed workdir without ambient dotenv or
  link/state files. Do not repurpose HOME. Pin the Unix Docker endpoint explicitly.
- Current shell has no SUPABASE/PG/Docker-prefixed variables; no saved
  `supabase/.temp/project-ref`. Only variable names were inspected in project
  dotenv files: `.env.local` has a privileged service key, whose value was not read
  into the report. Do not copy application dotenv into a migration workdir.
- Standard up scans the workdir's migration directory; there is no reviewed
  phase-stop adapter here. Future prefix workdir exposes unchanged first **32**
  files only (four pending); suffix exposure adds the seven files only after
  independently verified certification. Never invoke up from the 39-file repo
  directory before the companion boundary. Up can also upsert configured Vault
  secrets: the staged config must have no Vault operations. No dry-run was invoked.

**Verified:** offline `check` validates all **51 artifacts / 39 migrations**;
package digest `b81a536fbec81682f454c7e482b4840440fe3ffc38cbe711c772cfc0f39cc3c1`,
result `execution: NO-GO`. No lock/artifact edits. **Unverified:** standard CLI
existing-stack routing from a staged workdir, authentic-history acceptance and
session deadlines on its actual migration connection. Existing disposable guards
still require synthetic identity/55422 and must remain unchanged.

## LOCAL identity and resources

**Verified before access:** context `desktop-linux`, local Unix socket
`~/.docker/run/docker.sock`; project/workdir labels match this repository.
DB container `supabase_db_italiano-in-pratica`, ID
`f53aebbed23653fff368ca3bfc3ddb7c7734025bb76f0efe0ab45c04612eda7b`, named volume
`supabase_db_italiano-in-pratica` mounted at `/var/lib/postgresql/data`.
Image `public.ecr.aws/supabase/postgres:17.11.0.006`, image ID
`sha256:c141fd17ac6a76c4323e90b3aee8ff1a23d2e89e547c2b963cfadc309c079cc2`.
PostgreSQL **17.11**, system ID **7702122984348205093**, database/session/effective
user `postgres`. Socket queries avoid credential discovery and port ambiguity.
Ledger aggregate still **28**, last `20261115000000`; native registry absent.
This is not a fresh full ledger/catalog/content preservation baseline.

DB `127.0.0.1:55322 → 5432`; Kong `127.0.0.1:55321 → 8000`.
PostgREST `public.ecr.aws/supabase/postgrest:v16.5`, container `8bdcf399640e`,
image ID `sha256:1347d7552b88f17832912c06afbf7c43209af6eeeb60834b04aae12c9bd9d5cc`;
no host API port of its own, DB route is the named DB container:5432/postgres as
authenticator. DB/rest use `italiano-in-pratica-local`; Auth has no host port.
Five project containers are running (DB, REST, Kong, Auth, mail). Inspected
DB/REST/Kong/Auth restart policies are `unless-stopped`.

| Observation | Snapshot / limitation |
|---|---|
| Docker Desktop | 29.8.0, 12 CPUs, 8,321,871,872 bytes (~7.75 GiB) VM memory; allocation, not free memory |
| DB/REST limits | Memory/CPU quota unset (shared VM ceiling); 64 MiB shm each; no dedicated reserve |
| VM available memory | `/proc/meminfo`: 7,016,840 KiB (~6.69 GiB); memory PSI averages 0; one instantaneous observation |
| Container usage | DB 80.09 MiB, REST 92.09 MiB; no peak attribution or load forecast |
| VM filesystem | 442,219,732 KiB available (~421.7 GiB), 3% used; virtual filesystem capacity, not guaranteed host backing |
| Host repository/tmp filesystem | 122,616,504 KiB available (~116.9 GiB), 74% used; ~25.1% of reported total available |
| Database | `pg_database_size(postgres)` 39,638,707 bytes (~37.8 MiB); not dump size, cluster size or migration/WAL forecast |
| SQL memory/WAL | shared_buffers 128 MiB; work_mem 4 MiB per operation; maintenance_work_mem 64 MiB; max_connections 100; max_wal_size 1 GiB, min 80 MiB; temp_file_limit unlimited; archive_mode off |

**Blocked:** no approved numerical backup/restore/migration/temp/WAL reserve.
Host reported available space is below the plan's ≥30% disk-headroom requirement;
VM free space cannot waive host backing capacity. No automatic cleanup, allocation
change or implied exception. Owner must resolve the relevant filesystem threshold
and reserve before resource GO. Host `vm_stat` shows compression and historical
swap counters; it does not establish current available host RAM or zero swap.
No resource stress, throughput, WAL-growth or backup-size measurements were made.

## Deadlines, cache and interruption

**Verified configuration only:** probe sessions enforce read-only plus 15s SQL,
2s locks and 20s idle-in-transaction from startup. Role settings advertise anon
3s SQL, authenticated 8s SQL, authenticator 8s SQL/8s locks. Inspected function
configs: management/draft save 60s SQL; saved-attempt write 15s SQL/5s locks.
Native administrative transport is not installed. Transaction timeout is 0.
**Blocked inspection:** pg_file_settings invokes a function denied to this owner;
no privilege escalation was attempted. Probe overrides do not prove normal owner
session defaults. No configured pool acquisition/hoisted-settings overrides were
present in the filtered REST environment; effective defaults/config/cache remain
**Unverified**. No reload, RPC call or effective-timeout experiment occurred.

**Supported by prior evidence:** 08F1 actual disposable PostgREST timeout/rollback,
client-abort SQL continuation, exact receipt replay and checkpoint resume; application
nativeAdminRpc has an 80s per-call abort, no POST retry. That is not a LOCAL RPC,
pool-wait, schema-cache or whole-workflow guarantee. Existing direct-owner helper
sets 60s SQL/5s locks and 5s connection timeout, but cannot connect to LOCAL.
Future CLI startup/session deadlines, finite pool/connect/lock waits, cache marker
refresh and actual installed RPC signature/permission/timeout behavior require the
isolated rehearsal. Never infer cancellation/rollback from HTTP/process timeout.
After interruption inspect real ledger, transaction outcome, source generations,
checkpoints, operation UUID/payload/actor receipts and validated FK catalog before
retry; ambiguous progress stops. Prior committed phases remain committed.

## Backup and restore prerequisites

**Design supported, restore readiness Unverified:** use the image's matching
PostgreSQL **17.11 pg_dump/pg_restore** (version checks only performed). Prefer a
consistent custom-format full postgres database archive plus separately reviewed
cluster globals/role definitions, exact image/extensions/config inventory and
protected recovery manifest. Do not use a public-schema-only Supabase dump as full
coverage. Include public/private/Auth data, keys, profiles/approvals, sequences,
functions/security/owners/ACL/RLS, authentic migration history, extension metadata,
and any discovered non-postgres database/external dependency. Globals may contain
role credentials and must remain private. Archive and globals are not automatically
one consistent snapshot: fence first and review the complete capture recipe.
No existing repository utility proves full protected restore; old JSON snapshots
are preservation evidence, not independently verified backups.

Owner must approve custodian, encrypted destination/key custody, retention, recovery
time/data-loss budget and space reserve. Private 0700 directory/0600 files,
outside Git/cloud-sync/public logs; encryption plus hashes and a separately retained
immutable/read-only copy or equivalent integrity protection. Restrict access and
audit handling; hashes alone prevent neither disclosure nor modification.

Separately authorize a distinct pinned-image cluster with new project/container/
volume/network and nonconflicting loopback ports, no everyday mounts, no outbound
mail/webhooks/jobs. Do not overwrite the existing volume. Reserve archive plus
restored cluster/indexes, coexistence growth, temp/WAL, verification output and
working memory while preserving host/VM headroom. Determine numerical reserves
before starting; current database bytes are only a lower-bound input.
Verify archive readability/list/completeness, restore exit/logs, all roles/owners/
extensions/constraints/ACL/RLS/functions and authentic ledger SQL, row/sequence and
protected digest baselines, all-revision content equivalence and appropriate
isolation/access negatives. Compare semantic schema/security, not OID-bearing
captureLegacy catalog hashes across clusters. Only an actual independently checked
isolated restore can establish recoverability. Final install backup/baseline must
match the fenced source state, not an earlier rehearsal snapshot.

## Writer fence and drain proposal

**Verified source architecture:** Next route handlers call Supabase RPCs for
legacy import/append/edit/correction/publication, rename/visibility/copy/deletion,
category settings, approval, attempt persistence and erasure. Start/grading/auth
paths also consume persistent abuse limits; signup/confirmation/session work can
write Auth independently. Native admin flags/default-closed wrappers protect only
the dormant native path. They are not a general maintenance fence. No general
maintenance control was found in the inspected paths. dev-local's ownership lock
coordinates its supervisor only; its stop also stops the DB stack and is unsuitable
as the migration maintenance action.

**Smallest proposed LOCAL strategy (not implemented):** an owner-controlled,
persistent maintenance state that blocks all app starts/ingress and preserves the
DB volume/process for the operator; stop every compatible/incompatible Next instance,
then fence Kong/API/Auth/REST and other direct DB writers and prevent automatic
restart/reconnection during maintenance. Browser closure is insufficient. Restrict
direct SQL/Docker access to the operator; an advisory operator lock coordinates
operators only and cannot fence uncooperative writers. If service isolation cannot
be proved, separately review a minimal DB-level fence, not ad hoc privilege edits.
Inventory scheduled/administrative/external writers before choosing exact actions.

Two idle client backends and pg_cron/pg_net workers were observed, with zero
prepared transactions at that snapshot. Those workers do not prove jobs in this
database: neither extension was listed here; a cron schema probe failed as absent.
Job scope across the cluster and external tools remains Unverified. Future drain
must verify no active/idle-in-transaction writer sessions, queued requests, prepared
transactions, scheduled work or reconnecting clients; retain only approved operator
sessions before baseline/backup. One idle snapshot proves no durable fence.
Record and verify exact reversible service/fence/restart state before and after
each phase. This task stopped/reconfigured no services or users.

## Gateway decision and next task

**Design supported conditionally; execution Blocked.** Extend the offline checklist
with a separate minimal, reviewed adapter only after routing/recovery/fence proof;
do not add a LOCAL escape hatch to disposable helpers. Bind target context/socket,
full container/image/volume/system identity, DB/roles/endpoints, approved package
and executable/runtime/config hashes, authentic initial ledger, frozen baseline,
fence, evidence timestamps and preceding receipt. Recheck immediately before every
phase; identity drift or uncertainty fails closed. Identity checks alone do not
remove the CLI connection TOCTOU gap: controlled routing and exclusive maintenance
must be proven in rehearsal. No auto-phase advance or automatic history repair.

Keep 09D phase approvals independent: 0 preflight/recovery, 1 exact 28→32 prefix,
2 bounded companions, 3 all-revision independent certification/finalization/fresh
recertification, 4 suffix 32→39, 5 separately authorized FK transition, 6 installed
compatibility. Activation is excluded. Retain protected per-phase/per-revision
receipts, original ledger rows, semantic catalog/preservation evidence and actual
committed progress. Stop on missing/stale evidence, unknown ledger/schema, source
drift, missing companions beyond boundary, resource/deadline/cache/permission
failure, lost fencing or uncertain transaction outcome. Use reviewed compatible
forward recovery; never reset, repair/stamp history, reinstall obsolete guards,
delete history, or infer legacy-only rollback safety after native writes.

Remaining owner decisions: approve resource destination/reserve/headroom resolution,
backup custody/retention/recovery budget, exact maintenance actions and isolated
resource/routing plan. Authorize backup/restore, rehearsal, gateway implementation,
LOCAL installation, reference transition and activation separately. No educational
import, test-attempt deletion, advisory remediation, hosting/deployment or paid
service work follows from this report.
The Next.js advisory remains a separate release prerequisite; this preflight
neither addresses it nor waives it.

**Smallest next independently verifiable task:** review a concrete backup/isolated
restore and maintenance/routing procedure with numerical resource reservations,
then separately authorize one protected export and independently verified isolated
restore only. Its acceptance: no everyday mutations, distinct target identity,
complete semantic/data/security/ledger parity and retained recovery receipts.
Stop before any migration. A later isolated phased rehearsal must additionally
prove exact CLI routing/session deadlines, phase staging, all-content certification,
interruption/lost-ACK recovery, fence/drain and cache/RPC behavior with authentic
history. Restore success alone cannot authorize that rehearsal or installation.

## Checks and limitations

- Git `status --short` / `rev-parse HEAD`; targeted reads/rg of the named docs,
  package/lock/config, shim, runners, write/transport/auth paths; no broad scan.
- `node --experimental-strip-types scripts/question-storage/local-package.ts check`:
  exit 0, 51 artifacts; Node emitted its existing module-type warning.
- `node_modules/.bin/supabase --version`: sandbox exit 1 (telemetry write), repeated
  sandbox diagnostic also failed; approved escalated retry exit 0, 2.122.0.
  Python realpath/SHA-256/platform package/environment-name/link-file inspection.
- Docker `context show`, `context inspect`, `info --format '{{json .}}'`, project-label
  filtered `ps -a`, sanitized DB/REST/Kong/Auth `inspect`; no full env/credential dump.
- `docker exec DB sh -c 'cat /proc/meminfo | head -5; df -Pk /var/lib/postgresql/data /dev/shm; cat /proc/pressure/memory; pg_dump --version; pg_restore --version'`;
  `df -Pk . /private/tmp`; `vm_stat`; `docker stats --no-stream --format
  '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' DB REST`: exit 0. DB/REST abbreviations
  in this section mean the exact container names recorded above.
- Five bounded SQL sessions through verified DB container local socket, using
  `docker exec -i -e 'PGOPTIONS=-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=2000 -c idle_in_transaction_session_timeout=20000' DB psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -At`.
  Each began repeatable-read READ ONLY and asserted identity before operational
  queries; later probes also asserted default read-only. Catalog/config/aggregate
  queries only, no application mutation or content/private-row retrieval.
  Four exit-3 diagnostics: incorrect aggregate GROUP BY, nonexistent `source`
  column in pg_file_settings, denied file-setting function, absent cron schema.
  Errors aborted their read-only transaction; disconnect rolled it back. The
  corrected session/prepared-count query returned results before its later
  file-setting diagnostic. Final function/extension session explicitly ROLLBACK,
  exit 0. Successful result rows before diagnostics remain observations, not
  successful full scripts.
- Tagged CLI sources fetched read-only through web/Python urllib; source findings
  do not attest the installed binary's behavior on an actual migration connection.
- `git diff --check`: exit 0. New untracked report explicitly read in full;
  separate whitespace/NUL/final-newline assertions passed. Final Git status:
  only `?? docs/question-storage-local-operational-preflight.md`; index empty.
  **0 tests/builds/browser suites/benchmarks/migration/certification workloads.**
  Only this report is a Git candidate. No database or infrastructure modifications,
  backup/export/copy/restore, deletion, activation, commit, push or deploy.
