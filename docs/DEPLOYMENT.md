# Deployment

## Live production architecture

The Cloudflare-native runtime was merged through PR #9 on 13 December 2026 and is the current production path.

| Component | Production service |
|---|---|
| Public site and owner workspace | GitHub Pages, existing URL |
| API / booking logic | Cloudflare Worker `salon-booking` |
| Database | Cloudflare D1 `salon-booking` |
| Manager push | Firebase Cloud Messaging HTTP v1 |
| Native manager app | Android client calling the same Worker API |

The website URL remains `https://pooya-labs.github.io/salon-booking/`; the API is `https://salon-booking.pooyagame141.workers.dev`. Apps Script and Google Sheets are historical only and are not in the live route.

## Required account configuration

The deployment workflow uses the GitHub Actions secret `CLOUDFLARE_API_TOKEN` with the minimum permissions required to deploy the Worker and apply D1 migrations:

- Account / Workers Scripts: Write
- Account / D1: Edit

Worker secrets are configured in Cloudflare Dashboard → Workers & Pages → `salon-booking` → Settings → Variables and Secrets:

- `SESSION_SECRET`: long random secret; preserve existing production value.
- `ADMIN_BOOTSTRAP_TOKEN`: first-owner-only bootstrap secret. The live admin account is already initialized, so this secret has been removed from the production Worker. Do not re-add it for routine operation.
- `FCM_SERVICE_ACCOUNT_JSON`: Firebase service-account JSON for FCM HTTP v1.

Never put secrets, D1 exports or customer records in GitHub or chat. Do not rotate `SESSION_SECRET` casually: existing session HMAC/rate-limit context may be invalidated.

## Deployment workflow

The Pages workflow, triggered by pushes to `main`, runs:

1. Install Node.js 22 dependencies and build the Pages frontend.
2. Apply pending D1 migrations to the existing database.
3. Deploy the Worker and static assets using the repository's Wrangler configuration.
4. Publish the static frontend to GitHub Pages.

The Worker is deployed before Pages so the frontend does not point at an API that has not yet been deployed. A failure to configure `CLOUDFLARE_API_TOKEN` stops the workflow before publication.

## Seven-day retention schedule

The Worker uses a Cron Trigger configured in `wrangler.toml`:

- Schedule: `0 * * * *` (hourly, UTC).
- Handler: `scheduled()`.
- Target: the existing D1 binding `DB`.
- Booking expiry: seven days after appointment end; a cancelled future booking expires seven days after its cancellation timestamp.
- Upcoming appointments are preserved.
- Expired sessions/challenges/rate limits, old audit entries and past time blocks are removed.
- Operational configuration (services, opening hours, schedule exceptions, salon settings, active admin accounts and active push subscriptions) remains.

The cleanup is performed against the live D1 data. D1 Free Time Travel retains point-in-time recovery history for seven days; deletion from live D1 is not immediate irreversible erasure from that recovery history. See [Privacy and data operations](./PRIVACY-OPERATIONS.md).

## Local checks

Use Node.js 22:

    npm install
    npm run lint
    npm run test:unit
    npm run test:migrations
    npm run build
    npm run build:pages

Set `VITE_SALON_API_URL=https://salon-booking.pooyagame141.workers.dev` only when a local build intentionally uses the live API. Otherwise the app uses sample data. Never enter real customer information in demo mode.

## Rollback

A Worker version rollback restores code, not D1 data. If a scheduled retention job has deleted records, rolling back code does not restore those rows. D1 Time Travel may restore a prior state during its seven-day recovery window, but restoring an old database state can also reintroduce records deleted after that point. Review the intended restore point and export/backup requirements before restoring production.


## Bootstrap-secret removal — 13 December 2026

- Read-only D1 aggregate check confirmed one active manager account exists.
- Deleted the no-longer-needed `ADMIN_BOOTSTRAP_TOKEN` secret binding from the live Worker.
- Re-read the secret binding list: `ADMIN_BOOTSTRAP_TOKEN` is absent; `SESSION_SECRET` and `FCM_SERVICE_ACCOUNT_JSON` remain configured. Secret values were not requested or read.
- The bootstrap route remains fail-closed and returns unavailable while the secret is absent; existing manager login/session flows are unaffected.
