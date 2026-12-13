# Privacy and data operations

This guide describes the data currently handled by the live booking system. It is an operational reference, not legal advice. The salon owner remains responsible for confirming the applicable privacy notice, business jurisdiction, contact details and legal basis.

## Where data is stored

The live production API is the Cloudflare Worker `salon-booking` and its D1 database `salon-booking`. GitHub Pages serves the public website and owner workspace; it does not store appointment records. Firebase Cloud Messaging is used for manager push delivery.

The old Apps Script/Google Sheets relay and its deployment files remain in the repository for historical reference. They are not the active data path for the current website or Android manager.

## Data categories

| Information | Purpose | Live storage |
|---|---|---|
| Customer name, phone and optional note | Identify and manage the appointment | D1 `bookings` |
| Service, date, time, duration and status | Run the schedule and appointment workflow | D1 `bookings` |
| Booking reference and hashed customer management credential | Customer lookup/cancellation | D1 `bookings`; only the credential hash is stored |
| Owner username and password verifier | Manager authentication | D1 `admin_users`; password verifier, not plaintext password |
| Opaque owner session identifiers | Keep the manager signed in | D1 `admin_sessions`; only SHA-256 digests are stored |
| Login challenges and rate-limit buckets | Prevent replay and abuse | D1 short-lived operational tables |
| Booking status history and owner audit events | Operational accountability | D1 `booking_status_events` and `admin_audit_log` |
| Manager push registration | Deliver manager notifications | D1 `push_subscriptions`; token is operational configuration |
| Service catalog, opening hours and schedule settings | Operate the salon | D1 configuration tables |

The public booking API returns only the information needed to book or manage an appointment. Customer lookup and cancellation require a booking reference plus the one-time management credential. The customer-facing response does not return the customer's name or phone number.

## Seven-day primary-database retention

A Cloudflare Cron Trigger runs hourly (UTC) and removes the following from the active D1 database:

- **Bookings and customer details:** seven days after the scheduled appointment end. A future appointment is never purged just because it was created more than seven days ago.
- **Cancelled future bookings:** seven days after cancellation, based on the booking's `updated_at` timestamp.
- **Booking status events and idempotency rows:** deleted automatically through the existing foreign-key cascade when a booking is removed.
- **Past time blocks:** seven days after the blocked period ends.
- **Owner audit entries:** seven days after the event timestamp.
- **Admin sessions:** maximum seven-day lifetime; expired sessions are purged.
- **Login challenges and rate-limit buckets:** removed when expired; consumed login challenges are retained only briefly for replay protection.

The following records are operational configuration rather than appointment history and are not automatically deleted by this policy: service catalog, opening hours, schedule exceptions, salon settings, active admin accounts and active push subscriptions. A push token is removed through the relevant device/session management flow when a manager device is unregistered or its token is invalidated.

The hourly trigger means the active database deletion occurs at the first successful cleanup run after a record becomes eligible. Cloudflare Free D1 daily read/write quota exhaustion can delay cleanup until the quota resets; the application does not upgrade the account automatically.

## Important D1 backup limitation

Cloudflare D1 Free includes Time Travel point-in-time recovery for the last seven days, and Time Travel is always enabled. A record deleted from the active database can therefore remain recoverable from Cloudflare's provider-managed recovery history for up to a further seven days. The application does not control or shorten that recovery window. This policy means **seven-day retention in the active application database**, not guaranteed irreversible erasure from every Cloudflare backup at the exact seven-day boundary.

The owner should not promise customers a shorter total deletion window than Cloudflare's recovery behavior allows. See Cloudflare's [D1 Time Travel documentation](https://developers.cloudflare.com/d1/reference/time-travel/).

## Data minimisation and security

- Customer booking notes are optional.
- Customer management credentials are returned once; only their hash is stored.
- Manager passwords are never stored as plaintext; the Worker stores a PBKDF2/SCRAM-style verifier.
- Browser and Android sessions use opaque identifiers; only hashes are persisted.
- Public responses do not expose customer contact fields.
- Audit details should contain action context only, never customer notes, phone numbers, passwords, session IDs, bootstrap tokens or push credentials.
- Do not commit customer records, D1 exports, tokens, service-account keys or screenshots to GitHub.
- Keep the Cloudflare account secured with strong account authentication and least-privilege team/API-token permissions.

## Backups and exports

D1 Time Travel is provider-managed point-in-time recovery, not a long-term customer-record archive. Do not export customer data to GitHub or public storage. Any owner-requested export must be encrypted, access-controlled, purpose-limited and deleted when no longer needed. Record the operator, date, purpose and checksum without recording customer details.

## Customer data requests

Verify the requester's identity and exact appointment before viewing, exporting, correcting or deleting any record. Share only the fields needed to answer the request, and use an owner-controlled location. Follow the salon's approved process for recording the request.

## Operational caveats

- The public booking endpoint must remain reachable for anonymous customers; owner routes must remain authenticated.
- A Worker code rollback does not restore D1 records that a scheduled cleanup already deleted.
- D1 Time Travel may permit restoration of a pre-deletion database state during its seven-day recovery window. A restore can reintroduce records that the application had purged.
- This retention configuration is not legal advice. The salon owner must confirm whether any tax, consumer, accounting or dispute requirements require a different period before the policy is used as the public privacy statement.
