# Project state

## At a glance

- **Product:** Shayan Barber Booking
- **Repository:** [pooya-labs/salon-booking](https://github.com/pooya-labs/salon-booking)
- **Migration PR:** [#9 — Cloudflare native runtime](https://github.com/pooya-labs/salon-booking/pull/9)
- **Public website:** https://pooya-labs.github.io/salon-booking/
- **Owner workspace:** https://pooya-labs.github.io/salon-booking/?admin=1
- **Target API:** https://salon-booking.pooyagame141.workers.dev
- **Project creator:** Pooya Goodarzi

## Migration status — 13 December 2026

The Cloudflare-native implementation is staged on branch `cloudflare-native-runtime` in PR #9. It has not yet been merged or promoted to the live website. The existing Pages URL and `main` branch have not been switched.

The target runtime uses GitHub Pages for the existing public URL, Cloudflare Workers for API/business logic, Cloudflare D1 for data, and the existing Firebase project for manager push notifications. The browser and Android app are being moved away from the Apps Script iframe/POST relay to direct Worker API requests.

The current D1 database is intentionally a clean start. No historical Google Sheets or older D1 business records are imported. It has the runtime migration for time blocks, push subscriptions and notification settings, and default scheduling values with timezone `unset`. The first owner setup must create the manager account, configure timezone, add services and opening hours.

## Completed in the migration branch

- Web API client points to the existing Cloudflare Worker while preserving the GitHub Pages URL.
- Native Android API client points directly to the Worker; application ID and Firebase registration remain unchanged.
- Worker supports opaque browser/Android session identifiers and restricted CORS for the existing Pages origin.
- Manager API additions cover daily schedule, manual appointments, deleting appointments, time blocks, push subscriptions and notification settings.
- Booking availability accounts for manually blocked periods.
- FCM HTTP v1 sender is implemented using the `FCM_SERVICE_ACCOUNT_JSON` Worker secret.
- D1 migration `0011_cloudflare_runtime.sql` creates the notification and time-block tables.

## Remaining release requirements

1. Complete Linux/Windows CI and Android source-contract/Gradle checks.
2. Add GitHub Actions secret `CLOUDFLARE_API_TOKEN` with Workers Scripts Write and D1 Edit permissions.
3. Add Cloudflare Worker secrets `ADMIN_BOOTSTRAP_TOKEN` and `FCM_SERVICE_ACCOUNT_JSON`.
4. Deploy the Worker before publishing the new Pages frontend.
5. Create the first manager, configure the salon and verify web/PWA plus Android push delivery.
6. Check the Android signing certificate before replacing an installed v1.2.0 APK. A signature mismatch requires uninstall/reinstall unless a matching persistent signing key is supplied.

## Current live service

Until PR #9 is merged and the deployment workflow succeeds, the public site remains on the previous production setup. Do not treat the Cloudflare migration branch as live until the Worker deployment, Pages deployment and notification smoke test have passed.
