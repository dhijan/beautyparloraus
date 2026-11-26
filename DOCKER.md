# Docker Setup

This setup runs three containers:

- `db`: PostgreSQL 16 on Sydney time. Its port is bound to this machine only.
- `backend`: Express API on port `5000`. It builds and migrates the database itself on every start.
- `frontend`: Nginx serving the React build on port `8080` and proxying `/api` to the backend.

## First run

1. Create the environment file:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Edit `.env`. Replace every `replace-with...` value. Generate the JWT secret with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```

   Keep `NODE_ENV=development` for local testing. With `NODE_ENV=production` the API refuses to start if any secret is a default or too weak.

3. Start everything:

   ```powershell
   docker compose up --build
   ```

4. Open `http://localhost:8080`. The console is at `http://localhost:8080/admin`.

## Database setup and upgrades

The backend runs `backend/src/db/migrate.js` every time it starts:

- `schema.sql`, which includes `migrations.sql` and `salon.sql`, creates anything missing. Every statement is additive and safe to repeat. Nothing is ever dropped or deleted.
- Starter content is loaded only into empty tables: reviews, homepage stats, the product catalogue, the treatment menu, and the sample roster and stock take.
- Set `SEED_SALON_DATA=false` to skip the sample roster and stock on a production database.

This works the same on a brand-new volume and on an existing one. The previous setup used Docker init scripts, which skipped `salon.sql` entirely and only ever ran on a brand-new volume.

To run the same thing by hand outside Docker:

```powershell
cd backend
npm run db:setup      # schema + starter data
npm run db:migrate    # schema only
```

`docker compose down -v` deletes the database volume and every booking, order and client in it. Only use it on a test machine.

## Console accounts

1. Sign in once with `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env`. That account is an owner.
2. Open **Team access** and create a named account for each person:
   - **Owner**: every studio, prices, products, reports and team access.
   - **Manager**: one studio. Diary, roster, closures, stock, reports and shop orders.
   - **Staff**: one studio. Diary, check-in, walk-ins, client notes, and recording stock sales or usage.
3. Clear `ADMIN_PASSWORD` in `.env` and restart to turn off the shared bootstrap account.

Accounts can also be created from the command line:

```powershell
cd backend
npm run admin:user -- --username nadia --role manager --studio R --name "Nadia"
```

Studios: `R` Roselands, `H2` Hurstville L2, `H3` Hurstville L3, `HB` Hornsby.

## Stripe

Use **test** keys (`sk_test_...`) everywhere except the live site. Outside `NODE_ENV=production` the API ignores live keys, so a development machine cannot take a real payment.

1. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in `.env`.
2. Point a Stripe webhook at `https://<your-domain>/api/stripe/webhook` with these events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `charge.refunded`
3. Locally, forward events with the Stripe CLI:

   ```powershell
   stripe listen --forward-to localhost:5000/api/stripe/webhook
   ```

With Stripe configured, the shop uses a cart with server-priced checkout, and guests can pay booking deposits online. Without it, the shop falls back to each product's Payment Link and bookings are paid in studio.

Delivery, the free-delivery threshold, GST tax invoices and discount codes are set in the admin dashboard under **Shop settings**. Full Stripe setup steps are in `STRIPE_SETUP.md`.

## Tests

```powershell
cd backend
npm test                 # no database needed

# Full end-to-end suite against a throwaway database and Stripe's mock API:
docker run -d --name bbh-test-pg -e POSTGRES_DB=bbh_test -e POSTGRES_USER=bbh `
  -e POSTGRES_PASSWORD=TestOnly-pg-9271 -p 127.0.0.1:55432:5432 postgres:16-alpine
docker run -d --name bbh-stripe-mock -p 127.0.0.1:12111:12111 stripe/stripe-mock:latest
npm run test:integration
docker rm -f bbh-test-pg bbh-stripe-mock
```

The integration suite drops and recreates the schema of the database it connects to. It refuses to run unless the database name contains `test`.

## Moving real data to another machine

```powershell
pg_dump -U beauty_user -h localhost -d beauty_parlour_db -Fc -f beauty_parlour_db.dump
docker compose cp beauty_parlour_db.dump db:/tmp/beauty_parlour_db.dump
docker compose exec db pg_restore -U beauty_user -d beauty_parlour_db --clean --if-exists /tmp/beauty_parlour_db.dump
```

Restart the backend afterwards so it applies any newer migrations to the restored data.

## Secrets

Never share or commit a real `.env`. Rotate any key that has been shared before.
