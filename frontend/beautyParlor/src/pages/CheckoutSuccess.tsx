import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getCheckoutStatus } from "../api/shopApi";
import type { CheckoutStatus } from "../api/shopApi";
import { useCart } from "../lib/cart";
import { money } from "../lib/booking";

/** Where Stripe sends the customer after paying for a cart. */
function CheckoutSuccess() {
  const [params] = useSearchParams();
  const sessionId = params.get("session_id") || "";
  const { clear } = useCart();

  const [status, setStatus] = useState<CheckoutStatus | null>(null);
  const [error, setError] = useState(sessionId ? "" : "This link is missing its checkout reference.");

  // Payment confirmation can trail the redirect by a few seconds, so check a
  // handful of times before giving up.
  useEffect(() => {
    if (!sessionId) return;

    let live = true;
    let attempts = 0;
    let timer = 0;

    const poll = () => {
      getCheckoutStatus(sessionId)
        .then((data) => {
          if (!live) return;
          setStatus(data);
          if (data.paid) clear();
          else if (attempts++ < 6) timer = window.setTimeout(poll, 2500);
        })
        .catch((e: Error) => live && setError(e.message));
    };

    poll();

    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // clear is stable enough; we only poll once per session id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  return (
    <main className="bbh-page bbh-mg">
      <Link to="/shop" className="bbh-back">
        ← Back to the shop
      </Link>

      <h1 className="bbh-display bbh-h1 bbh-fade-up" style={{ marginTop: 18 }}>
        {status?.paid ? (
          <>
            Thank <em>you</em>
          </>
        ) : (
          <>
            Confirming your <em>order</em>
          </>
        )}
      </h1>

      {error && (
        <p className="bbh-mg-error" role="alert">
          {error}
        </p>
      )}

      {!status && !error && (
        <p className="bbh-state" role="status">
          Checking your payment…
        </p>
      )}

      {status && (
        <div className="bbh-mg-card">
          <div className="bbh-mg-head">
            <div>
              <span className={`bbh-mg-badge ${status.paid ? "ok" : ""}`}>
                {status.paymentStatus === "failed"
                  ? "Payment failed"
                  : status.paid
                    ? "Paid"
                    : "Waiting for payment confirmation"}
              </span>
              <h2>
                {status.fulfilment === "pickup"
                  ? `Collect from ${status.pickupStudio || "your chosen studio"}`
                  : status.shippingMethod === "express"
                    ? "Express delivery in Australia"
                    : "Delivery in Australia"}
              </h2>
              <p>
                {status.paymentStatus === "failed"
                  ? "Your bank declined or reversed this payment, so the order was not placed. Your cart is saved — please try again."
                  : status.paid
                    ? `A confirmation with your order number is on its way to ${status.email || "your email"}. ${
                        status.eta ? `${status.eta}. ` : ""
                      }We will email you when your order ${status.fulfilment === "pickup" ? "is ready to collect" : "ships"}.`
                    : "Stripe has not confirmed this payment yet. Refresh in a minute; if you were charged, your order is safe."}
              </p>
            </div>

            <div className="bbh-mg-ref">
              <div className="lbl">Order</div>
              <div className="code">{status.orderNumber}</div>
            </div>
          </div>

          <dl className="bbh-bk-summary">
            {status.items.map((item, index) => (
              <div key={`${item.name}-${index}`}>
                <dt>
                  {item.qty} × {item.name}
                </dt>
                <dd>{money(item.qty * item.price)}</dd>
              </div>
            ))}
            <div>
              <dt>Subtotal</dt>
              <dd>{money(status.subtotal)}</dd>
            </div>
            {status.discount > 0 && (
              <div>
                <dt>Discount{status.discountCode ? ` (${status.discountCode})` : ""}</dt>
                <dd>−{money(status.discount)}</dd>
              </div>
            )}
            <div>
              <dt>{status.fulfilment === "pickup" ? "Studio pick-up" : "Delivery"}</dt>
              <dd>{status.deliveryFee > 0 ? money(status.deliveryFee) : "Free"}</dd>
            </div>
            <div>
              <dt>Total (AUD)</dt>
              <dd>{money(status.total)}</dd>
            </div>
            {status.gstRegistered && (
              <div>
                <dt>Includes GST</dt>
                <dd>{money(status.gstIncluded)}</dd>
              </div>
            )}
          </dl>

          {status.invoiceUrl && (
            <p className="bbh-note" style={{ marginTop: 16 }}>
              <a href={status.invoiceUrl} target="_blank" rel="noopener noreferrer">
                {status.gstRegistered ? "View or print your tax invoice" : "View or print your receipt"}
              </a>
            </p>
          )}
        </div>
      )}
    </main>
  );
}

export default CheckoutSuccess;
