# API reference

The Cloudflare migration is staged in [PR #9](https://github.com/pooya-labs/salon-booking/pull/9). The target API is implemented by `worker/index.ts` and `worker/admin-api.ts`, and the target database is the existing Cloudflare D1 database bound as `DB`.

The public frontend remains at:

- Website: `https://pooya-labs.github.io/salon-booking/`
- Owner workspace: `https://pooya-labs.github.io/salon-booking/?admin=1`
- API: `https://salon-booking.pooyagame141.workers.dev`

The browser forwards same-origin `/api/*` requests directly to the Worker. Native Android calls the same API using HTTPS. Neither client uses the Apps Script iframe relay in the target runtime.

## Data model

D1 stores:

| Table | Purpose |
|---|---|
| `salon_settings` | Timezone, booking horizon, notice, slot interval and buffer |
| `services` | Service names, descriptions, prices, durations and visibility |
| `opening_hours`, `opening_hour_intervals` | Weekly opening hours and breaks |
| `schedule_exceptions`, `schedule_exception_intervals` | Date-specific closures and alternate hours |
| `bookings`, `booking_idempotency` | Customer appointments and safe booking retries |
| `time_blocks` | Manual blocks entered by the manager |
| `admin_users`, `admin_sessions` | Manager credentials and hashed session identifiers |
| `admin_audit_log`, `booking_status_events` | Operational and status history |
| `push_subscriptions` | Registered manager browser and Android FCM tokens |
| `salon_notification_settings` | Firebase project setting and email preference |

The new installation starts with no services, bookings, manager account or opening hours. The timezone is `unset` until the manager saves the salon configuration. Configure the timezone and weekly hours before accepting customer bookings.

## Date and time

- API dates use Gregorian `YYYY-MM-DD`.
- Times use the salon's local 24-hour `HH:mm` format.
- The website and manager app display Jalali dates.
- Availability is computed in the configured salon timezone.

## Public endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Worker health and version |
| GET | `/api/public/config` | Scheduling configuration state |
| GET | `/api/public/services` | Active customer-visible services |
| GET | `/api/public/availability?date=YYYY-MM-DD&serviceId=...` | Available appointment times |
| POST | `/api/public/bookings` | Create an appointment; requires a 64-hex `Idempotency-Key` |
| POST | `/api/public/bookings/lookup` | Retrieve an appointment with reference and management token |
| POST | `/api/public/bookings/cancel` | Cancel an eligible future appointment |

The booking write uses a D1 transaction for the appointment and idempotency record. Time blocks and active appointments are both considered when calculating availability. A notification error does not undo a saved appointment.

## Manager endpoints

All protected manager routes require an active session.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/admin/setup-status` | First-owner setup state |
| POST | `/api/admin/bootstrap` | Create the first manager account using the one-time bootstrap header |
| POST | `/api/admin/login` | Authenticate the manager |
| POST | `/api/admin/logout` | Revoke the current session |
| GET | `/api/admin/me` | Validate the current session |
| GET / POST | `/api/admin/bookings` | List appointments / create a manual manager booking |
| DELETE | `/api/admin/bookings/{id}` | Delete an appointment |
| PATCH | `/api/admin/bookings/{id}/status` | Change appointment status |
| GET | `/api/admin/day-schedule?date=YYYY-MM-DD` | Daily bookings, blocks and working intervals |
| POST | `/api/admin/time-blocks` | Create a manual time block |
| DELETE | `/api/admin/time-blocks/{id}` | Remove a time block |
| GET / POST | `/api/admin/services` | List / create services |
| PATCH | `/api/admin/services/{id}` | Update a service |
| GET | `/api/admin/schedule` | Read weekly schedule, exceptions and settings |
| PUT | `/api/admin/settings` | Save timezone and booking rules |
| PUT | `/api/admin/schedule/weekly/{weekday}` | Save a weekday's opening intervals |
| POST | `/api/admin/schedule/exceptions` | Add a date exception |
| DELETE | `/api/admin/schedule/exceptions/{id}` | Remove a date exception |
| GET / PUT | `/api/admin/notifications` | Read / save notification settings |
| POST / DELETE | `/api/admin/push-subscriptions` | Register / remove a manager FCM token |
| POST | `/api/admin/notifications/test` | Send a test push |

The Worker enforces manager authorization, origin checks, request limits and schedule/booking conflict checks. Manager sessions use opaque session identifiers from the browser or Android app; only their SHA-256 digests are stored in D1.

## Notifications

The web app uses the existing Firebase web configuration and VAPID public key. The Android app keeps the existing Firebase application identity and renders data-only high-priority FCM messages in its native high-importance notification channel.

The Worker sends FCM HTTP v1 messages using the `FCM_SERVICE_ACCOUNT_JSON` Worker secret. The service-account project must match the Firebase project selected in manager notification settings. Email notifications remain disabled; MailApp is not part of the Cloudflare runtime.

## Deployment prerequisites

- GitHub Actions secret `CLOUDFLARE_API_TOKEN` with Workers Scripts Write and D1 Edit permissions.
- `ADMIN_BOOTSTRAP_TOKEN` is required only while creating the first manager. The production database is initialized and this secret has been removed from the live Worker; it must not be re-added unless a deliberate recovery/bootstrap procedure is approved.
- Worker secret `FCM_SERVICE_ACCOUNT_JSON` to enable remote push delivery.
- Existing Firebase web Actions variables and Android `ANDROID_GOOGLE_SERVICES_JSON_BASE64` secret.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the rollout steps.
