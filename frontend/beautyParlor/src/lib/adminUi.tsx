// Small helpers shared by the admin screens: running an action with a busy
// state and a clear success or error message, and confirm dialogs.

import { useCallback, useEffect, useRef, useState } from "react";

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const run = useCallback(async <T,>(work: () => Promise<T>, done?: string): Promise<T | undefined> => {
    setBusy(true);
    setError("");
    try {
      const result = await work();
      if (done) {
        setNotice(done);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setNotice(""), 6000);
      }
      return result;
    } catch (e) {
      setNotice("");
      setError((e as Error).message || "Something went wrong. Please try again.");
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);

  const Messages = useCallback(
    () => (
      <>
        {error && (
          <p className="studio-error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="console-success" role="status">
            <i className="fa-solid fa-circle-check" aria-hidden="true"></i> {notice}
          </p>
        )}
      </>
    ),
    [error, notice]
  );

  return { busy, run, error, notice, setError, setNotice, Messages };
}

/** Asks before something that cannot be undone easily. */
export const confirmAction = (message: string) => window.confirm(message);

export const fmtDateTime = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("en-AU", {
        timeZone: "Australia/Sydney",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";

export const fmtDate = (value: string | null | undefined) =>
  value
    ? new Date(value.length === 10 ? `${value}T12:00:00` : value).toLocaleDateString("en-AU", {
        timeZone: "Australia/Sydney",
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

export const aud = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : `$${Number(n).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
