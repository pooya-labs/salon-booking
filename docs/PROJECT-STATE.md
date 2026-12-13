# Project state

## Current production architecture — 13 December 2026

- **Repository:** `pooya-labs/salon-booking`
- **Website:** https://pooya-labs.github.io/salon-booking/
- **Owner workspace:** https://pooya-labs.github.io/salon-booking/?admin=1
- **API Worker:** `salon-booking` at https://salon-booking.pooyagame141.workers.dev
- **Database:** Cloudflare D1 `salon-booking`, database ID `646e31ad-82c9-45bf-8afc-ed6e6b81e025`
- **Push delivery:** Firebase Cloud Messaging HTTP v1
- **Native manager:** Shayan Barber Studio Android app, direct Worker API client

PR #9 was merged into `main` on 13 December 2026. The Pages frontend, Worker API and D1 database are the active production path. The old Apps Script iframe relay and Google Sheets backend are historical and are not called by the current web or Android clients.

## Current backend responsibilities

- Public booking, availability, lookup and cancellation.
- Owner challenge/proof authentication, opaque hashed sessions and owner-only management APIs.
- Services, working hours, exceptions, time blocks and bookings in D1.
- Hashed customer booking-management credentials and idempotent booking submissions.
- HMAC-keyed rate-limit buckets for public and owner API scopes.
- Firebase Cloud Messaging HTTP v1 delivery from the Worker.
- D1 audit log for owner-side changes.

The public Pages URL is intentionally unchanged. The Cloudflare Worker has a D1 binding and an Assets binding; the Android client uses the same Worker API.

## Seven-day retention — deployed 13 December 2026

Merged commit: `66e68938c076550ece366dd5bf8d17d6a1041523`. Cloudflare Worker Cron `0 * * * *` is registered and the additive D1 migration `0014_seven_day_retention.sql` was applied successfully.

- Booking/customer records are scheduled for deletion from the live D1 database seven days after appointment end. Future bookings are not deleted.
- A cancelled future booking expires seven days after cancellation.
- Past time blocks, audit history, expired sessions, consumed/expired login challenges and expired rate-limit buckets are purged.
- Owner sessions are limited to seven days.
- Service catalog, opening hours, schedule exceptions, salon settings, admin accounts and active push subscriptions are operational configuration and are retained.
- Cleanup runs hourly via a Cloudflare Cron Trigger (UTC), verified on the live Worker.
- Existing customer data is not read or deleted manually during implementation; a read-only aggregate preview of eligible rows is required before production rollout.

**Important Cloudflare limitation:** D1 Free Time Travel is always on and supports point-in-time restore for the last seven days. Deleting a record from active D1 does not immediately remove its prior versions from provider-managed recovery history. Do not describe this as irreversible erasure at the exact seven-day mark.

## Bootstrap-secret cleanup

An aggregate-only D1 check confirmed one admin user exists. The live Worker `ADMIN_BOOTSTRAP_TOKEN` secret was removed after first-owner setup; `SESSION_SECRET` and `FCM_SERVICE_ACCOUNT_JSON` remain configured. The secret values were not read. The bootstrap endpoint is now fail-closed while the secret is absent.

## Security work

Existing protections include owner challenge/proof authentication (PBKDF2 proof derivation on the client; the Worker verifies a SCRAM-style HMAC proof), one-time challenge nonces, hashed/opaque session identifiers, owner-session expiry, same-origin checks, restricted CORS for the GitHub Pages origin, HMAC-keyed rate limits, customer booking token hashes, idempotency, D1 constraints/triggers and HTTP security headers.

The new retention branch reduces owner-session lifetime to seven days and adds scheduled cleanup for old operational data. It does not constitute an independent penetration test. The customer-facing booking API must remain publicly reachable for anonymous bookings; owner APIs remain authenticated.

## Release and verification gates

1. Run Linux and Windows repository CI, including lint, unit, migration, typecheck/build, browser and owner-dashboard browser tests.
2. Run an additional Worker retention test against a local test database and verify the hourly Cron configuration.
3. Review D1 schema/index/query behavior and Cloudflare Free quotas; no paid services or automatic billing upgrades.
4. Pre-deployment aggregate-only preview showed zero eligible booking deletions and two future bookings preserved; no customer fields were read.
5. Worker and additive D1 migration are deployed; Cron registration is verified. Complete a no-PII post-deploy health check.
6. Confirm current website booking, customer lookup/cancel, owner login, manager API and push delivery remain unchanged.
7. Keep a rollback plan for Worker code. Worker rollback does not roll back D1 data deleted by a prior Cron run.

## Operational references

- [Deployment](./DEPLOYMENT.md)
- [Privacy and data operations](./PRIVACY-OPERATIONS.md)
- [Security and privacy notes](./SECURITY-THREAT-MODEL.md)
- [Admin guide](./ADMIN.md)
- [API reference](./API.md)
