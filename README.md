# Brow Beauty Hub — website, online shop and salon booking system

Technical documentation for developers. The business owner's instructions are in **OWNER_GUIDE.md**; hosting the live site is in **DEPLOYMENT.md**; what changed is in **CHANGELOG.md**; test evidence is in **TEST_REPORT.md**.

## What is in the box

| Part | Technology | Folder |
|---|---|---|
| Public website, shop, booking, admin dashboard | React 19, TypeScript, Vite, served by Nginx | `frontend/beautyParlor` |
| API | Node.js 22, Express 5 | `backend` |
| Database | PostgreSQL 16 | Docker volume `postgres_data` |
| Uploaded pictures and videos | Local Docker volume `media_data`, or S3-compatible storage | `backend/src/services/mediaStorage.js` |
| Payments | Stripe Checkout (hosted page) + signed webhooks | `backend/src/controllers/orderController.js` |
| Email | Resend HTTP API | `backend/src/utils/emailService.js` |
| HTTPS in production | Caddy (automatic Let's Encrypt) | `docker-compose.prod.yml`, `deploy/Caddyfile` |

All money is computed on the server in integer cents, in AUD. All dates and times are Australia/Sydney.

## Running it

### On a Windows computer (owner or tester)

Docker Desktop is the only requirement. Double-click:

| File | What it does |
|---|---|
| `SETUP.bat` | First time: checks Docker, creates `.env` with generated secrets, picks a free port (8080 or the next free one), builds and starts everything, applies database migrations, loads the starting catalogue into an empty database, creates the owner's admin account, checks health, prints the addresses. Safe to run again. |
| `START.bat` | Starts everything and opens the website. |
| `START_ADMIN.bat` | Starts everything and opens the admin dashboard. |
| `STOP.bat` | Stops the containers. Volumes (all data and pictures) are kept. |
| `BACKUP.bat` | Writes `backups\<date>\database.dump` (pg_dump custom format, verified with `pg_restore --list`) and `media.tar.gz`. |
| `RESTORE.bat` | Lists backups, asks for the number and for the word `RESTORE`, makes a safety backup, then restores database and media. The dump is loaded into a new, empty database and swapped in only if it restored completely, so damaged files change nothing and older-version backups are upgraded by the migrations. |
| `UPDATE.bat` | Backs up, rebuilds the images, restarts; migrations run as the API starts. |
| `IMPORT_PREVIOUS_WEBSITE.bat` | Finds the previous version's database in Docker (another Compose project's `db` service), copies it with `pg_dump` (read only) to `backups\<date>_previous-website`, makes a safety backup, loads it and lets the migrations upgrade it. Admin accounts of the new installation are kept. |

The logic is in `tools/bbh.ps1` (Windows PowerShell 5.1 compatible). Website: `http://localhost:8080` (or the port SETUP chose, see `WEBSITE_PORT` in `.env`). Admin: `http://localhost:8080/admin` (sign-in page `/admin/login`).

Unattended setup for CI or a developer machine: set `BBH_OWNER_USERNAME`, `BBH_OWNER_PASSWORD` and optionally `BBH_OWNER_NAME`, `BBH_OWNER_EMAIL`, then run `powershell -File tools\bbh.ps1 setup -NoBrowser` (or set `BBH_NO_BROWSER=1` and run SETUP.bat).

### With Docker directly (any OS)

```sh
cp .env.example .env        # fill DB_PASSWORD, ADMIN_JWT_SECRET (32+ chars), INVOICE_SECRET
docker compose up -d --build
docker compose exec -e NEW_ADMIN_PASSWORD='Choose-a-password-1' backend \
  node scripts/create-admin-user.js --username owner --role owner --name "Owner" --email owner@example.com
```

### Development servers (hot reload)

```sh
docker compose up -d db        # or any PostgreSQL 16
cd backend && npm install && npm run dev          # API on :5000, reads ../.env
cd frontend/beautyParlor && npm install && npm run dev   # site on :5173
```

Set `FRONTEND_URL=http://localhost:5173` and `PUBLIC_API_URL=http://localhost:5000/api` in `.env` for this mode. The older one-click developer preview (`tools/preview.ps1`, `.env.preview.example`) still works for this purpose.

## Database and migrations

`backend/src/db/migrate.js` runs on every API start (disable with `AUTO_MIGRATE=false`) under a Postgres advisory lock:

1. `schema.sql` (+ `migrations.sql`, `salon.sql`): the original baseline. Idempotent, additive.
2. Starting data into **empty** tables only (catalogue, menu, sample roster and stock; `SEED_SALON_DATA=false` skips the samples).
3. **Versioned migrations** in `backend/src/db/migrations/NNN_name.(sql|js)`, each applied once in its own transaction and recorded in `schema_migrations`. A fresh install walks the same upgrade path as an existing site.
4. Website content sections that do not exist yet (`content-defaults.js`).

Nothing drops tables or deletes business rows. Add a migration by creating the next numbered file. `npm run db:status` lists applied and pending migrations.

| Migration | Adds |
|---|---|
| 001_locations | `locations` (keys R, H2, H3, HB preserved) |
| 002_categories | `categories` (product and service, stable ids); `category_id` on products and treatments; treatment image, order, locations, archive; staff qualifications by category id |
| 003_products_media_content | sale price, SKU, barcode, featured, archive, variants, `product_images`, `media`, `site_content`, `site_content_versions` |
| 004_shop_orders_stock | delivery address fields, shipping method, tracking, new order statuses (old ones mapped), `order_status_history`, `stock_reservations`, shipping settings, product/category discounts, in-store sale price |
| 005_booking_payments_settings_auth | booking payment option/status/amounts, `awaiting_payment` holds in the no-overlap constraint, `booking_payments`, `business_settings`, account email, lockout, `password_reset_tokens` |

## Key flows

**Shop checkout.** `POST /api/checkout/quote` prices a cart from the database (sale prices, product/category discounts, standard/express delivery, free-delivery threshold, shipping regions, GST 1/11). `POST /api/checkout` validates the customer and Australian address, then in one transaction locks the stock rows, re-prices, stores the order (`awaiting_payment`) and **reserves** the units; then creates a Stripe Checkout Session for exactly that total. The webhook (signature checked, event ids de-duplicated, order row locked) marks it `payment_received`, counts the discount use and deducts the reserved stock once (`stock_deducted_at`). Failed, expired and abandoned checkouts release the reservation; a background job closes checkouts past their time. Online availability = on-hand at the online fulfilment location minus active reservations.

**Order workflow.** `payment_received → processing → packed → shipped → delivered` (delivery) or `… → ready_for_pickup → collected` (pick-up); `cancelled` with optional restock; refunds through Stripe (owner) with optional restock; every change in `order_status_history`; optional customer email.

**Bookings.** Guests choose full payment or an exact 20% deposit (cents, from the database price: $99 → $19.80 now, $79.20 at the studio). The booking is created as `awaiting_payment` with `hold_expires_at`; holds block the slot (application check plus the `bookings_no_overlap` exclusion constraint). Only a verified Stripe session (webhook, or a server-side Stripe lookup when the guest returns) confirms it. Expired holds are released; a payment arriving after its slot was taken is refunded automatically. Guest cancellation refunds per the owner's policy (Business Settings). Staff record the balance taken at the studio. Pay-in-studio bookings remain available when Stripe is off or the owner allows it.

**Website content (CMS).** Each section in `site_content` has `draft` and `published` JSON. The admin saves drafts, previews them (`/?preview=1` with an admin token), publishes (previous version kept in `site_content_versions`) or discards. Content is validated against the defaults' shape; link and picture fields must be `https://` or a site path. The public site reads `GET /api/content` (15-second cache), so published changes appear without a rebuild. `frontend/beautyParlor/src/content/defaults.json` is generated from the backend defaults (`node backend/scripts/export-content-defaults.js`) and used only as an offline fallback.

**Media.** `POST /api/media` (multipart). Files are identified by their first bytes, images are fully decoded and re-encoded by sharp (metadata stripped, auto-rotated, max 2400 px), SVG and anything unrecognised is refused. Limits: images 15 MB, videos (MP4, WebM) 100 MB. Files in use cannot be deleted; "replace" swaps the URL everywhere it is referenced.

## Roles

Enforced on the server (`requireRole`, `scopeFor`, `canAccessStudio`), mirrored in the menu (`src/api/adminAuthApi.ts`).

| Area | Owner | Manager (one location) | Staff (one location) |
|---|---|---|---|
| Dashboard | all figures | own location | own location, no takings |
| Bookings, calendar, check-in, record balance | ✓ | ✓ | ✓ |
| Refund bookings | ✓ | ✓ | — |
| Orders | ✓ | ✓ | — |
| Refund orders | ✓ | — | — |
| Inventory | ✓ | ✓ | sales, usage, damage only |
| Staff management, roster, closures, reports | ✓ | ✓ | view |
| Products, categories, services, website, media, offers, reviews, settings, users, backups | ✓ | — | — |

## Tests

```sh
cd backend
npm test                     # unit: schedule rules, exact deposits, holds, webhook signature
# disposable database and Stripe's official mock API:
docker run -d --name bbh-test-pg -e POSTGRES_DB=bbh_test -e POSTGRES_USER=bbh \
  -e POSTGRES_PASSWORD=TestOnly-pg-9271 -p 127.0.0.1:55432:5432 postgres:16-alpine
docker run -d --name bbh-stripe-mock -p 127.0.0.1:12111:12111 stripe/stripe-mock:latest
npm run test:integration     # 42 end-to-end API scenarios (drops and recreates bbh_test)
npm run test:upgrade         # upgrades a database built by the previous release
cd ../frontend/beautyParlor && npx tsc -b && npx eslint . && npm run build
```

The integration suite refuses to run against a database whose name does not contain `test`.

## Environment variables

See `.env.example`; every variable is commented. Secrets (`DB_PASSWORD`, `ADMIN_JWT_SECRET`, `INVOICE_SECRET`, Stripe and Resend keys, S3 keys) live only in `.env` on the server and are never sent to the browser. In `NODE_ENV=production` the API refuses to start with weak or default secrets, or with Stripe enabled but no webhook secret.

## Project layout

```
backend/src
  app.js, server.js           Express app, startup, background jobs
  config/                     env loading, Sydney timezone, DB pool, startup checks
  db/                         baseline schema, seeds, content defaults, migrations/, migrate.js
  controllers/                one file per area (orders, bookings, products, media, content, …)
  services/                   booking, shop, locations, settings, media storage, jobs
  routes/                     URL → controller, with role checks
  utils/                      emails, invoice, schedule, validation, audit log
backend/tests                 unit, integration, upgrade tests and the legacy fixture
frontend/beautyParlor/src
  pages/                      public pages and admin screens (Admin*.tsx)
  components/admin/           admin layout, media picker, content form, booking payments
  lib/siteContent.tsx         published content for the public site
  api/                        API clients
tools/bbh.ps1                 Windows setup/start/stop/backup/restore/update
deploy/                       Caddyfile, server backup and restore scripts
docs/screenshots              screenshots used in OWNER_GUIDE.md
```
