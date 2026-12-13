# Deployment

## Target architecture

The migration branch is [PR #9](https://github.com/pooya-labs/salon-booking/pull/9). After merge and deployment:

| Part | Service |
|---|---|
| Public website and owner workspace | GitHub Pages (same existing URL) |
| API and booking logic | Cloudflare Workers |
| Application database | Cloudflare D1 |
| Manager push notifications | Firebase Cloud Messaging HTTP v1 |
| Native manager app | Android app calling the same Worker API |

The existing public URL remains `https://pooya-labs.github.io/salon-booking/`. The frontend calls `https://salon-booking.pooyagame141.workers.dev` for API requests. The current Cloudflare account has no custom domain attached, so the `github.io` hostname itself cannot be moved to Cloudflare DNS.

No Google Sheets records or previous booking data are imported. D1 starts empty and the manager must create the account, choose the timezone, add services and configure working hours.

## One-time GitHub configuration

Add the Actions secret `CLOUDFLARE_API_TOKEN` to the repository or the `github-pages` environment. Give the token only the permissions needed to deploy this account's Worker and apply D1 migrations:

- Account / Workers Scripts: Write
- Account / D1: Edit

The Cloudflare account ID is configured in the Pages workflow. The existing Worker name, D1 ID and Workers.dev hostname are already set in `wrangler.toml`.

Keep the existing Firebase web Actions variables:

- `FIREBASE_API_KEY`
- `FIREBASE_AUTH_DOMAIN`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_STORAGE_BUCKET`
- `FIREBASE_MESSAGING_SENDER_ID`
- `FIREBASE_APP_ID`
- `FIREBASE_VAPID_KEY`

Keep the Android secret `ANDROID_GOOGLE_SERVICES_JSON_BASE64` for the existing Firebase Android application. Do not commit `google-services.json` or service-account private keys.

## One-time Cloudflare Worker secrets

In Cloudflare Dashboard → Workers & Pages → `salon-booking` → Settings → Variables and Secrets, configure:

1. `SESSION_SECRET`: a random secret of at least 32 characters. It already exists on the current Worker; retain it.
2. `ADMIN_BOOTSTRAP_TOKEN`: a one-time token used only to create the first manager account; delete it immediately after setup.
3. `FCM_SERVICE_ACCOUNT_JSON`: the complete JSON key for a Firebase service account with permission to send Firebase Cloud Messaging messages. Keep this value only as a Worker secret.

The Firebase service account project must be the same project registered by the website and Android app. After the first owner account is created, the manager notification settings must be set to that Firebase project ID and both the web browser/PWA and Android manager device must register their tokens.

## Deployment sequence

The `.github/workflows/deploy-pages.yml` workflow performs these steps on pushes to `main`:

1. Install Node.js dependencies and build the Pages frontend.
2. Apply pending D1 migrations to the existing `salon-booking` database.
3. Deploy the `salon-booking` Worker and its static assets using Wrangler.
4. Publish the static frontend to GitHub Pages.

The Worker deployment happens before Pages deployment so that the new frontend is not published before its API is live. If `CLOUDFLARE_API_TOKEN` is missing or deployment fails, the workflow stops before publishing the Pages build.

The current D1 database already contains the new additive Cloudflare runtime tables from migration `0011_cloudflare_runtime.sql`. Wrangler will recognize the applied migration and will not recreate or erase the database.

## First owner setup

After the Cloudflare Worker and Pages workflow have completed:

1. Open the existing owner workspace at `https://pooya-labs.github.io/salon-booking/?admin=1`.
2. Enter the one-time `ADMIN_BOOTSTRAP_TOKEN`.
3. Create the manager username and an exactly 8-digit numeric password.
4. Save the salon timezone.
5. Add services, prices, durations and opening hours.
6. Open notification settings, set the Firebase project ID, register the web/PWA device and send a test notification.

The bootstrap token should be deleted from Worker secrets after the first manager account has been created.

## Android manager app

The Android application ID remains `com.pooyalabs.salonmanager`; the Firebase Android registration and notification channel implementation remain unchanged. Version 1.3.0 changes the API client to call the Cloudflare Worker directly. The GitHub Actions Android workflow injects the existing Firebase Android configuration and builds the APK artifact.

The current v1.2.0 APK is a debug-signed build and a dedicated persistent release keystore is not configured. Before distributing an update, verify its signing certificate against the installed APK. If the signatures differ, Android will require uninstalling the old build before installing v1.3.0; local app data and encrypted session state will then be cleared, and the manager signs in again.

## Local development

Use Node.js 22:

    npm install
    npm run dev
    npm run lint
    npm run test:unit
    npm run test:migrations
    npm run build
    npm run build:pages

Set `VITE_SALON_API_URL=https://salon-booking.pooyagame141.workers.dev` for a local build that calls the real Worker. Otherwise local development uses sample data. Never enter real customer information in demo mode.

## Rollback

The public site remains on the existing GitHub Pages URL. To roll back the backend, redeploy the previous Worker version from Cloudflare's deployment history. Keep D1 intact; do not delete the database when rolling back Worker code.
