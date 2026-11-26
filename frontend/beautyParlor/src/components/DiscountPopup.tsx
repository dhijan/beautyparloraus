import { useEffect, useState } from "react";
import { apiRequest } from "../api/http";

const CLOSED_KEY = "discountPopupClosed";

function wasClosed() {
  try {
    return Boolean(localStorage.getItem(CLOSED_KEY));
  } catch {
    return false;
  }
}

function DiscountPopup() {
  const [showPopup, setShowPopup] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (wasClosed()) return;

    const timer = setTimeout(() => setShowPopup(true), 1200);
    return () => clearTimeout(timer);
  }, []);

  const closePopup = () => {
    try {
      localStorage.setItem(CLOSED_KEY, "true");
    } catch {
      // Storage blocked: the popup may show again next visit.
    }
    setShowPopup(false);
  };

  // The sign-up is saved so the studio can send the code. Until now the form
  // discarded what people typed.
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setState("sending");
    setError("");

    try {
      await apiRequest("/signups", {
        method: "POST",
        body: JSON.stringify({ firstName: firstName.trim(), email: email.trim() }),
      });
      setState("done");
      try {
        localStorage.setItem(CLOSED_KEY, "true");
      } catch {
        // ignore
      }
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  };

  if (!showPopup) return null;

  return (
    <>
      <div
        className="discount-overlay"
        id="discountOverlay"
        onClick={closePopup}
      ></div>

      <div
        aria-labelledby="discountTitle"
        aria-modal="true"
        className="discount-popup"
        id="discountPopup"
        role="dialog"
      >
        <button
          aria-label="Close"
          className="discount-close"
          id="discountClose"
          onClick={closePopup}
        >
          ×
        </button>

        <div className="discount-body">
          <p className="discount-eyebrow">Limited Offer</p>

          <h2 className="discount-title" id="discountTitle">
            GET 10% OFF
            <br />
            YOUR FIRST ORDER
          </h2>

          {state === "done" ? (
            <>
              <p className="discount-sub" role="status">
                Thanks{firstName.trim() ? `, ${firstName.trim()}` : ""}! Your
                discount code will be emailed to you shortly.
              </p>
              <button className="discount-btn" onClick={closePopup}>
                CONTINUE
              </button>
            </>
          ) : (
            <>
              <p className="discount-sub">
                Sign up and we'll send your discount code straight to your inbox.
              </p>

              <form className="discount-form" id="discountForm" onSubmit={handleSubmit}>
                <input
                  autoComplete="given-name"
                  id="dpFirst"
                  placeholder="First name"
                  aria-label="First name"
                  required
                  maxLength={80}
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />

                <input
                  autoComplete="email"
                  id="dpEmail"
                  placeholder="Email"
                  aria-label="Email"
                  required
                  maxLength={160}
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />

                {error && (
                  <p className="discount-legal" role="alert">
                    {error}
                  </p>
                )}

                <button className="discount-btn" type="submit" disabled={state === "sending"}>
                  {state === "sending" ? "SENDING…" : "CLAIM DISCOUNT"}
                </button>
              </form>
            </>
          )}

          <p className="discount-legal">
            By signing up, you agree to receive marketing emails from Brow
            Beauty Hub.
          </p>
        </div>
      </div>
    </>
  );
}

export default DiscountPopup;
