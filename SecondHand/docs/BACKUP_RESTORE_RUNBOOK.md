# GOSH database backup and restore runbook

**Status:** proposed operator procedure. No production backup or restore was run for this audit. An administrator must approve the recovery objectives, storage location, retention schedule, and access policy before using it.

## Scope and protection

Back up the complete GOSH application database: user and seller records, listings, orders and delivery addresses, payment attempts/events, financial ledgers, audit history, and indexes. Treat every archive as sensitive personal and financial data even though provider credentials are not stored in the application database.

- Use a dedicated least-privilege database account: read access for backup; restore access only to an isolated recovery database or cluster.
- Restrict network access to the approved operator host. Do not paste a credential-bearing URI into a terminal, script, ticket, or shell history.
- The example commands omit a password so MongoDB Database Tools can prompt interactively. Keep the URI free of username/password and use the approved authentication source. Verify tool behavior/version with the administrator before the first backup.
- Write archives only to an administrator-approved encrypted volume. Encrypt before copying to removable or off-host storage; protect encryption keys separately from archives. Do not log document contents, URIs, usernames if sensitive, or key material.
- Use existing free encrypted storage only if capacity, durability, access control, and retention have been verified. This repository does not configure or pay for backup hosting. If no adequate existing storage is available, backups remain a production blocker.

## Recovery objectives and retention

Suggested initial targets for administrator approval, not a service guarantee:

- **RPO:** no more than 24 hours of marketplace data loss.
- **RTO:** restore service within 8 hours after an approved recovery decision.
- **Schedule:** one full logical dump per day; retain 7 daily and 4 weekly archives, subject to verified storage capacity. Keep an additional encrypted copy in a separate administrator-controlled location if existing infrastructure permits.

Record the approved values and an owner in the operations log. Never silently delete an archive to satisfy capacity limits; escalate and resolve capacity before accepting production data.

## Create a backup (administrator only)

1. Confirm the source is the intended production cluster and database using the approved secret manager/connection procedure. This runbook does not inspect or change `MONGODB_URI`.
2. Confirm the backup identity can read the entire application database and metadata. Confirm sufficient encrypted-volume capacity.
3. Install/verify MongoDB Database Tools from an approved existing source and record `mongodump --version`.
4. In an interactive PowerShell window, use a credential-free SRV URI, omit `--password` so the tool prompts, and choose a UTC timestamped archive path on the encrypted volume:

   ```powershell
   mongodump --uri "mongodb+srv://<approved-cluster-host>/<production-database>?authSource=admin&retryWrites=true&w=majority" --username "<backup-user>" --archive="<encrypted-volume>:\gosh-<UTC-timestamp>.archive.gz" --gzip
   ```

5. Confirm successful exit status, nonzero archive size, expected database/collection list using metadata-only inspection, and archive checksum. Keep command output free of connection strings and data.
6. Encrypt/copy the archive according to the approved key procedure, verify the copied checksum, and update the backup register with timestamp, archive identifier, byte size, tool version, checksum, operator, and result. Do not record credentials or personal data.
7. Apply the approved retention schedule only after a newer archive and its encrypted copy have passed verification.

## Restore verification (administrator only; isolated target only)

Never restore into the production database during a drill. Use a separate isolated recovery cluster where possible, or a new, access-restricted verification database on an approved test cluster. Confirm the destination name and URI before running any write command.

1. Select an archive and verify its checksum and decryption result. Keep the original immutable.
2. Create a fresh empty database named `gosh_restore_verify_<date>` with a restore identity restricted to that database.
3. Restore archive namespaces into that isolated database:

   ```powershell
   mongorestore --uri "mongodb+srv://<approved-recovery-host>/gosh_restore_verify_<date>?authSource=admin&retryWrites=true&w=majority" --username "<restore-user>" --archive="<encrypted-volume>:\gosh-<UTC-timestamp>.archive.gz" --gzip --nsFrom="<production-database>.*" --nsTo="gosh_restore_verify_<date>.*"
   ```

   Enter the password only at the interactive prompt. Do not use `--drop` unless the administrator has independently verified the target database is disposable and the command is approved.

4. Verify collection names/counts and expected unique indexes against the backup register. Check representative non-sensitive invariants (for example, total order count and that each sampled order has a matching financial snapshot) without exporting personal fields. Run application smoke checks against the isolated database only.
5. Record elapsed restore time and validation outcome. Confirm the restored database cannot receive production traffic. Delete the verification database only after explicit administrator approval and after retaining the evidence needed for the drill.
6. Recalculate measured RPO/RTO and update the approved recovery plan. A dump that has not passed a restore drill is not a verified backup.

## Incident recovery

Only an administrator/incident commander may declare recovery, select a recovery point, authorize production restoration, or change production connection settings. Preserve the failed environment and logs, isolate write traffic, choose the last verified archive, restore to a new cluster/database, validate orders and financial ledgers, obtain business approval, then execute a separately reviewed cutover and smoke test. Record any gap between last archive and failure; reconcile that period with provider records and support evidence. Do not replay payments, refunds, webhooks, or payouts from a restored database without idempotency and provider-side reconciliation.

The application currently has no automated backup scheduler, point-in-time recovery configuration, backup alerting, or tested production restore. This document is an operator procedure, not evidence that those controls are active.
