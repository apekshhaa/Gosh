# GOSH production readiness audit

Audit date: 2026-11-25
Scope: repository inspection and the build/test commands recorded below. No production database write, deployment, payment, payout, billing change, or paid service activation was performed.

## Readiness

**Not ready for production transactions or live marketplace operations.** The repository has meaningful request validation, role checks, transaction-backed inventory, payment accounting snapshots, and fail-closed payout behavior. Production deployment configuration, shared production replica-set verification, backup/restore evidence, monitoring, live payment/refund/settlement operations, and several account-security workflows remain absent or unverified.

Repository evidence does not reveal the values configured in Vercel, Render, MongoDB Atlas, or any secret manager. Dashboard state must be checked by an authorized operator.

## Risks by severity

### Critical

- **No verified production deployment or recovery configuration.** Baseline `SecondHand/vercel.json` SPA rewrites and a root `render.yaml` free-service Blueprint are present, but Vercel and Render dashboard settings, environment variables, process restart policy, and deploy history have not been verified from this checkout. The Blueprint health check is liveness only; operational readiness still requires separate validation.
- **Database transaction support is a production prerequisite.** Order creation, cancellation, shipment, webhook processing, delivery verification, and inventory recovery use MongoDB transactions and fail closed without replica-set support. The configured `MONGODB_TEST_URI` passed local syntax/database-name validation, but Atlas connectivity and transaction tests did not complete successfully in this environment.
- **No active or verified backup capability.** An administrator-run encrypted dump/restore drill is documented in [BACKUP_RESTORE_RUNBOOK.md](BACKUP_RESTORE_RUNBOOK.md), but no backup automation, point-in-time recovery, or restore drill is active/verified. Select, cost-review, configure, and test recovery before production data is accepted. Managed backup availability and cost depend on the chosen database plan.

### High

- **Payment/refund/settlement operations are not production-ready.** Payment and refund requests are sandbox-only and gated by `PAYMENTS_ENABLED=false`; signed refund events and transaction-wise settlement events reconcile to captured orders. Easy Split vendor setup/split adjustments and real seller payout execution remain absent. Admin refund accounting remains an internal record, not a money movement. Do not accept live orders on the assumption that refunds or seller settlement can be completed through the application.
- **Seller payouts are disabled.** The payout ledger and eligibility logic are accounting records only. No real payout adapter is wired. A recorded payout state must not be represented as a completed transfer unless a future trusted provider confirmation supports it.
- **Account recovery and verification are absent.** Registration does not verify email/phone; password reset and self-service account deletion are not implemented. Admin credential updates, seller role changes, suspension, and reinstatement invalidate sessions. User-wide privacy/retention lifecycle remains incomplete; requirements are documented in [ACCOUNT_LIFECYCLE_REQUIREMENTS.md](ACCOUNT_LIFECYCLE_REQUIREMENTS.md).
- **Rate limits are per process.** Auth, seller, listing, and admin limiters use the default in-memory store. Multiple API instances do not share counters, and proxy/client-IP behavior must be verified for the actual Render topology. Do not treat these limits as durable brute-force protection at scale.
- **Personal data is retained in order snapshots and seller applications.** Order delivery addresses and seller legal names/addresses are available to authorized order/admin workflows. There is no implemented deletion/retention policy. Limit operator access and have privacy/legal counsel review retention and handling requirements.

### Medium

- **Deployment settings are dashboard-dependent.** Frontend production builds require `VITE_API_BASE_URL`; the backend requires `MONGODB_URI`, a 32+ character `JWT_SECRET`, and `CLIENT_ORIGIN`. Production environment parsing now rejects non-HTTPS client/API origins and `COOKIE_SECURE=false`; the session cookie code also forces `Secure` in production. Configure the actual HTTPS origins in the hosting dashboards.
- **Monitoring is minimal.** `/api/v1/health` is a liveness response. `/api/v1/health/ready` checks Mongoose connection state only; it does not verify replica-set transaction capability, indexes, worker progress, or provider status. Logs are mostly structured console events, with no repository-configured centralized log retention, alerting, or error tracking. Hosted monitoring/alerting may require paid plans; evaluate cost before enabling.
- **Worker operation is in-process.** The inventory recovery worker starts after database connection and logs failures, but has no external supervisor/queue, durable worker heartbeat, or operator alert. A process restart is required after it blocks on unsupported transaction topology.
- **Upload checks do not scan for malware.** The development-only upload path authenticates approved sellers, limits size, validates image signatures, and restricts file extensions/ownership. Production storage, malware/content review, and retention remain manual release gates.
- **Local image storage is not production storage.** Upload handling validates JPEG/PNG/WebP signatures and is disabled in production; configure durable object storage, access controls, retention, and malware/content review before enabling seller uploads.
- **Route splitting reduced the main JavaScript entry.** The production build now emits a 385.91 kB main JS entry (119.19 kB gzip), down from 509.70 kB (144.83 kB gzip). Major views are separate lazy-loaded chunks; browser-level visual checks remain a manual step.

### Low

- No automated migration/index rollout procedure is checked in. Review and create unique indexes before accepting traffic; duplicate pre-existing data can prevent index creation.
- The checkout repository does not identify dependency audit results. Run a current lockfile audit in a network-enabled environment and review transitive findings without automatic major upgrades.

## Security findings

- Auth uses bcrypt cost 12, generic invalid-login responses, an HTTP-only session cookie, HS256 verification with an explicit algorithm allowlist, a seven-day expiry, database-backed session-version invalidation, and an auth rate limiter. Production cookie settings are now validated as secure. Seller approval, rejection, suspension, reinstatement, and administrator replacement now apply related role/profile/session changes transactionally; role/status changes increment the session version.
- Unsafe methods require the exact configured `Origin`; CORS allows the configured client origin with credentials. Cashfree and courier webhook paths are exempt from browser-origin checks and use signature validation. Verify proxy/TLS termination and actual origin values in hosting settings.
- Seller/admin role checks and seller ownership filters are present on reviewed routes. Public product results are explicitly projected; user responses omit password hashes and session versions. Admin routes expose personal and financial records by design and need least-privilege operator controls and audit retention.
- Request objects are parsed with Zod and strict object schemas on reviewed mutations. JSON body limit is 7 MB. No `dangerouslySetInnerHTML` or Mongo query-object passthrough was found in the reviewed source search. Image uploads are signature-checked and local storage is development-only.
- Security headers use Helmet. Error responses avoid stack traces and log error names; provider logs use attempt identifiers. Avoid adding request bodies, credentials, tokens, or provider headers to logs.
- No password reset, email verification, phone verification, or self-service deletion flow was found. Account status changes are checked by authentication middleware. Seller and administrator multi-record transitions now use transactions and increment session versions for role/status changes. See [ACCOUNT_LIFECYCLE_REQUIREMENTS.md](ACCOUNT_LIFECYCLE_REQUIREMENTS.md) for implementation requirements.
- `npm audit --omit=dev` was attempted for both lockfiles, but the npm advisory endpoint could not be reached from this environment. No claim of dependency vulnerability-free status is made.

## Database and deployment findings

- `connectDatabase` uses a 5-second server selection timeout; Mongoose manages reconnection. No explicit pool sizing, socket timeout, or request-level database timeout policy is configured. Startup diagnostics report safe error types/codes without printing messages or connection details.
- Transaction helpers require a named replica set, logical sessions, and a transaction-capable wire version; they use snapshot read concern, majority write concern, primary read preference, and MongoDB driver's `withTransaction` retries for transient transaction/unknown commit results. Callbacks were reviewed for database-only retry behavior. Unique indexes cover account email, seller profile per user, order number, buyer/idempotency key, payment events, and payout/order ledger uniqueness.
- Liveness is independent of dependencies. Readiness probes MongoDB connectivity and transaction topology and requires a recent successful inventory worker run. It does not check all critical indexes, webhook delivery, monitoring alerts, or a real payment provider; keep those in deployment preflight and operator monitoring.
- Repository commands are `npm run build` / `npm run start` from `server` for the backend, and `npm run build` for the frontend. The frontend output defaults to `dist`; the API listens on `PORT` (default 4000). The manifests provide baseline commands, but do not establish that production dashboards match them.
- Do not copy `.env.example` values into production. Keep production database configuration unchanged until the operator validates the actual target and replica-set topology.

## Financial safety

- New orders snapshot the configured 0-50% platform fee (default 500 basis points), the resulting integer-paise seller payout, and zero buyer marketplace fee. Shipping and taxes are outside the commission basis.
- Historical order commission fields are immutable schema snapshots and are not rewritten by current order calculations. Tests include historical commission cases, but database-wide production history was not inspected.
- `.env.example` sets `PAYMENTS_ENABLED=false` and `PAYMENT_PROVIDER=disabled`; production environment validation rejects automated payment execution. The Cashfree adapter contains sandbox-only endpoints, so do not enable sandbox settings in production as a shortcut to live payments. Admins can record manually verified UPI payments and manually completed seller transfers with evidence; automated provider payouts remain disabled and these actions require reviewed operational controls.
- The separate admin refund-accounting endpoint does not call a refund provider. Sandbox refund confirmations can create post-payout recovery obligations in the accounting ledger, but no provider payout recovery is performed. Manual refund and payout recovery procedures remain necessary.

## Checks run

- `MONGODB_TEST_URI` was validated before tests: its URI shape points to exactly `gosh_marketplace_test`; its host and credentials were withheld. This validation does not establish connectivity or test-cluster isolation.
- Frontend TypeScript check: passed.
- Backend TypeScript production build: passed.
- Frontend production build: passed using an isolated output directory because Windows denied Vite cleanup of the existing `dist/assets` directory. Vite emitted the chunk-size advisory above.
- Default frontend build: blocked during output cleanup by Windows `EPERM` on `dist/assets`.
- Backend full test suite: **44 passed, 37 skipped, 5 Atlas-backed suites failed, and 1 local test assertion failed** (11 files, 82 tests total). Atlas suites failed before their tests ran with DNS SRV `ETIMEOUT`; skips are not passing transaction coverage. The local assertion failure was caused by a test helper treating the `Set-Cookie` header array as a string; the helper was corrected and the complete auth file then passed **21/21**. The whole backend suite was not rerun after this test-only correction.
- Dedicated transaction command (`test:transactions`, with a 15-second hook timeout): **29 skipped, 4 suites failed**. The Atlas connection hooks timed out; order, inventory, settlement, and payment transaction behavior remains unverified here.
- Focused readiness/security regression run: **24 passed in 5 files** (admin, environment, API config, test DB guard, worker health). The later auth rerun passed **21/21**.
- `git diff --check`: passed.

## Manual steps before production

1. Review Vercel and Render dashboard settings with an operator; set HTTPS origins, frontend API base URL, backend build/start commands, readiness path `/api/v1/health/ready`, and restart policy.
2. Confirm the production MongoDB database is a replica set with transaction support, deliberate connection/pool limits, least-privilege credentials, network restrictions, required unique indexes, and tested reconnect behavior. Do not use the test URI for production.
3. Follow the [backup and restore runbook](BACKUP_RESTORE_RUNBOOK.md): approve retention and provisional RPO/RTO, create an encrypted backup with an administrator identity, and complete a restore drill into an isolated database.
4. Add logs/metrics/alerts for API readiness, database disconnects, worker failures and backlog, payment webhook failures, and inventory reservations. Review provider cost and retention before turning on paid monitoring. Verify proxy IP handling and consider a shared rate-limit store if the deployment has multiple instances.
5. Complete email verification, password reset, account deletion/retention, seller identity/KYC and admin audit requirements with professional privacy/legal/security review. No legal compliance claim is made here.
6. Verify the seller/admin multi-document transactions on the dedicated Atlas test cluster; expand lifecycle tests for approval/rejection transaction rollback and concurrent admin actions.
7. Finish sandbox payment/refund/transaction-wise settlement verification and reconciliation, and implement/verify Easy Split vendor accounting before production. Keep provider disabled until merchant approval, operational recovery, and explicit release controls exist. Payouts must remain disabled until a separately reviewed payout adapter and recovery procedures exist.
8. Run dependency vulnerability review against current advisories, perform a threat model and production smoke test, and verify deployment rollback and backup restoration.

## Prioritized roadmap

1. Deployment and data safety: confirm production replica set, index preflight, backups/restore, dashboard configuration, and readiness/recovery monitoring.
2. Account security and privacy: transactional seller-state changes, verified contact and reset flows, deletion/retention policy, admin audit trail, and professional review.
3. Financial operations: finish sandbox validation of payment/refund/settlement reconciliation, Easy Split vendor refunds and settlement workflows, and support procedures; continue to keep production payments and payouts disabled until validated.
4. Production storage and observability: durable image storage, malware/content policy, centralized telemetry and alerts with cost approval.
5. Performance and release quality: reduce main chunk size, automate dependency review, migrations, smoke tests, and rollback checks.
