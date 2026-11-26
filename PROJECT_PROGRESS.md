# Brow Beauty Hub — project progress

Last updated: 26 November 2026. The full audit is in `AUDIT.md`. Docker and accounts are in `DOCKER.md`. Connecting Stripe is in `STRIPE_SETUP.md`.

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
- **Online store checkout through Stripe Checkout, in AUD:**
  - Cards (Visa, Mastercard), Apple Pay, Google Pay and Afterpay, as enabled in the Stripe Dashboard.
  - Free pick-up from any of the four studios, or delivery at a fee the owner sets, with an optional free-delivery threshold.
  - Discount codes: percent or dollars off, with minimum spend, usage limit and dates.
  - The cart shows subtotal, discount, delivery, total and, when GST is on, the GST included. Every figure comes from the server.
  - A double click or the back button reuses the same checkout instead of creating a second order. A changed cart closes the old checkout.
  - Products linked to a stock line cannot be bought beyond what is on the shelf, and show "Out of stock" at zero.
  - Customers receive a confirmation email and a receipt, or a tax invoice when GST is on.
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
- **Shop orders:**
  - Payment status from Stripe: paid, failed, partly refunded or refunded.
  - Totals breakdown, invoice link, and stock-shortfall and amount-mismatch warnings.
  - Fulfilment statuses and customer emails.
  - Owner-only full or partial refunds through Stripe.
- **Shop settings (owner):** delivery fee and dispatch studio, GST registration with business name and ABN, and discount codes.
- **Product catalogue management**, including linking each product to a stock line.
- Team access page for owners. An audit log records who changed what.

### Platform

- The database schema is created and upgraded automatically on startup. Every change is additive and never deletes data.
- A database constraint prevents double booking.
- Booking and order emails through Resend.
- **Signature-checked Stripe webhooks**, de-duplicated by event id:
  - A paid order is confirmed in one locked transaction that records the payment, counts the discount use and deducts stock exactly once.
  - Failed, expired, cancelled and refunded payments update the order without fulfilling it.
  - A charged amount that differs from the order total is held for review.
- In production, the API refuses to start with default or weak secrets. Live Stripe keys are ignored outside production.

## Test results

Run on 26 November 2026.

| Check | Command | Result |
|---|---|---|
| Backend unit tests, schedule and webhook checks | `cd backend; npm test` | Pass |
| End-to-end suite on PostgreSQL 16 and Stripe's official mock API (`stripe/stripe-mock`) | `cd backend; npm run test:integration` | 26 of 26 pass, including 8 store checkout checks |
| Upgrade of a database built from the original schema | One-off script | Existing data preserved |
| QR pass round trip | See `frontend/beautyParlor/src/lib/qr.selfcheck.ts` | Pass |
| Frontend type check | `npx tsc -b` | Pass |
| Frontend lint | `npx eslint .` | Pass, 0 errors |
| Frontend production build | `npm run build` | Pass |
| Full Docker stack in production mode | `docker compose up --build` | Backend healthy; site and API served through Nginx |

## Known limitations

- **Not tested with a real Stripe account.** Every Stripe request was validated against Stripe's official mock server, and webhook events were simulated with real signatures. The hosted payment page, Apple Pay, Google Pay and Afterpay still need a manual pass with your test keys; see `STRIPE_SETUP.md`.
- **Resend email delivery** was not run with real credentials.
- **Refunds do not return stock automatically.** Refunded items may not come back, so adjust stock in Inventory when they do.
- **GST treats every product as taxable.** GST-free items are not supported yet.
- **Invoices use the current settings.** The business name and ABN come from Shop settings when the invoice is opened, not as they were at the time of sale.
- **Discount use is counted at payment.** Two customers paying at the same moment with the last use of a limited code can both succeed.
- **Port 8080 is in use on this computer.** Another program held it during testing, so the Docker frontend could not start on it. The development servers below avoid this port.
- **Opening hours disagree.** The booking flow and the Locations page show different hours. Bookable times come from each therapist's roster.
- **Popup discount codes are sent by hand.** Discount popup sign-ups are saved, but codes are not emailed automatically. Create the code in Shop settings and email it.
- **Booking deposits are refunded in the Stripe Dashboard.** Only shop orders have a refund button.
- **Each product must be linked to a stock line once.** Shop products only reduce inventory after an owner links them in Shop catalogue.
- **Sample data.** The seeded roster and stock levels are examples.
- **Not tested on real devices.** Mobile layouts were not checked on physical phones.

## Remaining tasks

1. Connect your Stripe test account and run the checks in `STRIPE_SETUP.md` section 6, including Apple Pay, Google Pay and Afterpay.
2. Configure Resend and confirm booking and order emails arrive.
3. Confirm the correct opening hours, GST registration, reschedule cutoff and delivery fee. Then enter them in Shop settings.
4. Replace the sample roster and stock with real data. Create named staff accounts, then turn off the `.env` owner login.
5. Link each shop product to its stock line in Shop catalogue.
6. Add suppliers and multi-line purchase orders.
7. Add low-stock email alerts.
8. Add a refund button for booking deposits.
9. Store studio opening hours and public holidays as data.
10. Set up hosting, HTTPS, the production Stripe webhook, daily database backups and uptime monitoring.

## Running locally

### One click (Windows)

Double-click these files in the project folder:

| File | What it does |
|---|---|
| `START.bat` | Starts Docker Desktop if needed, then the preview database, the API on port 5050 and the website on port 5180. Opens the website when everything is ready. Safe to run again: anything already running is reused. |
| `START_ADMIN.bat` | Same, then opens the admin dashboard at http://localhost:5180/admin. |
| `STOP.bat` | Stops the preview website, API and database container. No data is deleted. Docker Desktop and other projects are left alone. |

- **Settings** are in `.env.preview` in the project folder. It is not committed to Git; `.env.preview.example` is the template. Add Stripe test keys there to switch on the shopping cart.
- **Logs** are in the `logs` folder.
- **If a port is in use** by another program, START.bat stops and names that program instead of interfering with it.
- **The logic** lives in `tools/preview.ps1`. Run `powershell -File tools\preview.ps1 status` to see what is running.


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
