# GOSH account lifecycle requirements

**Status:** backend lifecycle endpoints are implemented, but no production email provider or retention policy is configured. This is not legal advice or a compliance claim, and the workflows are not launch-ready.

## Current repository behavior

- Registration accepts an email and optional phone, creates an active buyer, issues a hashed, single-use email-verification token, and starts a session. The development console transport prints the email and link only outside production; login is not currently gated on verification.
- `POST /api/v1/auth/resend-verification` and `POST /api/v1/auth/verify-email` support resend and verification. Verification links expire after 24 hours, have a one-minute per-account resend cooldown, and are single-use.
- `POST /api/v1/auth/forgot-password` returns a generic response and only issues a reset link for an active account with a verified email. `POST /api/v1/auth/reset-password` accepts a single-use token that expires after 30 minutes, changes the password, clears recovery tokens, increments `sessionVersion`, and notifies the account.
- Recovery requests are limited by the auth/network limiter (per server process) and a MongoDB-backed per-account issuance cooldown. Stored tokens contain a SHA-256 hash of a cryptographically random 256-bit token, a purpose, user binding, expiry/consumption times, and an attempt count. Each known token is capped at five attempts.
- Lifecycle token issuance, successful verification/reset, delivery failures, and account closure have durable audit events that do not contain raw tokens or email bodies.
- `DELETE /api/v1/auth/me` requires the signed-in session and the confirmation phrase `CLOSE MY ACCOUNT`. It transactionally closes/anonymizes the account and suspends any seller profile. It blocks unresolved orders, active/pending seller listings, unpaid payouts, open payout adjustments, and a seller's delivered paid orders without a paid payout. It increments `sessionVersion`, removes lifecycle tokens, and clears the session cookie.
- Login uses bcrypt and generic invalid-credential errors; authentication checks account status and session version. Logout invalidates the current session version. Admin credential changes and seller suspension/reinstatement invalidate sessions.
- Email verification and password recovery are email-only; phone verification and contact-change workflows are not implemented. Account closure is not full data deletion: order, delivery, financial, audit, log, and backup records are not purged by this endpoint.
- Seller application, user role, and account status are separate records. Seller state transitions must change both atomically. Approval, rejection, suspension, and reinstatement now run in MongoDB transactions; they therefore require the same supported replica-set topology as order operations.

## API and mail configuration

- Configure `EMAIL_TRANSPORT=smtp`, `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_PASSWORD` on the server for production. Production startup rejects the console transport and incomplete SMTP configuration. SMTP delivery requires TLS; select only a provider/configuration confirmed to remain free before enabling it.
- Keep SMTP credentials server-side. The development console transport writes the complete email, including the one-time link, to application output; do not use it in production or expose development logs.
- Frontend request bodies are `{ "email": "..." }` for forgot-password, `{ "token": "..." }` for verification, `{ "token": "...", "password": "..." }` for reset, and `{ "confirmationPhrase": "CLOSE MY ACCOUNT" }` for closure. Resend uses the signed-in user's account and does not accept an email address.
- Resend and forgot-password return generic messages. Verification returns the updated user and a new session cookie. Password reset clears the current session cookie; all existing sessions are invalidated. Verification links open the frontend `/verify-email?token=...` route, which submits the token and updates the signed-in user state.

## Requirements before account lifecycle launch

### Email and phone verification

- Select and review a free delivery provider and data-processing arrangement before launch; do not place provider secrets in frontend variables or logs.
- Add phone verification only after selecting a delivery channel and abuse controls. Do not equate email verification with identity, age, seller KYC, or ownership of a bank account.
- Make email/phone changes pending until the new contact is verified; notify the prior contact where safe. Invalidate active sessions after verified contact/security changes.

### Password reset and account recovery

- Keep generic responses, rate limits, token expiry, attempt caps, session invalidation, and post-reset notifications in place. Do not reveal account state or passwords through logs or analytics.
- Define manual recovery support controls and escalation evidence before release. Do not use support chat as a way to bypass authentication.

### Account deletion and personal-data retention

- Treat the implemented endpoint as account closure, not deletion. It blocks login and seller activity by closing the user and suspending the seller profile; its account, profile, order, and payout checks run transactionally.
- Order creation, seller application/listing creation or edits, and payout/refund-ledger writes update the account activity version in the same transaction so account closure cannot race those obligation checks.
- Inventory copies of personal data in accounts, seller applications, orders, shipping addresses, dispute/audit events, logs, backups, and provider systems. Define purpose, access, and retention period for each category with qualified privacy/legal review.
- Preserve order/financial/audit records only for an approved, documented operational or legal purpose; remove or pseudonymize fields that are no longer needed. Maintain referential integrity and prevent old sessions/tokens from restoring access.
- Before offering full deletion, define idempotency behavior, add a durable deletion job for external copies, and document backup expiry and how deletion requests age out of retained archives.
- Do not claim complete deletion until replicas, logs, exports, and backup retention behavior are addressed.

### Seller and account-state transitions

- Keep role (`buyer`/`seller`/`admin`), user status (`active`/`suspended`/`closed`), and seller application status (`pending`/`approved`/`rejected`/`suspended`) consistent in one transaction for transitions that touch multiple records.
- Require an active user for seller approval; enforce explicit allowed state transitions; record actor, timestamp, reason, and prior/new states in a durable audit history.
- Increment `sessionVersion` for suspension, reinstatement, role changes, credential changes, and closure so existing sessions cannot retain privileges.
- Add regression coverage for transaction rollback at each update boundary, duplicate/concurrent admin actions, a missing/inconsistent user record, and old session rejection.
- Define whether reinstatement clears suspension reasons, restores listing visibility, and permits order fulfillment. Require human review and support procedures for affected active orders.

## Review gates

Before launch, have security/privacy/legal reviewers approve data purposes, retention, support recovery, seller identity checks, and jurisdiction-specific obligations. Test SMTP delivery and recovery links with the selected free configuration. Select only existing/free infrastructure or explicitly approved services; no provider is activated by this document.
