# S-QS-05 — Selective retrieval

This is disabled-backend preparation. The migration and tests are authored for disposable synthetic environments only. No everyday LOCAL, staging or production installation, summary population, backend switch, published content change or FK retirement is authorized.

## Implemented contracts

`20261115030000_selective_question_retrieval.sql` adds seven narrowly granted RPCs and seven private composition helpers. It creates no view or storage table, changes no existing routine/guard/RLS policy, and populates nothing.

| RPC | Caller / projection |
|---|---|
| `qs_categories_page` | anon/authenticated; at most 100 current public category IDs, keyset cursor. No group/question bank. |
| `qs_catalog_page` | anon/authenticated; at most 50 groups, category/slug scoping and slug/number keyset cursor. Safe published headers/counts/categories only. Direct group lookup uses the slug plus number cursor and a one-row page. |
| `qs_inventory_page` | Actual values for one group and dimension, available to anon/authenticated. Accepts a literal ID prefix up to 120 characters and returns at most 100 values. Cursor ordering is `(left(value,120) COLLATE C, H(value), value COLLATE C)`. The final value is a defensive legacy collision tie-breaker. See the subtopic projection below. |
| `qs_prepare` | anon/authenticated; validated filters/size, exact selectable counts, available sizes, capability/dimensions and publication token. No prompts, keys, IDs or block matrix. |
| `qs_select_attempt` | service only; expected publication/count, complete eligibility/coverage, selected public items/settings in original source order. At most 5,000 items and response below 4 MiB. Server signing/shuffling remains separate. |
| `qs_study_availability` | anon/authenticated; one verb in the fixed study group's current publication, available complete tenses only. |
| `qs_study_items` | service only; fixed study group, one verb and 1–24 tenses; at most 1,000 selected candidates and 256 KiB internal accepted-forms projection. No arbitrary group/revision/item selector. |

Catalog/inventory pages stop at both row and conservative serialized-byte budgets below 128 KiB. An individually oversized value fails explicitly rather than returning an empty advancing page or truncating text. HTTP inventory cursors bind group, dimension, prefix and revision; they encode public paging values, not secret authorization. Stale publication tokens return 409. Category cursors bind the requested category. Catalog pages reflect their own current MVCC publication snapshot; they are not an export frozen across multiple publications.

Private helpers are `qs_read_revision`, `qs_candidates`, `qs_check_filters`, `qs_blocks`, `qs_choose_blocks`, `qs_selection_ids`, and `qs_public_items`. PUBLIC/anon/authenticated/service_role cannot execute them or read raw companion relations. New definer functions use qualified static SQL, empty search paths and 15-second statement budgets. Mutation/activation guards, default-deny RLS, service table restrictions and S-QS-04 grading/history grants remain unchanged.

### Published subtopic labels

`20261212000000_public_subtopic_labels.sql` adds a `labels` array aligned by index with `values` for the subtopic dimension. Legacy labels come from the active revision’s JSON declarations. Native labels come from that revision’s normalized declarations, joined to its generation-matched inventory by hash and exact ID. Undeclared labels use the existing readable slug fallback. Mixed pools use **Senza sottoargomento** for `__unassigned`.

Subtopic search also matches a case-insensitive literal substring of the display label. This can examine all actual subtopic values for the active revision. Native inventory reads use the derived entries and their stored hashes, while legacy discovery aggregates published question metadata. Both arrays count against the page byte budget. The browser pins the initial inventory request to the preparation page’s publication and orders loaded choices by Italian label. The ID-based cursor stays stable across queries with the same revision and search.

## Explicit backend dispatch and summary handoff

Missing registry, `legacy/copying` and `legacy/ready` remain explicit legacy reads. The migration does not promote companions into authority. Legacy catalog/count/inventory work may aggregate narrow metadata in PostgreSQL; this remains O(N) database work, without O(N) prompt/key transfer. It does not install a persistent legacy summary cache.

Versions public scope requires current publication, ready registry attestation and a complete summary matching the registry generation, verified count and digest. The supported reader rule version is `question-storage-v1`. Catalog reads use those summaries, never a question-membership scan. Inventory rows must match the current generation. Preparation/selection uses indexed narrow memberships for intersecting filters and compact block coverage; no full matrix is sent to the application.

**S-QS-06** must preserve generations/invalidation while implementing bounded writes/forks and provide the inputs for derived inventories. **S-QS-07** must produce, update and certify all summaries, inventories and slot counts through complete generation/rule-bound validation, agree the `question-storage-v1` digest/count meaning with registry attestation, and atomically publish only that certified generation. Partial or stale derived rows must never become public. S-QS-05 supplies readers, not a summary producer, certification procedure, publication workflow or published-summary write exception. No current-rule certificate is fabricated for an old historical publication.

Existing guards still prohibit versions readiness/publication/active-pointer activation. Positive dormant tests call the same private candidate/selection/public-item primitives as owner against independently certified legacy companion memberships. They do not switch a backend, disable constraints/RLS/triggers, grant application raw access or introduce a public test flag. Successful versions-backed *published* catalog/start/study dispatch remains untested until S-QS-07/08 supplies a legal certified publication. S-QS-09 installation/activation requires separate environment-bound approval.

## Selection and historical identity

Filtering is OR within dimensions and AND across dimensions, with exact C-collation text rechecks. Empty/unknown/unavailable filters fail. Non-imperative forms survive a nonempty polarity filter; unassigned generic subtopics remain explicit. Person filtering is supported internally but cannot silently create an incomplete personal/imperative attempt. All eligible coverage is checked before numerical shortening, including wholly absent requested pairs and imperative exclusions.

Private block records carry an explicit `is_independent` boolean, passed through block choice; no authored label is reserved as a discriminator. A verb named `independent` remains a conjugation tuple and selects one candidate per person. Independent blocks retain all eligible questions for All and uniform numerical sampling. Mixed typed blocks retain their identity for All and reject numerical block selection; existing publication category guards are unchanged.

Numeric conjugation selection preserves the existing 6/1 proportional feasible-count algorithm and shuffled 6/4/1 reachable-sum include/skip algorithm. Equal-cost blocks remain exchangeable; mixed-cost subsets are not claimed uniformly distributed. Candidate draws occur after block choice, independently and uniformly per slot. Original pronouns retain eight slots per selected subject; all-questions pronouns and independent grammar sample uniformly without replacement over eligible IDs. Random ordering sees the full eligible ID/slot union, never a limited first page. PostgreSQL may inspect all eligible narrow IDs/blocks; this explicit O(eligible) work does not fetch every prompt/key.

The existing TypeScript ordering function is extracted as `orderSelectedQuestions`: same question/option shuffle and exact different-order fallback for an unchanged selected set. Moving candidate RNG into PostgreSQL preserves policy/distribution, not JavaScript seeded draw-for-draw identity. The former integration assertion that mocked JS randomness also controlled database candidates is replaced by fresh-sample/coverage/order assertions plus an exact constant-RNG selected-set unit test. Signed logical IDs, option IDs/order, two-hour expiry, HMAC-before-inflate, 64 KiB start/retry, 2 MiB context/submission and 5,000-answer limits remain intact. Oversized All fails before public item fetching/signing.

Grading, saved answers and historical corrections still use the unchanged S-QS-04 `(revision_id, question_id)` resolver and exact original immutable versions/keys. No scorer/normalization, alternative spelling/order, stored response/grade or FK changes. New requests continue pinning the current publication; retries clear answers and follow the existing current-publication rule.

## Study and application integration

For `andare` plus `passato prossimo`, the reader fetches only that selected verb/tense's candidates and accepted forms. Multiple candidates in a slot contribute all their explicit alternatives; study does not sample away accepted forms. Six personal slots, single impersonal forms, affirmative/negative imperative blocks, reflexives, compact gender display and independent reveal/retry reuse the existing study helpers.

The study route accepts no arbitrary group/revision/question IDs. SQL binds the fixed group/current revision; the server checks publication again after reading keys and narrows the output to existing study slots/forms. Verb inventory and per-verb availability contain no keys. Over-budget selections ask for fewer tenses in Italian. No study history/attempt writes occur.

Application adapters use the new RPCs when installed. Only missing-RPC `PGRST202` uses the pre-rollout legacy implementation; unready/missing references, stale tokens or provider failures never silently choose another backend. Everyday LOCAL remains on its existing migration set. Before future activation S-QS-07/09 must verify deployed RPC signatures/schema cache and compatible readers; the missing-migration compatibility branch is not an activation protocol.

Catalog category/group pages are bounded, with direct group lookup. Preparation uses paged inventory and count requests instead of `PracticeSubject.selections`; old interfaces remain only for pre-rollout fallback. Search/load-more retains selected values; counts/requests discard stale responses. Existing answering/results/history/admin interfaces are reused. Public preparation does not consume the attempt-start abuse quota; actual start/submission retain their existing limits.

## Indexes and measurement limits

Foundation membership/hash/position, inventory and version/key indexes are reused. Two legacy indexes cover revision + verb/tense/polarity/person and revision + category/subtopic/pronoun-variant. They use built-in immutable `md5(text)` solely as a bounded metadata index discriminator, with exact text equality on every lookup. This avoids granting legacy invoker writers execution on private `qs_hash`; that compatibility probe failed with private hash expressions and passes with the built-in expression. MD5 never defines question identity, reuse, source parity, certification or a protected fingerprint. Immutable version hashes remain SHA-256 v1 unchanged.

Small disposable plans are evidence only for their recorded fixture/caller. The harness records underlying candidate SQL in the owner context used by definer wrappers and an actual anon/RLS selected query, including rows, buffers, indexes and execution time, in private `/private/tmp/iip-sqs05-plan-*.json` files. A wrapper Function Scan alone is not treated as index evidence. Tiny fixtures may legitimately choose sequential scans. No planner setting is forced and no latency/capacity guarantee follows from these plans.

The design target remains ≥1,000 verbs/~64,000 questions, with bounded responses independent of unrelated bank size. Numeric and 5,001-item rejection fixtures are boundary checks, not a synthetic-volume benchmark. S-QS-08 owns extensive 10k/50k/64k/100k, concurrency, RSS/WAL/disk/headroom and warm/cold percentile measurements. No hosted tier, capacity, latency or operating-cost claim is made here.

Owner budget adjustment: the final affected integration run passed 80/80; earlier unchanged historical cases and focused unit/browser evidence are retained in IMPLEMENTATION_PLAN.md. No additional browser matrix, volume campaign or repeated asset scan is run after the cost instruction. Final small UI follow-up verification, activated versions flows and extensive capacity checks remain S-QS-08 work. A representative final owner-context plan used the metadata index for one row (3 hits, 0.059 ms); the direct anon/RLS query used the revision-position index (25 hits, 0.765 ms). These single local observations are not latency guarantees.


S-QS-06 handoff: private import/copy implementations invalidate generations and derived evidence, but copy completion lives in `draft_copy_jobs`, not certified registry readiness. New drafts stay `versions/copying`; normal scalable mutation wrappers remain closed. No S-QS-05 reader/summary contract or public study exception changes. S-QS-07 must consume only a fully validated generation and produce the matching `question-storage-v1` summary/count/digest/inventory/slot evidence before any publication. See [the bounded import contracts](question-storage-imports.md).


## S-QS-07 handoff (2026-11-16)

S-QS-07 supplies the authoritative generation/rule/count/digest-matched summary, inventory and coverage producers. Private synthetic publication can exercise these existing public readers without activating operational writes. Summary seals and stale-certificate rejection are described in [the publication contract](question-storage-publication.md); capacity and activated HTTP acceptance remain later gates.
