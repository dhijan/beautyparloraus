import { useEffect, useState } from "react";

import { getCheckoutConfig, startCheckout } from "../api/shopApi";
import type { CheckoutConfig } from "../api/shopApi";
import { MAX_QTY, useCart } from "../lib/cart";
import { money } from "../lib/booking";

/** Slide-over cart with pick-up / delivery choice and Stripe checkout. */
function CartDrawer() {
  const { lines, count, subtotal, open, setOpen, setQty, remove } = useCart();

  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [fulfilment, setFulfilment] = useState<"pickup" | "delivery">("pickup");
  const [pickupStudio, setPickupStudio] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || config) return;
    getCheckoutConfig()
      .then(setConfig)
      .catch((e: Error) => setError(e.message));
  }, [open, config]);

  // Close on Escape and stop the page scrolling underneath.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, setOpen]);

  if (!open) return null;

  const deliveryFee = fulfilment === "delivery" ? config?.deliveryFee ?? 0 : 0;
  const canDeliver = config?.deliveryFee !== null && config?.deliveryFee !== undefined;

  async function checkout() {
    setError("");

    if (fulfilment === "pickup" && !pickupStudio) {
      setError("Choose the studio you will collect from.");
      return;
    }

    setBusy(true);

    try {
      const { url } = await startCheckout({
        items: lines.map((l) => ({ id: l.id, qty: l.qty })),
        fulfilment,
        pickupStudio: fulfilment === "pickup" ? pickupStudio : undefined,
      });
      // The cart is cleared on the success page, so a cancelled payment
      // brings the customer back to the same cart.
      window.location.assign(url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="bbh-cart-layer">
      <div className="bbh-cart-scrim" onClick={() => setOpen(false)} aria-hidden="true"></div>

      <aside
        className="bbh-cart"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bbh-cart-title"
      >
        <header className="bbh-cart-head">
          <h2 id="bbh-cart-title">
            Your cart <span className="bbh-meta">{count} item{count === 1 ? "" : "s"}</span>
          </h2>
          <button className="bbh-cart-close" onClick={() => setOpen(false)} aria-label="Close cart">
            ×
          </button>
        </header>

        {lines.length === 0 ? (
          <p className="bbh-cart-empty">Your cart is empty.</p>
        ) : (
          <>
            <ul className="bbh-cart-lines">
              {lines.map((line) => (
                <li key={line.id}>
                  <div className="info">
                    <strong>{line.name}</strong>
                    <span className="bbh-meta">{money(line.price)} each</span>
                  </div>

                  <div className="qty" role="group" aria-label={`Quantity of ${line.name}`}>
                    <button
                      onClick={() => setQty(line.id, line.qty - 1)}
                      aria-label="One fewer"
                    >
                      −
                    </button>
                    <span aria-live="polite">{line.qty}</span>
                    <button
                      onClick={() => setQty(line.id, line.qty + 1)}
                      disabled={line.qty >= MAX_QTY}
                      aria-label="One more"
                    >
                      +
                    </button>
                  </div>

                  <span className="line-total">{money(line.price * line.qty)}</span>

                  <button
                    className="remove"
                    onClick={() => remove(line.id)}
                    aria-label={`Remove ${line.name}`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>

            <fieldset className="bbh-cart-fulfil">
              <legend className="bbh-meta">How would you like it?</legend>

              <label>
                <input
                  type="radio"
                  name="fulfilment"
                  checked={fulfilment === "pickup"}
                  onChange={() => setFulfilment("pickup")}
                />
                Free pick-up from a studio
              </label>

              {fulfilment === "pickup" && (
                <select
                  value={pickupStudio}
                  onChange={(e) => setPickupStudio(e.target.value)}
                  aria-label="Pick-up studio"
                >
                  <option value="">Choose a studio…</option>
                  {config?.pickupStudios.map((s) => (
                    <option key={s.k} value={s.k}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}

              {canDeliver && (
                <label>
                  <input
                    type="radio"
                    name="fulfilment"
                    checked={fulfilment === "delivery"}
                    onChange={() => setFulfilment("delivery")}
                  />
                  Delivery in Australia ({money(config?.deliveryFee ?? 0)})
                </label>
              )}
            </fieldset>

            <dl className="bbh-cart-totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{money(subtotal)}</dd>
              </div>
              {fulfilment === "delivery" && (
                <div>
                  <dt>Delivery</dt>
                  <dd>{money(deliveryFee)}</dd>
                </div>
              )}
              <div className="grand">
                <dt>Total (AUD)</dt>
                <dd>{money(subtotal + deliveryFee)}</dd>
              </div>
            </dl>

            <p className="bbh-note">
              Prices are confirmed at checkout. Payment is processed securely by
              Stripe — we never see your card details.
            </p>
          </>
        )}

        {error && (
          <p className="bbh-bk-warn" role="alert">
            {error}
          </p>
        )}

        {lines.length > 0 && (
          <button
            className="bbh-btn"
            onClick={checkout}
            disabled={busy || !config?.enabled}
            style={{ width: "100%", justifyContent: "center" }}
          >
            {busy
              ? "Opening secure checkout…"
              : config && !config.enabled
                ? "Online checkout unavailable"
                : "Checkout"}
          </button>
        )}
      </aside>
    </div>
  );
}

export default CartDrawer;
