# S-QS-08 P1 — Constrained disposable acceptance

## Current owner acceptance decision (2026-11-17)

This decision governs the historical plans/reports below. Performance tuning of
very large imports and certification is **not a project priority**. Correct,
secure, recoverable administrative operations taking several minutes are
acceptable when bounded and when ordinary learner requests stay responsive.

**The 300-second certification target for 64k is informational only; it is no
longer a mandatory activation blocker.** The recorded ~339s/~717s projections
remain estimates. **No actual 64k capacity or performance has been verified.**
Unexecuted 10k/64k/100k performance work is **Deferred / not passed**; no new
large benchmark, optional certification investigation or instrumentation is
planned. Reopen optimization only for a concrete correctness, reliability or
resource-exhaustion problem in a separately reviewed authorized task.

The following requirements remain mandatory: **60s per individual SQL statement**,
finite lock/read/request deadlines, bounded batches/pages and resource protection,
complete generation-bound certification and integrity, exact digests/inventories,
immutable history, atomic publication/rollback, safe interruption/resume/replay,
authorization/RLS and answer-key secrecy. Accepting a multi-minute workflow does
not allow a multi-minute SQL statement. No public answer exposure or changed
publication semantics is approved.

Ordinary **quiz, catalog, preparation and study** performance/locality/response
bounds remain unchanged, including the specified DB p95 <1s / API p95 <2s
interactive requirements and protection against administrative interference.
Unverified learner performance remains Pending. The deferred large-bank campaign
provides no new learner-capacity or hosted-performance pass.

Remaining acceptance priorities, in owner order:

1. Normal learner-query responsiveness and bounded selected-data access.
2. Correct selection, grading, retry and original-revision results.
3. Secure administrative authorization, secrecy and safe conflict handling.
4. Actual application functional parity between legacy and native storage.
5. Saved-attempt functionality and the separately reviewed historical-FK transition.
6. Reliable explicit publication, recovery and lifecycle operations.

Useful **twenty-revision correctness and retention** checks stay Pending, using
small synthetic fixtures where sufficient to verify version sharing, immutable
references/keys, certificates, recovery and retained results. The previous
large-volume twenty-revision/storage/load campaign is Deferred / not passed;
there is no requirement to generate eighteen 64k publications for those small
correctness checks. No new campaign is authorized here.

**S-QS-08 remains Blocked on essential functional/security/prerequisite work,
not on the 300-second reference.** Native save/replay/second-session history and
cross-user/status guarantees still need the separately authorized historical
reference transition and acceptance. Composed HTTP/browser parity, outstanding
learner-interface/query checks, publication/recovery/lifecycle integration and
environment-specific activation prerequisites remain explicitly Pending wherever
not covered by existing evidence. Do not infer successful interfaces from private
SQL tests, or declare the whole task complete after this priority adjustment.

Recommended next step: propose a small-fixture functional acceptance and
historical-reference transition plan, inspect actual dependencies and reuse
existing passing tests. This recommendation starts no new task. Everyday LOCAL,
staging and production remain untouched; no FK change, attempt deletion, native
activation, real conjugation import, S-QS-09, push or deployment is authorized.

Historical timing gates/Blocked statements below describe the decisions then in
force. Their raw measurements and failures are preserved; this current decision
supersedes their mandatory aggregate bulk-performance thresholds and automatic
benchmark/optimization progression.

2026-11-16; baseline `ec6dee63eaab078d35b124e8e51b111e3b98b638`.
**The follow-up correction passes complete 10k certification/publication; broader
S-QS-08 acceptance and activation remain blocked.** The original failed campaign
below is retained as historical evidence, followed by the authorized remediation
results. No operational wrapper or historical FK changed. The follow-up adds a
forward function-only migration; it is installed only in its disposable fixture.

## Resources and execution

The owner replaced the original 8 GiB minimum with **5 GiB actual Docker-VM
MemAvailable**, small → 10k → conditional 64k, explicitly excluding 100k.
Linux `/proc/meminfo`, PSI, swap and filesystem measurements came from a
networkless, read-only, cached-image probe with no everyday volume mounts.
Docker engine stats are metadata reads; no everyday container exec or DB access.

| Before startup | Measured |
|---|---:|
| Docker CPU allocation | 12 |
| Docker total allocation | 7.750 GiB |
| Actual VM available memory | **6.703 GiB** |
| Existing five containers, cache-adjusted usage | 305.80 MiB combined |
| Swap | 1 GiB allocated, **0 used** |
| Memory PSI avg10/60/300 | **0.00** |
| Docker filesystem free | 421.73 GiB; 3% used |
| Host temporary filesystem free | 126.16 GiB |

The revised gate passed; no Docker setting/allocation change was needed. One
guarded stack was initialized successfully: `iip-tests-68288d1e588b`, exclusive
55421/55422 loopback ports. A prior sandbox startup failed before tests; read-only
inspection found no resources for its label `iip-tests-c1181acae9ae`.

Exact command, retried unchanged with tool escalation after sandbox startup failure:

```sh
SQS08_ACCEPTANCE=1 node scripts/test-local.mjs integration tests/integration/question-storage-acceptance.test.ts
```

This opt-in invokes **one acceptance case**, not earlier integration suites. It
uses ordinary Zod batch/page validators and the real private owner-composition
contracts with an eligible synthetic admin. No operational writer is opened.
No new runner mode, dependency, production build or browser server was needed.

## Datasets and measured results

One group grew by append, retaining immutable versions across a reference fork:

- **128 questions / two synthetic verbs:** nine personal tenses, two impersonal
  forms, both imperative polarities, 64 slots per verb. Certified and published.
- **10,048 questions / 157 verbs:** eight incremental batches added 9,920
  questions to a reference fork of the same group. Every question page was
  attested; certification stopped at the first coverage page. It was **not
  certified or published**.
- **64k, 100k and 20-revision campaign:** unexecuted. 100k was excluded by the
  owner; 64k and further revisions were stopped at the smaller failure. There
  were two native revisions: the 128-question publication and the 10k draft.

| Operation | Measured | Interpretation |
|---|---:|---|
| 128-question import | 493 ms; 38,888 raw v1 bytes | SQL client elapsed; separate from HTTP |
| Reference fork of 128 | 157 ms total | References shared, no new unchanged content |
| Append 9,920 / eight batches | **37.43s SQL total**, max **6.08s/batch** | ~265 questions/s; 2,984,620 aggregate raw v1 bytes; ~0.076 MiB/s |
| Complete certification, 128 | **1.513s** | Complete manifest counts verified |
| Atomic publication, 128 | **11.85 ms** | Below <1s target at this small size only; version count unchanged |
| Coverage-page read, 10,048 | **63.587s for the first 500 work items** | Exceeded retained 60s statement budget; campaign stopped |
| Attestation of that coverage page | **47.417s before operator cancellation** | SQL 57014, not a completed performance sample |
| Full certification/publication, 10k or 64k | **Incomplete / unexecuted** | No ≤300s certification or <1s publication capacity acceptance |

Import times exclude generator/Zod time; confirmation wall time was checked
against the 10s guard, but no HTTP confirmation was exercised. The near-2-MiB
single-batch acceptance target was not exercised. Replays are not counted as
new imported questions. Full certification's 64k ≤300s target remains
unvalidated; the 63.587s page result is not a fabricated full-run duration.

Small-fixture client timings (each **one cold-first observation**, including
role transaction/round trips, not warm p50/p95 or pure server execution):

| Query | ms |
|---|---:|
| Catalog | 7.53 |
| Verb inventory | 6.04 |
| Filtered preparation | 23.68 |
| Broad preparation | 9.95 |
| Six-question selection | 11.77 |
| 24-question selection | 16.71 |
| Protected 100-item administration page | 24.56 |

Large-volume learner-query repetitions were deliberately not reached after
certification failed. No claim is made for DB p95 <1s, API p95 <2s, network
shaping, handler memory, fixed-group native study, Next.js HTTP or mobile UI.

## Query plans and failure scope

Actual anon/authenticated/service-role wrapper `EXPLAIN (ANALYZE, BUFFERS,
FORMAT JSON)` plans were recorded at 128 questions. Their outer Result nodes
report cumulative buffers but do not expose nested index usage. They are not
proof of bank-size locality.

The matching owner/definer-context underlying selected-membership query used
**`qs_membership_tense_idx`**, returned exactly **six rows**, with **three
shared-buffer hits / zero reads** at 128 questions. This is small-fixture index
evidence only, not an invoker-RLS or 10k/64k plan. No planner settings were forced.

The slow path is `private.qs_cert_page` → `private.qs_cert_slots` in
`20261116000000_generation_bound_publication.sql`. Coverage enumerates required
keys and uses a correlated candidate count for each selected slot. Attestation
reconstructs the same page. The observed elapsed/memory growth identifies this
path; **the exact underlying coverage plan/root cause was not captured** before
the mandatory stop. Repeated count/planner behavior is a source-based hypothesis,
not a measured plan conclusion. A focused, separately approved repair/investigation
must reproduce the smallest failing coverage page, capture its actual nested
plan/memory and retain full certification/seal semantics. No production SQL fix
was implemented in S-QS-08.

The function-local 60s setting did not terminate the measured outer SELECT at
60s. The operator verified the exact owned project/loopback binding and called
`pg_cancel_backend` only for its active private attestation. The harness now also
sets the unchanged **session** 60s statement / 5s lock budgets and rejects an
over-budget completed operation before issuing another. This is test-caller
safety hardening, not a database fix. Those final harness lines are statically
checked but **no second database run** was launched after the stop.

## Security, history and resource observations

Completed checks:

- Actual anon/authenticated/service roles cannot read raw version keys or execute
  the private publisher; the operational validation wrapper remains closed.
- Exact committed append replay returns the original generation.
- Small public catalog/inventory/preparation/selected-question DTOs contain no
  protected answer/explanation/version/hash fields.
- Six-question selection has exactly six distinct personal slots; 24 selection
  returns 24. This does not re-certify multi-candidate distribution or all policies.
- Certification reconciles 128 question/selected-All counts; publication adds no
  versions; original legacy content/keys, profiles, attempts/answers and original
  FK definitions/validation state remain exact **after the 128 stage**.

No final post-10k preservation assertion ran after cancellation. Do not infer
new real-JWT/account-state/cross-user, historical guest-envelope or native-save
coverage from these small SQL probes. Unchanged prior S-QS-02–07 evidence remains
reused as recorded in IMPLEMENTATION_PLAN.md.

During **216.25 seconds** of acceptance work, 46 resource samples recorded:

| Observation | Measured |
|---|---:|
| Minimum VM MemAvailable | **3.963 GiB** |
| Maximum availability decrease from post-start baseline | **2.462 GiB** |
| Peak Vitest worker RSS / heap | **92.25 MiB / 30.65 MiB** |
| Peak Docker-filesystem growth from post-start baseline | **70.62 MiB** |
| Swap used / swap I/O / memory PSI | **0 / 0 / 0** |
| Observed OOM-kill counter | **0** |

Availability change includes VM/background/cache effects; it is not per-query
RSS attribution. Samples are 5s apart and do not guarantee capture of subsecond
peaks. Node figures are the test worker, not a Next.js handler or PostgreSQL peak
RSS. At 128, database size was 14,046,899 bytes, private relations+indexes
1,490,944 bytes, and cumulative disposable WAL growth 601,568 bytes; no completed
10k relation/WAL measurement was reached. There is no 30-day/hosted storage or
cost forecast. Memory/disk/runtime hard stop budgets were not exhausted;
**statement-duration failure**, not an OOM or insufficient initial memory,
caused the stop. The measured memory growth independently makes unchecked
expansion unsuitable. No paid resource was used.

## Validation, remaining gates and handoff

- `npm run test:unit -- tests/unit/question-storage-acceptance.test.ts`: **1/1**
  after adding the established test-only `server-only` mock (first loader attempt
  executed zero tests). Complete generated 64-slot coverage and nearest-rank
  percentile arithmetic checked.
- Scoped ESLint of the three new files passed; `npm run typecheck` passed after
  correcting the fixture's person union annotation. Final test-caller deadline
  hardening receives a scoped lint check; no repeat database benchmark/full suite.
- Integration command above: **one failed acceptance case**, exit 1 after the
  deliberate safety cancellation; small stage passed, capacity campaign incomplete.
- Runner confirmed removal of its five containers and volumes. Follow-up label
  inspection found no successful- or failed-start project resources. No reset,
  reseed, FK modification, migration installation or real-content action outside
  the disposable campaign; everyday LOCAL, staging and production untouched.

Pending: focused coverage performance/deadline investigation; 10k completion,
64k and repeated-revision/storage/concurrency acceptance; actual-role large-bank
plans and warm percentiles; study/import byte boundaries and representative
application/mobile acceptance. **S-QS-08A** companion lifecycle cleanup/impact/
copy-source/withdrawal/archive and **S-QS-08B** operational transport/attestation/
route/UI integration remain separately unapproved. Native saved history still
requires certified backfill, validated additive FK and a separately approved
original-FK transition; existing constraints remain intact. No activation-ready
claim, stage/commit/push/deploy or S-QS-09 work. Stop for owner review.

Private raw report (not committed):
`/private/var/folders/1k/rq88k2_d5ls348j5j84t1shw0000gn/T/iip-sqs08-clZ5aR/acceptance.json`.

## Authorized remediation — complete 10k result (2026-11-16)

The owner explicitly authorized diagnosis and minimal correction of the measured
coverage bottleneck. Original failed/cancelled results above remain unchanged;
this is a separate run, not a relabeling of the failed test.

### Root cause established before correction

One new guarded disposable stack imported **512 questions/eight verbs**. Before
generating another 10k collection, the harness captured estimated and actual
`EXPLAIN (ANALYZE, BUFFERS, VERBOSE, SETTINGS, FORMAT JSON)` of the exact original
coverage SQL body, plus original ordered page results and complete certification.

The original correlated count's pronoun/conjugation `OR` prevented the planner
from using selective dimension predicates as index conditions. Its inner
`qs_membership_category_idx` scan used **only revision_id**, ran **500 times**,
returned one match and discarded **511 rows per loop**. Thus one 500-slot page
visited roughly **256,000 membership candidates** on a 512-question revision.
The plan recorded **7,554 shared-buffer hits**, zero temp I/O and **3,447.8ms**
execution. This demonstrates repeated full revision-range scans, rather than a
missing index, wrapper-only timing inference or a resource-allocation failure.
Observed/advertised key enumeration/sorting was not the dominant part of this
small measured plan. Attestation correctly reconstructs the same page, repeating
that expensive work; reconstruction remains mandatory and unchanged.

### Minimal forward SQL correction

`supabase/migrations/20261116010000_certification_coverage_performance.sql`
replaces **only `private.qs_cert_slots(uuid,jsonb,integer)`**. The materialized key
page, observed/advertised combinations, exclusions, slots, cursor, limits and
return shape are retained. `CASE` separates pronoun and conjugation candidate
counts. Existing bounded hash indexes accelerate each branch, with exact text,
person and NULL-aware polarity predicates still authoritative. The explicit
`m.verb IS NOT NULL` predicate matches the existing partial-index domain. No new
index/table/grant, installed migration edit, data rewrite or timeout increase.

The optimized small plan uses **`qs_membership_tense_idx` with revision + hashed
tense + hashed verb** for 500 slot lookups; roughly six candidates are inspected
per personal slot, instead of all 512. The small page records **1,597 shared hits,
zero temp I/O and 14.885ms**, about **232× faster** for this measured page. Narrow
observed-key enumeration still legitimately scans the revision; the correction
does not claim constant-cost whole certification or eliminate every narrow scan.

The populated forward application preserved other routine definitions, helper
owner/ACL/security/volatility/strictness/search_path/deadline attributes,
relation/security/constraint/policy catalogs, and the sampled memberships,
versions, keys, revision and validation rows exactly. Ordered **500+12** old/new
coverage rows match. Original and optimized complete small-certification digests
are identical after ordinary header edit/restoration invalidates the old run;
no sealed record was edited directly. This is a targeted populated forward
rehearsal, not another full platform/Auth clone or fresh-stack replay including
the new migration. The file was applied transactionally after startup to the
same populated disposable database.

### Focused validation and measured comparison

Exact parent command:

```sh
SQS08_REMEDIATE=1 node scripts/test-local.mjs integration tests/integration/question-storage-acceptance.test.ts
```

The first sandbox start executed no tests and left no resources. The unchanged
command ran successfully with tool escalation on `iip-tests-5dd2772fc0ef`.
Diagnosis, supervised correction, focused regressions and the one 10k retry all
used **one initialized stack**, no build/browser server or copied large bank.

Within that guarded environment, a sequential child Vitest command reused seven
affected existing cases from `question-storage-publication.test.ts` and
`question-storage-publication-security.test.ts`, with selector:

```text
checks earlier batches|resumes an interrupted page|certifies mixed paradigms|invalidates an in-progress run|retains all-questions|keeps every private operation|requires a real transaction
```

**7 passed / 5 deliberately unselected, two files, exit 0.** Coverage includes
missing/wholly absent pairs, impersonal duplicates, pronoun slots, mixed
personal/impersonal/imperative summaries and alternatives, interrupted/exact
replay, generation invalidation, all-questions/reflexive/ne, raw-key/private-RPC
denial and forged publication intent. Parent rollback/page-identity/replay and
complete old/new digest checks also pass. No existing assertion or security
control was weakened; unaffected Auth/concurrency/scoring/browser evidence was
reused. The parent acceptance case **passed, exit 0**: eight distinct passing
integration cases including the seven selected existing cases, not eight new
independent suites.

| Measurement | Original | Corrected |
|---|---:|---:|
| 512-question first 500-slot underlying plan | 3,447.8ms | **14.885ms** |
| Complete 512 certification | 10.467s | **3.826s**, including rollback/replay probes |
| 10,048 first coverage-page read | 63.587s | **285.70ms** |
| Maximum 10k coverage-page read | Incomplete after first page | **348.68ms** |
| Complete 10,048 certification | **Incomplete/cancelled** | **84.833s** |
| Atomic publication, 10,048 | Unexecuted | **11.94ms** |

These are single-run observations, not percentile SLAs or cold-cache controls.
The corrected complete 10k run meets the retained **≤300s** certification guard;
all calls stayed under the **60s statement** budget and publication under **1s**.
Final review of the saved raw report confirms that **84.833s is aggregate work
across 90 separate certification calls**, not one long transaction:

| Certification call | Count | Combined client time | Slowest call |
|---|---:|---:|---:|
| Begin | 1 | 0.004s | 0.004s |
| Page read, including terminal status | 45 | 18.634s | 0.858s |
| Page attestation | 44 | 66.000s | **2.969s** |

The remaining ~0.195s is validation/orchestration/reporting overhead. Pages hold
at most **500 work units**. Every measured call is below the unchanged 60s
session statement limit; lock waits remain capped at 5s. No timeout increase.

Question attestation remains the largest measured phase (**53.16s**); 21 coverage
attestations total **12.32s**, maximum **689.72ms**; 21 coverage reads total
**6.06s**. This is not evidence that 64k will fit the same full-run budget.

The same group grows **512 → 10,048** by one reference fork and seven bounded
append operations (9,536 new questions, **35.02s SQL total**, max **5.62s/batch**).
No unchanged content is duplicated. All 10,048 questions and required slots were
traversed; completion verifies the manifest count/selected-All count, ready
summary and final certificate through normal logic. Actual public readers work
after publication, their DTOs remain answer-free, and six-person/24-item shapes
pass. The 10k selected-membership underlying plan uses
`qs_membership_tense_idx`: **six rows, four shared hits, zero reads**. Nested
coverage plan comparison itself is at 512; no 10k nested coverage EXPLAIN is
claimed. Original legacy content/keys/profiles/attempts/answers and historical
FK definitions/validated flags remain exact after both completed stages.

### Resource evidence and current boundaries

Fresh preflight: **6.692 GiB MemAvailable**, unchanged **7.750 GiB total / 12 CPUs**,
zero swap/PSI and 421.73 GiB free Docker disk. During **209.85s** of the campaign
(including the supervised patch handoff, small baseline and regressions),
**44 samples** recorded:

- Minimum available memory **6.280 GiB**, maximum post-start availability decline
  **0.148 GiB**; zero swap I/O/use, PSI and observed OOM kills.
- Peak parent test-worker RSS **99.63 MiB**, heap **37.96 MiB**; these are not
  PostgreSQL or Next.js handler peak RSS. VM changes include background/cache
  effects, and 5s sampling may miss brief peaks or the short child worker peak.
- Maximum Docker-filesystem growth **92.23 MiB**. At 10k, DB size **43,062,963
  bytes**, private relations+indexes **30,285,824 bytes**, cumulative disposable
  WAL **53,436,896 bytes**, including small diagnostic/regression work.

No resource stop was reached. The guarded runner removed its five containers
and volumes; label inspections also found nothing from the sandbox-failed
project `iip-tests-21a21cb10ff6`. No everyday LOCAL/staging/production SQL or
container exec, Docker setting change, real educational content or paid service.

Scoped ESLint and typecheck pass. The generator unit's previous **1/1** pass is
reused because generation is unchanged. After the passing run, the diagnostic
harness was hardened to read the immutable original migration body and avoid
mislabeling an already-installed correction as an original baseline on future
fresh replay. That source-selection/replay branch received lint/typecheck, not
another database initialization or volume run; the correction migration bytes
did not change after successful execution. No fresh-stack replay with this
forward file in the startup ledger is claimed.

**This authorized remediation is complete for 10k. Overall S-QS-08 is not
Complete or activation-ready.** 64k/100k and repeated-revision/concurrency/headroom
forecasts were not attempted. Existing slow full-question validation and narrow
key enumeration must be measured at later authorized capacity gates before any
larger claim. S-QS-08A lifecycle, S-QS-08B operational transport, original-FK
transition and activated HTTP/browser/mobile acceptance remain open. No stage,
commit, push, deploy, wrapper activation or S-QS-09 work.

Separate private follow-up report:
`/private/var/folders/1k/rq88k2_d5ls348j5j84t1shw0000gn/T/iip-sqs08-URIibg/acceptance.json`;
selected child results: `focused-regressions.txt` in the same private directory.

## Final performance-checkpoint review

The owner authorizes exactly one `perf: optimize scalable question certification`
commit of the seven reviewed task files. Review found no correctness/security
blocker: the count rewrite is equivalent on the generated non-null block kinds;
hash predicates retain exact value checks, and no validator, generation guard,
checkpoint, publication authorization/transaction, RLS, key boundary or historical
FK is changed. Existing seven-regression/one-acceptance results, equivalence and
preservation checks, lint/typecheck and unit evidence are reused. This review
performs no database startup, benchmark, browser run or executable correction.

For later **64k acceptance**, question attestation is the leading measured risk:
**53.16s (~63%)** of the 10k total. Page reads/construction total **18.63s (~22%)**;
repeated narrow key enumeration/sorting and page reconstruction may also grow
with the collection. These are candidates to measure, not confirmed 64k failures
or authorization for another optimization. No linear extrapolation establishes
the 64k budget. Larger capacity/revision/concurrency, activated HTTP/mobile,
08A/08B and historical-FK gates above remain outstanding. The checkpoint does
not complete S-QS-08 or authorize activation, push, deploy or S-QS-09.

## S-QS-08 P2 — Bounded diagnostics and capacity stop (2026-11-17)

**BLOCKED: the 64k execution gate did not pass.** The owner approved the P2
plan, diagnostics, conditional capacity, disposable activation and twenty-revision
coverage under the existing budgets. The new opt-in diagnostic case completed
successfully, but its performance decision is blocked. A passing diagnostic test
is not passing capacity acceptance. No 64k/100k dataset, repeated-revision
campaign, application build or new browser campaign followed the stop.

### Command, resources and actual work

```sh
SQS08_P2_DIAGNOSTICS=1 node scripts/test-local.mjs integration tests/integration/question-storage-p2-diagnostics.test.ts
```

The first sandbox runner failed startup/cleanup before tests on
`iip-tests-63b327dc0453`. The same command with tool escalation used the single
successful owned stack `iip-tests-6e89b1de8762`, five containers on IPv4 loopback
55421/55422. **1/1 diagnostic integration case passed, zero failures/skips,
42.74s Vitest duration; report elapsed 42.10s**, within the ten-minute diagnostic
budget. This was private backend composition through the real validators/SQL,
not operational HTTP acceptance. No transport gate was enabled and no owner
credential entered an application. Fresh replay included the existing reviewed
migrations; no migration file was changed.

Preflight used Docker metadata and a cached-image, networkless, read-only,
capability-dropped probe with no volume mount or everyday container exec:
12 CPUs; Docker total 8,321,871,872 bytes; VM MemAvailable **7,147,380 KiB
(6.816 GiB)**; zero swap use/PSI/OOM events; Docker free **442,219,300 KiB**,
3% used; host temporary-filesystem free **132,479,196 KiB**. The >=5 GiB
actual available-memory and storage gates passed. Node v22.23.3, npm 10.9.9,
Docker 29.8.0. The probe removed itself; no image download or configuration change.

One synthetic conjugation group grew **512 → 2,048 questions**, retaining two
legitimately certified/published revisions and **2,560 memberships**. The second
revision used a reference fork and bounded append batches; no unchanged content
was duplicated. Both exact counts/selected-All summaries and original
legacy question/key/profile/attempt/answer row fingerprints plus historical-FK
definitions/validation flags matched the captured baseline. These preservation
checks do not constitute a new full schema/RLS or historical-success campaign.

| Measurement (SQL-client wall time unless stated) | 512 questions | 2,048 questions |
|---|---:|---:|
| Complete certification, including page/Zod/orchestration | 8.946s | 20.528s |
| Question attestation | 6.204s / 2 calls | 13.517s / 5 calls |
| Coverage attestation | 1.398s / 2 calls | 3.184s / 5 calls |
| Declaration attestation | 31.56ms | 53.23ms |
| All page reads, including terminal status | 1.196s / 7 calls | 3.720s / 13 calls |
| Publication call | 18.74ms | 13.41ms |
| First 501-item question-loop underlying plan | 22.621ms / 512 input rows | 80.272ms / 2,048 input rows |
| First coverage-loop underlying plan | 19.765ms | 30.956ms |

Maximum measured individual SQL-client operation was **6.474s**; no statement
reached the unchanged **60s** deadline, and lock waits stayed capped at **5s**.
The 300s gate applies to full 64k certification, not these small completions.
Small publication calls being below 1s does not pass the 64k publication target.
All three incoming append operations totaled **9.772s** measured SQL-client
work; this is not HTTP confirmation or a new 10k/64k import benchmark.

### Bottlenecks, evidence and recommended separate correction

**Confirmed unnecessary document work:** the harness extracts the exact loop SQL
from the unchanged certification migration and substitutes only phase, revision,
cursor and page-size parameters. Owner/definer-context EXPLAIN ANALYZE shows:

- At 2,048, the first question page uses `qs_membership_category_idx` to produce
  **2,048 rows**, including `qs_question_document(version_id)` in the scan's
  output, before a JSONB-position **top-N heapsort** returns only **501 rows**.
  It records **12,355 shared hits / zero reads**, 80.272ms total.
- At the midpoint cursor 1,024, it reconstructs **1,023 remaining rows** before
  returning 501: **6,184 shared hits / zero reads**, 43.875ms total. At 512 the
  first scan reconstructs all 512 for 501 output, 3,092 hits / zero reads.
- Thus the current question-page query is bounded in returned bytes but not in
  protected document construction. Each successive page repeats work over the
  remaining revision suffix, and `qs_cert_attest` independently reconstructs it
  again. This is direct plan/source evidence of repeated work, not merely a
  wrapper timing or an assumed missing index. No planner setting was forced.

**Dominant measured phase:** question attestation accounts for **13.517s
(~66%)** at 2,048. Source inspection shows additional per-item membership/version/
key reads, canonicalization, structural validation, declaration checks, inventory
upserts and validation-counter updates. Inventory and counter mutations invoke
`qs_derived_guard`, which rechecks revision locks, seal/generation/publication
state on every row. This repeated guarded work is source-confirmed; its individual
contribution was **not separately profiled**, so the document sort is not claimed
to explain all question-attestation time.

**Key enumeration:** coverage reconstructs observed/advertised pairs and sorts
expanded slot keys on each page and again during attestation. The optimized
candidate-count branches remain unchanged. The new outer coverage-loop plan is
a Function Scan plus sort (30.956ms at 2,048), **not a new nested index proof**.
Earlier committed nested coverage evidence at 512 remains reused. No new large
coverage-index, spill or 64k-locality claim is made.

At 2,048, same-cost-per-question sensitivity is **641.50s total / 422.39s
question attestation** at 64k. The existing 10k baseline remains **84.833s total /
53.16s question attestation / 18.634s reads / 2.969s slowest statement**; its
approximately 540s total projection also exceeds the target. These projections
are **not observed 64k failures** or hosted forecasts. Together with the repeated
work in the exact plan, they do not provide a credible <=300s path. Expansion
stopped rather than spending resources on a predicted failure.

Recommended separately reviewed correction: page **narrow ordered membership
identities first**, using the existing revision-position index and exact cursor
semantics, then reconstruct only those bounded candidate documents. Preserve
cap+1 lookahead, byte-limited continuation, phase order, independent attestation
reconstruction, page hash, complete rolling digest and all guards. No new index,
privilege or timeout increase is proposed. At 64k/500-item pages, this can reduce
approximately 4.1 million document constructions per traversal to approximately
64k plus lookahead (roughly **65× less reconstruction work**, not 65× faster full
certification). It also bounds per-page protected construction with bank size.
**It is not proven sufficient for 300s.**

A focused correction task should profile attestation's guarded inventory/counter
work before choosing any further change. If that is dominant, consider page-local
inventory deltas and one counter update per page while retaining all per-item
validation, exact contributions, locks/seal/generation checks and atomic replay.
That is a proposal requiring separate approval/evidence, not an implemented or
benchmarked optimization. Reaching 300s from the 641.5s sensitivity would require
about **53% aggregate reduction**, which cannot be promised from the page rewrite
alone. No production SQL/application correction was made in P2.

Required focused tests for a separately approved correction: exact old/new
ordered page/content/hash equality at null/middle/end/gapped cursors, cap+1 and
variable-byte limits; final digest/count/inventory/slot equivalence across page
sizes and all phases; both formats/ordered alternatives and optional presence;
coverage/missing-pair/imperative/pronoun semantics; interrupted rollback, exact
receipt replay, generation invalidation and forged/stale page rejection; sealed
immutability, unauthorized raw/helper access and atomic publication/preservation.
Include populated forward definition/ACL/security preservation and bounded
EXPLAIN evidence that construction follows the selected page. Rerun only affected
cases and small timing probes first; any later 64k campaign requires its risk gate,
not an automatic 10k rerun or increased timeout.

### Resource observations, validation and acceptance status

Twelve samples (5s cadence plus stage/final samples) recorded post-start available
memory **6,822,272 → minimum 6,765,716 KiB (6.452 GiB)**, maximum decline
**55.23 MiB**; Docker-filesystem growth **23.33 MiB**. Parent test-worker peak
RSS **72.00 MiB**, heap **22.33 MiB**; zero swap use/I/O, memory PSI and observed
owned OOM events. These are worker/VM observations, not isolated PostgreSQL or
Next handler peaks; sampling may miss short peaks. Final database size
**20,854,451 bytes**, private tables+indexes **8,003,584 bytes**, cumulative
isolated WAL **12,640,920 bytes**. WAL includes fixture/background activity.
No resource stop, paid service or cloud spend occurred; the performance gate
caused the stop. No 20-revision resource forecast is represented as measured.

- **PASS:** preflight; 1/1 bounded diagnostic integration; complete small
  certification/counts and original-row/FK preservation; exact-loop plan capture;
  final scoped ESLint and typecheck; `git diff --check`; owned cleanup.
- **BLOCKED:** 64k execution gate; overall S-QS-08 acceptance. Twenty-revision
  coverage remains incomplete, with only two diagnostic publications. No waiver.
- **NOT EXECUTED:** 64k generation/certification/publication, warm percentiles,
  ten-reader/one-writer load, retained-20-revision growth/isolation, new functional
  parity comparisons, new HTTP/browser/mobile/security campaign and build.
  These are deferred because the prerequisite risk gate blocked expansion.
- **REUSED:** prior 10k, S-QS-02–07 and 08A/08B including export correction results,
  as enumerated in the approved P2 plan; no new full parity/security pass is claimed.
- **FAIL:** no diagnostic assertion or SQL deadline failure. The initial sandbox
  startup/cleanup command exited 1 before tests; the successful run exited 0.
  Neither projection is mislabeled as a measured failing 64k test.

Exact static commands: `./node_modules/.bin/eslint
 tests/integration/question-storage-p2-diagnostics.test.ts --max-warnings=0`
(exit 0); `npm run typecheck` (exit 0); `git diff --check` (exit 0).
The unchanged generator unit result is reused; no full suite, broad browser
matrix, build or asset scan was needed for diagnostic-only test changes.

The runner removed its successful stack; exact-project inspections found zero
containers and zero matching volumes for both successful and failed-start IDs.
Temporary transport gates were never enabled. Everyday LOCAL, staging,
production, real educational files/content, user accounts and all historical
FKs/attempts remain untouched; no stage/commit/push/deploy or S-QS-09 work.

**Historical owner clarification:** existing exercise attempts/results are
disposable and may be deleted only in a separately reviewed/authorized transition.
Prefer planning an empty-history FK replacement after actual dependency review,
without unnecessary attempt backfill. Preserve educational content/revisions,
accounts, administrative and unrelated data. Future native save/grading/immutable
references/history and cross-user isolation require focused regression evidence.
No deletion or transition happened here; native saved/cross-device success
remains blocked. See the updated P2-4 entry in IMPLEMENTATION_PLAN.md.

The unavailable P1 private raw report remains explicitly unavailable. No missing
measurement was reconstructed. New private raw report:
`/private/var/folders/1k/rq88k2_d5ls348j5j84t1shw0000gn/T/iip-sqs08-2p1S4Q/acceptance.json`.
Stop for owner review and separate correction approval.

## Owner-approved bounded reconstruction correction (2026-11-17)

**Implemented and verified at small scale; full capacity remains BLOCKED.**
The owner authorized this function-only performance correction and focused
synthetic validation. Earlier blocked results and missing P1 raw evidence above
are preserved. No 10k, 64k, twenty-revision, browser/build or real-environment work
was performed during this correction.

### Exact correction and semantic boundary

New forward migration
`20261117000000_bounded_certification_documents.sql` replaces only
`private.qs_cert_page(jsonb)`, retaining its owner/ACL/security/search-path and
60s statement/5s lock attributes. No index, grant, table, trigger, installed
migration edit, activation control or other function is changed.

The questions branch first selects lightweight position/question/version IDs
from the exact revision, applies both original cursor eligibility checks, orders
by numeric position (the same order as JSONB numeric position keys), then limits
to cap+1. It can use the existing unique revision-position index. The outer phase
union still orders/limits its original keys. Protected reconstruction moves into
the PL/pgSQL loop, after the count-lookahead check: only returned questions and
at most one byte-lookahead question are reconstructed. The version ID stays
internal and is not added to returned items. Declaration/header/coverage output,
byte accounting, historical oversized-item behavior, exhausted flag, cursor,
canonical page hash and rolling digest inputs are unchanged.

`qs_cert_attest`, `qs_cert_slots`, `qs_question_document`, all validators and
publication routines are unchanged. Attestation independently reconstructs the
bounded current page and performs every original immutable-content/hash,
structure, declaration, coverage, digest, generation and checkpoint check.
Reusing an unverified client page is not part of the correction. Complete
certification still visits every question, without missing/duplicate identities.

### Before/after evidence on the same synthetic revisions

The new opt-in parent test restores the exact original page function from the
immutable migration only inside the owned synthetic database, certifies normally,
then applies the forward correction transactionally. Populated preservation
compares function attributes and all other public/private function definitions,
relation ACL/RLS, constraints/validation, policies, memberships, versions/keys,
revision/validation rows. Ordinary title change/restoration invalidates the old
certificate before the corrected run; no sealed evidence is edited directly.
All original/optimized page objects, ordered content, hashes/cursors/exhaustion,
final digest, inventory and slot contributions match. A 127-item page-size run
at 512 has the same final digest/contributions. Original educational seed
questions/keys/profiles/attempts/answers remain fingerprint-exact.

| Measured SQL-client/test wall work | 512 original | 512 corrected | 2,048 original | 2,048 corrected |
|---|---:|---:|---:|---:|
| Complete traversal | 4.697s | 7.052s | 26.200s | 22.945s |
| All page reads | 0.912s | 1.374s | 3.701s | 3.497s |
| Question attestation | 2.864s | 4.080s | 16.401s | 14.283s |
| Coverage attestation (unchanged SQL) | 0.786s | 0.954s | 5.992s | 3.454s |
| First page document calls for 500 returned | 512 | **500** | 2,048 | **500** |
| First loop query EXPLAIN total | 23.817ms | 1.710ms | 85.232ms | 1.312ms |

These are one observation per case, not percentiles, cold-cache controls or
hosted/API SLA evidence. Complete traversal includes Zod, orchestration and test
assertions; explicit repeated call-count probes are excluded. Function statistics
are enabled only in the disposable session. The loop EXPLAIN now measures narrow
key enumeration; protected reconstruction is separately proved by actual function
call deltas. The EXPLAIN improvement is **not** the full-page speedup.
The 512 complete timing regressed in this run; do not suppress it or claim a
uniform speedup. Even unchanged coverage timings vary materially. Original P2
8.946s/20.528s observations remain separately recorded, not overwritten.

At 2,048, the corrected first key page uses
`revision_question_memberships_revision_id_position_key`: **501 narrow rows,
17 shared hits / zero reads**, with no protected documents in the sort. The
original first query scanned/reconstructed 2,048 rows: 12,341 hits / zero reads.
The corrected midpoint enumerator legitimately chose a small sequential scan
of 1,023 narrow rows, returning 501 keys; it reconstructed no unselected documents.
No index was forced and no new index was needed. Separate statistics prove 500
actual document reconstructions for the complete 500-item page. On a mixed-format,
gapped three-question fixture with 300k-byte prompts, the corrected byte-limited
page returns one question and reconstructs exactly **two documents** (one returned
plus one lookahead), with exact old/new pages and complete digest contributions.
The first boundary fixture attempt mistakenly sent an empty edit array; it was
corrected without changing any production guard or weakening expected counts.

### Commands, failures and economical focused reruns

1. `SQS08_DOCUMENT_REMEDIATION=1 node scripts/test-local.mjs integration tests/integration/question-storage-document-performance.test.ts`
   used `iip-tests-7055e6c3f529`: parent **1 failed**, 83.59s command/82.99s private
   report. All 512/2,048 equivalence/forward/preservation/timing assertions and
   alternate page size passed before the byte-fixture count failed. The fixture
   had used the publication batch wrapper with an empty questions argument that
   overwrote its removal intent. Four retained items correctly failed the
   expected-three assertion. These completed earlier measurements were retained.
2. `SQS08_DOCUMENT_REMEDIATION=1 SQS08_DOCUMENT_BOUNDARIES_ONLY=1 node scripts/test-local.mjs integration tests/integration/question-storage-document-performance.test.ts`
   used `iip-tests-80d20ce72730`: fixed boundary count/content/hash/digest and
   reconstruction-call assertions **passed**; parent **1 failed**, 6.17s
   command/5.68s report because a selected existing regression used obsolete
   copy-job corruption setup. No 512/2,048 measurements were repeated.
   The fixed child selection ran **6 passed / 1 failed / 5 deliberately
   unselected**, across the two existing publication/security files.
3. `node scripts/test-local.mjs integration tests/integration/question-storage-publication.test.ts -t 'invalidates an in-progress run after concurrent import and rejects incomplete/inconsistent fork jobs'`
   used `iip-tests-c89d9c88be74`: **1 passed / 8 deliberately unselected**, 1.03s,
   exit 0. S-QS-08A now rejects changing copy-job request identity at the write
   itself, so the old fixture could no longer manufacture that corruption.
   The test now asserts this stronger 23514 denial, verifies the intact job can
   certify, and creates a genuine unfinished fork to retain the certification
   40001 rejection. Concurrent-import invalidation remains tested unchanged.

The six passing retained cases plus isolated final case provide **seven distinct
passing existing regressions**: missing/advertised coverage, interrupt/rollback/
exact replay/forged hash, mixed paradigms/alternatives/summaries, concurrent
invalidation/incomplete fork, pronoun/all-questions policies, private/table ACL
and unchanged deadline denial, and forged publication intent/sealed safeguards.
The new parent’s completed equivalence/boundary assertions supply the new checks;
**no all-green final full parent invocation is claimed**. Both failed parent
invocations remain failed records. Only the failing fixture/case was rerun;
repeating completed timings or the six unaffected passes had no validation value.
Broader Auth, browser/pre-submit secrecy and historical resolution evidence is
reused from prior tasks. The page’s returned shape remains exactly equivalent.

Scoped ESLint on
`tests/integration/question-storage-document-performance.test.ts` and the changed
`tests/integration/question-storage-publication.test.ts` passes with
`--max-warnings=0`. `npm run typecheck` passes on final executable sources.
The initial new test annotation omitted the existing runtime `exhausted` field;
its local diagnostic type was corrected before any database run. Subsequent
checks covered the removal/stronger-guard fixture corrections. No full unit,
platform integration, build, browser or asset suite was run. `git diff --check`
passes. No assertion, RLS, trigger or timeout was disabled.

### Residual gate, resources and stop

At 2,048, the correction reduces total traversal about **12.4%** and question
attestation about **12.9%** in this single comparison. It eliminates bank-sized
protected reconstruction but not all certification costs. The revised same-cost
sensitivity is **717s total / 446s question attestation at 64k**. These are
**estimates**, not new 64k failures; the total includes test overhead and cannot
be compared as a controlled forecast against the prior 642s projection.
Question attestation alone still exceeds the **300s complete-certification**
target under this sensitivity. A new 10k diagnostic would add cost without
establishing a credible pass, so neither 10k nor 64k is justified now.

The next specific measured bottleneck is the **unchanged per-question attestation
phase (14.283s, ~62% of complete traversal)**. It repeatedly validates/canonicalizes
content and mutates inventory/counter rows. Source review confirms each inventory
upsert can invoke derived guards on both attempted INSERT and conflict UPDATE;
those guards recheck locks, generation and sealed/publication state, while the
validation counter is updated per question. Their individual time shares are
not measured. Recommend a separately approved bounded nested profile of these
operations before considering page-local inventory deltas/counter updates.
Do not attribute all residual time to one trigger without that evidence, or
silently extend this correction into aggregation/security changes.

Fresh resource preflight passed (12 CPUs, **6.807 GiB** actual VM available,
zero swap/PSI, >30% Docker headroom). Before the focused boundary rerun it remained
**6.758 GiB**, zero swap/PSI. Successful small test work stayed well within the
10-minute diagnostic budget and unchanged memory/disk/statement/lock budgets.
Main run: 19 samples, minimum VM available **6.444 GiB**, availability decline
**37.87 MiB**, Docker growth **40.79 MiB**, worker peak RSS/heap **80.80/25.61 MiB**.
Boundary run: two samples, minimum **6.428 GiB**, Docker growth **16.79 MiB**,
worker RSS/heap **74.87/24.60 MiB**. Zero observed swap use/PSI/OOM; short peaks
may be missed. No PostgreSQL/Next peak or hosted cost claim. All three runners
reported exact owned cleanup; follow-up confirms no matching containers/volumes.

Changed for this correction: the new forward migration, new opt-in test, focused
existing publication fixture, this report and task-specific plan. Earlier P2
report/test work is preserved. No educational content/answers/IDs, history/FKs,
legacy grading, publication authorization, 08A/08B contract or normal activation
control changed. Everyday LOCAL, staging and production remain untouched.
No test-attempt deletion, real import/publication, stage/commit/push/deploy or
S-QS-09. Native saved/cross-device history still needs the separately reviewed
empty-test-history transition described above. Full capacity, twenty revisions
and remaining application/parity acceptance remain **BLOCKED/NOT EXECUTED**.

Private evidence (both original failure states retained):
`/private/var/folders/1k/rq88k2_d5ls348j5j84t1shw0000gn/T/iip-sqs08-aDJQFP/acceptance.json`;
`/private/var/folders/1k/rq88k2_d5ls348j5j84t1shw0000gn/T/iip-sqs08-oaeAS1/acceptance.json`
and `focused-regressions.txt` alongside the latter. The final isolated command
result is reported above. Stop for owner review; further attestation optimization
requires separate approval.


### Final checkpoint review

The owner authorizes exactly one `perf: bound certification document reconstruction`
checkpoint commit of the six reviewed P2 paths recorded in IMPLEMENTATION_PLAN.md.
Final review found no significant correctness/security blocker for this correction:
filtered deterministic identity paging precedes reconstruction; excluded byte
lookahead does not advance the cursor; exact page/digest/inventory and identity
coverage remain supported by the recorded small comparisons. Independent
attestation, resume/invalidation, private answer boundaries and publication guards
are unchanged. Original migration bytes, saved-attempt/FK behavior and real
environments remain untouched.

The two failed parents remain failed. Their fixture fixes were actually exercised:
the corrected three-item boundary traversal/digest/call-count checks passed in the
second run; the updated copy-identity/incomplete-fork case passed in the isolated
third run. Together with six retained regression passes, no material correction
verification gap remains that warrants another test or performance run. No full
parent success is inferred. Reuse existing focused validation; review-only checks
are whitespace, exact candidate/staged scope and source-byte preservation.

This checkpoint does **not** complete P2 or approve capacity. The 512 slowdown,
2,048 timing improvement, 500-document bound and **~717s unmeasured 64k projection**
remain exactly as recorded above. The 300s certification target remains blocked
by residual per-item attestation; twenty-revision, capacity, application/parity
and separate historical-FK acceptance remain outstanding. No next optimization,
real-environment action, push, deployment or S-QS-09 follows this commit.

## S-QS-08 P2 — Measured attestation contribution correction (2026-11-17)

**Narrow correction delivered; overall P2/08 remains Blocked.** Owner approved
profiling first, disposable instrumentation, a measured conditional inventory/
counter correction and focused validation. The proposed 30% local gain is a
useful target, not an automatic acceptance rule. No 10k/64k/100k dataset or
benchmark, twenty-revision campaign, real environment, native activation,
historical-FK change, test-attempt deletion, real educational import, build,
browser campaign, stage/commit/push/deploy or S-QS-09 work occurred.

### Attribution before correction

Private report `iip-sqs08-5agFzw/acceptance.json` first established the actual
cost center **before the new SQL file existed**. A 500-question middle page at
2,048 took 2,663.806ms instrumented / 2,543.347ms normal. Inventory took
1,307.148ms, counter updates 212.796ms; derived guards ran 4,589 times with
1,020.576ms inclusive time inside those writes. This justified batching. The
first candidate failed on SQL grouping (42803): its hash expression referenced
the uncollated value while grouping used C collation. No candidate page committed.
The SQL expression was corrected to use the same C-collated value throughout.

The controlled comparison below comes from the next **single owned stack**, with
latest bounded-document/coverage functions in both paths. A two-question candidate
smoke first passed the previously failing SQL path; then only attestation was
restored to its immutable original definition for the baseline, and the new
migration was applied for the candidate. Equivalent same-revision content was
recertified through ordinary title edit/restoration generation invalidation,
never a certificate rewind. The original 10k result, 512 slowdown and earlier
717s unmeasured sensitivity remain recorded above, not overwritten.

| Middle 500-question attestation stage (ms) | Original | Candidate |
|---|---:|---:|
| Entry/actor/generation/locks | 2.022 | 1.904 |
| Independent page reconstruction/hash | 434.249 | 432.565 |
| Submitted-error processing, healthy page | 0.076 | 0.131 |
| Membership/version/key reads | 29.717 | 28.642 |
| Ordered question digest fold | 55.192 | 50.016 |
| Tuple/metadata/content-hash integrity | 72.905 | 73.009 |
| SQL structural validation | 302.075 | 295.483 |
| Declaration/policy/subtopic checks | 98.159 | 95.993 |
| Inventory processing, including guards | **1,129.739** | **44.802** |
| Counter processing, including guard | **217.376** | **1.156** |
| Checkpoint/receipt tail | 6.273 | 0.774 |
| Instrumented function total | **2,360.660** | **1,034.030** |
| Uninstrumented call from same checkpoint | **2,366.275** | **1,078.757** |

Stage sums reconcile within 0.6% original / 1.0% candidate of the instrumented
function total; remaining loop/timer overhead is not assigned to a stage.
Normal versus instrumented observations vary (~0.2% / 4.1% respectively), so
these are representative numeric attribution, not precision CPU accounting or
percentiles. The tiny two-question profile has larger relative overhead and
supports equivalence only, not an independent speed guarantee. Diagnostic
function-statistics inclusive/self times are not summed with stage timings.

**Confirmed root cause:** repeated inventory upserts and validation-counter
updates amplify row guards and repeated lock/seal/generation/collision queries.
On this middle page, `qs_derived_guard` calls fell **4,589 → 55**, inclusive time
**906.672 → 11.326ms**; revision-lock helper calls **4,594 → 60**. The guarded
writes were ~57% of original instrumented attestation time. All **500 SQL
structural validations**, **500 protected document reconstructions**, and
**17,108 tracked canonicalization calls** remain in the candidate profile.
No validator, digest algorithm or publication check was removed.

Two tiny rolled-back DML plans additionally distinguish fresh insertion and
existing-value conflict: fresh INSERT executes one derived guard (0.408ms,
0.600ms statement); conflict executes both INSERT and UPDATE guards (two calls,
0.394ms combined, 0.561ms statement). Different tiny statement costs are noisy;
the useful fact is actual guard multiplication, not a claimed per-write SLA.
These are owner/definer-context real underlying DML plans, not wrapper index
proof. No forced planner setting, extension install or new index was needed.

### SQL and instrumentation boundary

`supabase/migrations/20261117010000_page_attestation_contributions.sql` replaces
only `private.qs_cert_attest(jsonb)`. Every original per-question membership,
version/key, tuple, metadata/hash, SQL structural, declaration and policy check
and ordered digest fold remains. Bounded arrays collect the original inventory
contributions (at most seven per question, at most 500 questions), including
unassigned-subtopic and failed-question diagnostic contributions. Before writing,
an explicit dimension/hash/exact-value collision predicate rejects intra-page
collisions. Exact C-collated values are grouped with bigint deltas and written
in deterministic order. Existing target-row collision/hash/seal/generation/lock
guards execute normally on every grouped upsert; conflicting rows still run
both guard paths. Checked count and last position accumulate locally and join
the existing end-of-page digest UPDATE. Errors, zero-item behavior, progress,
request receipts, completion reconciliation and publication remain unchanged.

No guard/trigger/constraint was disabled or bypassed; no new privilege, table,
index, public projection, migration DML, historical FK or timeout change. Function
owner/revoked ACL, SECURITY DEFINER, empty search_path and 60s statement/5s lock
budgets are preserved. The migration was installed only in owned synthetic DBs.

Instrumentation exists only in test sources. An ungranted disposable copy of the
exact function adds accumulated numeric stage timers; reversal assertions prove
all other body bytes unchanged. Its state/result is compared with the normal
function from the same rolled-back checkpoint. Session-only function statistics
are disabled afterward; the copy is dropped. Production SQL has no timer/logging
path. Reports contain timings/call counts, not protected documents/keys. DML
EXPLAIN and profiling/rollback/oracle work are excluded from normal timing totals.

### Before/after performance and remaining gate

| Normal certification work | Original | Candidate |
|---|---:|---:|
| Small both-format generic, two questions | 74.443ms | 60.305ms |
| Complete 2,048 traversal | **16.528s** | **10.858s** |
| Question attestation, five pages | **11.009s** | **4.787s** |
| Coverage attestation (SQL unchanged) | 2.383s | 2.210s |
| All protected page reads including terminal status | 2.856s | 2.670s |

Question attestation improved **56.5%**, complete traversal **34.3%** in this
single controlled comparison. Complete traversal includes trusted Zod, client
orchestration/report/assertion overhead; it is not Next HTTP acceptance or a
hosted SLA. Normal timings exclude explicit profile probes. The slowest measured
ordinary operation was the 1,984-question synthetic append, **9.136s**; no 60s
statement deadline was reached. No percentile, cold-storage or 512 rerun claim.

**Updated same-cost sensitivity, not a measurement:**
`10.85849 × 64000/2048 ≈ 339.3s` complete certification, including approximately
**149.6s question attestation / 69.1s coverage attestation / 83.5s page reads**;
the rest is other phases/orchestration. The 10k baseline is reused for context,
not presented as a candidate measurement. Page enumeration/coverage growth and
unmeasured application HTTP/status overhead can make the real cost larger.
The independent **300s** full-certification target is unchanged. **Larger
benchmarks are not justified now.**

After batching, the measured middle-page residual is dominated by independent
page construction/hash (~432.6ms, 42%) and complete SQL structural validation
(~295.5ms, 29%); policy, integrity and ordered canonical/digest work follow.
Coverage and the separately fetched protected pages also remain significant in
complete certification. The 190.814ms tracked canonicalization time overlaps
these stages; it is not added again. No source-level guess about page JSON,
validation/category processing or coverage is called a newly proved internal
root cause. Any further correction needs a separately scoped profile/proposal;
no speculative second optimization or timeout increase followed.

### Focused validation, failures and preservation

Exact primary command (same in the two measurement attempts):

```sh
SQS08_ATTESTATION_PROFILE=1 node scripts/test-local.mjs integration tests/integration/question-storage-attestation-performance.test.ts
```

- Initial sandbox startup/cleanup failed before tests; its exact project left no
  containers/volumes. With escalation, first owned run `iip-tests-268ce90da277`
  profiled baseline then failed on candidate SQL 42803: **one failed case**,
  103.28s Vitest. Corrected real SQL grouping expression, not an assertion.
- A second default-sandbox start also failed before tests and left no resources.
  Escalated run `iip-tests-bdb4ff3769e5` passed the small SQL smoke, exact
  original/candidate two-question and **2,048** pages/digest/inventory/slot/count
  comparison, numeric profiles and populated forward preservation. Its selected
  child command passed **7 / 7 selected cases**, five deliberately unselected,
  two files, 3.41s. The parent later failed during unverified-account fixture
  setup: the existing guard correctly refused approving an already unverified
  user. **One failed parent**, 56.58s, is retained as failed; no all-green parent
  performance invocation is claimed.
- Fixed only that fixture sequence: create/approve a verified synthetic actor,
  then remove verification before probing denial, matching the established
  security fixture pattern. No production/security change. Reran only small
  assertions using the command below: **1 / 1 passed**, 9.44s Vitest, owned
  `iip-tests-f214b5372e9f`; **no 2,048 measurements repeated**.
- One final forward-only mode filled the explicit published-native preservation
  gap, without repeating regressions/profiling: **1 / 1 passed**, 1.43s Vitest,
  owned `iip-tests-2813e7c7c79a`. These are two execution modes of the same parent
  test definition, not two additional independent suites.

```sh
SQS08_ATTESTATION_PROFILE=1 SQS08_ATTESTATION_REGRESSIONS_ONLY=1 node scripts/test-local.mjs integration tests/integration/question-storage-attestation-performance.test.ts
SQS08_ATTESTATION_PROFILE=1 SQS08_ATTESTATION_FORWARD_ONLY=1 node scripts/test-local.mjs integration tests/integration/question-storage-attestation-performance.test.ts
```

The fixed child invocation is `npm run test:integration --
tests/integration/question-storage-publication.test.ts
tests/integration/question-storage-publication-security.test.ts -t
'checks earlier batches|resumes an interrupted page|certifies mixed paradigms|invalidates an in-progress run|retains all-questions|keeps every private operation|requires a real transaction'`.

New focused assertions pass across the recorded runs: exact complete ordered
2,048-ID union and old/new page objects/hashes/cursors; independent source metadata
inventory counts; small both-format/optional-fields/subtopic digest and inventory
identity across old limit 1 versus candidate limits 2/500, with independent JS
question hashing/ordered v1 fold; original/candidate profile state equality;
question-page faults after inventory/checkpoint/receipt and interruption rollback;
independent reader atomicity; concurrent exact replay with one contribution;
changed hash/limit/errors/future step rejection; edit blocked behind page then
invalidation/stale rejection; unrelated group progress; real 5s lock timeout;
actual role/status/verification negatives and admin revocation after lock wait;
1,001 errors with first 1,000 retained and full failed-question counts; failed
publication rejection; unchanged guard's supplied-hash mismatch rejection and
synthetic aggregation-collision predicate (not a manufactured SHA-256 collision);
answer-free public preparation/audit and retained native original key resolution.

Forward checks compare all populated public/private/Auth table counts/full-row
fingerprints, unrelated function bodies and changed-function attributes, ACL/RLS,
policies, constraints/convalidated and triggers immediately before/after the
migration. The final small check includes **published native and legacy snapshots,
sealed certificate/receipts**, old keys and original history/FKs; only the named
attestation body changes. Sealed inventory UPDATE still fails. Original seed
questions/keys/profiles/attempts/answers remain exact. No saved-history success,
HMAC/browser recertification or historical transition is inferred; unchanged
prior coverage/document/Auth/scoring/normalization/browser/08B evidence is reused.

Final changed-source `npm run typecheck` and scoped ESLint of
`tests/fixtures/question-storage-attestation-profile.ts`,
`tests/fixtures/question-storage-attestation-regressions.ts` and
`tests/integration/question-storage-attestation-performance.test.ts` pass (exit 0).
`git diff --check` passes. No full suite, production build or browser/asset rescan.

### Resources and evidence limitations

Preflight passed: **12 CPUs / 7.750 GiB Docker allocation**, actual VM available
**6.775 GiB**, zero swap use/PSI, Docker free **421.73 GiB / 3% used**, host free
approximately **123.19 GiB**. Cached networkless/read-only/capability-dropped
probe, no mounts, everyday container exec, image download or Docker changes.
Each successful stack rechecked >=5 GiB available after startup. The runner
always binds only its owned synthetic endpoints on IPv4 loopback 55421/55422.

The one-stack preference was prevented by the SQL/fixture failures: the runner
correctly cleaned up on failure instead of preserving an adoptable DB. Four
successful isolated starts were needed (two failed parent runs, small recovery,
final forward gap); two sandbox attempts executed no tests. No stack was adopted
or kept alive after its runner, and no passing volume campaign was repeated
for the later fixture/gap checks. Test-body clocks total approximately **169s**;
startup, tooling and handoff are separate. Execution stayed within the 30-minute
machine envelope; actual profiling/measurement remained below ten minutes.

Across reports, minimum sampled VM available **6.388 GiB**, largest per-run
decline **69.71 MiB**, largest Docker-filesystem increase **23.87 MiB**,
worker peak RSS/heap **88.52 / 31.51 MiB**. Zero swap use/I/O, PSI and owned OOM;
no resource stop. Five-second samples can miss short peaks and are worker/VM,
not PostgreSQL/Next peak attribution. The final **small forward-only** check
recorded DB **13,661,875 bytes**, private relations+indexes **974,848**, WAL delta
**36,096**; those are not 2,048 storage measurements. The failed measurement
parent did not reach its final DB/WAL snapshot: that metric is unavailable,
not reconstructed from filesystem growth. No paid/cloud/API resource was used.

Private reports under
`/private/var/folders/1k/rq88k2_d5ls348j5j84t1shw0000gn/T/`:
`iip-sqs08-5agFzw/acceptance.json` (initial profile/SQL failure),
`iip-sqs08-jNankk/acceptance.json` and `focused-regressions.txt` (paired evidence/
fixture failure), `iip-sqs08-tjk0MW/acceptance.json` (small regressions),
`iip-sqs08-leNrI6/acceptance.json` (published-native forward gap).
Earlier missing P1 raw evidence remains unavailable. All reports are private;
no credentials or protected educational payload is committed.

Final exact-project inspection found zero containers and matching volumes for
all four started projects and both failed sandbox project IDs. Candidate scope:
this report, task-specific plan, one forward migration, two test fixture helpers
and one opt-in integration test. Empty index; no stage/commit/push/deploy.
Stop for owner review. Capacity, twenty revisions, application acceptance and
separately authorized historical transition remain outstanding.

## Final correction review and owner-authorized commit (2026-11-17)

Final review found no correctness or security blocker in the pending attestation
correction. Every original per-question check and ordered digest fold remains;
exact-value page aggregation retains intra-page and existing-row collision
enforcement, effective guards and failed-question diagnostic counts. Page-local
counters, checkpoint/request receipt, rollback, replay, live authorization and
concurrent-edit generation invalidation preserve their previous contracts.
Published content, original keys, historical rows/FKs, RLS/ACL and public answer
boundaries are unchanged. No production profiling overhead is introduced.

Existing evidence is reused: seven selected regressions passed; exact paired
2,048 pages/digests/inventories/counts/coverage and populated forward checks passed;
corrected small fixture regression-only run passed 1/1 and published-native
forward/seal run passed 1/1. The SQL grouping correction and verified-then-
unverified actor setup were actually exercised. Prior failed parents remain
failed; no all-green measurement invocation or missing final volume-WAL metric
is invented. All four SQL/test files match the final recorded source hashes.
No material correctness gap requires another test, build, DB start or benchmark.

Owner authorizes one `perf: batch certification attestation contributions` commit
of the six reviewed correction files, including these updated priorities and
the plan. Review-only checks are `git diff --check`, full candidate/staged scope,
source-byte preservation and staged whitespace checks. No amend, push, deployment
or environment change; report the commit hash and final Git status and stop.
Earlier no-commit statements describe prior phases and are superseded only for
this explicit commit. S-QS-08's remaining functional/security work stays pending.

## S-QS-08F1 — Administrative deadline safety (2026-11-21)

**PASS within the focused disposable scope; no hosted deadline guarantee or
activation approval.** The historical direct-owner SQL timeout failure does not
demonstrate a PostgREST failure. PostgREST can hoist an RPC's function setting
into transaction scope before starting its main statement, whereas entering a
PostgreSQL function after the outer statement starts is insufficient. See the
[PostgREST transaction settings](https://docs.postgrest.org/en/v13/references/transactions.html#transaction-scoped-settings).

The installed `qs_admin_transport(uuid,text,jsonb)` retains `statement_timeout=60s`
and `lock_timeout=5s`. A disposable-only test changes only that function's
statement setting to **500ms**, reloads the schema cache and waits for a marker
from the same reload. All inner production routines retain their 60s settings.
An AFTER INSERT receipt trigger sleeps for three seconds after the batch has
written versions, keys, memberships, generation and validation invalidation.
The actual service-role SDK/PostgREST call terminates with **57014 in 508.35ms**.
The normal production RPC caller independently maps the same real SQL timeout
to the existing sanitized Italian **503** failure.

**Rollback and recovery:** Exact before/after snapshots match for versions,
keys, memberships, declarations, registry generation/state, validation/errors,
certification progress, summaries, inventory/slots and committed receipts.
An earlier committed batch remains. Client HTTP abort is separately observed:
the sleeping SQL operation **continues after abort**, then disappears under the
SQL deadline without persisting the interrupted batch. This is evidence against
treating HTTP cancellation as database cancellation. Existing certification
resumes from committed step **1 to 2**. Removing the injected delay and replaying
the exact batch bytes/UUID commits once; repeating it returns the receipt with
no extra writes. Ordinary successful bounded administration still works.

**Learner observation:** An anonymous `qs_catalog_page` request returns populated
published groups in **30.03ms while the administrative SQL is still sleeping**.
This establishes one overlapping database-API request only: no saturated-pool,
load percentile, complete Next.js route or hosted responsiveness claim.

**Demonstrated application gap and minimal correction:** The shared service
client has no configured SDK HTTP timeout. A real loopback HTTP/SDK reproduction
before the correction stayed pending when its peer accepted a request but
withheld the response; forced socket closure produced 503. The SQL deadline
cannot bound response delivery after that service boundary. Only
`nativeAdminRpc` now supplies `AbortSignal.timeout(80_000)` to the RPC builder.
This is **per RPC**, allowing 20 seconds around the 60-second SQL budget for
queue/transport overhead, not a deadline for a multi-call workflow. Signal
coverage includes response-body consumption. Real socket tests shorten only
the signal timer to 100ms, verify the requested production duration is 80,000ms,
exercise stalled headers/body and success, and require one POST/no mutation
retry. The installed SDK does not automatically retry POST RPCs. Authorization,
schemas, Italian errors, SQL limits and gates are unchanged; no shared learner
client timeout, dependency, migration, role or infrastructure configuration change.

**Uncertain delivery:** A 503/HTTP abort is not proof of rollback: an operation
could have committed before response loss. Preserve existing operation bytes,
UUID and proof for append/edit/allocation receipt recovery; resume committed
copy/certification checkpoints. Resolve publication with authorized status,
and refresh visibility/deletion state instead of blindly replaying those
mutations. No automatic retry or new recovery protocol is introduced.

**Focused validation:**

- `node scripts/test-local.mjs integration tests/integration/question-storage-admin-deadlines.test.ts`
  passes **1/1**, 3.27s before the application correction on
  `iip-tests-1aa8e0f6996b`; final source with explicit checkpoint-resume checks
  passes **1/1**, 3.21s on `iip-tests-bd8d8314982a`. These overlap, not two
  distinct acceptance cases. The fixture runs only for that exact runner selector;
  endpoint/project/loopback ownership and synthetic seed/owner checks precede DDL.
- Baseline real-HTTP investigation unit **1/1** passes. Final
  `npm run test:unit -- tests/unit/question-storage-admin-deadlines.test.ts tests/unit/question-storage-admin-transport.test.ts`
  passes **32/32** (three new real-HTTP cases plus 29 existing transport cases).
- With synthetic test URLs/keys and empty `SQS08F1_PROJECT`, ordinary integration
  discovery of this exact file exits 0 with **one intentional skip** and no
  fixture connection/setup. The runner clears inherited opt-ins for other selectors.
- `./node_modules/.bin/tsc --noEmit --incremental false --pretty false` passes.
  Initial new-test typing failed because the async fixture helper is not an SDK
  builder; corrected to chain abort on the actual service builder. Scoped ESLint
  of `lib/admin/scalable-transport.ts`, `scripts/test-local.mjs`, both new deadline
  test files and `tests/unit/question-storage-admin-transport.test.ts` passes with
  `--max-warnings=0`; `node --check scripts/test-local.mjs` passes.
- Two sandbox-only startup/cleanup attempts failed before tests
  (`iip-tests-d107694de278`, `iip-tests-b4264f504a25`); approved unchanged retries
  above pass. Final exact-label/container and volume-suffix checks find **zero
  resources for all four projects**. No cleanup failure remains unresolved.

The final safe measurement receipt is a mode-0600 temporary JSON file named
`iip-sqs08f1-iip-tests-bd8d8314982a.json` in the system temporary directory; it
contains timings/boolean/checkpoint counts only. Existing 08B and historical
transition functional/security/lifecycle evidence is reused without rerunning
campaigns. No full build, browser, migration campaign, secrecy scan, large-bank
benchmark or twenty-revision acceptance is repeated.

**Environment limits:** The shortened experiment establishes effective RPC
enforcement on this disposable PostgREST stack, not an elapsed 60-second hosted
test. Each future target must verify compatible PostgREST hoisting/schema-cache
settings, effective outer statement and finite pool-wait limits, application
hosting duration and this caller before enabling the existing default-closed
gates. A direct SQL operator must separately establish session deadlines before
its statements. No permissive fallback is added. No real target was inspected,
connected to or changed; no native activation, real content/history/account
mutation, plan/migration edit, commit, push, deploy, S-QS-08F2 or S-QS-09.

## S-QS-08F2 — Final learner performance/resource acceptance (2026-11-21)

**PASS for the remaining scoped disposable measurements.** This is not overall
S-QS-08 completion, hosted acceptance or activation approval. No milestone status,
SPEC, implementation plan, production code, migration, dependency or educational
content changed. HEAD remains `a65a27b19bf56e765f8590460a76ddb8f9200a1a`.

### Contract, prior evidence and measurement scope

The governing sources are IMPLEMENTATION_PLAN.md, QS08-01–04/09/10 and its
measurement protocol (lines 165–185), plus the interactive resource targets in
`docs/question-storage-scalability.md` §7. Mandatory scoped limits remain:
**warm DB p95 <1,000ms; unshaped API p95 <2,000ms; ordinary Next.js handler RSS
increment ≤128 MiB**. Selected start/study targets remain ≤256 KiB, inventory
pages ≤128 KiB and ordinary HTTP responses <4 MiB. The shaped condition is
**1.6 Mbps / 150ms RTT**; the API latency gate does not apply to shaped journey
totals. No new end-to-end usability time threshold is invented.

Reused without another campaign: S-QS-08C history/Auth/authorization and original
revision guarantees; S-QS-08D small twenty-revision correctness/retention evidence;
S-QS-08E native learner/study correctness, payload/query locality, secrecy and
360/390/768/desktop/reduced-motion evidence; S-QS-08F1 effective PostgREST SQL
deadline, 80-second application per-RPC protection, rollback/checkpoint recovery,
and its single 30.03ms overlapping anonymous catalog observation. These remain
separate evidence; neither worker/VM RSS nor that one catalog observation is
substituted for the new handler/concurrency measurements.

The new evidence is [the sanitized raw measurement receipt](evidence/question-storage-08f2.json).
It preserves every selected sample, first-request observations, min/max/p50/p95,
actual Next.js PIDs/RSS, request waterfall, incomplete/cancelled requests and
failed parent-run outcomes. It contains no credentials, answers or question IDs.
Do not pool the repeated partial runs or count reruns as distinct passing cases.

Five warmups precede **30 successful timed requests per serial operation**;
nearest-rank p50/p95 use sorted indexes **14/28**. This reuses the documented
minimum protocol on owner-authorized small fixtures, not the deferred 10k/50k
datasets. SQL runs under actual `anon`/`service_role` roles and role claims;
elapsed time includes the local PostgreSQL client round trip and serialization.
HTTP uses the production Next.js server and real Supabase RPCs, including ordinary
Auth/rate-limit/signing/grading work; no route-success mocks or timing subtraction.
There is no exact per-query attribution from HTTP elapsed time.

The SQL fixture has **30 native questions / two verbs / 24 selected slots**.
The HTTP fixture adds one complete unrelated synthetic verb: **46 questions /
three verbs / 40 slots**. Filtered numeric starts exclude that third verb and
select exactly 24 questions; broad starts sample 24 from the larger eligible union.
The protected administrative fixture contains two questions. All are synthetic.
SQL and HTTP are different recorded small fixtures, not a same-dataset comparison.
Warmups/first observations do not establish OS/storage-cold performance.

### Warm latency results

Every row has **n=30** per reported distribution. Values are milliseconds.
All timed requests in these selected valid groups succeeded; **zero 429s or
application/SQL timeouts**. The earlier invalid fixture request is recorded below.

| Operation | DB p50 / p95 | Next.js HTTP p50 / p95 |
|---|---:|---:|
| Catalog discovery | 1.45 / 1.90 | 20.52 / 26.56 |
| Published group selection | 1.27 / 1.65 | 31.50 / 40.24 |
| Verb prefix inventory | 1.57 / 2.14 | 11.56 / 12.73 |
| Selected-verb tense availability | 1.78 / 2.23 | 15.49 / 17.29 |
| Six-person preparation | 5.46 / 6.25 | 15.83 / 24.19 |
| Six-question start | 5.99 / 6.47 | 42.79 / 46.70 |
| Broad 24-question start | 4.32 / 4.99 | 39.98 / 47.49 |
| Filtered 24-question start | Not separately isolated | 47.61 / 56.25 |
| Selected one-verb study | 4.11 / 5.47 | 24.06 / 25.78 |
| Grading-key retrieval / complete server grading | 1.64 / 2.29 | 26.72 / 29.01 |
| Protected two-item admin page | Not separately isolated | 75.25 / 113.82 |

Catalog/group HTTP figures measure their real dynamic HTML routes; inventory,
preparation, start, study, grading and admin paging measure their actual APIs.
DB grading is the protected key read; HTTP grading also verifies the envelope,
scores six correct responses at 100%, and applies normal guest persistence rules.
The filtered start/admin page HTTP maxima are **112.79/181.86ms**, respectively:
those entire requests also conservatively bound their contained DB calls below
1s; this is an upper bound, not invented isolated DB timing. The direct ordinary
DB maximum is **6.53ms**. Raw min/max and all first observations are in the receipt.
Thirty samples provide the specified empirical acceptance resolution, not a
confidence bound on future hosted p95. Fixed small predicates do not certify
first/middle/end locality at large bank sizes; existing locality evidence is reused.

### Bounded administrative noninterference

Ten **fixed independent guest sessions**, each making three rounds, performed
catalog → prepare → six-question start → selected study → trusted grading.
That is **150 Next.js learner requests**, **30 per endpoint**, paced with 500ms
between each session's operations (no identity rotation to evade quotas).
Existing quotas stayed enabled. Before and after every learner operation the
observer verified the administrative transaction was still sleeping.
The concurrent distributions reuse the preceding serial requests' server warmup;
there are no additional five-request warmups per concurrent session or endpoint.
New-session quota setup remains included in these elapsed times.

One real service-role **PostgREST append of two questions**, on a separate owned
draft, held its receipt transaction for 15 seconds using a disposable-only trigger.
The production 60s SQL/5s lock budgets were unchanged. The writer then committed
exactly two memberships. This tests an occupied writer connection/transaction and
shared service contention, not CPU saturation or concurrent Next.js admin HTTP
validation. No whole-workflow completion target is imposed.

| Concurrent learner endpoint | p50 / p95 / max ms |
|---|---:|
| Catalog | 41.33 / 128.19 / 131.43 |
| Preparation | 26.81 / 63.66 / 78.43 |
| Six-question start | 69.15 / 124.93 / 138.54 |
| Study | 46.79 / 75.81 / 80.26 |
| Grading | 45.56 / 53.69 / 55.17 |

All returned correct counts/selections/scores and the required public DTO
protections. No failed learner request, timeout or 429 occurred. Combined with
08F1's deadline/rollback/recovery evidence, this supports the scoped bounded
noninterference requirement. It does not certify a saturated pool, same-group
correction contention, an HTTP admin writer, a large import or hosted concurrency.
The historical 64k 60-second load campaign remains deferred, not passed.

### Actual Next.js memory

The test-only configuration starts Node's inspector on **127.0.0.1:19229**.
It reads `process.memoryUsage().rss` and `process.resourceUsage().maxRSS` from
the actual Next.js server, converting the OS high-water reading from KiB to bytes.
No production instrumentation, heap profiler, forced GC or dependency is added.
OS high-water RSS catches transient peaks between observations; Vitest workers,
browser memory and Docker-VM availability are not used as handler evidence.

| Actual Next.js window | Baseline current RSS | OS peak RSS | Conservative increment |
|---|---:|---:|---:|
| Serial learner operations through grading, PID 61733 | 127.02 MiB | 206.14 MiB | **79.12 MiB** |
| Admin paging + shaped learner/admin flows, PID 62934 | 126.85 MiB | 170.41 MiB | **43.56 MiB** |

The whole-window peak minus its initial current RSS is a conservative upper
bound on an individual handler's growth in that window. Both are ≤128 MiB.
The first window has recorded observations through grading; its later overlap/
browser peak was not saved and is not invented. The second window supplies the
missing actual browser/admin-handler observation. Baselines follow Next.js
readiness, not process boot. No long-duration leak or hosted memory guarantee.

### Shaped 390px acceptance

One Chromium 390px pass, browser cache disabled, uses CDP download/upload
**200,000 bytes/s** and latency **150ms**. Existing viewport/accessibility evidence
is reused; this is neither another mobile matrix nor physical-device certification.

| Required usable control/result | Observed elapsed |
|---|---:|
| Initial catalog link | 1,225ms |
| Group preparation/start control | 1,334ms |
| Six-question start → editable answer | 197ms |
| Final correction → 6/6 result | 229ms |
| Study navigation/selection → six editable slots | 1,932ms |
| Protected admin navigation → loaded editable page | 1,604ms |

These are one observation per flow, not percentiles or API-SLA samples. Study
time includes scripted selection actions. Both learner and admin journeys have
no horizontal overflow at the checked final screens. Guest practice really
starts/submits; study and guest flows leave attempt/answer counts unchanged.

The receipt records **116 requests**, **722,765 completed wire bytes**, start
**2,744 bytes**, correction **1,454 bytes**, selected study **717 bytes**, protected
two-item page **1,764 bytes** and individual inventory transfers **422–453 bytes**.
These CDP encoded transfer sizes include transport overhead and compression;
they are distinct from the uncompressed response-bound assertions. Seven requests
lack a captured completion event at the usable-control snapshot: six background
GETs and the login POST, which returned 200. The latter is not classified as a
prefetch or proof of a stalled login; the subsequent authenticated admin page and
enabled editing control establish successful login, while its transfer-completion
timing remains unavailable. All eight
cancellations and a **400 during intentional filter clearing** are retained;
the latter is consistent with required empty-filter refusal, followed by a valid
200 preparation and successful six-question attempt. Do not report an all-2xx
waterfall. No final learner action failed. Speculative prefetch streams are
observed without waiting indefinitely for their bodies.

### Commands, interruptions and final validation

Initial focused command:

```sh
node scripts/test-local.mjs e2e question-storage-learner-performance --workers=1 --project=phone-390
```

The initial sandbox launch failed on CLI telemetry permissions before testing.
The escalated unchanged run passed native setup **1/1** and the SQL measurement
case **1/1**, then hit the already-known Next.js advisory build interruption.
The advisory remains unfixed, as instructed. A later isolated production build
passed. No dependency upgrade is authorized or performed.

HTTP-only retries used the same command prefixed with `SQS08F2_HTTP_ONLY=1`;
later retries also used `SQS08F2_REUSE_BUILD=1`. Reuse requires unchanged tracked
production source and an exact compiled disposable public URL/key match. The
final two invocations additionally used `SQS08F2_SHAPED_ONLY=1`, retaining the
passing serial/overlap evidence instead of repeating those requests. The last
invocation passes **1/1 Playwright case**, **13.7s test / 16.4s Playwright**, exit 0.
Its native fixture setup also passes **1/1**. This is a composed evidence pass;
no all-green combined default invocation is claimed.

Every failed parent is listed in the receipt: two known advisory interruptions;
one Playwright CommonJS/import.meta helper incompatibility; one incorrect raw-HTML
button assertion; one infeasible filtered fixture request (400 during warmup);
one numbered-heading locator mismatch; and one 180s collector timeout waiting
for speculative response streams. Corrections affect only the harness/fixtures,
not thresholds, production code or response protections. The filtered fixture
correction adds a complete synthetic third verb. The final collector uses CDP
completion events. These failures are not silently removed or pooled into the
passing percentile samples. Disposable startup was repeated after cleanup on
failure; only the passing evidence that remained applicable was reused.

Final focused checks:

- `./node_modules/.bin/tsc --noEmit --pretty false --project /private/tmp/iip-sqs08f2-tsconfig.json`
  passes. The temporary configuration extends the repository configuration and
  includes only the five affected TypeScript roots plus their imported graph.
- `./node_modules/.bin/eslint scripts/test-local.mjs playwright.performance.config.ts tests/fixtures/learner-performance.ts tests/integration/question-storage-learner-performance.test.ts tests/integration/question-storage-native-study-flow.test.ts tests/e2e/question-storage-learner-performance.spec.ts --max-warnings=0`
  passes. `node --check scripts/test-local.mjs` and `git diff --check` pass.
- Ordinary integration discovery with synthetic endpoint/key placeholders and
  empty `SQS08F2_PROJECT` passes with **one intentional skip**, no fixture setup or
  connection. Exact command: `TEST_SUPABASE_URL=http://127.0.0.1:55421 TEST_DATABASE_URL=postgresql://postgres:synthetic@127.0.0.1:55422/postgres TEST_SUPABASE_PUBLISHABLE_KEY=synthetic TEST_SUPABASE_SERVICE_ROLE_KEY=synthetic SQS08F2_PROJECT= ./node_modules/.bin/vitest run --project integration tests/integration/question-storage-learner-performance.test.ts`.
- No full suite, migration regression campaign, secrecy scan, additional mobile
  matrix or large benchmark was run. Normal migration replay is only disposable
  setup. Earlier full-repository `tsc --noEmit --incremental false --pretty false`
  also passed; the final check is scoped.

### Isolation, deferred work and remaining prerequisites

Every started stack was freshly owned and verified on **55421/55422 IPv4
loopback**, with project/seed/owner checks before native setup; the HTTP fixture
also checks exact project binding before connecting. Ordinary discovery cannot
activate persistent fixtures. Each runner removed only its owned containers and
data volumes. Final exact-label/volume checks cover all nine project IDs in the
receipt, including the sandbox-only attempt, and find zero remaining resources.

Everyday LOCAL, staging, production and unknown targets were never connected to
or modified. No existing real attempt/result was deleted. No real content import,
native activation, security upgrade, paid API, commit, push, deploy or S-QS-09.

**No mandatory F2-scoped disposable learner latency, handler-memory,
bounded-writer noninterference or shaped-network measurement gap remains.**
Large 10k/50k/64k/100k and bulk twenty-revision benchmarks remain **Deferred /
not passed**, not activation blockers under the owner decision. Broader mandatory
environment-specific S-QS-08/activation prerequisites still remain: actual target
region/latency, effective outer SQL/pool-wait deadlines, hosting duration, resource
headroom/cost, compatible deployment/RPC/schema-cache and recovery/activation
review. No real-target operational prerequisite is marked satisfied. Milestone
status is deliberately unchanged. Stop after this report; do not start S-QS-09.
