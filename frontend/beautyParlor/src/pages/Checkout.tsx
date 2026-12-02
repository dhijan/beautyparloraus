import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { cancelCheckout, getCheckoutConfig, getQuote, startCheckout } from "../api/shopApi";
import type { CheckoutConfig, CheckoutQuote, DeliveryAddress } from "../api/shopApi";
import { MAX_QTY, useCart } from "../lib/cart";
import { money2 } from "../lib/booking";
import { mediaUrl } from "../lib/media";
import { useSeo } from "../lib/seo";

const DETAILS_KEY = "bbh_checkout_details";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const STATE_NAMES: Record<string, string> = {
  NSW: "New South Wales",
  VIC: "Victoria",
  QLD: "Queensland",
  SA: "South Australia",
  WA: "Western Australia",
  TAS: "Tasmania",
  ACT: "Australian Capital Territory",
  NT: "Northern Territory",
};

interface Details {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  address: DeliveryAddress;
}

const blank: Details = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  address: { street: "", unit: "", suburb: "", state: "NSW", postcode: "", country: "Australia", instructions: "" },
};

function readDetails(): Details {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DETAILS_KEY) || "null");
    if (saved && typeof saved === "object") return { ...blank, ...saved, address: { ...blank.address, ...(saved.address || {}) } };
  } catch {
    // ignore
  }
  return blank;
}

/**
 * Guest checkout: contact details, home delivery (standard or express) or
 * free studio pick-up, a discount code, and the server's final total. Payment
 * happens on Stripe's secure page.
 */
function Checkout() {
  useSeo("shop", { title: "Checkout | Brow Beauty Hub" });
  const { lines, setQty, remove, checkoutKey } = useCart();
  const [params] = useSearchParams();

  const [config, setConfig] = useState<CheckoutConfig | null>(null);
  const [fulfilment, setFulfilment] = useState<"pickup" | "delivery">("pickup");
  const [shippingMethod, setShippingMethod] = useState<"standard" | "express">("standard");
  const [pickupStudio, setPickupStudio] = useState("");
  const [details, setDetails] = useState<Details>(readDetails);
  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState("");
  const [codeError, setCodeError] = useState("");
  const [quoteState, setQuoteState] = useState<{ key: string; quote: CheckoutQuote | null; error: string }>({
    key: "",
    quote: null,
    error: "",
  });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Back from Stripe without paying: close that checkout and its stock hold.
  const cancelledOrder = params.get("checkout") === "cancelled" ? params.get("order") : null;
  useEffect(() => {
    if (cancelledOrder) cancelCheckout(cancelledOrder, checkoutKey).catch(() => {});
  }, [cancelledOrder, checkoutKey]);

  useEffect(() => {
    getCheckoutConfig()
      .then((c) => {
        setConfig(c);
        if (!c.pickupEnabled && c.deliveryEnabled) setFulfilment("delivery");
        if (c.pickupStudios.length === 1) setPickupStudio(c.pickupStudios[0].k);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(DETAILS_KEY, JSON.stringify(details));
    } catch {
      // ignore
    }
  }, [details]);

  const request = useMemo(
    () => ({
      items: lines.map((l) => ({ id: l.id, qty: l.qty })),
      fulfilment,
      shippingMethod: fulfilment === "delivery" ? shippingMethod : undefined,
      pickupStudio: fulfilment === "pickup" ? pickupStudio || undefined : undefined,
      discountCode: appliedCode || undefined,
      address: fulfilment === "delivery" ? { state: details.address.state } : undefined,
    }),
    [lines, fulfilment, shippingMethod, pickupStudio, appliedCode, details.address.state]
  );
  const requestKey = JSON.stringify(request);
  const canQuote = lines.length > 0 && (fulfilment === "delivery" || Boolean(pickupStudio));

  // Ask the server for the real figures whenever the cart or choices change.
  useEffect(() => {
    if (!canQuote) return;
    let live = true;
    const timer = window.setTimeout(() => {
      getQuote(request)
        .then((quote) => live && setQuoteState({ key: requestKey, quote, error: "" }))
        .catch((e: Error) => {
          if (!live) return;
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

  const quote = quoteState.key === requestKey ? quoteState.quote : null;
  const quoteError = quoteState.key === requestKey ? quoteState.error : "";

  const a = details.address;
  const digits = details.phone.replace(/\D/g, "");
  const problems: Record<string, string> = {};
  if (!details.firstName.trim()) problems.firstName = "Enter your first name";
  if (!details.lastName.trim()) problems.lastName = "Enter your last name";
  if (!EMAIL_RE.test(details.email.trim())) problems.email = "Enter a valid email address";
  if (!/^[+\d\s()-]+$/.test(details.phone.trim()) || digits.length < 8 || digits.length > 15) {
    problems.phone = "Enter a valid mobile number";
  }
  if (fulfilment === "delivery") {
    if (!a.street.trim()) problems.street = "Enter the street address";
    if (!a.suburb.trim()) problems.suburb = "Enter the suburb or city";
    if (!/^\d{4}$/.test(a.postcode.trim())) problems.postcode = "Enter a 4-digit postcode";
    if (config && !config.shippingRegions.includes(a.state)) problems.state = `We do not deliver to ${a.state} yet`;
  } else if (!pickupStudio) {
    problems.pickupStudio = "Choose the studio you will collect from";
  }
  const show = (field: string) =>
    touched && problems[field] ? (
      <span className="bbh-field-error" role="alert">
        {problems[field]}
      </span>
    ) : null;

  const setField = (field: keyof Omit<Details, "address">, value: string) => setDetails({ ...details, [field]: value });
  const setAddress = (field: keyof DeliveryAddress, value: string) =>
    setDetails({ ...details, address: { ...details.address, [field]: value } });

  async function pay() {
    setTouched(true);
    setError("");
    if (Object.keys(problems).length) {
      setError("Please check the highlighted details.");
      return;
    }
    setBusy(true);
    try {
      const { url } = await startCheckout({
        ...request,
        checkoutKey,
        customer: {
          firstName: details.firstName.trim(),
          lastName: details.lastName.trim(),
          email: details.email.trim(),
          phone: details.phone.trim(),
        },
        address: fulfilment === "delivery" ? { ...a, country: "Australia" } : undefined,
      });
      window.location.assign(url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (lines.length === 0) {
    return (
      <main className="bbh-page">
        <Link to="/shop" className="bbh-back">
          ← Back to the shop
        </Link>
        <h1 className="bbh-display bbh-h1" style={{ marginTop: 20 }}>
          Your <em>cart</em> is empty
        </h1>
        {cancelledOrder && <p className="bbh-note">Checkout was cancelled. Nothing was charged.</p>}
        <Link className="bbh-btn" to="/shop" style={{ marginTop: 24 }}>
          Browse products
        </Link>
      </main>
    );
  }

  return (
    <main className="bbh-page">
      <Link to="/shop" className="bbh-back">
        ← Continue shopping
      </Link>

      <div className="bbh-page-head" style={{ marginTop: 18 }}>
        <h1 className="bbh-display bbh-h1 bbh-fade-up">
          Secure <em>checkout</em>
        </h1>
        <p className="bbh-lede bbh-fade-up" style={{ maxWidth: 420, animationDelay: "0.12s" }}>
          No account needed. Pay on Stripe&apos;s secure page; we never see your card details.
        </p>
      </div>

      {cancelledOrder && (
        <p className="bbh-note" role="status" style={{ marginTop: 18 }}>
          Payment was cancelled. Nothing was charged and your cart is saved.
        </p>
      )}

      <div className="bbh-bk-shell" style={{ marginTop: 28 }}>
        <div className="bbh-bk-card">
          <h2>Your details</h2>
          <div className="bbh-bk-fields">
            <label className="bbh-bk-field">
              <span className="bbh-meta">First name</span>
              <input value={details.firstName} onChange={(e) => setField("firstName", e.target.value)} autoComplete="given-name" maxLength={100} />
              {show("firstName")}
            </label>
            <label className="bbh-bk-field">
              <span className="bbh-meta">Last name</span>
              <input value={details.lastName} onChange={(e) => setField("lastName", e.target.value)} autoComplete="family-name" maxLength={100} />
              {show("lastName")}
            </label>
            <label className="bbh-bk-field">
              <span className="bbh-meta">Email</span>
              <input type="email" value={details.email} onChange={(e) => setField("email", e.target.value)} autoComplete="email" maxLength={150} />
              {show("email")}
            </label>
            <label className="bbh-bk-field">
              <span className="bbh-meta">Mobile</span>
              <input value={details.phone} onChange={(e) => setField("phone", e.target.value)} inputMode="tel" autoComplete="tel" placeholder="0412 345 678" maxLength={30} />
              {show("phone")}
            </label>
          </div>

          <h2 style={{ marginTop: 34 }}>How would you like it?</h2>
          <div className="bbh-bk-grid">
            {config?.pickupEnabled && (
              <button
                className={`bbh-bk-option ${fulfilment === "pickup" ? "selected" : ""}`}
                aria-pressed={fulfilment === "pickup"}
                onClick={() => setFulfilment("pickup")}
              >
                <span className="bbh-bk-dot">
                  <i></i>Studio pick-up
                </span>
                <strong>Free</strong>
                <span className="addr">{config.pickupEta}</span>
              </button>
            )}
            {config?.deliveryEnabled && (
              <button
                className={`bbh-bk-option ${fulfilment === "delivery" && shippingMethod === "standard" ? "selected" : ""}`}
                aria-pressed={fulfilment === "delivery" && shippingMethod === "standard"}
                onClick={() => {
                  setFulfilment("delivery");
                  setShippingMethod("standard");
                }}
              >
                <span className="bbh-bk-dot">
                  <i></i>Standard delivery
                </span>
                <strong>{money2(config.deliveryFee ?? 0)}</strong>
                <span className="addr">
                  {config.standardEta}
                  {config.freeDeliveryOver !== null ? ` · free over ${money2(config.freeDeliveryOver)}` : ""}
                </span>
              </button>
            )}
            {config?.expressEnabled && (
              <button
                className={`bbh-bk-option ${fulfilment === "delivery" && shippingMethod === "express" ? "selected" : ""}`}
                aria-pressed={fulfilment === "delivery" && shippingMethod === "express"}
                onClick={() => {
                  setFulfilment("delivery");
                  setShippingMethod("express");
                }}
              >
                <span className="bbh-bk-dot">
                  <i></i>Express delivery
                </span>
                <strong>{money2(config.expressFee ?? 0)}</strong>
                <span className="addr">{config.expressEta}</span>
              </button>
            )}
          </div>

          {fulfilment === "pickup" ? (
            <div className="bbh-bk-fields" style={{ marginTop: 18 }}>
              <label className="bbh-bk-field wide">
                <span className="bbh-meta">Collect from</span>
                <select value={pickupStudio} onChange={(e) => setPickupStudio(e.target.value)}>
                  <option value="">Choose a studio…</option>
                  {config?.pickupStudios.map((s) => (
                    <option key={s.k} value={s.k}>
                      {s.name} — {s.address}
                    </option>
                  ))}
                </select>
                {show("pickupStudio")}
              </label>
            </div>
          ) : (
            <div className="bbh-bk-fields" style={{ marginTop: 18 }}>
              <label className="bbh-bk-field wide">
                <span className="bbh-meta">Street address</span>
                <input value={a.street} onChange={(e) => setAddress("street", e.target.value)} autoComplete="address-line1" maxLength={200} placeholder="12 King Street" />
                {show("street")}
              </label>
              <label className="bbh-bk-field">
                <span className="bbh-meta">Apartment or unit (optional)</span>
                <input value={a.unit} onChange={(e) => setAddress("unit", e.target.value)} autoComplete="address-line2" maxLength={60} placeholder="Unit 4" />
              </label>
              <label className="bbh-bk-field">
                <span className="bbh-meta">Suburb or city</span>
                <input value={a.suburb} onChange={(e) => setAddress("suburb", e.target.value)} autoComplete="address-level2" maxLength={100} />
                {show("suburb")}
              </label>
              <label className="bbh-bk-field">
                <span className="bbh-meta">State</span>
                <select value={a.state} onChange={(e) => setAddress("state", e.target.value)} autoComplete="address-level1">
                  {(config?.states || Object.keys(STATE_NAMES)).map((s) => (
                    <option key={s} value={s} disabled={Boolean(config && !config.shippingRegions.includes(s))}>
                      {STATE_NAMES[s] || s}
                      {config && !config.shippingRegions.includes(s) ? " (not delivered)" : ""}
                    </option>
                  ))}
                </select>
                {show("state")}
              </label>
              <label className="bbh-bk-field">
                <span className="bbh-meta">Postcode</span>
                <input value={a.postcode} onChange={(e) => setAddress("postcode", e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="postal-code" placeholder="2000" />
                {show("postcode")}
              </label>
              <label className="bbh-bk-field">
                <span className="bbh-meta">Country</span>
                <input value="Australia" readOnly aria-readonly="true" />
              </label>
              <label className="bbh-bk-field wide">
                <span className="bbh-meta">Delivery instructions (optional)</span>
                <textarea rows={2} value={a.instructions} onChange={(e) => setAddress("instructions", e.target.value)} maxLength={500} placeholder="Leave at the front door, call on arrival…" />
              </label>
            </div>
          )}
        </div>

        <aside className="bbh-bk-aside">
          <div className="head">Order summary</div>

          <ul className="bbh-cart-lines compact">
            {lines.map((line) => (
              <li key={line.id}>
                <div className="info">
                  {line.imageUrl && <img className="bbh-cart-thumb" src={mediaUrl(line.imageUrl)} alt="" />}
                  <strong>{line.name}</strong>
                </div>
                <div className="qty" role="group" aria-label={`Quantity of ${line.name}`}>
                  <button onClick={() => setQty(line.id, line.qty - 1)} aria-label="One fewer">
                    −
                  </button>
                  <span>{line.qty}</span>
                  <button onClick={() => setQty(line.id, line.qty + 1)} disabled={line.qty >= Math.min(line.max ?? MAX_QTY, MAX_QTY)} aria-label="One more">
                    +
                  </button>
                </div>
                <button className="remove" onClick={() => remove(line.id)} aria-label={`Remove ${line.name}`}>
                  Remove
                </button>
              </li>
            ))}
          </ul>

          <form
            className="bbh-cart-code"
            onSubmit={(event) => {
              event.preventDefault();
              setCodeError("");
              setAppliedCode(codeInput.trim().toUpperCase());
            }}
          >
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
            {quote?.items.map((item) => (
              <div key={item.id}>
                <dt>
                  {item.qty} × {item.name}
                </dt>
                <dd>{money2(item.lineTotal)}</dd>
              </div>
            ))}
            <div>
              <dt>Subtotal</dt>
              <dd>{quote ? money2(quote.subtotal) : "—"}</dd>
            </div>
            {quote && quote.discount > 0 && (
              <div>
                <dt>Discount{quote.discountCode ? ` (${quote.discountCode})` : ""}</dt>
                <dd>−{money2(quote.discount)}</dd>
              </div>
            )}
            <div>
              <dt>{fulfilment === "delivery" ? (shippingMethod === "express" ? "Express delivery" : "Delivery") : "Studio pick-up"}</dt>
              <dd>{fulfilment === "pickup" ? "Free" : quote ? (quote.delivery > 0 ? money2(quote.delivery) : "Free") : "—"}</dd>
            </div>
            <div className="grand">
              <dt>Total (AUD)</dt>
              <dd>{quote ? money2(quote.total) : canQuote && !quoteError ? "…" : "—"}</dd>
            </div>
            {quote?.gstRegistered && (
              <div className="bbh-meta">
                <dt>Includes GST of</dt>
                <dd>{money2(quote.gstIncluded)}</dd>
              </div>
            )}
          </dl>

          {quote?.eta && <p className="bbh-note">{quote.eta}</p>}

          {(error || quoteError) && (
            <p className="bbh-bk-warn" role="alert">
              {error || quoteError}
            </p>
          )}

          <button className="bbh-bk-next" onClick={pay} disabled={busy || !config?.enabled || !quote}>
            {busy
              ? "Opening secure payment…"
              : config && !config.enabled
                ? "Online checkout unavailable"
                : quote
                  ? `Pay ${money2(quote.total)}`
                  : fulfilment === "pickup" && !pickupStudio
                    ? "Choose a pick-up studio"
                    : "Pay"}
          </button>

          <p className="bbh-bk-hint">
            Cards, Apple Pay, Google Pay and Afterpay where available. Your items are held for you while you pay.
          </p>
        </aside>
      </div>
    </main>
  );
}

export default Checkout;
