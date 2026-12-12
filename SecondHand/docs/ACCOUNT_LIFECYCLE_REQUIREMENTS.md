# GOSH account lifecycle requirements

**Status:** implementation and review requirements, not legal advice or a compliance claim. No email/SMS provider is configured, and these flows must not be represented as complete.

## Current repository behavior

- Registration accepts an email and optional phone, creates an active buyer, and starts a session without verifying either contact method.
- Login uses bcrypt and generic invalid-credential errors; authentication checks account status and session version. Logout invalidates the current session version. Admin credential changes and seller suspension/reinstatement invalidate sessions.
- Password reset, contact verification, self-service account closure/deletion, and a retention schedule are not implemented.
- Seller application, user role, and account status are separate records. Seller state transitions must change both atomically. Approval, rejection, suspension, and reinstatement now run in MongoDB transactions; they therefore require the same supported replica-set topology as order operations.

## Requirements before account lifecycle launch

### Email and phone verification

- Select and approve a delivery provider and data-processing arrangement before implementation; do not place provider secrets in frontend variables or logs.
- Generate high-entropy, single-use challenges; store only a keyed/hash representation, purpose, account binding, creation/expiry/consumption timestamps, and attempt count.
- Rate-limit challenge issuance and verification by account and network signal. Apply resend cooldowns, lockouts, generic responses, replay protection, and audit events without logging codes.
- Make email/phone changes pending until the new contact is verified; notify the prior contact where safe. Invalidate active sessions after verified contact/security changes.
- Do not equate verification with identity, age, seller KYC, or ownership of a bank account.

### Password reset and account recovery

- Use a cryptographically random, single-use token with a short expiry, store only a hash, and invalidate it on use or subsequent reset.
- Return the same response whether or not an account exists. Rate-limit issuance and verification; do not reveal account state, token, or password through logs or analytics.
- Enforce the existing password policy, rotate the account session version on successful reset, invalidate recovery tokens, and notify the account through a verified channel.
- Define manual recovery support controls and escalation evidence before release. Do not use support chat as a way to bypass authentication.

### Account deletion and personal-data retention

- Define account closure separately from deletion. Immediately block login and seller activity on closure and increment session version.
- Inventory copies of personal data in accounts, seller applications, orders, shipping addresses, dispute/audit events, logs, backups, and provider systems. Define purpose, access, and retention period for each category with qualified privacy/legal review.
- Preserve order/financial/audit records only for an approved, documented operational or legal purpose; remove or pseudonymize fields that are no longer needed. Maintain referential integrity and prevent old sessions/tokens from restoring access.
- Make deletion idempotent, transactionally update related user/seller state where supported, and use a durable deletion job for external copies. Document backup expiry and how deletion requests age out of retained archives.
- Do not claim complete deletion until replicas, logs, exports, and backup retention behavior are addressed.

### Seller and account-state transitions

- Keep role (`buyer`/`seller`/`admin`), user status (`active`/`suspended`/`closed`), and seller application status (`pending`/`approved`/`rejected`/`suspended`) consistent in one transaction for transitions that touch multiple records.
- Require an active user for seller approval; enforce explicit allowed state transitions; record actor, timestamp, reason, and prior/new states in a durable audit history.
- Increment `sessionVersion` for suspension, reinstatement, role changes, credential changes, and closure so existing sessions cannot retain privileges.
- Add regression coverage for transaction rollback at each update boundary, duplicate/concurrent admin actions, a missing/inconsistent user record, and old session rejection.
- Define whether reinstatement clears suspension reasons, restores listing visibility, and permits order fulfillment. Require human review and support procedures for affected active orders.

## Review gates

Before enabling these workflows, have security/privacy/legal reviewers approve data purposes, retention, support recovery, seller identity checks, and jurisdiction-specific obligations. Select only existing/free infrastructure or explicitly approved services; no provider is activated by this document.
