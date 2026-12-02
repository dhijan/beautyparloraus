import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

import { MAX_QTY, useCart } from "../lib/cart";
import { money } from "../lib/booking";
import { mediaUrl } from "../lib/media";

/**
 * Slide-over cart: change quantities or remove products, then continue to
 * the checkout page for delivery or pick-up, discount codes and payment.
 * Prices here are a guide; the checkout page shows the server's figures.
 */
function CartDrawer() {
  const { lines, count, subtotal, open, setOpen, setQty, remove } = useCart();
  const navigate = useNavigate();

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

  return (
    <div className="bbh-cart-layer">
      <div className="bbh-cart-scrim" onClick={() => setOpen(false)} aria-hidden="true"></div>

      <aside className="bbh-cart" role="dialog" aria-modal="true" aria-labelledby="bbh-cart-title">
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
                    {line.imageUrl && <img className="bbh-cart-thumb" src={mediaUrl(line.imageUrl)} alt="" />}
                    <strong>{line.name}</strong>
                    <span className="bbh-meta">{money(line.price)} each</span>
                  </div>

                  <div className="qty" role="group" aria-label={`Quantity of ${line.name}`}>
                    <button onClick={() => setQty(line.id, line.qty - 1)} aria-label="One fewer">
                      −
                    </button>
                    <span aria-live="polite">{line.qty}</span>
                    <button
                      onClick={() => setQty(line.id, line.qty + 1)}
                      disabled={line.qty >= Math.min(line.max ?? MAX_QTY, MAX_QTY)}
                      aria-label="One more"
                    >
                      +
                    </button>
                  </div>

                  <span className="line-total">{money(line.price * line.qty)}</span>

                  <button className="remove" onClick={() => remove(line.id)} aria-label={`Remove ${line.name}`}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>

            <dl className="bbh-cart-totals" aria-live="polite">
              <div className="grand">
                <dt>Subtotal (AUD)</dt>
                <dd>{money(subtotal)}</dd>
              </div>
            </dl>

            <p className="bbh-note">
              Delivery or free studio pick-up, discount codes and the final total are on the next page.
            </p>

            <button
              className="bbh-btn"
              onClick={() => {
                setOpen(false);
                navigate("/checkout");
              }}
              style={{ width: "100%", justifyContent: "center" }}
            >
              Go to checkout
            </button>
          </>
        )}
      </aside>
    </div>
  );
}

export default CartDrawer;
