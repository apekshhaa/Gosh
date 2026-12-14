# GOSH — Second-Hand Marketplace

GOSH is an editorial resale marketplace for second-hand clothing and accessories. Buyers can browse listings and seller storefronts; approved sellers manage listings in Seller Studio, and administrators review sellers and products.

## Architecture

- **Frontend:** React, TypeScript, and Vite. Vite serves the storefront on port `3000`.
- **Backend:** Node.js and Express with TypeScript in `server/`; the REST API listens on port `4000`.
- **Database:** Mongoose and MongoDB. Hosted deployments target MongoDB Atlas; use a local replica set for full transaction-backed development.
- **Tests:** Vitest for backend suites and Playwright for browser acceptance tests. The E2E API uses a disposable MongoDB Memory Server replica set.

## Zero-cost development

Keep development and tests on local/open-source tools or explicitly free tiers within their published limits. Do not enable paid plans, subscriptions, billable APIs, or live payments without explicit approval. Email uses the console transport by default, local image storage is available for development, and Cashfree payment/refund requests are disabled by default and sandbox-only. Never put secrets in Vite variables, commit `.env` files, or commit local seller uploads.

## Local development and marketplace foundation

The storefront loads approved marketplace listings from the API and does not fall back to static starter data when the API is unavailable. Product cards label seller listings by shop and locally authored archive items as GOSH Archive. Public listings include the approved shop name, city/state, and approval-derived verified status; seller storefronts use `/seller/<shop-name>-<seller-id>` and show currently available approved listings. Cart and checkout group items by seller; checkout remains one seller per order to match the backend transaction rule. The API runs separately on port `4000`; Vite runs on port `3000`. The browser API base defaults to `http://localhost:4000/api/v1` and can be changed with the public `VITE_API_BASE_URL` setting. The server only accepts browser write requests whose `Origin` exactly matches `CLIENT_ORIGIN`; cookie authentication uses `credentials: include`, an HTTP-only cookie, and exact-origin credentialed CORS. Local cookies use SameSite=Strict; production cookies use SameSite=None; Secure for HTTPS deployments.

### Install

```powershell
npm install
npm --prefix server install
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
```

Set `JWT_SECRET` in `server/.env` to a random value of at least 32 characters. For example:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Keep this file on the server side. Do not add API secrets to Vite variables such as `VITE_*`.

### Start a local MongoDB replica set

Install MongoDB Community Server and `mongosh`, then start a local-only replica set in a separate PowerShell window:

```powershell
New-Item -ItemType Directory -Force .data/mongo | Out-Null
mongod --replSet rs0 --dbpath .data/mongo --bind_ip 127.0.0.1 --port 27017
```

Initialize it once from another PowerShell window:

```powershell
mongosh "mongodb://127.0.0.1:27017/admin" --eval "rs.initiate({_id: 'rs0', members: [{ _id: 0, host: '127.0.0.1:27017' }]})"
```

In `server/.env`, set `MONGODB_URI=mongodb://127.0.0.1:27017/gosh_marketplace?replicaSet=rs0`. The replica set supports local workflows that require multi-document transactions. Transaction-dependent backend suites use a separate replica-set URI in `MONGODB_TEST_URI`, with database name exactly `gosh_marketplace_test`; they do not fall back to `MONGODB_URI`. The test guard rejects a missing URI, a wrong database name, reuse of the exact application URI, or a server without transaction support. Those suites clear collections in the dedicated test database between cases, so never point this variable at production or data you need to keep. Unit-only suites use an in-memory database.

### Run the app and tests

With MongoDB running and `server/.env` configured:

```powershell
npm run dev:all
```

This starts the storefront at `http://localhost:3000` and the API at `http://localhost:4000`. To run them separately, use `npm run dev` and `npm run dev:server`. Check the API at `http://localhost:4000/api/v1/health`.
If Vite reports that port 3000 is occupied and selects 3001, set `CLIENT_ORIGIN=http://localhost:3001` in `server/.env` and restart the backend so credentialed browser requests match the allowed origin.

Run backend integration tests against the configured test database:

```powershell
npm --prefix server test
```

### Deployment & Free SMTP Setup

The repository includes a Vercel SPA rewrite at `vercel.json` and a Render Blueprint at the root `render.yaml`. Set the Vercel project root to `SecondHand`, build with `npm run build`, and publish `dist`. Configure `VITE_API_BASE_URL` as `https://<render-service>.onrender.com/api/v1` in Vercel and redeploy after setting it.

The Render Blueprint uses the **free** Web Service plan, builds from `SecondHand/server` with `npm install && npm run build`, starts with `npm start`, and checks `/api/v1/health`. Review the Blueprint values before applying; enter the `sync: false` settings in Render's environment dashboard and do not put credentials in the repository. Set `CLIENT_ORIGIN` to the exact Vercel origin (scheme and hostname, no path), `JWT_SECRET` to a random secret of at least 32 characters, and `PAYMENTS_ENABLED=false`. Production also requires `COOKIE_SECURE=true`, `IMAGE_STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET`. Use only plans and quotas that remain free; free-tier availability and limits can change.

For account emails, select an SMTP service whose current plan and sending quota are free for your use, such as a qualifying Brevo free plan or Gmail SMTP with an App Password. Never use your normal Gmail password. Set `EMAIL_TRANSPORT=smtp`, `SMTP_HOST`, `SMTP_PORT` (typically `587`), `SMTP_SECURE=false` for STARTTLS, `SMTP_USER`, and the SMTP credential. The server's canonical local `.env` names are `EMAIL_FROM` and `SMTP_PASSWORD`; the Render Blueprint accepts `SMTP_FROM` and `SMTP_PASS` aliases and maps them to those same settings. Use a sender address verified by the provider. Keep all SMTP credentials server-side, and confirm the provider's current free-tier terms and sending limits before enabling delivery.

Render and Vercel origins are cross-site by default. The API allows credentials only for the exact `CLIENT_ORIGIN`, and unsafe requests also require that exact `Origin`; the session cookie is HTTP-only, SameSite=None, and Secure in production HTTPS. The frontend API client must send credentials. Some browsers/privacy settings block cross-site cookies even with these attributes, so test sign-in and account recovery in target browsers; custom frontend/API domains under the same registrable domain are preferable when available. `/api/v1/health` is liveness only; verify `/api/v1/health/ready` and the MongoDB replica-set transaction requirements before relying on order workflows.

### Seller applications and admin review

The API provides these authenticated endpoints:

| Method | Endpoint | Access |
| --- | --- | --- |
| `PATCH` | `/api/v1/auth/profile` | Signed-in user; trims and updates `{ "name": "..." }` (2–60 characters) |
| `POST` | `/api/v1/seller/apply` | Signed-in buyer; submits display name, legal name, address, and `agreementAccepted: true` |
| `GET` | `/api/v1/seller/me` | Signed-in applicant; reads their own application and decision status |
| `GET` | `/api/v1/admin/sellers?status=pending&page=1&limit=25` | Admin; paginated application review list |
| `POST` | `/api/v1/admin/sellers/:id/approve` | Admin; approves a pending application and promotes its account to seller |
| `POST` | `/api/v1/admin/sellers/:id/reject` | Admin; rejects a pending application with `{ "reason": "..." }` |
| `GET` | `/api/v1/seller/products/:id` | Approved seller who owns the product |
| `GET` | `/api/v1/seller/products?status=pending_review&page=1&limit=25` | Approved seller; own listings only |
| `POST` | `/api/v1/seller/products` | Approved seller; creates a pending listing |
| `PATCH` | `/api/v1/seller/products/:id` | Approved owner; edits and resubmits for review |
| `DELETE` | `/api/v1/seller/products/:id` | Approved owner; archives the listing |
| `POST` | `/api/v1/seller/products/images` | Approved seller; accepts `{ "image": "data:image/jpeg;base64,..." }` |
| `DELETE` | `/api/v1/seller/products/images` | Approved seller; deletes only owned image URLs no longer referenced by any listing |
| `GET` | `/api/v1/products?page=1&limit=24&q=shirt&category=tops&size=M&condition=excellent&minPricePaise=10000&maxPricePaise=250000` | Public, approved and available listings only |
| `GET` | `/api/v1/products/:id` | Public approved listing details; hidden or unavailable items return 404 |
| `GET` | `/api/v1/admin/products?status=pending_review&page=1&limit=25` | Admin moderation queue |
| `POST` | `/api/v1/admin/products/:id/approve` | Admin; requires `{ "reason": "..." }` |
| `POST` | `/api/v1/admin/products/:id/reject` | Admin; requires `{ "reason": "..." }` |

Listing creation accepts `title`, `description`, `category` (department: `womens`, `mens`, `children`, or `accessories`), `subcategory` (such as `tops`, `skirts`, or `dresses`), optional `brand`, `size`, `condition` (`pristine`, `excellent`, `very_good`, or `good`), `pricePaise` (positive integer), up to five `images`, and optional positive integer `inventory` (defaults to one). Existing `imageUrls` arrays and a single `imageUrl` remain accepted and readable; API responses include normalized `images`, `imageUrls`, and first-image `imageUrl` fields. The authenticated image endpoint validates JPEG, PNG, and WebP signatures and limits each image to 5 MB. Seller Studio previews, removes, and reorders photos before upload; deleting a photo is blocked while any listing references it. In development, `IMAGE_STORAGE_PROVIDER=local` stores generated files in the server-owned `server/uploads/<seller-id>/` directory and returns an API image URL. That directory is ignored by Git and is for local development only; it is not durable hosting storage.

For production, configure Supabase Storage explicitly with `IMAGE_STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET`. Create a **public** bucket with that name; the service-role key stays in the backend environment and is never sent to the browser. Production startup rejects local storage or an incomplete/non-HTTPS Supabase configuration. The optional adapter uses the Supabase Storage HTTP API without adding a package dependency. As of December 2026, the [Supabase Free plan](https://supabase.com/docs/guides/platform/billing-on-supabase) includes 1 GB of file storage and 5 GB of egress; keep the project on the Free plan and do not enable paid upgrades/add-ons. Usage beyond Free-plan limits must not be handled by upgrading or enabling billing without approval. Free-tier capacity/availability is limited, so this is a no-cost option within its current quotas, not a production SLA.

Listing updates accept only images uploaded by that seller. When editing, unchanged photos are retained and removed, unreferenced uploads are cleaned up. The API does not accept client file paths. Editing an approved listing sends it back to `pending_review`; sellers cannot set moderation status or review fields. Admin approval and rejection both require a reason and record the reviewer and decision timestamp; rejection reasons remain available on the seller's listing. Signed-in users can update their account display name through `PATCH /api/v1/auth/profile`; this updates the current auth context without signing the user out.

The shop, homepage edit, and women's collection use the combined API listings and the original static catalog. If the API is unavailable, the collection view shows the original archive and provides a retry action. Product detail URLs for API listings use their MongoDB ids; static product routes continue working. The About page links to the `/seller` workspace, where users can sign in, see their application status, and approved sellers can submit and archive listings. New seller applications still go through the documented GOSH application process so the current seller terms can be presented before acceptance. The existing cart and wishlist remain browser-local conveniences and do not represent checkout or payment functionality.

The server records the configured `SELLER_AGREEMENT_VERSION` and acceptance time; callers cannot set the application status, user role, reviewer, or agreement version. Pending, approved, and suspended applications cannot be duplicated. Rejected applicants can submit a fresh application. Admin approval grants marketplace seller access only; it does not verify legal identity or replace any required identity, tax, or payment-provider checks. Do not launch applications until the actual agreement text for the configured version has been prepared and reviewed.

### Orders and inventory foundation

Order creation is available to authenticated buyer accounts. It accepts only product IDs, quantities, and optional selected sizes; all prices and totals are read from approved, available database listings. A request must include an `Idempotency-Key` header (8–128 letters, digits, `_`, `.`, or `-`). An order can contain one seller's products only. Item snapshots and paise totals are fixed at creation. Shipping, discount, and tax amounts are explicit and currently zero. Orders start with `paymentStatus: unpaid`; a Cashfree sandbox payment-attempt flow exists but remains disabled by default.

The local replica set described above supports multi-document transactions. A standalone MongoDB instance does not, and workflows requiring transactions fail closed on that topology. Transaction-dependent backend suites use a separate, dedicated Atlas replica-set URI in `MONGODB_TEST_URI`; they do not fall back to `MONGODB_URI`.

| Method | Endpoint | Access |
| --- | --- | --- |
| `POST` | `/api/v1/orders` | Buyer; requires `Idempotency-Key`; accepts `{ "items": [{ "productId": "...", "quantity": 1, "selectedSize": "M" }] }` |
| `GET` | `/api/v1/orders/mine?page=1&limit=25` | Buyer; own paginated order history |
| `GET` | `/api/v1/orders/mine/:id` | Buyer; own order detail |
| `GET` | `/api/v1/orders/seller?page=1&limit=25` | Approved seller; orders for their listings only |
| `PATCH` | `/api/v1/orders/seller/:id/status` | Owning approved seller; valid next fulfillment status only (`processing`, `shipped`, `delivered`) |
| `GET` | `/api/v1/orders/admin?page=1&limit=25&status=pending_fulfillment` | Admin; order oversight list |
| `PATCH` | `/api/v1/orders/admin/:id/status` | Admin; valid forward fulfillment transition with a required audit reason; cannot set payment status |

The storefront adds `/orders` and `/orders/:id` for buyer order history and detail. Seller Studio displays only that seller's orders and offers sequential fulfillment updates. Cart and wishlist data remain browser-local; do not treat them as committed orders. Payment initiation remains disabled by default.

Authentication uses `POST /api/v1/auth/login` with `email` and `password`. Login passwords are validated for presence and maximum length rather than reusing the registration minimum length. Validation failures distinguish missing email/password from invalid credentials. Successful login sets an HTTP-only, SameSite session cookie, and unsafe browser requests require the configured `CLIENT_ORIGIN`.

### Payment, refunds, and settlement reconciliation (sandbox only)

The provider assessment is in [`docs/PAYMENT_PROVIDER_ASSESSMENT.md`](docs/PAYMENT_PROVIDER_ASSESSMENT.md). Cashfree Easy Split remains conditional on merchant eligibility, legal review, seller KYC/onboarding, provider approval, and written confirmation of the permitted funds flow and settlement timing. The adapter uses sandbox endpoints only. `PAYMENTS_ENABLED=false` by default, and production configuration rejects enabling payment execution. Payment state changes require a valid raw-body webhook signature and matching provider confirmation.

New orders use the configurable `PLATFORM_FEE_PERCENT` rate (default 5%, bounded to 0-50%) on `itemSubtotalPaise - discountsPaise`, rounded to the nearest paise with exact half-paise ties rounded up. The buyer pays 0% marketplace commission. Each order snapshots the fee percentage and amount and the seller's net payout in integer paise; historical orders retain their original commission values, including records created under the previous 20% policy. Signed Cashfree refund webhooks are processed idempotently; transaction-wise settlement events are matched to captured payments, orders, and any existing payout ledger record. Those provider events do not mark payouts as transferred. There is no internal wallet or regulated escrow representation.

| Method | Endpoint | Access |
| --- | --- | --- |
| `POST` | `/api/v1/orders/:id/payment-attempts` | Buyer who owns the order; requires `Idempotency-Key`; sandbox adapter only, disabled unless explicitly configured |
| `GET` | `/api/v1/config/public` | Public; returns only the WhatsApp business contact (if configured) and platform fee percentage |
| `POST` | `/api/v1/admin/orders/:id/payment/verify-manual` | Admin; records a verified manual UPI reference and evidence for an active unpaid order |
| `POST` | `/api/v1/admin/orders/:id/payout/settle` | Admin; records a manual seller transfer only after paid, verified delivery and payout eligibility |
| `POST` | `/api/v1/admin/orders/:id/refunds` | Admin; requires `Idempotency-Key`; sandbox refund request only |
| `POST` | `/api/v1/payments/webhooks/cashfree` | Provider callback; raw-body HMAC signature required; only matches an existing payment attempt |

Payment states are separate from fulfillment (`unpaid`, `pending`, `authorized`, `paid`, `failed`, `expired`, `partially_refunded`, `refunded`). Automated payment execution remains disabled by default; an admin can record a manual UPI payment only after checking its reference and evidence, and an existing provider attempt blocks manual verification. Sellers cannot advance fulfillment until payment is verified. Manual payout settlement requires trusted delivery verification and records the transfer reference in the payout ledger; automated provider payouts remain disabled. The buyer's WhatsApp link is built from `PLATFORM_WHATSAPP_NUMBER`, which is optional and intentionally not set to a personal number in the repository. Tests use locally generated HMAC fixtures and mocked HTTP; they do not count as provider sandbox verification. Sandbox use requires `PAYMENTS_ENABLED=true`, `PAYMENT_PROVIDER=cashfree`, `CASHFREE_ENVIRONMENT=sandbox`, `CASHFREE_SANDBOX_ENABLED=true`, credentials, and `CASHFREE_NOTIFY_URL` in the server environment. Never expose provider credentials through `VITE_` variables.

### Delivery and seller settlement ledger

Sellers submit courier name, tracking ID and shipment date for paid orders. Shipment confirmation is not delivery proof and never initiates payout. Buyers may record a separate authenticated acknowledgement matched to the shipment tracking ID, but buyer acknowledgement is not trusted delivery verification and cannot make payout eligible. Trusted delivery may be verified only by a signature-valid courier webhook or an authorized admin using reliable evidence. Every acknowledgement, verification and shipment action has an audit history.

Payout eligibility requires confirmed payment, submitted shipment, independent delivery verification, no cancellation/refund/dispute, and the order's immutable fee and net-payout snapshots. A payout record is persisted uniquely per order and stores integer-paise product subtotal, fee, net earnings, status, idempotency key, provider details and timestamps. Manual UPI settlement is an explicit admin-recorded completed transfer with a required reference and evidence; it does not call an external API. Automated payout execution remains disabled, and only the test-only mock provider may simulate provider settlement.

Inventory reservations and order persistence run in a MongoDB transaction, with an expiry worker that reconciles pending Cashfree sandbox orders before releasing stock and an idempotent transaction-backed buyer cancellation path for eligible unpaid orders. The worker deliberately keeps reservations when provider state is ambiguous. Live sales remain disabled; production recovery, payment, refund, settlement, backup, monitoring, and operational procedures have not been verified as production-ready.

Unit-only suites use in-memory MongoDB instances and do not need a database URI. Run them explicitly:

```powershell
npm --prefix server run test -- test/auth.test.ts test/admin.test.ts test/frontend-api.test.ts test/testDatabase.test.ts test/env.test.ts test/workerHealth.test.ts
```

### Atlas transaction test workflow

Transaction tests require a dedicated MongoDB Atlas test database. They do not fall back to `MONGODB_URI` and do not use MongoDB Memory Server.

Set `MONGODB_TEST_URI` in `server/.env` with an Atlas SRV URI whose database name is exactly `gosh_marketplace_test`. Never place credentials in source control or commit `server/.env`.

Run only the transaction-dependent suite:

```powershell
npm --prefix server run test:transactions
```

The command validates the Atlas URI, exact test database name, replica-set topology, transaction-capable wire version, commit/rollback behavior, order and inventory transactions, settlement flows, and test-database isolation. Configure `MONGODB_TEST_URI` only for an Atlas cluster/database dedicated to tests; the suite never falls back to `MONGODB_URI`. Do not run the full suite until this URI validates and the test cluster is reachable.

### Provision the first administrator

There is no public admin-registration endpoint. A trusted operator must build the server, set `ADMIN_NAME`, `ADMIN_EMAIL`, and a unique `ADMIN_PASSWORD` of at least 16 characters in the server process environment, then run the confirmed one-time command below. The script refuses to run without `--confirm`, refuses an existing admin account, and never prints credentials. Keep the password out of source files and shell history; use an approved secret manager or secure prompt, and clear the temporary environment values immediately afterward.

```powershell
npm --prefix server run build
$env:ADMIN_NAME = 'Marketplace Administrator'
$env:ADMIN_EMAIL = 'admin@example.com'
$securePassword = Read-Host 'Initial admin password (16+ characters)' -AsSecureString
$env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $securePassword).Password
npm --prefix server run admin:provision -- --confirm
Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD
```

Use the real operator email and a unique password at execution time. The sample values above are examples only. The command uses `MONGODB_URI` from `server/.env` and must be run by a trusted operator with access to that environment.

### Change the administrator credentials

After the first administrator has been created, update it through the confirmed server-side command. It verifies the current password before changing the name, email, or password, rejects an email already used by another account, and invalidates existing sessions.

```powershell
npm --prefix server run build
$secureCurrentPassword = Read-Host 'Current admin password' -AsSecureString
$env:ADMIN_CURRENT_PASSWORD = [System.Net.NetworkCredential]::new('', $secureCurrentPassword).Password
$env:ADMIN_NEW_NAME = 'Marketplace Administrator'
$env:ADMIN_NEW_EMAIL = 'new-admin@example.com'
$secureNewPassword = Read-Host 'New admin password (16+ characters)' -AsSecureString
$env:ADMIN_NEW_PASSWORD = [System.Net.NetworkCredential]::new('', $secureNewPassword).Password
npm --prefix server run admin:update -- --confirm
Remove-Item Env:ADMIN_CURRENT_PASSWORD, Env:ADMIN_NEW_NAME, Env:ADMIN_NEW_EMAIL, Env:ADMIN_NEW_PASSWORD
```

Omit any `ADMIN_NEW_*` variable that you do not want to change. All three can be changed together. Never put passwords directly in source files or shell history.

To replace the administrator with an existing account, set `ADMIN_REPLACE_EXISTING=true`. This promotes that account to admin and demotes the current administrator to buyer in one replica-set transaction. It requires confirmation and the current administrator password.

### Operations and account lifecycle

Email verification, password recovery, and self-service account closure are implemented under `/api/v1/auth`; closure is blocked while qualifying orders, payouts, adjustments, or seller listings remain unresolved. The [account lifecycle requirements](docs/ACCOUNT_LIFECYCLE_REQUIREMENTS.md) document the policy and retention requirements. The [backup and restore runbook](docs/BACKUP_RESTORE_RUNBOOK.md) describes an administrator-run encrypted logical backup and isolated restore drill. It has not been executed against production; approve storage, retention, RPO/RTO and access controls before relying on it. See the [production readiness audit](docs/PRODUCTION_READINESS_AUDIT.md) for deployment, monitoring and financial limitations.

`/api/v1/health` is liveness. `/api/v1/health/ready` requires a reachable transaction-capable replica set and a recent successful inventory recovery worker run. Neither endpoint replaces deployment-level alerting or a restore drill.

### Local browser acceptance tests

Install dependencies with `npm install`, install Microsoft Edge locally, then run `npm run test:e2e`. This builds the backend, starts Vite and an API process on loopback, and tests against a fresh MongoDB Memory Server replica set. The API refuses to start unless Playwright sets its explicit test-only guard, overrides the database URI before loading server configuration, seeds isolated fixture accounts/listings, and hard-sets payments to disabled. Stopping the test run discards the database and fixtures. No `.env` file or production service is read or written. The workflow requires a working local MongoDB Memory Server binary; Edge is selected via Playwright's `msedge` channel.

Screenshots are written to the ignored `test-results/screenshots` directory at 1440, 1280, 768 and 390 CSS pixels. Browser tests include basic DOM/keyboard assertions and representative contrast checks; they are not a complete accessibility audit or a substitute for manual assistive-technology review.

Run `npm run lint`, `npm --prefix server run build`, `npm --prefix server test`, and `npm run build` for type, test, and production-bundle checks. The frontend production build may use Vite's default `dist` directory. Set `COOKIE_SECURE=true`, configure `CLIENT_ORIGIN` and `VITE_API_BASE_URL` for the deployed origins, configure a production image-storage provider, and serve both apps over HTTPS before production use.
