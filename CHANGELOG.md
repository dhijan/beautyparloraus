# Changelog

## 2.0.0 — Production-ready release (December 2026)

Upgrade of the existing Brow Beauty Hub project. The public website keeps its design, branding, animations, images, products, services, prices and business information; everything below was added on top of the existing code.

### Online shop
- Products, categories, prices, pictures and stock come only from the database. Hard-coded product, category and picture lists in the frontend were removed.
- Product page with picture gallery, sale price, sizes/shades as options, online availability and pick-up availability per studio.
- Shop filters by database category, search across name and description, sorting, "in stock only".
- Cart limited to the units available. New checkout page: contact details, Australian delivery address (street, unit, suburb, state, 4-digit postcode, country, delivery instructions), standard or express delivery or free studio pick-up, discount code, server-calculated total in AUD.
- Shipping settings in the admin: standard and express prices and delivery times, free-delivery threshold, states delivered to, pick-up locations, online fulfilment location, checkout hold time.
- Discount codes can target the whole order, chosen products or chosen categories; limited codes cannot be over-used by simultaneous checkouts.
- Order statuses: Awaiting payment, Payment received, Processing, Packed, Shipped, Delivered, Ready for pick-up, Collected, Cancelled, Refunded. Existing orders were mapped (confirmed → Payment received, ready → Ready for pick-up, completed → Delivered/Collected).
- Courier, tracking number and tracking link; status history; internal notes; automatic customer emails on status changes.

### Stock
- Units are reserved when checkout starts (stock rows locked in a transaction), deducted once when Stripe confirms payment, and released when a payment fails, expires or is abandoned. Two customers cannot buy the last unit.
- Duplicate or replayed webhooks cannot deduct stock twice.
- Cancelled or refunded orders can return their items to stock, once.
- In-store sales record the sale price for reports; customer returns; owners can add and archive stock lines; products create their own stock line with opening counts.

### Appointment booking and payments
- Guests choose **full payment** or an **exact 20% deposit** (integer cents from the database price; $99 → $19.80 now, $79.20 at the studio). Pay-in-studio stays available when Stripe is off or the owner allows it.
- Temporary reservation while paying (`awaiting_payment`, configurable hold), covered by the database's double-booking constraint; released automatically when unpaid.
- Confirmed only from a verified Stripe session. Failed, expired and duplicate events handled; a payment for a slot that was already taken is refunded automatically.
- Payment status per booking (Unpaid, Deposit paid, Fully paid, Partly refunded, Refunded), payment ledger, Stripe references.
- Staff record the remaining balance taken at the studio; managers and owners refund online payments.
- Owner-configurable cancellation and refund policy; guest cancellations refund automatically within it.
- Services can be limited to chosen locations; booking from a location or service page preselects it.
- Booking references, QR passes, check-in, rescheduling and the calendar are unchanged.

### Website management (CMS)
- Every word and picture on the Homepage, About Us, Services page, Lookbook, Locations, Shop page, header/footer/logo, announcement bar, promotional popup, FAQ, five policy pages and SEO titles/descriptions is editable.
- Homepage sections can be hidden, shown and reordered; special offers section; featured treatments and featured products.
- Save draft, Preview (site shown with drafts to signed-in staff), Publish, Cancel changes, earlier versions and "load original wording".
- Locations (names, addresses, phones, emails, hours, maps, pictures, highlights, pick-up) are editable records; the existing keys R, H2, H3, HB are preserved.
- New public pages: FAQ, Privacy, Terms, Delivery, Refund and Cancellation policies.
- Changes appear on the live site within about 15 seconds with no rebuild.

### Media library
- Upload from computer or phone, drag and drop, preview, multiple files, alt text, folders, reuse, replace everywhere, delete only when unused.
- Server-side checks of size, file signature and full image decoding; SVG and unknown files refused; images resized and stripped of metadata.
- Stored in a persistent Docker volume, or S3-compatible storage for production.

### Categories
- Product and service categories with stable ids, pictures, descriptions, subcategories, order, show/hide, archive and safe delete.
- Staff qualifications reference category ids, so renaming a category never breaks bookings or qualifications.

### Admin dashboard
- Reorganised menu: Dashboard, Bookings, Appointment calendar, Requests, Salon closures, Orders, Products, Product categories, Inventory, Services, Service categories, Customers, Staff management, Staff roster, Website management, Media library, Offers & discounts, Reviews, Reports, Business settings, User management, Backup & export, My account.
- Dashboard from real records: today's and upcoming appointments, takings, online and in-store product sales, pending orders, deposits received, outstanding balances, low and out-of-stock items, figures per location.
- New screens: Dashboard, Bookings, Products (rewritten), Categories, Staff management, Website management, Media library, Offers, Reviews, Business settings, Backup & export, My account, password reset.
- Responsive on desktop, tablet and phone; loading states, confirmations, success and error messages.

### Accounts and security
- Roles enforced on the server for every new endpoint; staff see no takings.
- Password change, emailed single-use reset links (stored hashed, one hour), sign-in by username or email, account lockout after 8 wrong passwords, owner unlock, never-remove-the-last-owner rule, audit log screen.
- The setup no longer relies on an `.env` owner password: SETUP.bat creates the owner's own account and generates all secrets.
- Uploaded files served with `nosniff` and a no-script content policy; Nginx security headers; database and API ports no longer published.

### Emails
- Branded templates for booking received/confirmed/paid in full/deposit/cancelled (with refund details)/rescheduled/refunded/payment failed, order confirmation, order status and tracking, refunds and password resets. Failures are logged and never affect payments, orders or bookings.

### Database
- Versioned migrations (`backend/src/db/migrations`, `schema_migrations` table) on top of the existing idempotent baseline. Fresh installs and upgrades follow the same path. No business data is dropped or rewritten except the documented status mapping.
- Background job releases expired booking holds and unpaid checkouts and refreshes caches.

### Installation and operations
- Windows: SETUP.bat, START.bat, START_ADMIN.bat, STOP.bat, BACKUP.bat, RESTORE.bat, UPDATE.bat (Docker only; no Node.js or PostgreSQL needed). Automatic free-port selection. START.bat and START_ADMIN.bat run the one-time setup automatically if it has not been done in that folder.
- IMPORT_PREVIOUS_WEBSITE.bat brings the previous version's bookings, products, services, stock and reviews into a new installation (read-only copy, safety backup, admin accounts kept).
- RESTORE.bat and `deploy/restore.sh` restore into a new, empty database and swap it in only after a complete restore: damaged files change nothing, and backups from older versions are upgraded.
- Production: `docker-compose.prod.yml` with Caddy for automatic HTTPS, `deploy/backup.sh` and `deploy/restore.sh`, documented in DEPLOYMENT.md.
- Documentation: README.md, OWNER_GUIDE.md (with screenshots), DEPLOYMENT.md, TEST_REPORT.md. The earlier audit is kept in `docs/history`.

### Technical decisions
- **One opening-hours text per location.** The booking page and Locations page previously showed different hours; locations now hold one value, seeded from the Locations page. Bookable times still come from each therapist's roster.
- **Location "Book" buttons** now open this website's own booking with the studio preselected, instead of the old Setmore/Square links, so bookings use the diary and Stripe.
- **Deposit rule** changed from "20% rounded to $5, minimum $10" to exactly 20% as specified. Existing bookings keep the deposit they were made with.
- **Online payment by default.** With Stripe configured, guests pay in full or a deposit; "pay in studio" is an owner setting (off by default).
- **Cancellation policy wording** gained a refund rule matching the default settings (full refund 24 hours ahead). The owner should confirm it.
- **Cloudinary** is not used; S3-compatible storage covers production media.
- **Sharp** upgraded to 0.35.6 for libvips security fixes.
