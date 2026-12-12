# S-QS-08B — Gated operational administration transport

This prepares native administration for controlled disposable rehearsal. It does
not activate everyday LOCAL, staging or production. New JSON-based family/group
creation remains on the legacy path. Native independently copied groups reuse
08A allocation; no standalone blank native group/family allocator is provided.
The existing conjugation group and educational content are unchanged.

## Authority and gates

`20261116030000_operational_admin_transport.sql` adds one default-disabled private
singleton gate and `public.qs_admin_transport(actor_id, operation, input)`.
Only `service_role` receives EXECUTE on the new function. No application role
receives protected-table or private-helper access. Older closed mutation wrappers
and legacy dispatch stay intact. The new definer is owned by postgres, uses an
empty search path, qualified static calls and the existing finite deadlines.

The server must have `SCALABLE_ADMIN_TRANSPORT_ENABLED=1`; every other value is
disabled. The database gate must independently be enabled by the environment
owner. Installation alone cannot enable writes. No request parameter, cookie,
header, public environment flag, seed or migration activates either gate.
There is no application gate setter. Status/preview readers already authorized
in earlier tasks remain read-only; a disabled confirmation cannot report a
committed receipt as enabled transport success.

The server obtains the actor exclusively from verified Auth `getUser` plus the
live approved/verified admin account check. Its cookie-free service client calls
the bridge; service credentials never enter browser code. SQL checks the actual
invoker role and original service role claim before establishing the actor's
scoped `auth.uid`. It checks the live database admin helper and retains every
private routine's post-lock checks. Changed identity settings are restored on
success/error, including multiple calls in one transaction. Browser actor,
claims, role and validation-result fields are rejected. This is not a generic
impersonation or SQL execution endpoint.

## Operations and existing interfaces

The bridge's static operations are `capability`, `begin`, `recover`, `copy`,
`append`, `edit`, `allocate`, `allocation-status`, `cert-begin`, `cert-page`,
`cert-attest`, `cert-status`, `publish`, `unpublish`, `archive` and `delete`.
Unknown operations, properties, missing fields and wrong scalar/array types fail.

- `/api/admin/scalable` reuses existing preview/confirm/item proof/cursor handling.
  It supports bounded preparation/copy/status, item edits, title/settings and
  bounded additive declaration unions, certification/status, explicit recovery
  and allocation status. It does **not** expose protected cert-page/attest calls.
- Certification reads one protected page, runs the existing trusted Zod validator
  and attests that page through the service bridge. Only compact counts, progress
  and paginated safe errors reach the browser. Editing invalidates certification.
- Existing draft publication and revision correction URLs dispatch native inputs
  by authoritative storage context. Publication requires current generation,
  pointer and complete sealed current-rule evidence; it never receives a bank.
  Correction/recovery prepare a resumable same-group draft. Recovery never flips
  the pointer backwards or bypasses current validation.
- Existing lifecycle/deletion URLs use the reviewed allocator, visibility manager
  and fingerprint/`ELIMINA` deletion routines. Independent copies own their
  versions. Active source copies block relevant mutations; completed copies
  survive source deletion. Normal same-group begin cannot become a cross-group
  copy shortcut. Lifecycle/publication transaction intents remain private.
- Native revision history uses the existing keyset metadata reader and the
  existing group-history URL, without collecting all revisions first. Native
  question/coverage/declaration/history/export-part inspection stays paged.
  Group-level legacy incremental submissions targeting native content receive
  Italian guidance to the bounded draft workflow. Use paged native parts rather
  than the legacy whole-content export/coverage interfaces.

A copy/fork is not publication readiness. After preparation, obtain a fresh
preview bound to the actual generation. Retry append/edit/allocation with the
same bytes/proof/UUID; committed receipts precede expiry/stale-generation checks
but follow live authorization. A new intent requires a new UUID. Certification
resumes committed checkpoints; publication after uncertain acknowledgement is
resolved with actor-scoped status, not an automatic republish. Stale visibility
or deletion confirmations require fresh state/impact; absence is not success.

## Bounds and Italian failures

HTTP UTF-8 envelopes remain at most 2 MiB; incoming batches at most 5,000 questions,
item edits at most 100. Small action inputs remain 16 KiB. Header edits allow at
most 100 declaration work records within the edit envelope. SQL independently
bounds operation payloads and validates target/group/pointer/generation/actor.

Protected content stops at 100 items/512 KiB; the one-item historical exception
remains bounded by the final 2 MiB response. Metadata/status/history/errors stop
at 100 records/128 KiB. Copy pages retain 1,000 work records; certification pages
retain 500 work units and existing byte bounds. HTTP budgets include signed
proofs/cursors/manifests. A content page reduced at the HTTP boundary continues
from its last returned position; incoming preview pages use actual returned
length. Export uses the authenticated **unshortened SQL page**, independently of
preview proof reserves. Its document questions, revision/generation and continuation
must agree with that page before returning a part. The manifest derives count,
positions, hash and next cursor from that matching exported sequence. Continue an
export with its manifest's next cursor, which can differ from a preview cursor.
Disagreement fails closed with 409; no whole-bank accumulator is used.
Unrepresentable serialized responses fail explicitly in Italian with 413; no
answer alternatives or individual records are silently truncated.

Errors preserve established Italian terminology and no-store behavior: denied
401/403, invalid 400/422, unsupported media 415, oversize 413, inactive/stale or
competing intent 409, quota 429/Retry-After, unavailable 503. Raw provider errors,
protected values and service credentials are never returned.

## Disposable validation and remaining activation gates

Only an explicitly approved owned `iip-tests-<12 hex>` project on loopback
55421/55422 may have its database gate enabled by the test fixture. The fixture
checks bindings, ownership and synthetic seed identity, disables the gate during
cleanup, deletes only its own synthetic groups before their attributed users,
and the runner removes its exact containers/volumes. HTTP uses the final server
adapter/service RPC, not owner credentials or mocked successful writes.

The named browser campaign runs desktop first and then the other four approved
projects under one build/database ownership scope. An independently disabled
server runtime on loopback 3101 reuses that reviewed build and test credentials;
its process is terminated in the test's finally block. No everyday build,
configuration or service is reused. Actual results and failed iterations belong
in IMPLEMENTATION_PLAN.md; source existence is not activated acceptance.

All historical foreign keys remain unchanged. Versions-only saved attempts are
still rejected atomically by the retained legacy question FK. Native cross-device
saved history is **not ready**. Final activation additionally requires the
separately approved historical transition, complete parity, broader 08 P2
capacity/system acceptance and environment-specific 09 authorization. There is
no real-content import, publication/deletion, hosted activation or deployment.

## Guided import and publication

Choose **Crea un nuovo gruppo** or select an existing group on **Importa JSON**.
The file picker starts the import. The page stays open on the saved group and
accepts another file. **Opzioni avanzate** retains explicit preview and full
replacement. Editing and publication remain separate from importing.

The application validates the source, prepares or reuses the working draft,
exchanges any proofs, saves the batch, and checks coverage with sequential
bounded requests. It displays the latest receipt and persisted total. An
incomplete draft is saved and its coverage errors block publication. If the
verification is interrupted, publication remains unavailable until it resumes.

An uncertain native append replays the original actor-bound operation,
generation, active pointer and content proof. An uncertain native new-group
save checks the original import job hash and actor. Raw JSON and protected
previews stay in browser memory. Reopened groups load their draft and receipts
from the database.

The overview and initial-import recovery require the read-only
`20261211000000_admin_import_overview.sql` migration. It projects counts and
receipt facts from existing data and adds no tables, writes, gate changes, or
access to protected content. Install it through the reviewed manual release
before relying on the full overview and initial-save recovery in a target
workspace. The new app can still use the existing bounded operations while
those reads are unavailable. Publication remains an explicit request against
the sealed candidate and expected active revision. For hosted release, follow
the [coordinated migration runbook](production-release.md#ongoing-schema-migrations-and-releases).
