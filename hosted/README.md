# Booking rehearsal

The production static site lives in public/. It keeps booking closed. The booking form, calendar and admin are available in a separate, authenticated preview build.

## Build a local preview bundle

Install the pinned dependencies and generate a new output directory.

```powershell
pnpm --dir hosted/scoped install --frozen-lockfile --ignore-scripts
node hosted/build-preview.mjs <new-output-directory>
```

Serve or deploy the generated folder only to an isolated Cloudflare Pages preview. The Worker requires an exact BOOKING_PREVIEW_HOST branch alias under an isolated pages.dev project. It rejects the live Pages project and custom domains. A preview needs BOOKING_DB, ACCESS_ISSUER, ACCESS_AUD and BOOKING_ADMINS configured by the operator, with Cloudflare Access and Node.js compatibility enabled. Keep credential values and account-specific information outside this repository.

Use only synthetic data with email addresses ending in .invalid. All booking API calls and admin pages require an approved Access identity. The preview cannot send email. Its runtime role needs only access to the rehearsal schema and its private booking routine, and a short-lived login provisioned separately. The current checkout does not configure that login or binding.

## Database and tests

001-booking.sql and 001-rollback.sql support a disposable standalone rehearsal. The PostgreSQL 17 scripts 002-rehearsal.sql and 002-disable-rehearsal.sql cover the scoped rehearsal schema and its shutdown. Review the target before applying either; they are not run by the build. Keep PostgreSQL backups private, and test restore in disposable PostgreSQL. Never import real records into a rehearsal.

```powershell
node hosted/scoped/adapter.test.mjs
node hosted/rehearse-same-project-v2.mjs
```

For the second command, set BRS_PGLITE_ENTRY to the installed PostgreSQL 17 PGlite module's absolute dist/index.js path. The independent rehearsal.mjs and rehearse-sqlite.mjs exercises use disposable database fixtures and a stubbed outbound provider. The retained standalone Worker is a test and future integration reference. It is not included in the preview build. A future separately approved live email integration would need configuration for the sender, recipient and provider credential.

To close a preview, restore a booking-closed artifact, detach its connection, and use the scoped disable script to revoke execution and login while retaining synthetic records. Do not restore the whole project to roll back a rehearsal.
