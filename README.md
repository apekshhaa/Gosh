# GOSH — Second-Hand Marketplace

GOSH is an editorial resale marketplace for second-hand clothing and accessories. The project lives in [`SecondHand/`](SecondHand/); its README covers the product, local development, tests, and current operational boundaries.

## Architecture

- **Storefront:** React, TypeScript, and Vite.
- **API:** Node.js, Express, and TypeScript in `SecondHand/server/`.
- **Data:** Mongoose with MongoDB. Hosted environments target MongoDB Atlas; development can use a local replica set, and browser E2E tests use an isolated in-memory replica set.
- **Verification:** TypeScript lint/build checks, backend Vitest suites, and Playwright browser tests.

## Getting started

See the [SecondHand setup guide](SecondHand/README.md#local-development-and-marketplace-foundation) for prerequisites, local MongoDB setup, environment configuration, and run commands.

## Zero-cost development

Keep development and tests on local/open-source tools or explicitly free tiers within their published limits. Do not enable paid plans, subscriptions, billable APIs, or live payments without explicit approval. Payment execution is disabled by default; Cashfree is sandbox-only, and email uses the console transport by default. Never commit `.env` files, credentials, or seller uploads.
