# Shayan Barber Booking

A booking website and owner dashboard built for Shayan Barber Studio. Customers can check services, choose an available time and manage an appointment. The owner handles the schedule and bookings from a separate workspace.

**Version:** 1.0.0  
**Released:** 5 November 2026  
**Status:** Live · maintenance  
**Built by:** Pooya Goodarzi  
**Repository:** [pooya-labs/salon-booking](https://github.com/pooya-labs/salon-booking)

| | |
|---|---|
| Website | [Open the booking site](https://pooya-labs.github.io/salon-booking/) |
| Owner workspace | [Open management](https://pooya-labs.github.io/salon-booking/?admin=1) |
| Release notes | [v1.0.0](https://github.com/pooya-labs/salon-booking/releases/tag/v1.0.0) |

## What is included

### For customers
- A Persian, right-to-left booking experience for phones and desktop.
- Service details, prices and appointment durations.
- Live availability based on the salon's working hours and existing reservations.
- Booking confirmation with a reference code.
- Appointment lookup and cancellation using the details provided when the booking was made.

### For the salon owner
- A private sign-in area for managing the business.
- A booking list with date and status filters, plus a daily calendar.
- Service management: descriptions, prices, durations and visibility.
- Weekly opening hours, breaks, holiday closures and one-off schedule changes.
- Manual time blocks for appointments arranged by phone or in person.
- Push notifications on registered manager devices. Email alerts are optional and off by default.

The calendar uses the **Asia/Tehran** timezone. Dates are shown in the Jalali calendar, while the API uses Gregorian dates and 24-hour local times.

## Live Cloudflare architecture

The Cloudflare-native migration was merged in [PR #9](https://github.com/pooya-labs/salon-booking/pull/9) on 13 December 2026. The current production path is:

1. **GitHub Pages** serves the public booking UI at https://pooya-labs.github.io/salon-booking/.
2. The browser and Android manager call the **Cloudflare Worker** at `https://salon-booking.pooyagame141.workers.dev`.
3. **Cloudflare D1** stores bookings, customer management hashes, schedules, manager sessions, time blocks, push registrations and audit/security records.
4. **Firebase Cloud Messaging** delivers browser/PWA and native Android push notifications through the Worker.

The old Apps Script iframe relay and Google Sheets flow are not the current production API/data path. The historical Apps Script files remain in the repository for reference only; they are not called by the active website or Android manager.

The existing `github.io` hostname remains on GitHub Pages. No custom domain or paid Cloudflare product is required for this architecture.

### Data retention

The live backend runs an hourly Cloudflare Cron cleanup. Booking details are removed from the primary D1 database seven days after the appointment ends, or seven days after cancellation for a cancelled future appointment. Future appointments are preserved. Temporary sessions, login challenges, rate-limit rows, past time blocks and audit entries are also cleaned according to their seven-day/expiry windows. Services, opening hours, schedule settings, manager accounts and active push registrations remain as operational configuration.

Cloudflare D1 Free Time Travel is always enabled for a seven-day point-in-time recovery window. A deletion from the live database is therefore not the same as immediate erasure from Cloudflare's recovery history; a deleted row can remain recoverable in that provider-managed history for up to a further seven days. See [Privacy and data operations](./docs/PRIVACY-OPERATIONS.md).

## Native Android manager

The native Android owner app is named **Shayan Barber Studio**. Its current API client connects directly to the same Cloudflare Worker and D1-backed booking service as the website; Firebase registration and push delivery remain unchanged. The app includes the graphical weekly calendar, Jalali time-block entry, manager workflows, native notifications, Pooya Labs creator branding, opt-in biometric quick sign-in and System / Light / Dark appearance modes. See [Android setup and release status](./android/README.md).

## Running the project

The project uses Node.js 22 and npm.

    npm install
    npm run dev

The local app uses sample data unless VITE_SALON_RELAY_URL is configured. Sample mode is for development only. Do not enter real customer details there.

Before opening a pull request, run the checks relevant to your change:

    npm run lint
    npm run test:unit
    npm run test:migrations
    npm run build
    npm run build:pages

The browser checks used by CI are also available through npm run test:browser and npm run test:browser:admin. They require the Playwright browser tooling installed by the workflow.

## Deployment

A push to `main` builds the existing GitHub Pages site, deploys the Cloudflare Worker, applies pending D1 migrations, and then publishes the static frontend. The frontend build uses `VITE_SALON_API_URL` pointing to the existing `salon-booking.pooyagame141.workers.dev` Worker.

Before deployment, add the GitHub Actions secret `CLOUDFLARE_API_TOKEN` with Workers Scripts Write and D1 Edit permissions for the project account. `ADMIN_BOOTSTRAP_TOKEN` was used only for the first manager account and has been removed from the live Worker after initialization. Keep `FCM_SERVICE_ACCOUNT_JSON` and `SESSION_SECRET` as Worker secrets.

The Android manager build uses the same Worker API endpoint. Its Firebase Android configuration remains injected from `ANDROID_GOOGLE_SERVICES_JSON_BASE64`; the app package name and Firebase project registration stay unchanged.

## Project notes

Version 1.0.0 was accepted by the salon owner on 5 November 2026. The project is now maintained rather than actively expanded. Future changes should address a reproducible bug, a security concern or a necessary compatibility update.

The Pages deployment workflow also deploys the Cloudflare Worker and applies additive D1 migrations. Retention cleanup runs hourly on the Worker; it does not delete upcoming bookings.

## Documentation

- [Release scope and verification](./ROADMAP.md)
- [Current project state and handoff](./docs/PROJECT-STATE.md)
- [Owner workspace guide](./docs/ADMIN.md)
- [API reference](./docs/API.md)
- [Deployment guide](./docs/DEPLOYMENT.md)
- [GitHub Pages and Apps Script setup](./docs/GITHUB-PAGES-RELAY.md)
- [Privacy and data handling](./docs/PRIVACY-OPERATIONS.md)
- [Security notes and remaining risks](./docs/SECURITY-THREAT-MODEL.md)

## Latest project update — 13 December 2026

The Cloudflare-native runtime is now live after merge of PR #9. The website keeps its existing GitHub Pages URL while the website and Android manager use the Cloudflare Worker API. The seven-day retention policy is deployed on the live Worker and D1 database. The live Cron runs hourly; future appointments are preserved and completed/cancelled booking records are deleted from active D1 after their seven-day window. D1 Time Travel may retain deleted versions for up to another seven days.

## Historical project update — 10 November 2026

The Android startup monogram was refined after owner review: the tile behind the mint Pooya mark now uses pure black (`#000000`) so the mark remains clearly legible. The notification implementation, Firebase routing, Apps Script API and booking database were not changed. The Firebase-configured Android build, source-contract tests, Kotlin unit tests and release asset upload passed in [release workflow run 42867684705](https://github.com/pooya-labs/salon-booking/actions/runs/42867684705). The updated `app-debug.apk` has replaced the previous APK asset in the existing [v1.2.0 GitHub prerelease](https://github.com/pooya-labs/salon-booking/releases/tag/v1.2.0); [download the updated APK](https://github.com/pooya-labs/salon-booking/releases/download/v1.2.0/app-debug.apk). The release workflow completed successfully. Repository CI and Pages deployment for this documentation update are running. The owner still needs to install this exact APK and smoke-test the logo, themes, biometric sign-in, calendar and notification delivery. Dedicated production signing remains a separate future step.

## Previous project update — 8 November 2026

The owner attribution was refined: the Pooya Labs Platform monogram is now vendored in the repository and loaded from local assets, while the original gold GitHub credit mark styling was restored. The v1.0.0 booking website remains live. The active backend was migrated to Cloudflare Workers and D1 through PR #9 on 13 December 2026; Firebase Cloud Messaging continues to deliver manager notifications.

## Project ownership

<p align="center"><a href="https://pooya-labs.github.io/pooya-labs-platform/" aria-label="Pooya Labs Platform — official portfolio"><img src="https://raw.githubusercontent.com/pooya-labs/pooya-labs-platform/main/apps/platform/public/brand/pooya-monogram-tile.svg" alt="Pooya Monogram on a black rounded-square tile" width="96" /></a></p>

**Personal owner and creator: Pooya Goodarzi.** [Pooya Labs Platform](https://pooya-labs.github.io/pooya-labs-platform/) is the official portfolio and project gateway, not a separate legal owner. Third-party assets remain subject to their respective licenses and rights. **Use permission:** Pooya Goodarzi grants everyone a non-exclusive, worldwide permission to use, copy, modify, and redistribute this project's original code and documentation, including for commercial purposes. Ownership of the original work remains with Pooya Goodarzi. This permission does not cover third-party materials, which remain subject to their owners' terms. Pooya Labs Platform and its code, content, and brand assets are expressly excluded and remain reserved exclusively to Pooya Goodarzi.


## راهنمای فارسی

**سامانه رزرو نوبت شایان** برای مجموعهٔ شایان باربر ساخته شده است. مشتری‌ها می‌توانند خدمات را ببینند، زمان‌های آزاد را بررسی کنند و نوبت خود را به‌صورت آنلاین ثبت یا پیگیری کنند. مدیریت برنامهٔ کاری و نوبت‌ها هم از پنل اختصاصی مجموعه انجام می‌شود.

- **نسخه:** ۱.۰.۰
- **تاریخ انتشار:** ۱۴ آبان ۱۴۰۵
- **وضعیت:** منتشرشده و فعال؛ در حال نگهداری
- **طراحی و توسعه:** پویا گودرزی
- **وب‌سایت:** [ورود به سامانه رزرو](https://pooya-labs.github.io/salon-booking/)
- **پنل مدیریت:** [ورود به پنل مدیریت](https://pooya-labs.github.io/salon-booking/?admin=1)
- **مخزن گیت‌هاب:** [pooya-labs/salon-booking](https://github.com/pooya-labs/salon-booking)

### امکانات مشتریان
- مشاهدهٔ خدمات، توضیحات، قیمت و مدت‌زمان هر خدمت
- نمایش زمان‌های آزاد بر اساس برنامهٔ واقعی مجموعه
- ثبت نوبت و دریافت کد پیگیری
- مشاهده یا لغو نوبت با استفاده از اطلاعات پیگیری

### امکانات پنل مدیریت
- مشاهده و مدیریت نوبت‌ها در فهرست و تقویم روزانه
- تأیید، لغو و ثبت وضعیت نهایی نوبت‌ها
- تعریف خدمات و ویرایش قیمت، مدت‌زمان و توضیحات
- تنظیم ساعات کاری هفتگی، زمان استراحت و تعطیلی‌ها
- مسدود کردن زمان‌های رزروشده از طریق تماس یا مراجعهٔ حضوری
- دریافت اعلان روی دستگاه مدیر از طریق Firebase

تقویم با منطقهٔ زمانی تهران کار می‌کند و تاریخ‌ها را به شمسی نمایش می‌دهد. زمان‌ها در قالب ۲۴ ساعته هستند.

### ساختار فنی نسخهٔ فعال

وب‌سایت و پنل مدیریت روی GitHub Pages قرار دارند. درخواست‌های رزرو از طریق یک پل ارتباطی به Google Apps Script فرستاده می‌شوند و اطلاعات در یک فایل خصوصی Google Sheets ذخیره می‌شوند. اعلان‌های مدیر هم با Firebase Cloud Messaging ارسال می‌شوند.

**Cloudflare Workers و D1 در نسخهٔ فعال استفاده نمی‌شوند.** فایل‌های مربوط به آن‌ها فقط برای نگهداری سوابق فنی و امکان بازیابی در مخزن باقی مانده‌اند.

### اجرای نسخهٔ توسعه

برای اجرای پروژه به Node.js نسخهٔ ۲۲ و npm نیاز دارید:

    npm install
    npm run dev

در صورت تنظیم نبودن آدرس پل ارتباطی Apps Script، برنامه با داده‌های نمونه اجرا می‌شود. از این حالت فقط برای توسعه و بررسی ظاهر استفاده کنید و اطلاعات واقعی مشتریان را در آن وارد نکنید.

برای بررسی تغییرات نیز می‌توانید فرمان‌های زیر را اجرا کنید:

    npm run lint
    npm run test:unit
    npm run test:migrations
    npm run build
    npm run build:pages

### وضعیت پروژه

نسخهٔ ۱.۰.۰ منتشر شده و تنظیمات عملیاتی آن به تأیید صاحب مجموعه رسیده است. پروژه در وضعیت نگهداری قرار دارد؛ بنابراین تغییرات بعدی به رفع ایرادهای قابل بازتولید، به‌روزرسانی‌های امنیتی و اصلاحات ضروری محدود می‌شوند.

برای جزئیات فنی، راهنمای پنل مدیریت، استقرار، API و حریم خصوصی، به فایل‌های مستندات در پوشهٔ docs مراجعه کنید.

### آخرین تغییرات — ۱۰ نوامبر ۲۰۲۶

پس از بازبینی صفحهٔ شروع برنامه، پس‌زمینهٔ قاب مونوگرام پویا به مشکی خالص (`#000000`) تغییر کرد تا نشان فیروزه‌ای خواناتر باشد. کد و مسیر ارسال اعلان‌ها، Firebase، Apps Script و پایگاه دادهٔ رزرو تغییری نکردند. ساخت اندروید، تست‌های منبع و تست‌های Kotlin موفق شدند و فایل APK جدید جایگزین فایل قبلی در انتشار رسمی پیش‌انتشار [نسخهٔ ۱.۲.۰](https://github.com/pooya-labs/salon-booking/releases/tag/v1.2.0) شد. [دریافت مستقیم APK به‌روزشده](https://github.com/pooya-labs/salon-booking/releases/download/v1.2.0/app-debug.apk). بررسی نهایی روی گوشی مدیر برای لوگو، تم‌ها، ورود اثر انگشت، تقویم و اعلان‌ها همچنان باقی است.

### مالکیت و نگه‌داری

<p align="center"><a href="https://pooya-labs.github.io/pooya-labs-platform/" aria-label="درگاه رسمی پلتفرم پویا لبز"><img src="https://raw.githubusercontent.com/pooya-labs/pooya-labs-platform/main/apps/platform/public/brand/pooya-monogram-tile.svg" alt="مونوگرام پویا در قاب مربعی مشکی با گوشه‌های گرد" width="96" /></a></p>

**مالک شخصی و پدیدآورنده: پویا گودرزی.** [پلتفرم پویا لبز](https://pooya-labs.github.io/pooya-labs-platform/) درگاه رسمی معرفی پورتفولیو و پروژه‌هاست و مالک حقوقی جداگانه‌ای نیست. دارایی‌های اشخاص ثالث تابع مجوز و حقوق صاحبان آن‌ها هستند. **اجازهٔ استفاده:** پویا گودرزی به همه اجازه‌ای غیرانحصاری و جهانی برای استفاده، کپی، تغییر و بازنشر کدها و مستندات اصیل این پروژه، از جمله برای مقاصد تجاری، می‌دهد. مالکیت آثار اصیل همچنان متعلق به پویا گودرزی است. این اجازه شامل دارایی‌های اشخاص ثالث نمی‌شود و آن‌ها تابع شرایط صاحبان خود هستند. پلتفرم پویا لبز و کدها، محتوا و دارایی‌های برند آن صراحتاً از این اجازه مستثنا هستند و به‌صورت انحصاری برای پویا گودرزی محفوظ می‌مانند.
