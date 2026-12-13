# Security and privacy notes

**Application:** Shayan Barber Booking 1.0.0  
**Last reviewed:** 13 December 2026  
**Scope:** current GitHub Pages, Cloudflare Worker, D1 and native Android manager implementation

This document describes source-level controls and known operational risks. It is not an independent penetration test, a legal opinion or a guarantee that every account and deployment is configured safely.

## Production trust boundaries

1. GitHub Pages serves the public customer site and owner workspace.
2. The browser calls the public Cloudflare Worker API at `salon-booking.pooyagame141.workers.dev`.
3. The Worker validates public booking requests and authenticates owner routes.
4. Cloudflare D1 stores appointments, customer booking credentials (hashes), manager sessions (hashes), audit/security records and operational configuration.
5. Firebase Cloud Messaging delivers manager push notifications using a Cloudflare Worker secret.
6. The native Android manager calls the same Worker API.

The previous Apps Script iframe relay and Google Sheets database are not in the active request path after PR #9 was merged on 13 December 2026. GitHub Pages remains public because customers need to book without signing in.

## Information requiring protection

- Customer name, phone number and optional note.
- Appointment details and booking reference.
- Hashed one-time customer-management credentials.
- Manager password verifier, opaque session hashes and login challenges.
- Push subscription tokens and service-account credentials.
- Owner audit history and request-rate metadata.

Customer name, phone, note and booking details are stored as fields in D1. The application protects access through the Worker authorization and validation layer; it does not currently implement per-field application-level encryption for these salon fields. D1's provider-managed backup/Time Travel behavior also applies. Do not claim that these fields are end-to-end encrypted.

## Implemented safeguards

- Manager authentication uses one-time challenge/proof flow. PBKDF2 derivation is performed by the trusted browser/native client; the Worker verifies the SCRAM-style HMAC proof.
- Stored manager password values are verifiers, not plaintext passwords. The server does not perform the expensive PBKDF2 derivation during login.
- Login challenges are one-time, hashed at rest and short-lived. Replays are rejected.
- Browser cookies are HttpOnly, Secure and SameSite=Strict; native sessions use opaque random identifiers. Only SHA-256 hashes of session identifiers are stored.
- Manager sessions are limited to seven days.
- Owner routes require a live active manager session, except the limited first-owner bootstrap route.
- The browser origin is restricted to the existing GitHub Pages origin; CORS does not grant arbitrary origins.
- Same-origin checks and native opaque-session checks protect state-changing routes.
- HMAC-keyed IP rate-limit buckets protect admin and public API scopes; raw IP addresses are not stored in the rate-limit table.
- Customer lookup/cancel requires the booking reference and the one-time customer management credential; the stored credential is hashed.
- D1 constraints, overlap triggers, idempotency and transactional writes prevent duplicate/overlapping bookings.
- Security headers include CSP, HSTS on HTTPS, no-sniff, frame denial, no-referrer and a restrictive Permissions-Policy.
- Secrets are supplied through Worker secret bindings and GitHub Actions secrets, not committed to source.

## Seven-day retention

An hourly UTC Cron Trigger purges eligible records from active D1: bookings seven days after appointment end (or seven days after cancellation for cancelled future appointments), old time blocks, audit entries, expired sessions, expired/consumed login challenges and expired rate limits. Foreign-key cascades remove related booking status events and idempotency rows. Upcoming appointments and operational configuration are preserved.

D1 Free Time Travel is always enabled for seven days. A deleted D1 row may remain recoverable from provider-managed history for up to a further seven days. The retention job controls the live database; it cannot erase that provider recovery history immediately. A restore may also reintroduce records that were previously deleted.

## Remaining risks and limitations

| Area | Current position |
|---|---|
| Independent penetration test | Not performed |
| Per-field application-level encryption of customer booking data | Not implemented; customer fields are protected by authenticated Worker access and provider-managed storage controls, not end-to-end encryption |
| D1 Time Travel history | Seven-day restore window on Free; may retain deleted versions beyond active-database purge |
| Cloudflare Free quota exhaustion | D1 operations can fail until reset; scheduled cleanup may be delayed |
| Legal retention and privacy notice | Salon owner must confirm applicable jurisdiction and required records |
| Account security, MFA, secret rotation and collaborator access | Must be reviewed in the Cloudflare/Firebase/GitHub account consoles |
| Production restore drill | Not yet recorded |
| Physical Android acceptance | Must be completed on the owner's installed device |

The public booking API must remain publicly reachable. Security relies on strict public-input validation, rate limiting, limited public responses and strong authorization around owner-only data.

## Verification

The repository includes unit, migration, authentication, browser, owner-dashboard and Android source-contract checks. These are regression tests, not a substitute for an independent security assessment, review of Cloudflare account access or a verified backup/restore exercise.

For data lifecycle details, see [Privacy and data operations](./PRIVACY-OPERATIONS.md). For production deployment, see [Deployment](./DEPLOYMENT.md).
