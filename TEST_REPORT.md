# Test report — Brow Beauty Hub 2.0.0

Tested 1–2 December 2026 (final verification of the handover copy on 2 December, section 8) on Windows 11 with Docker Desktop 29.4, Node 26 (host tools) and Node 22 (containers), PostgreSQL 16, Chrome (headless) and Stripe's official mock API (`stripe/stripe-mock`). Every result below was produced by running the code; nothing is assumed.

## Summary

| Suite | Result |
|---|---|
| Backend unit tests (`npm test`): scheduling, exact 20% deposits, payment holds, webhook signatures, schema safety, every email template | **Pass** |
| Backend integration tests (`npm run test:integration`): 42 end-to-end scenarios against PostgreSQL 16 and stripe-mock | **42 / 42 pass** |
| Upgrade test (`npm run test:upgrade`): database built by the previous release, with business data | **7 / 7 pass** |
| Upgrade of a copy of the real older database on this computer | **Pass** — all 16 tables, every row and value kept |
| Browser tests (Chrome) against the Docker installation | **18 / 18 pass**, no console or server errors |
| Windows scripts: SETUP, START, STOP, BACKUP, RESTORE, UPDATE, IMPORT_PREVIOUS_WEBSITE | **Pass** (details below) |
| Bringing the previous website's live database into the new installation | **Pass** — all 16 tables identical in every original column (section 8) |
| Fresh installation from the final ZIP | **Pass** (section 5) |
| Frontend type check, lint, production build | **Pass** (0 errors, 0 warnings) |
| Production dependency audit | **0 vulnerabilities** (backend and frontend runtime) |

## 1. Requirement checklist

| Required scenario | How it was tested | Result |
|---|---|---|
| Fresh installation from the final ZIP | ZIP extracted to an empty folder, SETUP run, health and login checked (section 5) | Pass |
| Existing database migration without data loss | `upgrade.test.js` with fixture from the previous release; plus a read-only copy of the original running database (section 4) | Pass |
| Owner login | Integration + browser (`/admin/login` → Dashboard) | Pass |
| Creation of a new product | Integration (API) + browser (form, picture upload, appears in shop) | Pass |
| Updating a product image and description | Integration: new main picture and description shown on the public product | Pass |
| Creating a new product category | Integration + browser | Pass |
| Creating a new service category | Integration + browser; a service added to it | Pass |
| Editing homepage images and text | Integration (draft with banner picture) + browser (heading) | Pass |
| Website changes appearing after publication | Draft invisible to visitors, preview shows it, published change visible on the public site without rebuild; rollback to original | Pass |
| Adding multiple products to the cart | Integration quotes with several lines; browser cart/checkout page | Pass |
| Checkout with a delivery address | Address, unit, state, instructions stored on the order and shown in admin; missing address refused; non-delivered state refused | Pass |
| Successful Stripe test-mode product payment | Signed webhook for a checkout created through stripe-mock | Pass (mock — see section 6) |
| Automatic stock deduction | 25 on hand, 2 sold → 23 | Pass |
| Failed payment without permanent stock deduction | `async_payment_failed`: shelf unchanged, held units released | Pass |
| Duplicate webhook without duplicate stock deduction | Same event twice and a new event id for the same session: one deduction, one stock movement | Pass |
| Two customers attempting to purchase the last unit | Stock set to 1, two parallel checkouts: one 201, one 409; product shows out of stock | Pass |
| Full appointment payment | $99 booking held as awaiting payment, confirmed only by the matching session; duplicate webhook does not double the payment | Pass |
| Exact 20% appointment deposit | $99 → online $19.80 | Pass |
| Correct remaining balance | $79.20 due, recorded at the studio by staff → Fully paid; overpayment refused | Pass |
| Prevention of duplicate appointment bookings | Six parallel requests for one chair: exactly one wins; a payment hold blocks the slot | Pass |
| Expiration of unpaid reservations | Expired hold frees the slot, another guest books it; late payment is refunded automatically | Pass |
| Order cancellation and eligible stock restoration | Cancel with restock returns exactly the units sold, once; second attempt refused | Pass |
| Staff permission restrictions | 11 owner-only endpoints refused for staff with 403; staff dashboard without takings; managers limited to their location | Pass |
| Persistence of uploaded images after restarting Docker | STOP.bat + START.bat, and two image rebuilds via UPDATE.bat: pictures still served (HTTP 200) | Pass |
| Database and media backup and restoration | BACKUP.bat → change data → RESTORE.bat: change gone, pictures served; server `deploy/backup.sh` also run | Pass |
| Mobile responsiveness | Headless Chrome at 390×844: home, shop, booking, checkout and admin have no sideways scrolling; admin menu opens | Pass (emulated — see section 6) |
| Frontend production build | `npm run build` | Pass |
| Backend integration tests | 42 scenarios | Pass |
| Booking and order email functionality | Every template rendered and checked (reference, amounts, tracking, escaping); sending path exercised with email off; logging on failure | Pass for content; **real delivery not tested** (section 6) |
| Production security configuration | API refuses weak secrets in production; only the website port is published locally; only 80/443 in production (`docker compose config`); Caddyfile validated; security headers present | Pass |

## 2. Integration scenarios (backend)

```
PASS  fresh install creates every table and seeds the data
PASS  re-running migrations keeps existing data and adds no duplicates
PASS  owner signs in; wrong password and fake tokens are refused
PASS  guest books two treatments back to back; total time and price are server-side
PASS  the same chair cannot be double-booked, even by parallel requests
PASS  past dates, off-grid times and unqualified treatments are refused
PASS  closures remove slots and block bookings
PASS  guest can look up, reschedule and cancel with the reference
PASS  reschedule inside the cutoff is refused; cancel is allowed
PASS  owner creates manager and staff accounts; studio scoping is enforced
PASS  disabling an account signs it out immediately
PASS  staff check in, complete, and illegal status jumps are refused
PASS  stock cannot go negative; transfers and audit trail are recorded
PASS  old public order endpoint is gone; checkout validates the cart
PASS  Stripe webhook confirms a paid order exactly once and flags wrong amounts
PASS  Stripe webhook marks a booking deposit paid
PASS  every console screen loads without a server error
PASS  store: owner configures delivery, GST and a discount code
PASS  store: quote shows subtotal, discount, delivery, GST and total from the server
PASS  store: checkout creates one Stripe session; a repeated submit reuses it
PASS  store: payment confirms the order once, deducts stock once, counts the code once
PASS  store: success page, tax invoice and admin list show the paid order
PASS  store: partial then full refund updates payment status without double counting
PASS  store: cancelled, failed and expired checkouts are closed and never fulfilled
PASS  store: a changed cart replaces its open checkout instead of adding a second order
PASS  categories: owner adds product and service categories; renaming keeps qualifications
PASS  media: uploads are checked by content, optimised, and served safely
PASS  products: owner adds a product with pictures, variants and stock; the shop shows it
PASS  stock: checkout reserves units, payment deducts them once, a failed payment releases them
PASS  orders: packed, shipped with tracking, then cancelled with stock returned exactly once
PASS  stock: two customers reaching for the last unit, exactly one gets it
PASS  bookings: full online payment confirms only after the verified Stripe webhook
PASS  bookings: exact 20% deposit, $79.20 balance, recorded at the studio by staff
PASS  bookings: an unpaid reservation expires and frees the slot; a late payment is refunded
PASS  bookings: guest cancellation in good time refunds the online payment
PASS  permissions: staff and managers are limited by the server, not only the menu
PASS  website content: draft, preview, publish, discard, rollback; unsafe links refused
PASS  accounts: password change, emailed reset link, and lockout after repeated failures
PASS  discounts: product- and category-specific codes only discount matching items
PASS  in-store sales update stock and the dashboard; exports download
PASS  services: owner edits a service price, picture and locations; old bookings keep their price
PASS  audit log records who changed what

42 passed, 0 failed
```

The media scenario also checks that a text file named `.jpg`, an SVG and a truncated PNG are refused, that a 3000 px image is reduced to 2400 px, and that files are served with `nosniff`.

## 3. Browser tests (Docker installation, Chrome)

```
PASS  public page / renders                (and /about, /services, /lookbook, /locations, /shop, /faq, /policies/cancellation)
PASS  shop: product page shows pictures, price and options; add to cart; checkout form
PASS  booking: guest books a treatment (pay in studio while Stripe is off) and gets a reference
PASS  mobile: homepage and shop fit a phone screen without sideways scrolling
PASS  admin: owner signs in at /admin/login and lands on the dashboard
PASS  admin: every menu page opens without errors   (22 admin pages)
PASS  admin: owner creates a product category
PASS  admin: owner creates a service category
PASS  admin: owner adds a product with an uploaded picture; it appears in the shop
PASS  admin: owner edits homepage text, previews, publishes; the public site changes without a rebuild
PASS  admin: mobile layout opens the menu

18 passed, 0 failed — no browser console errors or server errors
```

Screenshots from this run are in `docs/screenshots`.

## 4. Upgrading existing databases

**Previous release with business data** (`backend/tests/fixtures/legacy-v1.sql`, built by the previous code): orders in every old status, paid and unpaid bookings, a 5-character legacy reference, stock movements, accounts, notes, discount codes and owner edits. After migrating: identical row counts and checksums of products, menu, stock and reviews; statuses mapped as documented; paid deposits became "Deposit paid"; locations R, H2, H3, HB preserved; every staff qualification carried over; running the upgrade twice changes nothing.

**Real older database on this computer** (the original, pre-audit version running in another Docker project): copied read-only into a disposable test database and migrated. All 16 existing tables kept the same row counts (including two legacy tables, `blogs` and `contact_messages`, that the new code does not use), booking/product/menu/stock checksums unchanged, 19 new tables added. The original database was not modified.

## 5. Windows scripts and installation

| Script | Test | Result |
|---|---|---|
| SETUP.bat | On this computer ports 8080 and 8081 were in use by other programs; SETUP chose 8082, generated secrets, built, started, applied 5 migrations, seeded the catalogue, created the owner account, health OK | Pass |
| SETUP.bat again | Safe to repeat: data kept, existing owner detected | Pass |
| START.bat / STOP.bat | Stop keeps volumes; start brings everything back healthy | Pass |
| BACKUP.bat | Database dump (verified with `pg_restore --list`) and media archive | Pass |
| RESTORE.bat | Number and `RESTORE` confirmation; safety backup made first; data and pictures restored; a damaged backup file is refused with nothing changed | Pass (defects found and fixed during testing: root-owned temporary files; restoring an older-version backup skipped its upgrade — see section 8) |
| IMPORT_PREVIOUS_WEBSITE.bat | Finds the previous website's database in Docker, copies it (read only), safety backup, loads and upgrades it, keeps the admin accounts | Pass (section 8) |
| UPDATE.bat | Backup, rebuild, restart, migrations; run three times | Pass |
| deploy/backup.sh | Run against the stack; dump verified | Pass |
| deploy/restore.sh | Executed against a test stack (with the standard Compose file instead of the production one): damaged backup refused with nothing changed; good backup restored and site healthy | Pass |

**Fresh installation from the final ZIP**: the test stack was removed, `BrowBeautyHub_Production_Ready.zip` was extracted into an empty folder and SETUP was run from there with no other files. Result recorded in section 7.

## 6. Not tested, and why

| Item | Reason | What was done instead / what to do |
|---|---|---|
| Real Stripe Checkout pages, real card payments, Apple Pay, Google Pay, Afterpay | No Stripe account keys were available | Every Stripe API request was validated by Stripe's official mock server; webhooks were sent with real HMAC signatures. Run the test plan in DEPLOYMENT.md §8 with test keys before going live. |
| Real email delivery through Resend | No Resend key or verified domain | Templates rendered and checked; send failures are logged and never affect orders or bookings. Follow DEPLOYMENT.md §9 and send a test booking. |
| HTTPS certificate issuance | Needs a public server and domain | Caddyfile validated with `caddy validate`; production Compose configuration checked. |
| S3-compatible media storage | No bucket credentials | Local volume storage fully tested; S3 code path uses the AWS SDK and is documented. |
| Physical phones and tablets | No devices attached | Chrome mobile emulation at 390×844; check on a real phone after deployment. |
| Load testing | Out of scope | Concurrency tested for double booking and the last unit of stock. |

## 7. Fresh installation from the final ZIP

1. The test installation and its volumes were removed (`docker compose down -v`).
2. `BrowBeautyHub_Production_Ready.zip` was extracted into an empty folder.
3. `SETUP.bat` was run from that folder (owner details supplied through the documented `BBH_OWNER_*` settings, browser opening suppressed with `BBH_NO_BROWSER=1`). It built the images, created the database, applied 5 migrations, loaded the 45-product catalogue and starting content, created the owner account and reported the addresses. A first run that was deliberately interrupted at the owner prompt was simply run again and completed, confirming SETUP is safe to repeat.
4. The full browser suite (section 3) was run against this installation: **18 / 18 pass, no console or server errors.**

Result: **Pass.**

## 8. Final verification of the handover copy (2 December 2026)

**Which copy is final.** `beautyparloraus-codewithbackend (3)\beautyparloraus-codewithbackend` is the working project. `BrowBeautyHub_Production_Ready\BrowBeautyHub` (an extraction of the earlier ZIP) was compared file by file: the same 247 files, no differences. `beautyparloraus-codewithbackend (3).zip` in Downloads is the original download (an older version, before the audit fixes); it was left untouched.

**Nothing from the original is missing.** Compared against the original download:
- All 45 products: identical names, categories, prices and descriptions. All 46 services (`salon.sql`, `salon-data.js`): identical.
- Logo, hero video (`Final_5sec.mp4`, `.webp`), product catalogue CSV and payment links CSV: byte-identical.
- Five removed source files (`bbhData.ts`, `pageData.ts`, `salonData.ts`, `types/adminProducts.ts`, `DOCKER.md`): all 26 text items and all picture links they held are in the database defaults and migrations; only the old Setmore/Square booking links were removed on purpose (see CHANGELOG).
- The original product seed deleted and re-created all products each time it ran; the new one only adds missing products.

**Defect found and fixed.** RESTORE.bat and `deploy/restore.sh` restored over the existing database, which kept the newer migration records; a backup from an older version (or the previous website's database) would therefore not have been upgraded. Both now load the backup into a new, empty database and swap it in only after a complete, error-free restore; migrations then bring it up to date. Damaged files are refused with nothing changed.

**New: bringing over the previous website's data.** The previous version still runs on this computer (Docker project `beautyparloraus-codewithbackend`) and holds 3 bookings, 3 reviews, 2 blog posts, 2 purchase orders, 2 stock movements, 45 products, 46 services, 8 staff and 18 stock lines. A new installation does not see that data automatically, so `IMPORT_PREVIOUS_WEBSITE.bat` was added.

Test, on an isolated copy of the final project (separate Docker project name):
1. SETUP (unattended): port 8080 is used by another program here, so 8082 was chosen; 5 migrations; owner account created.
2. IMPORT_PREVIOUS_WEBSITE: the previous database was found, copied with `pg_dump` (read only), safety backup made, loaded, upgraded by the 5 migrations, owner account kept. Report: 3 bookings, 45 products, 46 services. (A first run stopped safely before changing anything because Windows PowerShell 5.1 treated a harmless database notice as an error; fixed, then passed.)
3. Every one of the 16 original tables compared, every original column, every row: **identical**. The owner signed in with the account created at SETUP.
4. RESTORE: damaged backup refused, nothing changed, site running; pre-import backup restored (0 bookings, owner and migrations intact); post-import backup restored (3 bookings).
5. `deploy/restore.sh`: same two cases, pass.
6. Unit tests pass; integration **42 / 42**; upgrade **7 / 7**; browser suite against the imported data **18 / 18**, no console or server errors.
7. The previous website's database was only read. Test installation, volumes, images and test containers were removed afterwards.
