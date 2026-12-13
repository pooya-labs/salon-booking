# Salon Booking — Release 1.0.0

Version 1.0.0 is the first completed release of the booking system for Shayan Barber Studio. The salon owner reviewed the live setup and confirmed the main customer and management flows on 5 November 2026.

**Release:** [v1.0.0](https://github.com/pooya-labs/salon-booking/releases/tag/v1.0.0)  
**Release date:** 5 November 2026  
**Default branch:** main  
**Live site:** https://pooya-labs.github.io/salon-booking/  
**Owner workspace:** https://pooya-labs.github.io/salon-booking/?admin=1  
**Apps Script source version:** 1.5.5 in repository; live Web App deployment update is still required for native Android  
**Product version:** 1.0.0

## Release status

**Released**

The first release is complete and in use. The project is in maintenance mode; there is no active feature roadmap for the 1.0 line. Work should be limited to verified defects, security fixes and compatibility updates.

## What shipped

### Customer website
- [x] Shayan Barber Studio identity and owner-provided brand assets.
- [x] Responsive Persian RTL layout for desktop and mobile.
- [x] Service catalogue with descriptions, prices and durations.
- [x] Jalali date display with the salon timezone set to Asia/Tehran.
- [x] Availability based on working hours, breaks, existing bookings and schedule exceptions.
- [x] Booking review, customer details and a confirmation reference.
- [x] Customer lookup and cancellation using a one-time management credential.
- [x] Loading, validation, success and error states across the booking flow.

### Booking and schedule
- [x] Server-side availability calculation.
- [x] Conflict checks when a booking is submitted, including concurrent requests.
- [x] Safe retries for booking requests.
- [x] Owner-managed services, duration, price and public visibility.
- [x] Weekly opening intervals, breaks and date-specific schedule changes.
- [x] Daily calendar for bookings, free slots and manually blocked periods.
- [x] Time blocks for bookings made outside the website, without creating dummy customer records.

### Owner workspace
- [x] First-owner setup, sign-in and sign-out.
- [x] Persistent owner sessions with a rolling 30-day lifetime.
- [x] Booking list, date navigation and status filters.
- [x] Booking status management and deletion with confirmation.
- [x] Service editor and schedule settings.
- [x] Audit history for management actions.
- [x] Notification settings and registered manager devices.

### Notifications and operations
- [x] Firebase Cloud Messaging for registered manager browsers and PWAs.
- [x] Optional email alerts, disabled by default.
- [x] Private Google Sheets storage under the deploying owner's account.
- [x] Deployment and owner-operation guides.
- [x] Privacy, data-retention and security notes.

## Production architecture

The live version uses:

- **GitHub Pages** for the public website and owner workspace.
- **Google Apps Script** for the API and booking logic.
- **Google Sheets** for the private application database.
- **Firebase Cloud Messaging** for manager push notifications.
- **MailApp** only when the owner turns on email alerts.

The frontend reaches Apps Script through a hidden iframe bridge. Apps Script runs as the deploying owner and accesses the spreadsheet owned by that account.

Cloudflare Workers and D1 are not part of the live request path. Their source and migration files remain in the repository as legacy recovery material. The project does not copy D1 data into Sheets automatically.

## Release checks

The release was built and verified through GitHub Actions:

| Check | Result | Run |
|---|---|---|
| Linux CI: lint, unit tests, migrations, build and browser checks | Passed | [42086718663](https://github.com/pooya-labs/salon-booking/actions/runs/42086718663) |
| Windows browser and responsive checks | Passed | [42086718663](https://github.com/pooya-labs/salon-booking/actions/runs/42086718663) |
| GitHub Pages deployment | Passed | [42086718821](https://github.com/pooya-labs/salon-booking/actions/runs/42086718821) |
| Read-only Apps Script relay smoke check | Passed | [42086718821](https://github.com/pooya-labs/salon-booking/actions/runs/42086718821) |
| Owner's operational acceptance | Confirmed | 5 November 2026 |

The read-only relay check verifies that the published site can reach the configured Apps Script bridge and read the expected public configuration. It does not create bookings or change customer records.

The latest Pages run on the current main line also completed its build, deployment and read-only relay check successfully: [run 42395770865](https://github.com/pooya-labs/salon-booking/actions/runs/42395770865).

Automated mobile coverage uses browser viewport and touch-context simulation. It is not a certification on every physical phone. The salon owner separately checked the live customer and management flows.

## Not part of version 1.0.0

These ideas can be considered later, but they were not needed to deliver the first release:

- SMS reminders or paid messaging services.
- WhatsApp automation beyond ordinary user-initiated links.
- Multiple barbers, chairs or branches.
- Business analytics and additional languages.
- Further PWA improvements.
- An independent security assessment.
- A scheduled production backup-restore and rollback exercise.

No independent penetration test or destructive production restore drill is claimed as completed.

## Native Android manager — version 1.1.0

The native Android manager implementation is feature-complete on the feature branch. It is a companion owner app; the customer booking website, Apps Script deployment, Google Sheets database and Firebase project remain the existing production services.

### Implemented
- [x] Kotlin and Jetpack Compose Android app with Persian RTL interface.
- [x] Persistent System / Light / Dark appearance modes with an engineered off-white, ink and teal light palette.
- [x] Adaptive status/navigation bars and theme-aware surfaces across login, dashboard, calendar, cards and dialogs.
- [x] Animated login, floating navigation and restrained screen transitions.
- [x] Notification delivery files verified unchanged against main during the UX redesign.
- [x] Merge the day/night UX redesign through [PR #8](https://github.com/pooya-labs/salon-booking/pull/8) (`619c044c0b8c473fbc02b51829746f72f15a4db4`).
- [ ] Run the final Android verification and physical-device smoke test for both themes and notifications after the owner finishes the remaining changes.
- [x] Premium Pooya Labs branding, launcher icon and notification large icon.
- [x] Graphical weekly calendar, daily timeline, booking indicators and Jalali manual time-block entry.
- [x] Existing owner workflows: bookings, manual bookings, services, weekly hours, exceptions, booking rules and notification settings.
- [x] AES-GCM encrypted credential storage backed by Android Keystore and biometric quick sign-in.
- [x] Native Firebase Cloud Messaging, notification channel, reboot token reconciliation and WorkManager retry.
- [x] Jalali date handling while preserving Gregorian ISO dates in the backend API.
- [x] Regression tests for calendar/date handling, icon layout, notification artwork and Android/API contracts.

### Latest automated verification — 10 November 2026
- [x] Firebase-configured Android build, source-contract tests, Kotlin unit tests and APK artifact upload: [run 42820405938](https://github.com/pooya-labs/salon-booking/actions/runs/42820405938).
- [x] Repository CI on Linux and Windows: [run 42820405870](https://github.com/pooya-labs/salon-booking/actions/runs/42820405870).
- [x] Debug APK artifact uploaded as `salon-manager-android-debug` (artifact ID `13766596540`).

### Release gate
Version [v1.1.0](https://github.com/pooya-labs/salon-booking/releases/tag/v1.1.0) is published as a GitHub prerelease with the owner-tested debug-signed APK. [Direct APK download](https://github.com/pooya-labs/salon-booking/releases/download/v1.1.0/app-debug.apk). It is complete for the current direct-install use case. A stable production-signed distribution is a separate optional future milestone:
- [x] Owner confirmed installation and launch of the latest APK on the target phone.
- [x] Merge PR #6 into main.
- [x] Publish GitHub prerelease v1.1.0 with Firebase-configured APK.
- [ ] Optional: configure a dedicated release keystore and publish a stable signed APK/AAB.

Earlier physical-device checks confirmed FCM delivery in foreground, after dismissing the app from Recents, and after reboot. The latest visual and biometric changes still need a final device smoke test. Until then, describe the Android app as implementation-complete and awaiting release acceptance, not as a stable production release.

## Maintenance policy

Keep the existing Pages site, Apps Script deployment, private spreadsheet, Firebase project and web app address in place.

A maintenance change should:
1. Start from a reproducible issue or a clearly identified security/compatibility need.
2. Avoid changing the live data model or deployment settings unless required.
3. Pass the relevant automated checks.
4. Update the related guide and this release record.
5. Be published only after the Pages workflow and the read-only relay check succeed.

Do not re-enable the old Worker/D1 path during routine maintenance.

## Handoff

For the next person working on the repository:

- Read README.md for the project overview and local commands.
- Read docs/PROJECT-STATE.md before changing deployment or production configuration.
- Read docs/ADMIN.md for owner operations.
- Read docs/GITHUB-PAGES-RELAY.md before touching Apps Script.
- Keep customer records, bootstrap tokens, private spreadsheet exports and service credentials out of GitHub.


## Android manager 1.2.0 — release candidate

- [x] Set Android app display name and biometric prompt to **Shayan Barber Studio**.
- [x] Keep application ID unchanged for Firebase and install continuity.
- [x] Persistent System / Light / Dark themes with adaptive Android system bars.
- [x] Modern login/navigation motion and Material 3 day/night palettes.
- [x] Verify notification delivery source files remain unchanged.
- [x] Firebase-configured Android source-contract tests, Kotlin unit tests and APK assembly passed: [run 42863648949](https://github.com/pooya-labs/salon-booking/actions/runs/42863648949).
- [x] Linux and Windows repository CI, including responsive/RTL and owner-dashboard browser QA, passed: [run 42863648998](https://github.com/pooya-labs/salon-booking/actions/runs/42863648998).
- [ ] Physical-device acceptance of both themes, biometric login, calendar and existing notification delivery.
- [x] Publish the v1.2.0 debug-signed GitHub prerelease for owner validation: [release](https://github.com/pooya-labs/salon-booking/releases/tag/v1.2.0) · [APK](https://github.com/pooya-labs/salon-booking/releases/download/v1.2.0/app-debug.apk).

## Android 1.2.0 — refreshed owner-validation APK (10 November 2026)

The existing v1.2.0 prerelease asset was rebuilt and replaced after the owner requested a pure-black background behind the mint Pooya monogram on the startup/loading screen. This is a narrowly scoped contrast correction; the mark, loading animation, notification implementation, Firebase configuration, Apps Script API and booking data path remain unchanged.

- [x] Change only the startup logo tile to pure black (`#000000`).
- [x] Add a regression test that asserts the black logo tile remains in the startup loading surface.
- [x] Firebase-configured Android build, source-contract tests, Kotlin unit tests and APK assembly passed.
- [x] Publish/replace `app-debug.apk` in the existing [v1.2.0 GitHub prerelease](https://github.com/pooya-labs/salon-booking/releases/tag/v1.2.0).
- [x] Release workflow completed successfully: [run 42867684705](https://github.com/pooya-labs/salon-booking/actions/runs/42867684705).
- [x] Direct download: [Shayan Barber Studio 1.2.0 APK](https://github.com/pooya-labs/salon-booking/releases/download/v1.2.0/app-debug.apk) (22,279,497 bytes; refreshed 10 November 2026).
- [ ] Owner installs this exact updated APK and verifies startup logo, System / Light / Dark themes, biometric sign-in, calendar interactions and existing FCM notification delivery.

The APK is still a Firebase-configured debug-signed owner-validation build. Production signing and Play Store distribution are not included. The website remains version 1.0.0; Android app version 1.2.0 is tracked separately.


## Production security and seven-day retention — 13 December 2026

- [x] Verified PR #9 is merged into main and Cloudflare Worker/D1 are the active website and Android API/data path; Apps Script/Sheets are historical only.
- [x] Created branch `security-seven-day-retention` from current main.
- [x] Added indexed D1 retention migration `0014_seven_day_retention.sql`.
- [x] Added hourly UTC Worker Cron cleanup for bookings after appointment end + 7 days, or cancelled future bookings after cancellation + 7 days; upcoming appointments remain untouched.
- [x] Added cleanup of expired sessions, login challenges, rate-limit buckets, old audit entries and past time blocks; booking child event/idempotency rows cascade.
- [x] Reduced manager session lifetime from 30 days to 7 days.
- [x] Added migration-level retention tests for future/recent booking preservation, cancelled future booking expiry, cascade deletion and transient table cleanup.
- [x] Updated privacy, threat-model, deployment and project-state documents to reflect active Cloudflare runtime and the retention policy.
- [x] Linux/build, Windows visual and Android CI checks passed for PR #14.
- [ ] Preview production deletion candidates using aggregate counts only, without selecting customer names, phone numbers or notes.
- [x] PR #14 merged as `66e68938c076550ece366dd5bf8d17d6a1041523`; CI passed on Linux/build, Windows visual and Android checks. Deployment workflow successfully applied migration 0014 and deployed Pages/Worker.
- [x] Live Cloudflare API confirms hourly Cron `0 * * * *` and all five retention indexes are present.
- [x] Aggregate-only pre-deployment preview: 0 eligible bookings, 2 future bookings preserved, 0 eligible past time blocks/audit entries/sessions; 1 expired challenge and 9 expired rate-limit rows. No customer fields were read.
- [ ] Verify owner login, anonymous booking/lookup/cancel, Android manager API and push delivery remain functional.
- [ ] Confirm backup/restore requirements with the owner before describing this as complete erasure.

**Retention limitation:** Cloudflare D1 Free Time Travel is always on for seven days. This implementation deletes data from active D1 after the defined period; D1's provider-managed recovery history may retain earlier versions for up to a further seven days.


### Production bootstrap-secret cleanup — 2026-12-13

- [x] Aggregate-only query confirmed one admin account exists in the live salon D1 database.
- [x] Removed the now-unneeded Worker secret `ADMIN_BOOTSTRAP_TOKEN` from the production Worker.
- [x] Verified secret list now contains only `SESSION_SECRET` and `FCM_SERVICE_ACCOUNT_JSON`; values were not read.
- [x] Bootstrap endpoint is fail-closed while the one-time token is absent; routine manager login is unaffected.
