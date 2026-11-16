# S-QS-08 P1 — Constrained disposable acceptance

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
