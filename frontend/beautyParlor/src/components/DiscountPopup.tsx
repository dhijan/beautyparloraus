import { useEffect, useState } from "react";
import { apiRequest } from "../api/http";
import { useSection } from "../lib/siteContent";

const CLOSED_KEY = "discountPopupClosed";

function wasClosed() {
  try {
    return Boolean(localStorage.getItem(CLOSED_KEY));
  } catch {
    return false;
  }
}

/** The promotional sign-up popup. Its words and on/off switch are in Website Management. */
function DiscountPopup() {
  const popup = useSection("popup");
  const [showPopup, setShowPopup] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!popup.enabled || wasClosed()) return;

    const timer = setTimeout(() => setShowPopup(true), Math.max(0, Number(popup.delaySeconds) || 0) * 1000);
    return () => clearTimeout(timer);
  }, [popup.enabled, popup.delaySeconds]);

  const closePopup = () => {
    try {
      localStorage.setItem(CLOSED_KEY, "true");
    } catch {
      // Storage blocked: the popup may show again next visit.
    }
    setShowPopup(false);
  };

  // The sign-up is saved so the studio can send the code.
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

  if (!showPopup || !popup.enabled) return null;

  return (
    <>
      <div className="discount-overlay" id="discountOverlay" onClick={closePopup}></div>

      <div aria-labelledby="discountTitle" aria-modal="true" className="discount-popup" id="discountPopup" role="dialog">
        <button aria-label="Close" className="discount-close" id="discountClose" onClick={closePopup}>
          ×
        </button>

        <div className="discount-body">
          <p className="discount-eyebrow">{popup.eyebrow}</p>

          <h2 className="discount-title" id="discountTitle">
            {popup.titleLine1}
            <br />
            {popup.titleLine2}
          </h2>

          {state === "done" ? (
            <>
              <p className="discount-sub" role="status">
                Thanks{firstName.trim() ? `, ${firstName.trim()}` : ""}! {popup.thanksText}
              </p>
              <button className="discount-btn" onClick={closePopup}>
                CONTINUE
              </button>
            </>
          ) : (
            <>
              <p className="discount-sub">{popup.text}</p>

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
                  {state === "sending" ? "SENDING…" : popup.buttonText}
                </button>
              </form>
            </>
          )}

          <p className="discount-legal">{popup.legal}</p>
        </div>
      </div>
    </>
  );
}

export default DiscountPopup;
