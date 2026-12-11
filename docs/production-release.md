# Production release packet — 5.4-B / 5.5-A–D

## Ongoing schema migrations and releases

Use this procedure for the running service. The setup, content transfer and
launch records below describe initial provisioning. They retain the evidence
and recovery details for that release. The phased 28→32→40 bootstrap and the
pinned staging executor apply only to that reviewed setup.

### Schema and data across environments

The ordered SQL files in `supabase/migrations/` define the application's
expected schema: tables and columns, constraints and foreign keys, indexes,
functions and triggers, RLS policies and permissions. Questions, answers,
groups, revisions, accounts, approvals, learner attempts and audit records are
application data. The owner continues to publish educational content through
Production administration independently of schema and code releases.

| Environment | Recorded identity | Data and use |
|---|---|---|
| LOCAL | `italiano-in-pratica`, PostgreSQL `127.0.0.1:55322`, API `127.0.0.1:55321` | Keep the schema compatible with the migration baseline. Smaller or older educational content and synthetic accounts are expected. Guarded reset is reserved for explicitly disposable LOCAL data under the [LOCAL procedure](../README.md#disposable-local-supabase-task-14). Preserve everyday LOCAL and use a separate database for mutation tests. |
| STAGING | Supabase `yphlaxjfmxznplaagmxf` (`eu-west-1`), `italiano-in-pratica-preview`, `staging.ruyguerra.dev` | Isolated hosted rehearsal with synthetic or explicitly approved content, distinct credentials and protected access. Use it when locks, data transformations, Auth/RLS, PostgREST or publication behavior need hosted evidence. |
| PRODUCTION | Supabase `xeewzoqpwbycllxttmue` (`eu-central-1`), Vercel `guerraruys-projects/italiano-in-pratica-production`, `italiano.ruyguerra.dev` | Authoritative real data. Preserve published and historical revisions, protected keys, approvals, completed attempts and audit references. Change the schema by reviewed migration and manage educational data through administration. |

Never synchronize Production data into LOCAL or use real learner accounts or
history as test fixtures. Compare schemas across environments and compare data
preservation within each target against its own pre-change state. The original
release counts are historical evidence. Capture the current baseline before
each release.

### Inspect the baseline and prepare the change

1. Inspect the affected SQL, application callers and data dependencies. In the
   running LOCAL checkout, verify the expected loopback project and inspect its
   ledger with the pinned CLI.

   ```sh
   npm run db:check
   npx --no-install supabase migration list --local
   ```

2. Verify each intended hosted target against the owner-approved project ref,
   dashboard, API origin, and direct or session pooler endpoint. The Production
   backup uses the Frankfurt session pooler and `postgres.<project-ref>` with
   TLS peer verification. Use an existing verified operator connection and keep
   credentials out of commands, logs and Git. In an explicit read-only SQL
   transaction, inspect the actual ledger versions and names, and review stored
   `statements` wherever a history discrepancy is suspected.

   ```sql
   BEGIN READ ONLY;
   SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;
   COMMIT;
   ```

   Match the ledger to the Git revision for the installed baseline. Versions
   in the candidate checkout only are pending if they form the complete reviewed
   suffix. A hosted-only version, a gap, or mismatched historical SQL requires
   reconciliation. On LOCAL and each hosted target, inspect the catalog definitions,
   validated constraints, grants and effective RLS for affected objects. For a
   broader schema comparison, use
   `npx --no-install supabase db diff --linked --schema public,private --workdir "$BASELINE_DB_WORKDIR"`
   from the pinned CLI checkout. Here `BASELINE_DB_WORKDIR` is the private,
   seed-disabled workdir for the verified target with only the installed baseline
   migrations. The CLI uses a local Docker shadow database. Review its output and
   check grants, policies and any app-owned objects in managed schemas directly.
   Include documented setup such as the validated native history FK and the Auth
   profile trigger in the expected catalog. Recheck the [recorded LOCAL ledger
   differences](question-storage-local-history-discrepancies.md) if they affect the
   change. Resolve unexpected drift through a separately reviewed reconciliation
   before proceeding. Preserve the original ledger and avoid routine `migration repair`.
   [Supabase schema diff reference](https://supabase.com/docs/reference/cli/supabase-db-diff)

3. Use `npx --no-install supabase migration new descriptive_name` to create the
   next versioned SQL file. Keep applied migrations intact. Classify the change
   as additive, data-transforming or destructive, and review locks, constraints,
   row volume, backfill requirements, authorization and current/next app behavior.
   Pair the migration with compatible application code. For expand-and-contract,
   add a nullable column or new table, release code that handles both shapes,
   backfill if needed, and remove old structures in a later approved release
   after callers and rollback candidates are ready.

4. Apply and test on a guarded disposable LOCAL database using small synthetic
   fixtures. The existing runner replays tracked migrations in a separate
   loopback stack. For example, use the following selector when history is affected.

   ```sh
   node scripts/test-local.mjs integration tests/integration/history.test.ts
   ```

   For a migration that depends on existing rows, also start a disposable target
   at the previous schema, create representative rows, apply the candidate with
   `npx --no-install supabase migration up --local` from that verified disposable
   workdir and check before/after invariants. A fresh replay alone cannot prove
   an upgrade preserves existing rows. Installing into everyday LOCAL requires
   separate explicit authorization and its binding checks. Rehearse on STAGING
   when hosted differences materially affect the result, with separate owner
   authorization for its writes. Run only the checks relevant to the change.

### Approve, back up and apply

1. Record the target, reviewed Git SHA and ordered pending files, data and lock
   impact, focused checks, operator and window, release order, write fencing if
   needed, and compatible rollback and recovery options. Use separate private
   workdirs for database operations and the Vercel upload. Confirm the migration
   files match the reviewed Git revision byte for byte, with no extra SQL files.
   Keep the hosted database workdir seed-disabled and verify its link and route
   before every hosted command. Obtain explicit owner authorization for the named
   migration and deployment operations. CI and Vercel builds never migrate or seed.

2. Before a Production migration, verify a recent encrypted backup, its trusted digest, Drive copy,
   separate key access and recovery plan. High-risk or destructive changes require
   a fresh [Google Drive backup](#take-or-retry-a-routine-backup) before the write and
   a verified [isolated restore and recovery plan](#rehearse-or-recover) for the
   required data and recovery path. Record which writes could be lost in recovery.
   A successful weekly job alone is insufficient for those changes. Finish any
   running backup and pause the weekly job during schema work. For a fresh backup,
   run `scripts/backup-production.sh --target xeewzoqpwbycllxttmue --schema-fenced`
   from the checkout whose **committed migrations exactly match the live ledger**.
   Use `scripts/verify-backup.sh "$SNAPSHOT" --sha256 "$TRUSTED_SHA256" --protected-key`
   with the new snapshot and independently recorded digest. Use the reviewed
   candidate checkout for the migration itself. Fence other schema changes from
   backup through cutover. `--schema-fenced` confirms the fence is in place.
   If recovery requires a fixed data cut, fence writers and drain in-flight work
   before taking that backup.

3. If both app versions can safely serve during the change, install the migration
   before serving the new code. For an incompatible transition, use an approved
   maintenance window. Use Vercel All Deployments protection when the whole site
   must be restricted, or an approved write fence scoped to the affected paths.
   Check public, admin and alternate app URLs, pause affected Auth, direct API and
   background writers, and verify in-flight requests have drained. A Vercel
   traffic restriction alone leaves direct Supabase access possible. Proceed only
   once the fence is proven. [Vercel protection scopes](https://vercel.com/docs/deployment-protection#choose-which-urls-to-protect)

4. From the approved checkout with its locked CLI, set `RELEASE_DB_WORKDIR` to
   the verified seed-disabled database workdir linked only to the approved target.
   For a new workdir, use `npx --no-install supabase link --project-ref "$TARGET_REF" --workdir "$RELEASE_DB_WORKDIR"`
   with the approved ref. Verify the saved link and database route against the
   dashboard. Supply the existing database credential through the approved private
   prompt or environment. Recheck target identity, ledger and schema immediately
   before applying. Review the listing and dry run before issuing the final
   command. `--skip-vault` keeps Vault out of the push.

   ```sh
   npx --no-install supabase migration list --linked --workdir "$RELEASE_DB_WORKDIR"
   npx --no-install supabase db push --linked --skip-vault --dry-run --workdir "$RELEASE_DB_WORKDIR"
   ```

   Apply only if the dry run lists exactly the approved pending versions.

   ```sh
   npx --no-install supabase db push --linked --skip-vault --workdir "$RELEASE_DB_WORKDIR"
   ```

   Use no seed, role or include-all options. Never run `supabase db reset` against
   Production, apply LOCAL dumps, reseed hosted data, or recreate published
   revisions. Stop on identity mismatch, unexpected pending versions, drift,
   incompatible state or an uncertain result.
   [Supabase migration deployment](https://supabase.com/docs/guides/deployment/database-migrations)

### Deploy, verify and recover

1. Recheck the hosted ledger and affected schema immediately after the push.
   Verify expected versions and invariants before promoting code. In the separately
   linked Vercel checkout, verify the Production project, settings and reviewed Git
   SHA. Upload with `vercel deploy --prod --skip-domain`. Check the Ready candidate
   at its protected URL against Production. Then run `vercel promote "$DEPLOYMENT_ID"`
   using the approved candidate ID and confirm the canonical alias. Build for the
   intended backend with its scoped variables. Keep automatic Git deployments off.
   [Vercel staged deployments](https://vercel.com/docs/cli/deploy#skip-domain)

2. Use focused read-only SQL and application checks against the pre-change baseline.
   Verify the affected public catalog and publication pointers, preserved revision
   IDs and protected keys, and valid attempt/answer, profile/approval and audit
   references. Check affected grants, RLS and authorization denials. Verify the
   deployed routes/RPCs against the installed schema and check logs during the
   agreed observation window. Use isolated synthetic accounts for write tests.
   Any Production smoke that writes needs explicit scope. Record the results,
   lift any fence after acceptance, and resume the weekly backup when its checkout
   matches the installed ledger again.

3. If a command fails or times out, stop promotion and keep any fence in place.
   Re-read the ledger, catalog and affected rows to see what committed before
   retrying or choosing a recovery. A Vercel rollback changes the app deployment
   only. PostgreSQL schema and data stay at their current state. Restore traffic
   to an earlier app only if it can safely read and write that state. Otherwise
   keep affected traffic fenced and use a reviewed forward fix. Database restore
   is a separately approved last resort using the existing encrypted Drive
   workflow. Verify the recovery target and reconcile post-snapshot writes and
   erasures before reopening service. [Vercel rollback](https://vercel.com/docs/instant-rollback)

## Free-tier production setup — 2026-11-30

Historical setup record. For routine releases of the live service, use
[Ongoing schema migrations and releases](#ongoing-schema-migrations-and-releases).

The owner selected Supabase Free, Vercel Hobby and the existing Resend Free
account with a $0 cost ceiling. This supersedes the earlier Pro/managed-backup
proposal below. The owner explicitly approved the named resources and
Production database operations. Public deployment has its own authorization.
The [implementation record](../IMPLEMENTATION_PLAN.md#55-de-production--free-tier-setup-checkpoint)
contains the active project references and execution status.

| Target | Read-only preflight and approved configuration |
|---|---|
| Supabase | Free organization `uyrnegwncdgoifmhymhq` has one accessible active project, staging `yphlaxjfmxznplaagmxf`. The Free creation form is available. Create `italiano-in-pratica-production` with the CLI's exact `eu-central-1` selector. Staging's Database Size panel shows 0.16 GB with the complete release inventory, below the 500 MB Free limit. Confirm the new ref, region, plan and measured size after transfer. Use the Supabase project HTTPS endpoint and the session pooler if the operator needs IPv4. [Free limits](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Regions](https://supabase.com/docs/guides/platform/regions) |
| Vercel | The signed-in dashboard shows Hobby for `guerraruys-projects`. The existing Italian notice identifies the service as a personal, free, noncommercial educational project. Create the empty `italiano-in-pratica-production` project, use the Next.js preset and Node 22.x, Frankfurt `fra1`, Fluid Compute and a 120s function duration. Hobby Fluid supports 300s and 2 GB/1 vCPU. The current 2 MiB admin requests and bounded responses fit the default 4.5 MB request and non-streamed response limit. The Vercel CLI session requires renewal for manual CLI operations. Keep Git automation disabled and scope the two public Supabase settings and three server settings in §1 to Production. [Terms](https://vercel.com/legal/terms) · [Function limits](https://vercel.com/docs/functions/limitations) |
| Domain | The signed-in Cloudflare dashboard has access to the Free `ruyguerra.dev` zone. Public DNS returns NXDOMAIN for `italiano.ruyguerra.dev`. Use Vercel Authentication with **All Deployments**, which currently covers custom Production domains on Hobby. Standard Protection excludes Production domains. Obtain the project's exact assigned CNAME and any ownership TXT instructions from Vercel; apply only those records with the CNAME set to DNS only. Verify authoritative/public DNS, Vercel ownership and HTTPS. If Vercel needs an assigned deployment before it serves TLS or permits verification, record that check as pending. [Protection scopes](https://vercel.com/docs/deployment-protection#choose-which-urls-to-protect) · [Custom domains](https://vercel.com/docs/domains/set-up-custom-domain) |
| Auth and Resend | The existing domain `auth.ruyguerra.dev` is verified in Resend, sends from Ireland, and shows click/open tracking off. Create a Production-only sending key restricted to that domain, install it as the custom SMTP credential and verify `no-reply@auth.ruyguerra.dev`. Free permits 100 emails/day and 3,000/month shared by both environments. Use Italian confirmation, recovery and secure email-change templates and the exact `/auth/conferma` and `/auth/recupera` callbacks on the canonical origin. Keep public signup fenced until the protected acceptance window. The owner supplies and verifies the separate administrator identity through the approved private channel. [Resend pricing](https://resend.com/pricing) · [Key permissions](https://resend.com/docs/dashboard/api-keys/introduction) · [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp) |

Use the standard Supabase API hostname, the verified session pooler for operator
access, Vercel Authentication and the existing bounded import/export paths.
Those cover the release without Supabase branching, PITR, a paid IPv4 address
or Supabase custom domain, or Vercel Password Protection or large body add-ons.
Free Supabase projects can pause after a week of low activity. Monitor database
size and shared mail usage after launch. Production runtime and SMTP delivery
still require their target-specific checks.

All 40 migration and 30 theory file SHA-256 hashes match the approved
[release inventory](evidence/release-content-2026-11-25.json). The protected
content-only archive matches the staged receipt SHA-256. Bind a new target
packet to the Production ref and session-pooler or direct endpoint before
touching the database. The staging executor and its adapter pin the staging ref.
Use a Production-specific binding with the same guards and transfer logic;
keep the staging entry point and checks intact. Use the existing seed-disabled
28→32→40 order, real verified actor mapping, 21 exact table comparisons,
certificate and ACL checks, validated membership history reference, and SQL gate
activation. Preserve five groups, 17,186 current questions, 237 verbs, 25 retained
revisions and 76,312 memberships. The theory assets travel with the eventual
release artifact. Production begins with one verified administrator and empty
learner history. Reuse the accepted CI and hosted staging results.

Before the application is deployed, administrator bootstrap can use the
previously validated owner-only confirmation procedure. After the first 28
migrations, have the owner set the password privately and complete real
email verification. If the app callback is unavailable, use the temporary
loopback-only verifier with the normal provider verification email and the
new Production ref pinned. Open regular mail for the Italian callback templates
only after the bootstrap checkpoint and verify those callbacks on the
protected Production build. The supported UUID-bound SQL promotion follows
the independently verified Auth receipt. There is no Auth fixture or automatic
email confirmation in Production.

When authorized to deploy, upload the reviewed Production-bound source from its
own Vercel-linked workdir using `vercel deploy --prod --skip-domain`.
Inspect the Ready deployment under All Deployments protection. At the authorized
cutover, use `vercel promote <deployment-id>` to assign the Production domain,
then verify the configured production aliases before switching the project to
Standard Protection. Check that the canonical domain is public and Preview
remains protected. [Vercel staged Production deployment](https://vercel.com/docs/cli/deploy#skip-domain)

### Free-tier backups and recovery

The release proposal used daily encrypted archives. The owner subsequently
chose the [weekly backup schedule](#weekly-backup-schedule). With successful
weekly runs, nearly a week of changes can be lost between snapshots. Take a
separate encrypted backup before risky database changes. The owner has
verified independent Drive storage and access to the recovery passphrase.

1. Use an explicitly bound Production operator session, with TLS peer verification,
   a private seed-disabled workdir and a credential stored in the owner's
   password manager or Keychain. Check the project ref, database route and
   migration ledger. Use a protected staging directory outside the repository,
   mode 0700 with files 0600. The PostgreSQL connection can use a libpq service
   file and private password file, keeping credentials out of command arguments.
2. Produce a logical export using the
   [Supabase CLI backup procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
   Save application schema (including grants, policies, functions and sequences),
   roles where applicable, data including supported Auth records, and the
   migration ledger schema and rows. Capture custom managed-schema objects
   such as the profile trigger separately, using the reviewed migration and
   catalog definition. When writes are open, use a single data dump for
   application and Auth data so the identities, profiles and pinned attempts
   share a database snapshot; keep schema changes fenced during export. Verify
   table coverage before treating a dump as recoverable. If object storage is used
   later, back up object bytes separately.
3. Include the source SHA, release manifest, exact migrations, tool versions,
   timestamp, sanitized project configuration, file checksums and restore notes.
   Keep secret values separately in protected custody. Auth URL rules, templates,
   SMTP credentials, Vercel secrets, attempt signing, provider API/JWT signing
   keys, DNS and deployment settings are external to the SQL dump. A supported
   Auth restore can retain user UUIDs, identities and password hashes. A replacement
   project uses its own keys and may require a new login. Restore verification,
   recovery and SMTP must be rechecked before opening registration.
   [Supabase Auth transfer](https://supabase.com/kb/troubleshooting/migrating-auth-users-between-projects)
4. Encrypt the package under a custody-controlled key and verify it from an
   independent copy. Use an encrypted owner-controlled volume or an authenticated
   encrypted archive such as OpenSSL CMS AES-256-GCM with the custodian certificate.
   Protect the recovery key with a separately held passphrase when its
   encrypted copy is stored with the archive. Keep plaintext out of persistent
   storage. Record backup date, scope, ciphertext hash and
   result in the operator log.
5. Restore to a new isolated environment with writers and outbound mail fenced.
   Check content counts and digests, Auth-to-profile references, saved revision
   links and grades, own-history visibility, cross-user and answer-key denial,
   and the migration ledger. Reconcile completed and pending erasures against a
   separate protected recovery record before reopening access. The first
   Production archive has been restored in a disposable database, as recorded
   below. A hosted replacement and real Auth login after a restore remain
   untested.

The first hosted Production snapshot is
`Backups/Italiano-in-Pratica/production-20261130T162206Z/italiano-in-pratica-production.tar.gz.cms`
in the owner's home directory. The archive contains the role, schema and data
exports, a separate migration ledger, the application profile trigger on
`auth.users`, sanitized provider configuration and the release evidence.
It has SHA-256 checksums and a separate `restore-verification.json`. The
recipient certificate is next to the archive. The private key is in the
owner's macOS Keychain under service `italiano-in-pratica-production-backup`,
account `20261130T162206Z`. When retrieving this multiline PEM with
`security find-generic-password -w`, the CLI returns hex. Decode it
into a mode-0600 temporary PEM before using it with OpenSSL. Never print
the value. Use the same AES-256-GCM CMS recipient or an owner-approved
replacement for subsequent backups, and verify the resulting archive.

The actual Production restore passed 18 table fingerprint comparisons and
checks for the verified administrator, profile trigger, published catalog,
version/key chains, key denials and native history FK. It used a fresh
network-disabled PostgreSQL 17 container. Four managed Auth columns on three
empty tables were added only to the clone to match the hosted schema.
There was no restored Auth service or mail endpoint exposed during the
rehearsal. The temporary container and plaintext files were removed. Before
opening registration, keep a second encrypted copy in an independent location
and confirm the custodian can recover its key.

The representative restore passed in a seed-disabled disposable Supabase
PostgreSQL 17 environment. The approved archive replayed all 40 migrations
and transferred all five groups, 25 retained revisions and 76,312
memberships. OpenSSL CMS AES-256-GCM encryption and decryption returned identical
SHA-256 dump hashes. The separate restored database preserved application
schema and ACLs, the migration ledger, content and protected keys, three
synthetic Auth accounts and a saved attempt pinned to the approved native
revision. The same learner could read the original result through the
history RPC under its authenticated SQL role. A second approved learner was
denied. This verified logical restore uses the disposable bootstrap
superuser. Managed-project import with the provider's actual operator
permissions and post-restore Auth login were outside the rehearsal.

From the dedicated workdir, use the following export commands after checking
that its linked ref is the approved Production project. Set `BACKUP_DIR` to
the owner's private, encrypted staging directory outside the repository.
The backup routine is manual until repeatability and custody are demonstrated.

```sh
umask 077
supabase db dump --linked --role-only -f "$BACKUP_DIR/roles.sql"
supabase db dump --linked -f "$BACKUP_DIR/schema.sql"
supabase db dump --linked --data-only --use-copy \
  -x storage.buckets_vectors -x storage.vector_indexes -f "$BACKUP_DIR/data.sql"
supabase db dump --linked --schema supabase_migrations -f "$BACKUP_DIR/ledger-schema.sql"
supabase db dump --linked --schema supabase_migrations --data-only --use-copy \
  -f "$BACKUP_DIR/ledger-data.sql"
```

Check that the data export includes `auth.users`, `auth.identities`,
`public.profiles`, `public.attempts`, `public.attempt_answers` and the
protected content tables. A missing managed Auth table or a permission error
is an incomplete backup. Verify the supported managed-target import before
depending on it. Use the isolated restore to time recovery and test the
separately held configuration and credential inventory.

### Privacy and operating sign-off

The controller and account-retention policy are already recorded in
[PRIVACY_REVIEW.md](../PRIVACY_REVIEW.md). For the Italian notice, describe
Supabase as the Auth and PostgreSQL provider with the primary Frankfurt location
once verified, Vercel as the application host with Frankfurt functions and
global delivery, Cloudflare as authoritative DNS, and Resend as transactional
email. Resend sends from Ireland and documents US storage, a 30-day retention
period for email and logs on Free, and contractual transfer safeguards.
Frankfurt compute alone does not establish log, support or subprocessor data
residency. [Supabase data residency](https://supabase.com/regions) ·
[Vercel DPA](https://vercel.com/legal/dpa) ·
[Cloudflare DPA](https://www.cloudflare.com/cloudflare-customer-dpa/) ·
[Resend GDPR details](https://resend.com/security/gdpr)

Before finalizing the notice, verify actual log and Auth metadata retention,
token URL redaction, backup custody and retention, and provider terms under the
selected accounts. Vercel documents one hour of Hobby runtime logs and lists
search parameters in request details. Inspect the callback paths with a
non-secret marker before sending real Production callback links and resolve
any unredacted parameter capture. Supabase documents external Auth audit logs
and optional database audit storage. Check the actual settings on the new
project. The owner selected the Vercel model-training opt-out for Production.
The project-level Data Preferences toggle was switched off and saved in the
Production project. The rest of the team retains its own settings.
Obtain owner acceptance of the provider disclosures and legal bases. Assign
the backup/erasure review, monitoring and rollback operator.
[Vercel runtime logs](https://vercel.com/docs/logs/runtime) ·
[Supabase Auth audit logs](https://supabase.com/docs/guides/auth/audit-logs) ·
[Vercel Terms](https://vercel.com/legal/terms)

The [owner-approved Italian Production notice and assessment](../PRIVACY_REVIEW.md#production-notice-for-owner-approval)
cover the legal bases, providers, transfers, logs, retention and rights.
The controller accepted the backup retention limits, approved the revised
notice for the encrypted key stored alongside the backup, and confirmed the
separately accessible passphrase. The previous protected build predates this
notice revision. Public launch remains a separate authorization.

### Backup custody verification before opening registration

1. Verify the owner-controlled Drive account and its private snapshot folder.
   Keep the ciphertext, `SHA256SUMS`, recipient certificate and restore notes
   together. An encrypted copy of the recovery key may be stored alongside
   them. Keep its passphrase in a separate vault or recovery medium that can be
   unlocked without Drive or the primary Mac. Record the custodian, storage
   type and check results without secrets.
2. Retrieve the archive and encrypted key using a fresh Drive download. Verify
   the archive against the trusted ciphertext SHA-256, then unlock the
   encrypted key with the independently held passphrase and authenticate
   decryption to `/dev/null`. Use the commands below. The verifier passes the
   key and passphrase through process memory and pipes.
3. Record the date, checksum match and successful decryption. Keep the existing
   18-table isolated restore receipt with the archive. A managed hosted restore
   and restored Auth login remain outside that receipt.

### Google Drive backup and recovery

The owner operates this workflow. Use only `guerra.dev.it@gmail.com`
and its personal My Drive folder `Italiano-in-Pratica/Production-Backups/` with
sharing set to **Restricted**. The scripts use the dedicated
`italiano-production-drive` remote and verify the authenticated email through
the Google Drive API before transferring files. They require the destination
folders to be private and owned by the authenticated account.
Google Drive receives AES-256-GCM CMS ciphertext, its SHA-256, the public
recipient certificate, operational metadata and the encrypted PKCS#8 recovery
key package. The same account can expose both encrypted files during a
compromise. The owner accepted this arrangement and keeps the strong
passphrase in a separate secure store. The trusted digest record also has
separate custody. File names and operational metadata are visible to the
storage provider. Review the proposed public disclosure before launch.

#### Connect Drive once

On the Mac, use Python 3.11 or later, OpenSSL with CMS AES-GCM support, and
`rclone`. Use a dedicated Google **Desktop app** OAuth client and enable only
the Drive API. Prefer Google Auth Platform **Personal mode** for this one-user
workflow. Personal mode restricts consent to the creator and avoids the
seven-day Testing refresh-token limit. If Personal mode is unavailable, choose
External only for this account and use a durable publishing state permitted by
Google before enabling unattended runs. An External app in Testing with the
Drive scope requires reauthorization when its refresh token expires.

Configure `italiano-production-drive` in
`$HOME/.config/rclone/italiano-in-pratica.conf` with the dedicated client ID and
secret and the `drive.file` scope. In the browser choose
`guerra.dev.it@gmail.com` and grant offline access. Keep the configuration and
credential JSON owner-only, outside Git, and out of shared logs. Use the same
OAuth client on a replacement computer to retrieve files created through that
client. The owner can also download the encrypted snapshot directly from Drive
in a browser on a replacement computer.
[Google Personal mode](https://support.google.com/cloud/answer/15544987?hl=en)
· [rclone Google Drive setup](https://rclone.org/drive/)

#### Protect the existing key and verify the pre-launch snapshot

From the repository root in an interactive Terminal:

```sh
scripts/backup-production.sh --protect-recovery-key
scripts/verify-backup.sh production-20261130T162206Z --protected-key
scripts/restore-production.sh production-20261130T162206Z --protected-key
```

Run the first command once to protect the existing key from macOS Keychain.
At the hidden prompts use a strong randomly generated passphrase or a sequence
of random words. The script requires at least 20 characters. Store the
passphrase in a vault recoverable without the Drive account or this Mac. The
script uses OpenSSL's encrypted PKCS#8 PEM format with PBKDF2-HMAC-SHA256 at
1,000,000 iterations and AES-256-CBC. It verifies the pinned archive before
attaching the key, uploads only `production-recovery-key.pkcs8.pem` to the
existing pre-launch snapshot, then downloads and checks the protected materials.
The original archive remains intact. Keep the owner-only encrypted package
in `~/Backups/Italiano-in-Pratica/` for future snapshots. The command can verify
an existing package without replacing it. On a replacement Mac, verify the
package from any retained snapshot before saving the encrypted file in that
location with mode 0600.

The owner confirmed that the pre-launch key package was uploaded, downloaded
and verified, and that authenticated decryption of the Drive archive passed.
The passphrase is recoverable without the primary Mac or Google Drive.

The other commands make a fresh Drive download and ask for the passphrase at
a hidden prompt. Verification authenticates decryption to `/dev/null`. The
restore dry run checks the internal manifest and project reference. Neither
writes a plaintext key or database dump. Run a verification using a
passphrase retrieved from its separate store to confirm recoverability.
`--keychain` remains available for local troubleshooting and `--key` accepts
an owner-only plaintext PEM from an older custody arrangement.
[OpenSSL PKCS#8 encryption](https://docs.openssl.org/master/man1/openssl-pkcs8/)

#### Take or retry a routine backup

Run on the owner's Mac with FileVault enabled and Docker Desktop running.
Use the reviewed checkout with its locked Supabase CLI installed
(`npm ci --ignore-scripts` if missing), the existing PostgreSQL 17 image
`public.ecr.aws/supabase/postgres:17.12.0.002`, the original public recipient
certificate and the Production database password in the owner’s macOS Keychain
(service `db.xeewzoqpwbycllxttmue.supabase.co`, account `postgres`).
Download the public database CA from Supabase Production's Database Settings
and install it as `~/Backups/Italiano-in-Pratica/supabase-prod-ca-2021.crt`
with mode 0600. The export uses it for `sslmode=verify-full` against the
Production pooler. Refresh the local CA from Supabase if the provider rotates
its trust chain. [Supabase SSL configuration](https://supabase.com/docs/guides/platform/ssl-enforcement)
Keep database schema changes fenced from start to finish.
Use the reviewed checkout at the currently installed migration baseline. A
candidate checkout with pending files fails the backup script's exact ledger
check. See the [release sequence](#approve-back-up-and-apply) for when to switch
checkouts and resume scheduled backups.

```sh
scripts/backup-production.sh --target xeewzoqpwbycllxttmue --schema-fenced
scripts/verify-backup.sh "$SNAPSHOT" --sha256 "$TRUSTED_SHA256" --protected-key
```

The first command prints the snapshot name and trusted ciphertext SHA-256.
Record the digest independently of the Drive folder. Set `SNAPSHOT` and
`TRUSTED_SHA256` from that record. For the existing pre-launch snapshot, the
script already pins the verified checksum. The export executes the reviewed
Supabase CLI recipes with a placeholder in the recipe and a private libpq
password file for the real connection. The Production session is pinned to
the Frankfurt pooler with TLS verification. The identity, migration ledger
and trigger queries use explicit read-only transactions. One
comprehensive COPY dump preserves Auth, application and learner-history
consistency. The migration ledger is checked separately. Local plaintext is
temporary and owner-only on the encrypted volume. The backup verifies the
Drive upload by reading the four archive files and the encrypted key package
back through the API. New routine snapshots require the verified encrypted
key package in the owner's local backup directory. Run the passphrase check
promptly to prove the new backup decrypts.

If export or upload fails, no existing verified snapshot is overwritten.
Keep the local ciphertext. If the remote snapshot is absent, repeat
`scripts/backup-production.sh --upload-existing "$SNAPSHOT" --sha256 "$TRUSTED_SHA256"`.
If the remote snapshot is partial, review the exact folder in Drive and rename
it out of the selected snapshot path before retrying. Record the failure and
apply the same expiration to the partial copy. Check quota and private sharing
without changing sharing permissions on unrelated folders.

#### Weekly backup schedule

Enabled on 2026-12-11 after the one-time launchd run verified the encrypted
Drive copy of `production-20261211T001103Z` and exited 0.

The [LaunchAgent template](runbooks/italiano-production-backup.plist) runs the
existing Production backup command every Monday at 10:00 in the Mac's local
time. The installed copy is
`~/Library/LaunchAgents/dev.ruyguerra.italiano-production-backup.plist`, with
absolute checkout, private log and Node.js paths. Use the actual Node.js bin
directory, since LaunchAgents do not read interactive shell initialization.
Update that path if the installed Node.js version is removed. Edit
`StartCalendarInterval` in the installed copy and template to change the
schedule. `Weekday` runs from 0 (Sunday) to 6
(Saturday), with 7 also accepted for Sunday. `Hour` is 0–23 and `Minute` is 0–59.
Wait for any backup to finish, then validate and reload the edited plist.

```sh
label=dev.ruyguerra.italiano-production-backup
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
plutil -lint "$plist" &&
  launchctl bootout "$domain/$label" &&
  launchctl bootstrap "$domain" "$plist"
```

Keep the owner logged in with Docker Desktop running. A sleeping Mac can run
the missed job on waking. If the Mac is off or the owner is logged out, the
job can be missed. Finish any active backup and unload the job before schema
work. Load it after the checkout and Production migration ledger agree again.
[Apple's launchd scheduling guide](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/ScheduledJobs.html)

Check the result after each expected run. Look for an exit code of 0 and a
fresh `Google Drive upload verified for production-…` line in the private log.
That line appears only after the Drive download and checksum checks pass.
Use the snapshot name and trusted digest from the same run to verify
decryption separately. A nonzero exit, an error in the latest attempt, or
no fresh verified snapshot calls for investigation and a same-day manual
retry as described above.

```sh
launchctl print "gui/$(id -u)/dev.ruyguerra.italiano-production-backup"
tail -n 40 "$HOME/Backups/Italiano-in-Pratica/production-backup.log"
```

#### Rehearse or recover

For a browser download on a replacement Mac, save the encrypted key package
with the four archive files in a directory named exactly after the snapshot.
Pass `--local /private/path/to/snapshot --protected-key` to
`restore-production.sh`. Retrieve the passphrase through its separate store. For an explicitly authorized rehearsal, keep
Docker local and add `--isolated --target isolated-docker`. Use FileVault and
the reviewed PostgreSQL image. The script rechecks the digest and project, loads
the verified exports into a disposable PostgreSQL container with no network
or published ports, compares 18 table fingerprints and checks the Auth profile
trigger, administrator, content and native history constraints, plus answer-key
permissions. The disposable container is removed at the end. Hosted recovery
uses the provider's [managed recovery procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
and a separate operator approval after identifying the exact replacement target,
recovery point, lost writes and impact. This script accepts only the local
disposable target.

The database archive includes supported Auth users and identities, including
password hashes. Managed schema versions, privileged Auth tables or fields and
operator permissions can differ on a hosted replacement. The clone has no Auth
service and cannot establish hosted login or session continuity. Provider-managed
storage object bytes, Auth secrets, SMTP credentials and templates, Auth settings,
Vercel credentials and DNS settings must be recovered separately as applicable.
Validate login, verification/recovery mail, Auth restrictions and administrator
access on the fenced replacement. Reconcile pending and completed erasures from
the separate protected operator record before any writers or public access resume.

#### Expire snapshots manually

Keep routine encrypted snapshots for up to **7 days** from creation. Keep the
pre-launch snapshot for up to **30 days after opening to the public**. Apply
both limits to local copies, Drive copies and any failed partial copies. Review
expiry daily and delete only the identified expired snapshots after an owner
check. In Drive, permanently delete only the selected expired entries from
Trash. Do not empty unrelated Trash. Remove the corresponding local snapshots
and any other owner-controlled copies. Record the snapshot and expiry date
without personal data. Delete a snapshot's encrypted key file with the
snapshot. Keep the owner-only encrypted package and its separately held
passphrase while they protect retained archives. Expiration and deletion remain
manual. The seven-day policy provides no overlap between weekly snapshots once
a run is delayed. An eight-day maximum would allow roughly a day to verify the
replacement and retry a failed run. Keep applying the approved seven-day limit
unless the owner approves an updated policy and privacy notice.
[Google Drive deletion and Trash](https://support.google.com/drive/answer/2375102)

### Public launch and rollback

Ready protected Production candidate
`dpl_2wXuFAhqfd9nsQkzXGdmxdjtDKUQ` matches the synchronized Git revision
`521d2d8282af381cc6748efc19a4a47cfa5a8db9`, including the approved backup
disclosure. At the owner's explicit launch authorization, the canonical
domain was assigned to this deployment under All Deployments protection.
The prior alias pointed to `dpl_8hd7jbDR7xKTETqiLHXyHGkju92g`. The owner
verified the encrypted archive, its protected key and the separately
accessible passphrase. The approved fragment-based confirmation and recovery
templates are installed in Supabase Production `xeewzoqpwbycllxttmue`.
The owner confirmed administrator sign-in, dashboard access and Gestione
studenti on the accepted candidate. The canonical synthetic callback and
request-log checks passed. The owner confirmed the controlled administrator
recovery email opened the canonical `/nuova-password` form. See the
[implementation plan](../IMPLEMENTATION_PLAN.md#55-g--protected-production-verification-2026-12-10).

1. After public-launch authorization names that verified deployment and Git
   revision, assign only `italiano.ruyguerra.dev` while All Deployments
   protection is active. Run
   `vercel alias set https://italiano-in-pratica-production-6pzzl5qjc-guerraruys-projects.vercel.app italiano.ruyguerra.dev --scope guerraruys-projects`.
   Confirm the canonical HTTPS alias resolves to the accepted deployment and
   still requires Vercel Authentication. Keep learner signup disabled. Check
   both canonical fragment callbacks with synthetic values and verify clean
   request URLs in Vercel logs. Send one controlled administrator recovery
   message, check SPF, DKIM and DMARC alignment, and have the owner open the
   link privately to verify it reaches the password reset form.
2. Switch Vercel Authentication to **Standard Protection** and verify that
   the canonical site is publicly reachable and Preview deployments still
   require authentication. Enable new learner signup on Supabase Production
   with email confirmation and manual approval, keeping anonymous Auth signup
   disabled.
3. Verify public HTTPS, the approved privacy notice, catalog, a guest exercise,
   signed-out administrator protection and a controlled learner email
   confirmation into pending status. If the opening checks fail, disable
   signup and restore All Deployments protection.

The owner authorized these operations for the exact revision and deployment.
The first opening smoke triggered the signup and protection rollback. A retry
passed after the edge protection change settled. The canonical domain is
public on the approved deployment under Standard Protection. Preview and
generated deployment URLs remain protected, and the separate staging domain
still requires Vercel Authentication. Email signup is enabled with mandatory
verification and manual approval. Anonymous Supabase sign-ins are disabled.
The public catalog, theory, privacy notice, guest grading and authorization
smokes passed. The owner verified administrator recovery email delivery and
the reset form. The new learner email-to-pending round trip awaits a controlled
inbox. The verified Google Drive backup was available at cutover. Backup
scheduling was inactive at that point.

The authorized mail DNS change added a single non-enforcing TXT record at
`_dmarc.auth.ruyguerra.dev`, value `v=DMARC1; p=none`, with Cloudflare's Auto TTL.
Cloudflare’s zone view and two public DNS resolvers verified the new record.
The previous SPF, DKIM, MX and website CNAME still match. Inspect SPF, DKIM and
DMARC alignment in the controlled delivered message after the canonical mail
cutover. [Resend DMARC guidance](https://resend.com/blog/the-new-dmarc-is-here) ·
[Vercel promotion](https://vercel.com/docs/cli/promote) ·
[Vercel Authentication scopes](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication)

## Production decision checkpoint — 2026-11-30

**Staging accepted. Production setup awaits owner approval.** The verified release checkout is
`63df603f9d42b3a16969823b513577b18c60a1a4`. Application files match the
`c0be584` recovery deployment package. Later commits update CI and release records. Current
hosted learner and administration results are tracked in the
[hosting record](hosting-environments.md#complete-essential-hosted-staging-acceptance).

The final clean CI run passed with isolation enabled on `63df603`. It passed
1,093 unit, 139 integration and 33 browser tests, with one intentional browser
skip. The owner reopened the existing learner result in a fresh Chrome
Incognito session and verified the correct result. [GitHub Actions run 46441319088](https://github.com/guerraruy/italiano-in-pratica/actions/runs/46441319088)

Next for Production configuration, identify the distinct Supabase project/ref
and Vercel project/scope with the owner, then record the initial launch URL,
region and budget in the §5 target sheet. This binds the five Production-only
environment values, exact Auth callbacks and Italian mail templates,
target-specific migration and exact-ID content transfer, approval of the
backup/restore and privacy/operations settings, and a separate launch approval.
Production starts with fresh learner accounts and history.

Additional device/browser coverage and optional large-bank benchmarks can
follow launch under the existing scope decisions.

### Production setup decisions to approve

| Approval | Proposed configuration |
|---|---|
| Supabase ownership and billing | Approve the organization and the dedicated project name `italiano-in-pratica-production`. Select the exact AWS Frankfurt region `eu-central-1`. Recommend Pro with Micro compute for seven days of daily managed backups. A standalone Pro organization with one Micro project starts at USD 25/month before extra usage and taxes. If staging stays on Free and Production uses Pro, use separate organizations. Approve the monthly and any one-time restore budget against the actual quote before creation. [Regions](https://supabase.com/docs/guides/platform/regions) · [Billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Base cost](https://supabase.com/kb/faqs/platform/database-only-cost) |
| Vercel ownership, plan and build | Approve team `guerraruys-projects` and a dedicated project named `italiano-in-pratica-production`. Use Hobby if the site qualifies as personal and noncommercial, or approve a Pro team and its budget. Use the repo-root Next.js preset, Node 22.x, `npm ci --ignore-scripts`, `npm run build`, Frankfurt `fra1`, and Fluid Compute with a verified admin timeout of at least 120s. Keep automatic Git deployments disabled. Bind the §1 settings to Production only using the new backend and a new signing secret. [Plan eligibility](https://vercel.com/docs/plans/hobby) · [Region](https://vercel.com/docs/regions) · [Function duration](https://vercel.com/docs/functions/configuring-functions/duration) |
| Domain, DNS and protection | Approve `https://italiano.ruyguerra.dev` as the canonical origin and name the DNS operator. The current DNS lookup returned NXDOMAIN. Use the record assigned by the Production Vercel project and verify TLS. Keep **All Deployments** authentication on during setup. At the authorized cutover, switch only the new project to **Standard Protection**, review its production domains and verify that the launch domain is public and previews remain protected. Keep staging protected. [Vercel Authentication](https://vercel.com/changelog/protect-production-deployments-for-free-on-every-plan) · [Protection scopes](https://vercel.com/docs/deployment-protection#protection-scope) |
| Supabase Auth, SMTP and administrator | Approve Site URL `https://italiano.ruyguerra.dev` and exact callback URLs `https://italiano.ruyguerra.dev/auth/conferma` and `https://italiano.ruyguerra.dev/auth/recupera`. Keep verified email/password signup, a 12-character minimum, manual learner approval and the reviewed Italian mail templates. Confirm Resend with the sender `no-reply@auth.ruyguerra.dev`, a separate Production SMTP credential and link tracking disabled. Privately identify the verified Production administrator for out-of-band approval and actor mapping. |
| Data, backup and operations | Confirm the existing five-group exact-ID content scope and fresh learner accounts and history. Name the backup custodian and launch operator. Approve seven-day rolling daily backups, a protected pre-release copy, independent restore verification, and the proposed 24-hour recovery point and one-working-day recovery time. Review actual provider handling for the Italian privacy notice and assign monitoring and rollback ownership before launch. [Supabase backups](https://supabase.com/docs/guides/platform/backups) |

Approve setup separately from deployment and public cutover. The approval must
name the provider accounts and cost ceilings. Record project IDs and the exact
DNS target after authorized setup, then use the sequence below.

### Handoff for italiano.ruyguerra.dev

1. After essential staging acceptance and passing CI, approve the exact
   release SHA and record the separate Production Supabase project, Vercel
   project and Production scope, region, budget and operator. Set the launch
   origin to `https://italiano.ruyguerra.dev`.
2. Before targeting Production, rehearse the §5 migration and exact-ID
   transfer route in a disposable environment. After separate approval, verify
   the real target and keep writers fenced. Replay the reviewed migration
   phases and provision the verified administrator before the actor-mapped
   transfer of the five approved groups, their revisions and keys. Verify row
   counts, active pointers, reference constraints and parity before opening
   native administration. Start with fresh learner accounts.
3. Configure Production-scoped app credentials, the exact verification and
   recovery callbacks, Italian templates and verified transactional SMTP.
   Check the live provider facts against the Italian
   privacy notice and approve the operational retention and escalation owners.
4. Capture a protected target backup and verify an independent restore before
   opening traffic. Record custody, recovery targets and the compatible app
   rollback procedure. Rehearse recovery with writers fenced.
5. After explicit launch authorization, deploy the Production-bound build for
   the approved SHA and assign `italiano.ruyguerra.dev` in the agreed window.
6. Check TLS and the backend binding, approved catalog and theory, a guest
   exercise and corrections, protected learner/admin routes, content and
   history integrity, and mail and error monitoring. Keep the approved content
   and existing data outside any synthetic write checks.

Updated 2026-11-26. **Protected staging Preview deployed; no public production
launch authorized.** Real application Preview ID
`dpl_7QkzR7KUmLvmb62XTnzraJhfp9KU` is READY at
**https://staging.ruyguerra.dev**, after classification verification and manual
alias assignment. Separate owner-authorized first-deployment bootstrap
`dpl_CV3hx1qQeUAbABRwDkuazFYMGsrz` contains only a static placeholder, is
Production-classified with `--skip-domain`, zero aliases and no Production variables.
Both retain All Deployments Authentication and no bypass.

Staging database `yphlaxjfmxznplaagmxf` has all40 migrations and approved content;
hosted catalog shows five groups/17,186 questions. Remote build/TypeScript,
HTTPS/protection, theory index/two lessons, complete **12/12** guest grading,
corrections/explanation and fresh retry checks pass. Real administrator login and
read-only protected content access now pass: approved account, five published groups,
32-question native immutable revision with accepted answers. No content mutation.
Owner subsequently configured custom Resend SMTP; sender/domain are verified by
configuration/UI reads. Italian confirmation, recovery and email-change templates
are now saved on staging. Password recovery is implemented and passes focused
unit/disposable integration/four-width browser checks; it is **now deployed to protected Preview**.
Real SMTP delivery is confirmed for the two approved emails; hosted recovery
acceptance now **passes** on the deployed cookie fix, including owner private
reset/new login, pending student preservation and denied protected access
(§2.1). Existing production-specific setup/recovery, operational sign-off and
explicit launch authorization remain pending. No educational content, LOCAL or
production data was modified by this authentication task.
See [actual hosted results and remaining check](hosting-environments.md).
Owner accepted the initial five-group / 17,186-question / 237-verb / 30-lesson scope and fresh production registrations, without transferring test accounts/attempts or deleting LOCAL data. See [accepted content scope](release-content-approval.md) and [actual environment status, checks and next action](hosting-environments.md).
The [sanitized content manifest](evidence/release-content-2026-11-25.json) remains
the source inventory. Its historical capture records approval as pending at capture
time. The production-bound artifact is still pending.

## 1. Minimal topology and configuration contract

One Next.js application on Vercel; one dedicated Supabase backend per hosted
environment. Keep everyday LOCAL unchanged. Preview uses an isolated Supabase
project, synthetic learners, separate credentials/signing key and Vercel Authentication.
No preview points at production. Avoid automatic integration provisioning or Git
production deploys; use an owner-controlled manual release. A custom domain is optional
for preview; a stable HTTPS URL is mandatory for mail and origin checks.

| Setting | Where / requirement |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Build + runtime, respective environment's HTTPS project URL. Public. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Build + runtime, matching public key. Public; grants/RLS still required. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only secret, matching backend. No direct application table privileges beyond tracked grants; never expose to components/build output. |
| `ATTEMPT_SIGNING_SECRET` | Server-only 64 random hex characters (32 bytes), stable across all instances of that environment; distinct across environments. Rotation invalidates signed attempts/erasure receipts and limiter identities; plan separately. |
| `SCALABLE_ADMIN_TRANSPORT_ENABLED=1` | Server-only, **after** target certification/references/permissions and SQL `private.admin_transport_gate.enabled=true` are verified under explicit activation authorization. Both gates required for native administration. |
| Never deploy | `TEST_*`, `SQS*`, `IIP_ABUSE_LOCAL_MODE`, `IIP_THEORY_FIXTURES`, `IIP_SECURITY_BUILD_MARKERS`, Docker/LOCAL database overrides. Do not fabricate `VERCEL=1`; actual Vercel ingress supplies it. |
| Supabase service configuration | SMTP credentials, Auth site URL/redirects, templates, limits and DB operator connection belong in protected provider/operator settings, **not** browser environment variables. No runtime `DATABASE_URL` is needed by this app. |

Next.js preset, repository root, `npm ci --ignore-scripts`, `npm run build`, default
`.next` output, standard Node runtime (not a static export). Node is constrained to
22.x, minimum 22.22.2; `.nvmrc`/CI use 22.23.3. This avoids the old broad engines
range selecting a different major on Vercel. Record actual provider build/runtime
patches; Vercel manages patch updates. Do not add a second backend or migrate/seed
from build hooks. Existing file tracing includes `content/teoria/**/*.md` in proxy,
theory and linked catalog routes; check the deployed lesson URLs in preview.

Owner-preferred compute region: Frankfurt (`fra1`), prepared in `vercel.json`, with Supabase exact `eu-central-1` preferred. Actual availability/tier/cost remains to be inspected; do not silently substitute another location. Git automatic deployments are disabled in repository configuration; apply/verify the corresponding provider settings before linking/importing source. This file does not itself enable access protection. Verify selected project defaults:
function duration **at least 120s** for administrative paths (80s application RPC
abort, 60s SQL bounds plus overhead); record effective PostgREST role/SQL and pool
timeouts, actual 2 MiB requests / bounded 512 KiB pages and historical 2 MiB item
exception. Default platform request/response limits are not a substitute for the
app's stricter limits. Full exports/large approved responses must fit actual hosted
limits; use existing bounded parts, never a truncation or global timeout increase.
No volume benchmark is required. Verify duration/memory/body compatibility before
accepting the hosted flow; provider failures remain release blockers.

## 2. Supabase/Auth/admin setup checklist (future authorized execution)

1. Record owner/team, project ID/reference, region, plan/cost cap, HTTPS API hostname,
   direct/session-pool operator endpoint, database version, exposed schemas and
   service operator. No credentials in this packet, argv, traces or CI.
2. Inspect actual ledger SQL/catalog/data and select §5's route **before** migration.
   Public API exposes only `public`; keep `private` unexposed/default-deny and
   auto-exposure off. Preserve tracked RLS, restricted columns, security-definer
   search paths, ACLs, reference constraints and effective request deadlines.
3. Auth: email/password, minimum 12 characters, confirmation required, no anonymous
   Auth signups. Keep native Auth/email abuse limits, plus existing shared PostgreSQL
   application quotas. Configure actual HTTPS Site URL per environment, and only
   exact approved redirect origins/paths (including `/auth/conferma` where needed).
   No broad production wildcard or localhost fallback. The existing Italian
   confirmation template uses **`.SiteURL`**, not arbitrary deployment URLs:
   a stable preview URL is therefore needed. Protected-preview recipients need
   Vercel access when following that callback. Do not rewrite the Auth flow.
4. Upload `supabase/templates/confirmation.html` and Italian subject
   “Verifica la tua email — Italiano in Pratica”; keep its advertised one-hour
   validity consistent with actual token expiry (3600s). Select custom SMTP with
   verified sender/domain, SPF/DKIM/DMARC and TLS. Disable link tracking that rewrites
   verification links. Record sender identity, EU/transfer/retention facts and
   delivery/failed-send monitoring. Default Supabase mail is only suitable for
   restricted team-recipient experiments, not learner launch. Test actual Italian
   email and callback, including the reviewed Italian recovery template and
   exact `/auth/recupera` callback under §2.1. Keep marketing mail out of scope.
5. Create/verify the intended real admin identity via supported Auth flow. Using a
   separately authorized owner SQL connection, follow the out-of-band UUID-bound
   [admin procedure](../README.md#out-of-band-admin-provisioning-procedure), exactly
   one verified profile, role `admin`, status `approved`; confirm actor/time in the
   private operator log. Do not execute the historical reset/test examples beneath
   it. Never seed fixture admins, infer roles from signup metadata, or grant browsers
   provisioning/service credentials. Recheck real admin login and nonadmin denial.
6. Enable SQL/native application gates only after §5 acceptance. Record both values
   and exact source release. Refresh/check PostgREST RPC cache under the provider's
   supported procedure. No server flag alone proves activation.

## 2.1 Italian mail and recovery — scoped staging acceptance

Current checkpoint: **scoped hosted authentication acceptance PASS / Complete** on
protected Preview **`dpl_7QkzR7KUmLvmb62XTnzraJhfp9KU`**, stable staging alias.
Owner private reset/new login corroborated by hosted reset/login POST **200**;
read-only Supabase **verified/student/pending/zero saved attempts**; browser denies
history/admin and retains pending account view. Registration/confirmation and
Italian provider delivery accepted. Administrator identity/verification/role/status
preserved, Auth updated before student tests; **11/11 core content tables** match
approved snapshot, five groups /17,186 questions. No password/hash read or full
Auth-session baseline claim. See **5.5-AUTH-01** for precise evidence/limits.

This closes authentication acceptance only. Remaining public launch requirements:
final source approval; any outstanding agreed approved-learner save/history and
safe admin-write smokes; distinct production-bound setup/data/recovery; actual
provider/privacy/log/backup/operations sign-off; explicit launch authorization and
focused production deployment/smoke/handover. No new email, deployment, application
suite, LOCAL/Production/admin/content mutation, commit or push in final verification.
[Current hosting record](hosting-environments.md). Earlier pending records below
are historical; no full audit or new feature work is required by this closure.

2026-11-26 follow-up: existing custom SMTP was configured by the owner, not
replaced. Auth Dashboard read confirms `smtp.resend.com:465`, sender
`no-reply@auth.ruyguerra.dev`, name **Italiano in Pratica**, stored masked
credential; Resend shows **Verified** sender domain and **no sent emails yet**.
No existing delivery errors are visible, but delivery is not established until
an authorized real send. Agent made no SMTP credential/port/host change.

Staging confirmation, recovery and secure email-change **subjects and HTML bodies
are saved in Italian**, using reviewed source under `supabase/templates/`.
Confirmation preserves `/auth/conferma`, `TokenHash`, `type=email` and manual
approval wording. Recovery uses fixed `/auth/recupera`, `TokenHash`,
`type=recovery`; email change preserves provider `ConfirmationURL` and its
secure old/new-address confirmation semantics. Password/email-change security
notification bodies are prepared in source; their existing **off** switches are
unchanged. Invite/magic-link/reauthentication application flows are not used or
newly enabled. Site URL remains `https://staging.ruyguerra.dev`; only exact
`/auth/recupera` was added alongside existing `/auth/conferma`, no wildcard.

Recovery implementation: both login interfaces link to `/password-dimenticata`.
Same-origin bounded request → provider `resetPasswordForEmail` with a neutral
existence-independent response. Server-only `verifyOtp(type=recovery)` consumes
the email token and sets the normal provider session plus a signed, HttpOnly,
15-minute proof bound to actual user/session. Redirect immediately to the clean
`/nuova-password` URL. Request logs suppress token-bearing callbacks; responses
are no-store/no-referrer. Password update validates the same 12-character/72-byte
policy and confirmation, independently checks actual Auth user/session, then
atomically consumes the proof using the existing shared quota RPC before
`updateUser`. No new Auth system/schema/service credentials or account-status
change. Clear proof and sign out after success; normal Supabase JWT expiry still
applies to already issued access tokens. Recovery, ordinary login and signup
confirmation cannot substitute for one another. No content/history regrading.

**Hosted test package — requires explicit approval and a dedicated inbox first:**

1. Authorize a protected **Preview-only** redeployment of this reviewed recovery
   build, retain All Deployments Authentication/no bypass and existing staging
   binding. Current deployed Preview predates the new recovery routes; **do not
   send recovery test emails until the new code is deployed**.
2. Name/approve one dedicated student test email (a plus-address in the owner's
   inbox is acceptable if explicitly approved). Through normal signup send exactly
   one confirmation email; no Admin API auto-confirm. Verify From/name/Italian
   subject/body and actual Resend delivered/bounced/failed status without copying
   links/tokens into chat/logs. Owner opens it privately while allowed through
   Vercel protection. Confirm verified identity remains **pending**, unable to
   access private history or administrator actions; public practice remains open.
3. Send exactly one recovery email to **that test account only**. Owner follows
   the link and chooses/submits a new password privately; agent never reads it.
   Verify clean redirect, success, login with the new password, old password
   rejection and unchanged pending/student state. Previously consumed link must
   fail safely. Invalid/expired/mismatched-session/replay negatives and all account
   states/history preservation already have focused disposable coverage.
4. Retain this controlled test account unless cleanup is separately authorized.
   Do not reset the real administrator, approve/delete learners, alter history,
   enable notifications or send extra messages by implication. No production
   target/configuration/deployment is authorized by this test package.

Receipt: ignored `.vercel/auth-release/staging-settings.json`. Local results and
remaining hosted approval are recorded under **5.5-AUTH-01**. Existing controller/
retention decisions remain accepted; only provider-specific release facts remain.
Official flow references: [Supabase password Auth](https://supabase.com/docs/guides/auth/passwords),
[email templates](https://supabase.com/docs/guides/auth/auth-email-templates).

## 3. Owner decisions (accepted scope and remaining operational inputs)

Existing controller/contact and retention targets are **already approved** in
[PRIVACY_REVIEW.md](../PRIVACY_REVIEW.md); do not ask the owner to redesign them.

| Decision / remaining input | Accepted choice or recommendation / consequence | Gate |
|---|---|---|
| Content/reviewer | **Approved 2026-11-25:** five active groups, 17,186 questions, 237 verbs and 30 lessons; structural and representative editorial review, disclosed limitations, no exhaustive manual certification. | Approved-content preview / production |
| Accounts/history transfer | **Approved 2026-11-25:** fresh production registrations; no test accounts or test attempts transferred. Retain **all** LOCAL data. Preview accounts are newly created controlled testers. No deletion in any environment authorized. | Data-copy scope before preview; production |
| Supabase/Vercel ownership, tier/budget | Owner-controlled separate preview/production projects, MFA, least privilege, EU Frankfurt if available. Confirm actual spending ceiling and backup entitlement; no invented price/plan capability. | Provisioning / preview |
| URL/domain/DNS | Production launch origin is `https://italiano.ruyguerra.dev`. Confirm the DNS operator and target record during separately authorized setup. | Production |
| SMTP/provider/sender | Existing trusted transactional SMTP provider with verified sender and suitable data-processing terms; no new vendor account is assumed. | End-to-end registration preview / public launch |
| Privacy facts/legal review | Confirm actual provider/subprocessor locations/transfers, purposes/legal bases, Auth audit/flow expiry, logs and backups. Update Italian `/privacy` provider/verification text only from verified facts; obtain owner/legal acceptance. No compliance certification inferred. | Public production; before any real personal-data preview |
| Retention enforcement | Existing targets: unverified 30d; verified pending/rejected 90d; suspended up to 12 months with review; approved history while account exists. Owner reviews candidates monthly and stalled erasures each working day; no automatic purge or actual erasure authorized. | Operational production sign-off |
| Backup/recovery | Daily encrypted protected backup, proposed RPO 24h/RTO one working day, 7-day rolling retention plus pre-release backup held through the agreed recovery window. Select named custodian, independent copy, recovery-key custody and supported restore method; actual entitlement/retention must be confirmed. Final migration snapshot aims at zero migration-induced loss. | Before high-risk migration / production |
| Erasure and restores | Follow existing supported Auth hard-delete/recovery protocol. Keep minimum protected outstanding-erasure/recovery evidence outside the backup being restored, bounded by owner policy; after restore suppress/re-complete erased identities **before** reopening Auth/writers. No resurrected accounts or unsupported Auth-table purge. | Production restore readiness |
| Monitoring/operator | Owner as primary operator plus nominated backup if available; provider dashboards/status/alerts, no new tracker. Page for repeated failed saves/publishes/erasures, sustained 5xx >1% for 5min, unavailable DB/mail or failed backup; review p95 >2s, quota spikes, disk >70% and cost cap. Initial 24h post-launch observation; daily first-week review. Thresholds are proposed, not installed alerts. | Production handover |
| CI/source promotion | Approve manual GitHub workflow or equivalent local evidence, exact source snapshot and subsequent separate commit/push permission. No automatic production promotion or hosted secrets in CI. | Frozen candidate / preview |

Before production, replace the public notice's pre-launch caveats with accurate
accepted facts; no user-facing claim of verified providers while they remain unknown.
Redact `/auth/conferma` query strings/token hashes at Vercel and provider logging
layers; existing Next development-log exclusions do not configure hosting. Omit
request bodies/credentials/cookies, answers and raw personal errors; keep application
fixed-category diagnostics. Verify retention/access of provider logs and traces.

## 4. Reproducible source and checks

Prerequisites: supported Node/npm, clean reviewed checkout (`.nvmrc`), lockfile,
Docker with the existing IPv4-loopback bridge and free 3100/55420/55421/55422/55424
for disposable tests, pinned CLI supplied by npm's platform package and Playwright
Chromium/system libraries. Never load production/everyday dotenv into tests.

```sh
npm ci --ignore-scripts
npm run lint
npm run typecheck
npm run test:unit
npm run build
npm run test:security:assets
npm audit --audit-level=moderate
git diff --check
```

These are the fresh-checkout gate, **not** a claim that every command/full suite was
rerun this session. The session record in the plan lists exact scoped execution.
The manual-only [workflow](../.github/workflows/release-checks.yml) contains these
steps and optional guarded isolated authorization/integrity + critical browser
checks. It has read-only repository permission, pinned actions, no production
secrets, no trace/artifact uploads, no deployment/seed/migration hook and no push/PR
trigger. The clean-checkout job was dispatched on GitHub for the synchronized
recovery revision. The current-schema isolated selection needs to be synchronized
before a final GitHub run with isolation enabled. Native historical transition
uses its separate reviewed phased gate. Reuse completed 08C/D/E/09
security/history/restore evidence and 5.4-A's 131+2 browser cases; do not run a new
full viewport matrix merely to prepare documentation. Any changed security/data
path or concrete platform failure requires its affected isolated checks.

Dependency disposition: eight moderate entries in the previous audit represented
one [minimatch glob-amplification advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249),
reachable through development TypeScript-ESLint glob processing; no production
dependency finding was reported. Treat untrusted source/globs on CI as potentially
resource-exhausting; do not give untrusted builds credentials. The compatible
`typescript-eslint` **8.72.1 → 8.74.0** lock update stays within existing
`eslint-config-next@16.4.6`'s `^8.56.0` range and uses minimatch **11.0.9** (fixed
range starts at 11.0.1). No Next/React/application dependency upgrade or audit waiver.
Historical 39-file LOCAL package remains immutable/NO-GO on today's 40-file tree;
its unit checker and the historical phased-runner unit checker now use explicit
synthetic 39-file fixtures and also assert refusal of the real current tree. The
unchanged `scripts/question-storage/phased.ts` ends at migration 39: its
`SQS08C_HISTORY=1` invocations require that reviewed historical source snapshot,
not today’s 40-file root. A current target rehearsal must explicitly package that
boundary plus the reviewed 40th migration, as part of 5.5-D; do not bypass its guard. It is never a production migration packager.

## 5. Migration/data/recovery worksheet — bind before execution

This worksheet records the original setup and exact-ID transfer route. Use
[the ongoing procedure](#ongoing-schema-migrations-and-releases) for forward
migrations on the running service.

Staging already completed the reviewed 28→32→40 content-preserving setup on
`yphlaxjfmxznplaagmxf` in Ireland. The exact transfer, repeat, recovery evidence
and source package are recorded in [staging-connection.md](staging-connection.md).
Production still needs its own target sheet and authorization. The worksheet
below retains the reviewed ordering for content and backfill.
Use the current manifest's ordered **40** migrations (latest
`20261122000000_native_admin_compatibility.sql`), plus reviewed helper/RPC/runtime
hashes. The old 39-file lock is archived LOCAL evidence and intentionally refuses
today's source; do not edit it to manufacture deployment approval. Never replay
the LOCAL ledger's differing historical SQL as a hosted repair.

The next authorized setup session must fill one private target sheet per environment:
project ref/owner, API + DB endpoint identities, PG/extension versions, complete
ordered ledger including stored SQL, catalog/ACL/RLS/RPC hashes, content/revision
generations/counts/digests, history/actor reference scope, current gates, selected
route, writer-fence/drain method, backup/restore receipt + custodian, execution
manifest, budgets, operator, authorized operations and recovery stop points.
Blank identity/route/restore fields mean **NO-GO for writes**, not another feature task.

| Observed target | Safe route and required proof |
|---|---|
| New empty project | Confirm no application/Auth content to preserve. Replay exact ordered migrations in a private seed-disabled workdir, with target routing independently verified. No `db reset`, `seed.sql`, fixture admin or automatic build migration. Migrations install schema with native gate closed; they **do not install source content, bootstrap real admin, validate/retire the legacy history FK, or enable native transport**. Rehearse content/reference activation below on a disposable representative clone before the target write. |
| Populated pre-native target | Fence all app/admin/Auth/external writers and drain accepted requests. Preserve authentic ledger and take verified backup. Stage only through the first 32 migrations (through `20261115040000`), bounded source-equal companions for **every retained revision**, independent complete parity + fresh generation checks, then the reviewed suffix through 40. Do not expose the whole suffix before companions are certified. Match original LOCAL discrepancy preconditions only if actually present; never repair ledger opportunistically. |
| Existing final/native schema | Verify ledger/schema/effective grants/references and ready companions exactly. Use matching certified content/state; **missing published companions after the guarded boundary is a stop**, not permission to run old backfill tools or disable lifecycle triggers. A target-specific supported data-copy/forward adapter must be reviewed/rehearsed if needed. |

Content transfer is separate from migration. Existing JSON/ZIP export preserves
educational payloads; it is **not** an Auth/history/complete-lineage backup. Current
native collection cannot be transferred as one legacy 2 MiB/6,000-item document.
Use existing bounded exports/import/certification for a newly approved content-only
publication, or a reviewed exact-ID snapshot transfer for preserved revisions and
history. Decide the route with the owner first. Preserve fixed study group UUID
`30000000-0000-4000-8000-000000000001`; do not silently create a random replacement.
Map provenance/admin actor FKs explicitly if accounts are not transferred; do not
invent actors, strip audit, renumber revisions or rewrite accepted answers. Retain
all source revisions/history regardless of what the owner selects for a fresh target.
Ordinary JSON reimport is not proof of preserved revision IDs/grades/lineage.

For a preservation transfer include public/private content, all selected current
and historical revisions/memberships/versions/keys/declarations/certificates,
lineage/provenance/active pointers, profiles/Auth identities and saved result
references **only under the agreed policy**. Use provider-supported Auth migration;
do not assume JWTs/passwords/providers survive copying application tables alone.
Do not restore LOCAL synthetic users or roles over managed provider roles.

On a disposable target following the selected path, independently verify restored
archive/config availability, exact source-equal content/counts/IDs, no missing keys,
no invalid FKs/orphans, own-history/other-user/admin denials and original grades.
Verify `private.qs_transition_history_references()` prerequisites and exact dormant
routine before the separately authorized owner invocation: add/validate membership
FK **before** retiring only the discovered legacy question FK. Empty history is
not a waiver. Confirm saved answers→membership→same-group version/key chain, RLS,
current published certificates and actual PostgREST schema cache/deadlines.
Only then open the SQL gate and enable the server flag coherently. Use a native
synthetic save/correction/history test only on that isolated target to prove it.

Backup/restore: use the provider-supported exact-version export/restore procedure,
not an indiscriminate whole-LOCAL role/cluster overwrite into managed hosting.
Cover `public`, `private`, Auth where authorized, authentic migration history,
functions/grants/RLS/sequences and external config/SMTP/templates/signing keys;
Storage bytes if enabled are separate from database backups. Custody: encrypted,
private, outside Git/app/static/cloud-sync, independent accessible recovery copy,
checksums, retained compatible app artifact and separate recovery-key access.
Verify decryption plus **independent restore and authorization/content/history
checks**, not just archive listing. Existing LOCAL recovery receipts are reused;
they do not establish hosted target entitlement, portability or restore timing.
No new rehearsal against genuine data is possible until target/data scope is selected.

Stop on identity/ledger drift, missing protected backup, fence loss, partial/stale
certificate, unresolved actor/history references, timeout, secret exposure or failed
permission check. Interrupted copy/certification resumes through committed checkpoints
and operation receipts; lost HTTP acknowledgment is reconciled before retry. Keep
writers fenced until consistency is proven. Do not reset, disable triggers/RLS,
fabricate mirrors or delete history to obtain a green result.

## 6. Protected preview, promotion and rollback

This section records the protected staging and first Production release gates.
Use [the ongoing procedure](#deploy-verify-and-recover) for subsequent cutovers.
Provisioning and Production writes or deployment require separate approval.
Use Vercel Authentication **All Deployments** on staging, with no protection
exceptions or public bypass links. Protect **all preview/alternate URLs**;
give named reviewers access and verify callback behavior. No public bypass token or
production key in automated probes. Preview and production public Supabase build
variables differ: build for each intended backend; do **not** promote preview JS
compiled against the synthetic backend unchanged into production.

Preview receipts: exact source/build/config identities; all five approved catalog
counts; selected six-person/impersonal/imperative quiz and study; corrections/retry;
theory routes/assets; Italian signup/email/callback→pending→approval→new save→second
session history; denied statuses/other-user/admin/RLS/key access; native bounded
import/edit/certify/publish without rebuild and original history unchanged. Check
HTTPS/no-store/HTML+RSC+assets, actual trusted-ingress overwrite and shared quotas,
safe 429/503, logs/redaction, provider deadlines and backup/restore receipts. Use
small agreed probes, no saturation, benchmarks or full responsive repeat.

Production needs separate explicit approval of exact source/artifacts, backend,
content/transfer/migrations, operator/window, privacy facts and backup/recovery
packet. Recheck drift and protected backups; deploy the production-bound build,
then non-destructive smoke + exact pointer/content/history comparison. No synthetic
production writes without separately named scope. Record URL/version, operator,
observation window, backup schedule/last successful restore and incident escalation.

Recovery order: stop promotion; reconcile uncertain commits; roll back **app only**
to a verified native-compatible artifact/config if schema/data remain compatible;
otherwise fence writers and apply reviewed forward recovery. Never reinstall a
legacy-only writer/FK after native saves, roll back database blindly, or restore
over new learner work. Database restore is separately authorized last resort with
accepted RPO/new-write/erasure reconciliation and an independently proven backup.
First launch has no older hosted app to assume safe: retain the exact preview-tested
native-compatible candidate and recovery instructions before opening public traffic.

## Official provider references checked 2026-11-25

- [Vercel Node versions and engine selection](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
- [Vercel scoped environment variables](https://vercel.com/docs/environment-variables)
- [Vercel deployment protection](https://vercel.com/docs/deployment-protection)
- [Vercel function duration/body/response limits](https://vercel.com/docs/functions/limitations)
- [Supabase redirects](https://supabase.com/docs/guides/auth/redirect-urls)
- [Supabase custom SMTP restrictions/setup](https://supabase.com/docs/guides/auth/auth-smtp)
- [Supabase backup coverage](https://supabase.com/docs/guides/platform/backups)
- [Supabase managed backup/restore procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

Provider capabilities/entitlements must be confirmed on the actual selected accounts;
these references are guidance, not target observations or invented policy facts.

- [Vercel all-deployment protection on every plan (2026-09-09 update)](https://vercel.com/changelog/protect-production-deployments-for-free-on-every-plan)
- [Disable all Git automatic deployments](https://vercel.com/docs/project-configuration/git-configuration)
- [Supabase exact regions](https://supabase.com/docs/guides/platform/regions)
