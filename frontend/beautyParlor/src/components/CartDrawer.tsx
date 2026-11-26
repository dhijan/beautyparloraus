import { useEffect, useMemo, useState } from "react";

import { getCheckoutConfig, getQuote, startCheckout } from "../api/shopApi";
import type { CheckoutConfig, CheckoutQuote } from "../api/shopApi";
import { MAX_QTY, useCart } from "../lib/cart";
import { money } from "../lib/booking";

/**
 * Slide-over cart: pick-up or delivery, discount code, and the server's
 * figures for subtotal, discount, delivery, GST and total before Stripe.
 */
function CartDrawer() {
  const { lines, count, subtotal, open, setOpen, setQty, remove, checkoutKey } = useCart();

  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [fulfilment, setFulfilment] = useState<"pickup" | "delivery">("pickup");
  const [pickupStudio, setPickupStudio] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [quoteState, setQuoteState] = useState<{ key: string; quote: CheckoutQuote | null; error: string }>({
    key: "",
    quote: null,
    error: "",
  });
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

  const request = useMemo(
    () => ({
      items: lines.map((l) => ({ id: l.id, qty: l.qty })),
      fulfilment,
      pickupStudio: fulfilment === "pickup" ? pickupStudio || undefined : undefined,
      discountCode: appliedCode || undefined,
    }),
    [lines, fulfilment, pickupStudio, appliedCode]
  );
  const requestKey = JSON.stringify(request);

  // Ask the server for the real figures whenever the cart or choices change.
  // Pick-up needs a studio before it can be priced.
  const canQuote =
    open && lines.length > 0 && (fulfilment === "delivery" || Boolean(pickupStudio));

  useEffect(() => {
    if (!canQuote) return;
    let live = true;
    const timer = window.setTimeout(() => {
      getQuote(request)
        .then((quote) => live && setQuoteState({ key: requestKey, quote, error: "" }))
        .catch((e: Error) => {
          if (!live) return;
          // A bad code is shown next to the code box and dropped, so the rest
          // of the cart still prices.
          if (appliedCode && /code/i.test(e.message)) {
            setCodeError(e.message);
            setAppliedCode("");
            return;
          }
          setQuoteState({ key: requestKey, quote: null, error: e.message });
        });
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // request is captured through requestKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canQuote, requestKey]);

  if (!open) return null;

  const quote = quoteState.key === requestKey ? quoteState.quote : null;
  const quoteError = quoteState.key === requestKey ? quoteState.error : "";
  const pricing = canQuote && !quote && !quoteError;
  const canDeliver = Boolean(config?.deliveryEnabled);

  function applyCode(event: React.FormEvent) {
    event.preventDefault();
    setCodeError("");
    setAppliedCode(codeInput.trim().toUpperCase());
  }

  async function checkout() {
    setError("");

    if (fulfilment === "pickup" && !pickupStudio) {
      setError("Choose the studio you will collect from.");
      return;
    }

    setBusy(true);

    try {
      const { url } = await startCheckout({ ...request, checkoutKey });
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
                      disabled={line.qty >= (config?.maxQty ?? MAX_QTY)}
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
                  Delivery in Australia ({money(config?.deliveryFee ?? 0)}
                  {config?.freeDeliveryOver !== null && config?.freeDeliveryOver !== undefined
                    ? `, free over ${money(config.freeDeliveryOver)}`
                    : ""}
                  )
                </label>
              )}
            </fieldset>

            <form className="bbh-cart-code" onSubmit={applyCode}>
              <label className="bbh-meta" htmlFor="bbh-discount">
                Discount code
              </label>
              <div className="row">
                <input
                  id="bbh-discount"
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(e.target.value);
                    setCodeError("");
                  }}
                  autoComplete="off"
                  autoCapitalize="characters"
                  maxLength={40}
                  placeholder="Enter code"
                />
                {appliedCode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCode("");
                      setCodeInput("");
                    }}
                  >
                    Remove
                  </button>
                ) : (
                  <button type="submit" disabled={!codeInput.trim()}>
                    Apply
                  </button>
                )}
              </div>
              {codeError && (
                <p className="bbh-cart-code-error" role="alert">
                  {codeError}
                </p>
              )}
              {appliedCode && quote?.discountCode && (
                <p className="bbh-meta" role="status">
                  {quote.discountLabel} applied
                </p>
              )}
            </form>

            <dl className="bbh-cart-totals" aria-live="polite">
              <div>
                <dt>Subtotal</dt>
                <dd>{money(quote ? quote.subtotal : subtotal)}</dd>
              </div>
              {quote && quote.discount > 0 && (
                <div>
                  <dt>Discount{quote.discountCode ? ` (${quote.discountCode})` : ""}</dt>
                  <dd>−{money(quote.discount)}</dd>
                </div>
              )}
              <div>
                <dt>{fulfilment === "delivery" ? "Delivery" : "Studio pick-up"}</dt>
                <dd>
                  {fulfilment === "pickup"
                    ? "Free"
                    : quote
                      ? quote.delivery > 0
                        ? money(quote.delivery)
                        : "Free"
                      : "—"}
                </dd>
              </div>
              <div className="grand">
                <dt>Total (AUD)</dt>
                <dd>{quote ? money(quote.total) : pricing ? "…" : "—"}</dd>
              </div>
              {quote?.gstRegistered && (
                <div className="bbh-meta">
                  <dt>Includes GST of</dt>
                  <dd>{money(quote.gstIncluded)}</dd>
                </div>
              )}
            </dl>

            {fulfilment === "pickup" && !pickupStudio && (
              <p className="bbh-note">Choose a pick-up studio to see your total.</p>
            )}

            <p className="bbh-note">
              Pay securely on Stripe by card, Apple Pay, Google Pay or Afterpay
              where available. We never see your card details.
            </p>
          </>
        )}

        {(error || quoteError) && (
          <p className="bbh-bk-warn" role="alert">
            {error || quoteError}
          </p>
        )}

        {lines.length > 0 && (
          <button
            className="bbh-btn"
            onClick={checkout}
            disabled={busy || !config?.enabled || !quote}
            style={{ width: "100%", justifyContent: "center" }}
          >
            {busy
              ? "Opening secure checkout…"
              : config && !config.enabled
                ? "Online checkout unavailable"
                : quote
                  ? `Pay ${money(quote.total)}`
                  : "Checkout"}
          </button>
        )}
      </aside>
    </div>
  );
}

export default CartDrawer;
