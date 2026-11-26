# Connecting Stripe (test mode)

The online store uses Stripe Checkout, Stripe's hosted payment page. Customers pay on Stripe's page, so card details never reach this server.

Stay in **test mode** until you decide to go live. The API refuses live keys unless `NODE_ENV=production`, so a development machine cannot take a real payment.

## 1. Turn on test mode and copy your key

1. Sign in at <https://dashboard.stripe.com> with your Brow Beauty Hub business account.
2. Switch on **Test mode**. The toggle is in the top-right corner, or under the account menu in newer layouts.
3. Open **Developers → API keys**.
4. Copy the **Secret key**. It starts with `sk_test_`.
5. Put it in the `.env` file in the project folder:

   ```
   STRIPE_SECRET_KEY=sk_test_...your key...
   ```

Never share this key or commit it. `.env` is already excluded from Git.

## 2. Choose payment methods

In the Dashboard, open **Settings → Payments → Payment methods**.

| Method | What to do |
|---|---|
| Visa and Mastercard | Under **Cards**. On by default. |
| Apple Pay and Google Pay | Under **Wallets**. Switch both on. No domain setup is needed with Stripe's hosted Checkout. |
| Afterpay | Switch on **Afterpay / Clearpay** if Stripe offers it for your account. |

The site does not hard-code payment methods. Stripe shows each enabled method only when it applies:

- Apple Pay appears on Safari with a card in Apple Wallet.
- Google Pay appears on Chrome with a saved card.
- Afterpay appears only when the order total is within Afterpay's limits for your account, and when the customer is eligible.

If you want this website to offer a different set of methods from your other Stripe sales, create a **payment method configuration** on the same Settings page. Then copy its id, which starts with `pmc_`:

```
STRIPE_PAYMENT_METHOD_CONFIGURATION=pmc_...
```

Leave it empty to use your account's default methods.

## 3. Connect the webhook

Stripe tells the API when a payment succeeds, fails, expires or is refunded. Orders are only confirmed, stock is only deducted and confirmation emails are only sent after this signed message arrives.

### On your computer, with the Stripe CLI

1. Install the Stripe CLI. See <https://docs.stripe.com/stripe-cli> for the Windows download.
2. In PowerShell:

   ```powershell
   stripe login
   stripe listen --forward-to localhost:5000/api/stripe/webhook
   ```

3. The second command prints a signing secret starting with `whsec_`. Put it in `.env`:

   ```
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```

4. Restart the API. Leave `stripe listen` running while you test.

### On the live website, later

1. Open **Developers → Webhooks → Add endpoint**.
2. Set the URL to `https://<your-domain>/api/stripe/webhook`.
3. Select these events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `charge.refunded`
4. Copy that endpoint's signing secret into `STRIPE_WEBHOOK_SECRET` on the server.

## 4. Other settings in `.env`

```
# Where Stripe sends customers back to. Local dev servers:
FRONTEND_URL=http://localhost:5173
# Invoice links in emails. Local dev servers only; leave empty behind Docker/Nginx:
PUBLIC_API_URL=http://localhost:5000/api

# Confirmation emails (optional while testing):
EMAIL_ENABLED=true
RESEND_API_KEY=re_...
EMAIL_FROM=Brow Beauty Hub <orders@your-verified-domain.com.au>
```

Restart the API after changing `.env`.

## 5. Store settings in the admin dashboard

Sign in as an owner and open **Shop settings**:

- **Delivery:** switch it on, set the fee in AUD including GST, and optionally set a free-delivery threshold. Choose the studio whose stock supplies deliveries. Studio pick-up is always free.
- **GST and tax invoices:** if the business is registered for GST, enter the business name, ABN and address, then turn GST on. Prices stay as entered and are treated as GST inclusive. Each order records 1/11 of its total as GST, and the customer's receipt becomes a **Tax invoice**. Confirm this with your accountant first.
- **Discount codes:** create percent-off or dollars-off codes with an optional minimum spend, usage limit and date range. Codes apply to products, not delivery.

In **Shop catalogue**, link each product to its stock line, so paid orders deduct stock automatically.

## 6. Test the checkout

Stripe's test cards work only in test mode. Use any future expiry date, any 3-digit CVC and any postcode.

| Card number | Result |
|---|---|
| 4242 4242 4242 4242 | Payment succeeds (Visa) |
| 5555 5555 5555 4444 | Payment succeeds (Mastercard) |
| 4000 0025 0000 3155 | Asks for 3-D Secure authentication |
| 4000 0000 0000 9995 | Declined: insufficient funds |
| 4000 0000 0000 0002 | Declined |

Afterpay in test mode shows a Stripe test page where you choose to authorise or fail the payment. Apple Pay and Google Pay in test mode use your real wallet card, but no charge is made.

Things to check:

1. Add products to the cart, choose a studio, apply a discount code and confirm the totals.
2. Pay with 4242… and land on the success page. The order shows as **Paid** in **Shop orders**, stock drops once, and the email and invoice link arrive.
3. Use a declined card. Stripe shows the error on its own page, and no order is confirmed.
4. Press back on Stripe's page. You return to the shop with the cart kept, and that checkout is closed.
5. Refund the order from **Shop orders → Details → Refund…** or from the Stripe Dashboard. The order changes to **Refunded** or **Partly refunded**, and the customer is emailed.

## 7. Going live, later

1. Complete Stripe's account activation: business details, bank account and identity checks.
2. On the **production server only**, set `NODE_ENV=production`, the live `sk_live_` key and the live webhook's signing secret.
3. Make one small real purchase and refund it.
