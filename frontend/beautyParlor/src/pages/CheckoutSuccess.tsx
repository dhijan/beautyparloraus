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
                {status.paid ? "Paid" : "Waiting for payment confirmation"}
              </span>
              <h2>
                {status.fulfilment === "pickup"
                  ? `Collect from ${status.pickupStudio || "your chosen studio"}`
                  : "Delivery in Australia"}
              </h2>
              <p>
                {status.paid
                  ? "A receipt is on its way to your email. We will let you know when your order is ready."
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
            {status.deliveryFee > 0 && (
              <div>
                <dt>Delivery</dt>
                <dd>{money(status.deliveryFee)}</dd>
              </div>
            )}
            <div>
              <dt>Total (AUD)</dt>
              <dd>{money(status.total)}</dd>
            </div>
          </dl>
        </div>
      )}
    </main>
  );
}

export default CheckoutSuccess;
