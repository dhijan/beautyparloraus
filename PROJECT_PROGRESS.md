# Brow Beauty Hub — project progress

Last updated: 26 November 2026. The full audit is in `AUDIT.md`; Docker, accounts and Stripe setup are in `DOCKER.md`.

## Backup of the original code

The code as it was before the audit changes is saved outside the project at:

```
C:\Users\GF63\Documents\BrowBeautyHub-backups\original-before-audit-2026-11-26
```

It excludes `node_modules` and build output. Run `npm ci` in `backend` and `frontend/beautyParlor` to restore dependencies.

## Completed features

### Customer website

- Home, About, Services and pricing, Lookbook, Locations and the shop catalogue.
- Online booking: choose a studio, one to four treatments, a therapist or "first available", then a date and time.
  - Live availability is calculated on the server in Sydney time.
  - The guest receives a reference code, a QR pass and a calendar file.
- Manage booking by reference: reschedule up to 24 hours before (configurable), cancel up to the start time, and pay a deposit.
- Booking deposits through Stripe Checkout, when Stripe is configured. Otherwise guests pay in studio.
- Shopping cart with Stripe Checkout and studio pick-up, plus optional delivery at a flat fee. The server sets every price.
- Each product's existing Stripe Payment Link is used as a fallback when cart checkout is off.
- Discount popup sign-ups are saved to the database.

### Studio console (admin)

- Named accounts with owner, manager and staff roles. Managers and staff only see their own studio; the server enforces this.
- Day view diary: approve, decline, complete, cancel, drag to reschedule, walk-in and phone bookings.
- QR pass scanning and check-in.
- Booking requests, clients with visit history and notes.
- Roster hours and therapist skills.
- Treatment menu: edit and add treatments. Owner only.
- Closures and blocked time, with a list of appointments already inside a new closure.
- Inventory: per-studio stock, sales, usage, damaged and expired stock, adjustments with reasons, stocktakes, transfers between studios, purchase orders, low-stock alerts, valuation at cost and retail, movement history.
- Reports with a date range: revenue, top treatments, utilisation, deposits and shop sales.
- Shop orders with fulfilment statuses and customer emails. Product catalogue management.
- Team access page for owners. An audit log records who changed what.

### Platform

- The database schema is created and upgraded automatically on startup. Every change is additive and never deletes data.
- A database constraint prevents double booking.
- Booking and order emails through Resend.
- Signature-checked Stripe webhooks. Duplicate events cannot confirm or email twice.
- In production, the API refuses to start with default or weak secrets. Live Stripe keys are ignored outside production.

## Test results

Run on 26 November 2026.

| Check | Command | Result |
|---|---|---|
| Backend unit tests, schedule and webhook checks | `cd backend; npm test` | Pass |
| End-to-end suite on PostgreSQL 16 | `cd backend; npm run test:integration` | 18 of 18 pass |
| Upgrade of a database built from the original schema | One-off script | Existing data preserved |
| QR pass round trip | See `frontend/beautyParlor/src/lib/qr.selfcheck.ts` | Pass |
| Frontend type check | `npx tsc -b` | Pass |
| Frontend lint | `npx eslint .` | Pass, 0 errors |
| Frontend production build | `npm run build` | Pass |
| Full Docker stack in production mode | `docker compose up --build` | Backend healthy; site and API served through Nginx |

## Known limitations

- **Not tested with real services.** Stripe Checkout pages and Resend email delivery were not run with real test credentials.
- **Port 8080 is in use on this computer.** Another program held it during testing, so the Docker frontend could not start on it. The development servers below avoid this port.
- **Opening hours disagree.** The booking flow and the Locations page show different hours. Bookable times come from each therapist's roster.
- **No GST breakdown.** Prices are charged as listed.
- **Discount codes are manual.** Sign-ups are saved, but no codes are generated or sent, and checkout has no discount field.
- **Refunds are manual.** Deposits and orders must be refunded in the Stripe dashboard.
- **Shop sales do not reduce inventory.** Shop products and inventory items are separate tables.
- **Sample data.** The seeded roster and stock levels are examples.
- **Not tested on real devices.** Mobile layouts were not checked on physical phones.

## Remaining tasks

1. Run a full Stripe test-mode pass: cart checkout, deposit payment, webhook and success page.
2. Configure Resend and confirm booking and order emails arrive.
3. Confirm the correct opening hours, GST treatment, reschedule cutoff and delivery fee with the business.
4. Replace the sample roster and stock with real data. Create named staff accounts, then turn off the `.env` owner login.
5. Link shop products to inventory, so online sales reduce stock and show availability.
6. Add suppliers and multi-line purchase orders.
7. Add low-stock email alerts.
8. Handle Stripe refund webhooks.
9. Store studio opening hours and public holidays as data.
10. Set up hosting, HTTPS, the production Stripe webhook, daily database backups and uptime monitoring.

## Running locally

### Option A: development servers (recommended on this computer)

PostgreSQL runs in Docker; the API and website run with Node.

1. One-time setup, in PowerShell from the project folder:

   ```powershell
   cd "C:\Users\GF63\Downloads\beautyparloraus-codewithbackend (3)\beautyparloraus-codewithbackend"
   Copy-Item .env.example .env
   notepad .env
   ```

   In `.env`, set `DB_PASSWORD`, `ADMIN_PASSWORD` (12+ characters) and `ADMIN_JWT_SECRET`. Generate the secret with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

   Then install dependencies:

   ```powershell
   cd backend; npm install; cd ..
   cd frontend\beautyParlor; npm install; cd ..\..
   ```

2. Start the database. Docker Desktop must be running.

   ```powershell
   docker compose up -d db
   ```

3. Start the API in a new terminal. It creates the tables and sample data on first run.

   ```powershell
   cd "C:\Users\GF63\Downloads\beautyparloraus-codewithbackend (3)\beautyparloraus-codewithbackend\backend"
   npm run dev
   ```

4. Start the website in another terminal:

   ```powershell
   cd "C:\Users\GF63\Downloads\beautyparloraus-codewithbackend (3)\beautyparloraus-codewithbackend\frontend\beautyParlor"
   npm run dev
   ```

5. Open:
   - Customer website: <http://localhost:5173>
   - Admin dashboard: <http://localhost:5173/admin>. Sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD` from `.env`.
   - API health check: <http://localhost:5000/api/health>

To stop, press Ctrl+C in each terminal, then run `docker compose stop db`.

### Option B: everything in Docker

This needs port 8080 to be free.

```powershell
cd "C:\Users\GF63\Downloads\beautyparloraus-codewithbackend (3)\beautyparloraus-codewithbackend"
docker compose up --build
```

- Customer website: <http://localhost:8080>
- Admin dashboard: <http://localhost:8080/admin>

Stop with `docker compose down`. Do not add `-v`: that deletes the database.
