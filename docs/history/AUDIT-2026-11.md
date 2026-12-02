# Brow Beauty Hub — platform audit and changes

Audit date: 26 November 2026. Every feature below was traced from its page through the API and controller to the database, then exercised against a real PostgreSQL database.

## Summary

The customer site and studio console were well structured, but several core paths were broken or unsafe:

- **A fresh Docker install could not start.** `schema.sql` includes `salon.sql`, which was never mounted into the container, so database setup failed and none of the bookings, roster or stock tables existed.
- **Re-running the product seed deleted order history.** `products.sql` deleted every order line before reloading products. `schema.sql` dropped the orders table.
- **The public order API trusted the browser.** Anyone could create an order at any price, which also triggered a confirmation email.
- **Booking marked appointments as paid without payment.** The booking page showed a card form that sent nothing to Stripe, then flagged the booking as paid.
- **Time was not Sydney time.** "Today" and "has this slot passed" used the server clock, which is UTC in Docker.
- **There were no roles.** One shared login or key could see and change every studio, price and order.

All of these are fixed. The details follow.

## Feature status

| Area | Before | Now |
|---|---|---|
| Homepage, About, Lookbook, Locations | Working. Content is static by design. | Unchanged |
| Services and pricing | Working, live from the database | Unchanged |
| Online booking | Working for one treatment. Fake payment step. Server-local time. | One to four treatments per visit. Sydney time. Real Stripe deposits when enabled. |
| Manage booking | Working. No change cutoff. Full contact details exposed. | Reschedule cutoff enforced on the server. Contact details masked. Deposit payment. |
| Booking emails | None, though the page said one was sent | Received, confirmed, declined, moved, cancelled and deposit emails through Resend |
| QR passes and check-in | Scan opened the booking; no check-in | Check-in recorded with time; scan warns about other days and other studios |
| Diary, requests, walk-ins | Working. Walk-in therapist list broke outside the selected studio. No locking. | Fixed. All changes run in a locked transaction with status-transition rules. |
| Clients | Working | Search, and limited to the person's studio |
| Roster | Working. No skills editor. | Skills editor. Warns about bookings left outside new hours. |
| Treatments | Edit only | Owner-only editing, and new treatments can be added |
| Closures | Working. Ignored the studio selector. | Scoped per studio. Lists the appointments already inside a new closure. |
| Inventory | Partial. The ± buttons set stock to 0 or 1. Shortfalls were silently clamped to zero. | Fixed. Shortfalls refused. Transfers, damaged and expired stock, reasons, balance history, retail valuation. |
| Reports | Working, all-time only, assumed 9-hour days | Date range, rostered-hours utilisation, deposits, shop sales |
| Shop | Per-product Payment Links only. 5 products could not be bought. | Cart with server-priced Stripe Checkout, pick-up or delivery. Payment Links remain the fallback. |
| Shop orders | Mixed unpaid and paid orders | Paid orders only, fulfilment statuses, unpaid checkouts kept separately |
| Discount popup | Discarded what people typed | Sign-ups saved for the owner to follow up |
| Console sign-in | One shared account and a legacy key | Named accounts with owner, manager and staff roles; sessions revocable |

## What changed

### Database

- `schema.sql`, `migrations.sql` and `salon.sql` are now fully additive. There is no `DROP`, `DELETE` or `TRUNCATE` anywhere. The old `DROP TABLE services` was removed and the table is left in place.
- The backend applies the schema on every start (`backend/src/db/migrate.js`). It inlines `\ir` includes, takes an advisory lock, and seeds only empty tables. Docker no longer relies on init scripts.
- `products.sql` only inserts products whose name is not already present.
- New tables: `booking_items`, `admin_users`, `audit_log`, `newsletter_signups`.
- New columns for check-in, cancellation and deposit tracking on bookings; fulfilment and payment on orders; notes, references and balances on stock moves.
- An exclusion constraint guarantees that no two live appointments for one therapist overlap. New CHECK constraints are added `NOT VALID`, so old rows can never block startup.
- Every database session runs on Australia/Sydney time. DATE columns are returned as plain strings, so dates no longer drift.

An existing database built from the old schema was upgraded in testing, and its bookings, orders and products were preserved.

### Bookings

- All writes go through `backend/src/services/bookingService.js`. It validates the studio, the date against Sydney time, the start time against the 30-minute grid, the therapist's qualifications, roster and closures, and other appointments. It does this inside one transaction with the therapist rows locked.
- Six simultaneous requests for the same chair produce exactly one booking.
- Guests can reschedule online until `BOOKING_CHANGE_CUTOFF_HOURS` before the start, which defaults to 24 to match the copy on the site. Inside that window they must phone. They can cancel until the start time; inside the window a paid deposit is marked as forfeited.
- References are now 8 characters from a cryptographic generator. Old 5-character references still work. Lookups are rate limited.

### Payments

- Prices, delivery fees and totals are calculated on the server. The browser only sends product ids and quantities.
- Webhooks are signature-checked. Confirmation only matches orders still awaiting payment, so Stripe retries cannot double-confirm or double-email. A charged amount that differs from the order total is held as `payment_review`.
- Live Stripe keys are ignored outside production.
- All prices are in AUD.

### Security

- Passwords are hashed with scrypt. Sign-in is rate limited. Tokens are HS256 with issuer and audience checks, 12-hour expiry, and server-side revocation.
- Managers and staff are pinned to their studio **on the server**. Asking for another studio's data returns only their own, or a 403.
- The legacy `x-admin-key` is off unless explicitly enabled, and never works in production.
- In production the API refuses to start with default or weak secrets, or with Stripe enabled but no webhook secret.
- Internal error details are hidden from production responses. Database errors are translated into clear messages.
- Customer text is escaped in emails. Product links must be `https://`, which blocks `javascript:` links.
- The backend container runs as a non-root user. The database and API ports bind to localhost only.

### Frontend

- Shared request helper that signs people out cleanly when a console session expires or is revoked.
- Role-aware sidebar, studio switcher and read-only states.
- Sydney dates in the booking and console calendars. Correct cents in prices, so $12.50 is no longer shown as $13. Calendar files carry the Sydney timezone.
- The console is loaded only when needed, which cut the customer bundle from 556 kB to 340 kB.
- ESLint now passes with no errors, down from 13.

## Verification

| Check | Result |
|---|---|
| Backend unit tests (`npm test`) | Pass |
| QR pass round-trip self-check | Pass |
| Integration suite against PostgreSQL 16 (`npm run test:integration`) | 18 of 18 pass |
| Upgrade of a database built from the original schema | Data preserved |
| `docker compose up --build` in production mode | Backend healthy; site and API served through Nginx |
| Production start with default secrets | Refused |
| Frontend type-check, lint and production build | Pass |

Not verified: real Stripe Checkout pages, because no test keys were available, and real email delivery through Resend. Both need a pass with test credentials before launch.

## Decisions needed from the business

1. **Opening hours disagree.** The booking flow says "Mon–Fri from 9:30, Thu to 9pm, Sat 9–5, Sun 10–5" (`backend/src/db/salon-data.js`). The Locations page says "Mon–Sat 9am–7pm, Sun 10am–5pm" (`frontend/beautyParlor/src/data/pageData.ts`). Bookable times come from each therapist's roster, not either text.
2. **GST.** Prices are charged as listed and GST is not separated out. If the business is registered, decide whether prices include GST and whether tax invoices should show it. Stripe Tax can then be enabled.
3. **Reschedule cutoff.** The default is 24 hours, matching the existing site copy. Change `BOOKING_CHANGE_CUTOFF_HOURS` if the policy differs.
4. **Delivery.** Delivery is off until the owner sets a fee in Shop settings. Pick-up from any studio is free.
5. **Discount codes.** Sign-ups are saved at `GET /api/signups` for owners, but codes are not generated or emailed automatically, and checkout has no discount field yet.
6. **Deposit refunds.** Cancelling outside the cutoff does not refund automatically. Refund in the Stripe dashboard.
7. **Sample data.** The seeded roster and stock levels are examples. Replace them, or start production with `SEED_SALON_DATA=false`.

## Recommended next steps

1. **Link shop products to inventory.** The `products` and `inventory_items` tables are separate, so online sales do not reduce stock and the shop cannot show availability. Add an `inventory_item_id` to products, and deduct stock from the pick-up studio when an order is confirmed.
2. **Suppliers and multi-line purchase orders.** The supplier is a text field on each item and a purchase order holds one item. A `suppliers` table and order lines would support real supplier ordering and costing.
3. **Low-stock emails.** Alerts appear in the console only. A daily email to each studio manager would close the loop.
4. **Refunds and partial refunds.** Handle `charge.refunded` webhooks so refunded orders and deposits update automatically.
5. **Studio opening hours as data.** Store opening hours and public holidays per studio, rather than relying only on rosters and manual closures.
6. **Monitoring.** Add error reporting and an uptime check on `/api/health`, and back up the database volume daily.
