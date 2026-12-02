# Deploying Brow Beauty Hub to a live server

For the developer or hosting provider who puts the website online.

**Why a server is needed.** The office copy (SETUP.bat on a Windows computer) is for setup and testing and only that computer can open it. For customers to book and buy, the application must run on a public server with a domain name and HTTPS. Once it does, the owner manages everything at `https://<domain>/admin` from any device, and no office computer needs to stay on.

## 1. What you need

- A Linux server (Ubuntu 22.04/24.04 LTS recommended), 2 vCPU, 4 GB RAM, 40 GB disk. Any VPS works (DigitalOcean, Vultr, Linode, AWS Lightsail, Binary Lane in Australia).
- Docker Engine with the Compose plugin (`curl -fsSL https://get.docker.com | sh`).
- The domain, e.g. `browbeautyhub.com.au`.
- A Stripe account (live keys only when you go live) and a Resend account for email.

Open only ports **22** (SSH), **80** and **443** in the firewall. The database (5432) and API (5000) are never published; they exist only on the private Docker network.

```sh
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable
```

## 2. Domain

At your domain registrar, create DNS records pointing at the server's public IP:

| Type | Name | Value |
|---|---|---|
| A | `@` | server IPv4 |
| A | `www` | server IPv4 |
| AAAA (optional) | `@`, `www` | server IPv6 |

Wait until `ping browbeautyhub.com.au` answers with the server's address before starting (certificates need it).

## 3. Install

```sh
sudo mkdir -p /opt/browbeautyhub && cd /opt/browbeautyhub
# copy the project here (unzip BrowBeautyHub_Production_Ready.zip, or git clone)
cp .env.example .env
chmod 600 .env
```

Edit `.env`:

```ini
NODE_ENV=production
DOMAIN=browbeautyhub.com.au
ACME_EMAIL=owner@browbeautyhub.com.au
PUBLIC_SITE_URL=https://browbeautyhub.com.au
FRONTEND_URL=https://browbeautyhub.com.au

DB_PASSWORD=<openssl rand -base64 30>
ADMIN_JWT_SECRET=<openssl rand -base64 48>
INVOICE_SECRET=<openssl rand -base64 32>
ADMIN_USERNAME=
ADMIN_PASSWORD=

# A new, empty database starts with the sample roster and stock counts unless:
SEED_SALON_DATA=false
```

Start (Caddy obtains the HTTPS certificate automatically on first start):

```sh
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
curl -s https://browbeautyhub.com.au/api/health      # {"ok":true}
```

Create the owner's account (the password is read from the environment, not the command line):

```sh
read -s NEW_ADMIN_PASSWORD && export NEW_ADMIN_PASSWORD
docker compose exec -e NEW_ADMIN_PASSWORD backend node scripts/create-admin-user.js \
  --username simran --role owner --name "Simran" --email owner@browbeautyhub.com.au
unset NEW_ADMIN_PASSWORD
```

Tip: alias the long command: `alias dc='docker compose -f docker-compose.yml -f docker-compose.prod.yml'`.

### Moving the office copy's data to the server

If the previous version of the website ran on the office computer, first run **IMPORT_PREVIOUS_WEBSITE.bat** there so its bookings, products and stock are included. Then, on the office computer, run **BACKUP.bat**, copy `backups/<date>/` to the server, and:

```sh
deploy/restore.sh backups/<date>
```

## 4. HTTPS and SSL

`docker-compose.prod.yml` adds Caddy on ports 80/443. It gets free Let's Encrypt certificates for `DOMAIN` and `www.DOMAIN`, renews them automatically, redirects HTTP to HTTPS and `www` to the bare domain, and sets HSTS. Certificates are stored in the `caddy_data` volume. Nothing else to configure. If you already run a reverse proxy, omit the prod file, keep `WEBSITE_BIND=127.0.0.1`, proxy to `127.0.0.1:${WEBSITE_PORT}`, and set `TRUST_PROXY_HOPS=2`.

## 5. Production environment variables

All variables are documented in `.env.example`. The API refuses to start in production if `DB_PASSWORD`, `ADMIN_JWT_SECRET` or `ADMIN_PASSWORD` (when set) are weak or default, or if Stripe is on without `STRIPE_WEBHOOK_SECRET`. Never put secrets in the frontend: only `VITE_API_BASE_URL=/api` is built into the website.

## 6. PostgreSQL

PostgreSQL 16 runs in the `db` container with data in the `postgres_data` volume. The API applies schema migrations on every start (versioned, recorded in `schema_migrations`, never destructive). To use a managed database instead (e.g. AWS RDS, DigitalOcean Managed PostgreSQL), remove the `db` service, set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` for the backend, and make sure the user can create the `btree_gist` extension (or create it once as an admin: `CREATE EXTENSION btree_gist;`).

## 7. Persistent picture storage

**Default: local volume.** Uploads go to the `media_data` volume, served at `/media/...`. They survive restarts, rebuilds and `UPDATE`. Include them in backups (section 10).

**Optional: S3-compatible storage** (Amazon S3, Cloudflare R2, Backblaze B2, DigitalOcean Spaces, Wasabi). Recommended if you run more than one server or want storage separate from the server:

```ini
MEDIA_STORAGE=s3
S3_BUCKET=bbh-media
S3_REGION=auto                     # e.g. ap-southeast-2 for AWS Sydney
S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com   # empty for AWS
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
S3_PUBLIC_URL=https://media.browbeautyhub.com.au          # public URL of the bucket
S3_FORCE_PATH_STYLE=false          # true for MinIO
```

Make the bucket publicly readable (objects only), and use a key limited to that bucket. Files are stored under `media/YYYY/MM/<random>.<ext>`. Pictures already uploaded to the local volume keep their `/media/...` addresses; copy the volume's files to the bucket's `media/` prefix and update addresses with a one-off SQL `replace()` if you switch later. Cloudinary is not used.

## 8. Stripe (payments)

Test first, then go live.

1. **Test mode.** In the Stripe Dashboard switch on *Test mode*. Developers → API keys → copy the secret key `sk_test_...` into `STRIPE_SECRET_KEY`.
2. **Payment methods.** Settings → Payments → Payment methods: Cards on; Apple Pay and Google Pay on (no domain setup needed with Stripe-hosted Checkout); Afterpay/Clearpay if offered. Optionally create a Payment Method Configuration and set `STRIPE_PAYMENT_METHOD_CONFIGURATION=pmc_...`.
3. **Webhook.** Developers → Webhooks → Add endpoint `https://browbeautyhub.com.au/api/stripe/webhook`, events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `charge.refunded`

   Copy the signing secret `whsec_...` into `STRIPE_WEBHOOK_SECRET`. Restart: `dc up -d`.
4. **Test.** Card `4242 4242 4242 4242`, any future date and CVC. Check: a shop order shows *Payment received* in Orders and stock goes down; a booking with full payment shows *Fully paid*; a 20% deposit shows *Deposit paid* with the balance; a declined card `4000 0000 0000 0002` leaves nothing paid and releases stock; refunds from the admin reach Stripe. Stripe → Webhooks shows each delivery with response 200.
5. **Local testing** (office copy): `stripe listen --forward-to localhost:8080/api/stripe/webhook` with the Stripe CLI, and use the printed `whsec_...`.
6. **Go live.** Switch the Dashboard to live mode, complete business verification, create the same webhook in live mode, then set `STRIPE_SECRET_KEY=sk_live_...` and the live `STRIPE_WEBHOOK_SECRET`. Live keys are refused unless `NODE_ENV=production`.

Every amount is computed on the server; the webhook signature is checked; each event id is processed once; orders and bookings are confirmed only from Stripe's own data.

## 9. Resend (email)

1. Create an account at resend.com → Domains → add `browbeautyhub.com.au` and add the DNS records it shows (SPF, DKIM) at your registrar. Wait for *Verified*.
2. API Keys → create a key with *Sending access*.
3. `.env`:

   ```ini
   EMAIL_ENABLED=true
   RESEND_API_KEY=re_...
   EMAIL_FROM=Brow Beauty Hub <bookings@browbeautyhub.com.au>
   EMAIL_REPLY_TO=eyebrowbeautyhub@gmail.com
   EMAIL_BUSINESS_NAME=Brow Beauty Hub
   ```

4. `dc up -d`, then make a test booking with your own email address, and use *Forgot your password* on the admin sign-in page.

Every email is logged in the `email_logs` table (sent or failed with the error). A failed email never affects a payment, order or booking.

## 10. Automatic backups

```sh
chmod +x deploy/backup.sh deploy/restore.sh
crontab -e
# Every night at 2:30 (server time):
30 2 * * * /opt/browbeautyhub/deploy/backup.sh >> /var/log/bbh-backup.log 2>&1
```

Each run writes `backups/<date>/database.dump` (verified with `pg_restore --list`) and `media.tar.gz`, and deletes backups older than 14 days (`BACKUP_KEEP_DAYS`).

**Off-site copies.** Copy backups off the server, e.g. with rclone to an S3/B2 bucket (`rclone sync /opt/browbeautyhub/backups remote:bbh-backups`) added to the same cron line, or your provider's snapshot feature. Test a restore at least every three months. If you use S3 media storage, enable versioning on the bucket instead of the media archive.

The owner can also download both backups from **Admin → Backup & export**.

## 11. Updates

```sh
cd /opt/browbeautyhub
deploy/backup.sh                         # always first
# replace the code (unzip the new release over it, keeping .env, or git pull)
dc up -d --build
dc logs --tail 50 backend                # "Applied migration ..." / "Database schema is up to date."
curl -s https://browbeautyhub.com.au/api/health
```

Migrations run automatically, once, in transactions; a failed migration rolls back and the API does not start, leaving the previous data untouched.

## 12. Recovery and rollback

- **Bad release:** put the previous code back and `dc up -d --build`. Migrations are additive, so older code keeps working with a newer database in almost all cases. If not, restore the backup taken before the update.
- **Restore a backup:** `deploy/restore.sh backups/<date>` (asks you to type RESTORE). It stops the website, restores database and pictures, and starts again.
- **Lost server:** new server → section 3 with the same `.env` → `deploy/restore.sh` with the latest off-site backup → update DNS.
- **Bad website edit:** the owner uses *Show earlier versions* in Website management; no server access needed.

## 13. Security checklist

- [ ] `NODE_ENV=production`, strong generated secrets, `.env` is `chmod 600` and not in Git or backups shared by email.
- [ ] `ADMIN_PASSWORD` empty; every person has their own account; at least two owner accounts with email addresses.
- [ ] Only ports 22, 80, 443 open; SSH by key only.
- [ ] Stripe webhook secret set; Stripe Dashboard shows successful deliveries.
- [ ] Daily backups running and copied off-site; a restore was tested.
- [ ] `apt upgrade` and `dc pull && dc up -d --build` regularly for security fixes.
- [ ] Uptime monitor (e.g. UptimeRobot) on `https://<domain>/api/health`.
