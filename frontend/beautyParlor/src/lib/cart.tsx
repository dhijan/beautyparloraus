// The shopping cart. It only remembers product ids, names, a display price and
// quantities in this browser. The server re-prices every line at checkout, so
// nothing here can change what the customer is charged.

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

export interface CartLine {
  id: number;
  name: string;
  /** Display only; the server charges the current catalogue price. */
  price: number;
  qty: number;
  imageUrl?: string | null;
  /** Units available when added; the server re-checks at checkout. */
  max?: number;
}

interface CartValue {
  lines: CartLine[];
  count: number;
  subtotal: number;
  open: boolean;
  setOpen: (open: boolean) => void;
  add: (line: Omit<CartLine, "qty" | "max">, qty?: number, available?: number) => void;
  setQty: (id: number, qty: number) => void;
  remove: (id: number) => void;
  clear: () => void;
  /** Identifies this browser's checkout, so a repeated click reuses it. */
  checkoutKey: string;
}

const CART_KEY = "bbh_cart_v1";
const CHECKOUT_KEY = "bbh_checkout_key";

function newCheckoutKey() {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `ck-${random}`.slice(0, 64);
}

function readCheckoutKey() {
  try {
    const existing = localStorage.getItem(CHECKOUT_KEY);
    if (existing && /^[A-Za-z0-9-]{16,64}$/.test(existing)) return existing;
  } catch {
    // fall through
  }
  return newCheckoutKey();
}
export const MAX_QTY = 10;

const CartContext = createContext<CartValue | null>(null);

function readCart(): CartLine[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    return Array.isArray(parsed)
      ? parsed.filter(
          (l) =>
            Number.isInteger(l?.id) &&
            typeof l?.name === "string" &&
            Number.isFinite(l?.price) &&
            Number.isInteger(l?.qty) &&
            l.qty > 0
        )
      : [];
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>(readCart);
  const [open, setOpen] = useState(false);
  const [checkoutKey, setCheckoutKey] = useState(readCheckoutKey);

  useEffect(() => {
    try {
      localStorage.setItem(CHECKOUT_KEY, checkoutKey);
    } catch {
      // ignore
    }
  }, [checkoutKey]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(lines));
    } catch {
      // Storage blocked: the cart still works for this visit.
    }
  }, [lines]);

  const value = useMemo<CartValue>(
    () => ({
      lines,
      count: lines.reduce((n, l) => n + l.qty, 0),
      subtotal: lines.reduce((n, l) => n + l.price * l.qty, 0),
      open,
      setOpen,
      add: (line, qty = 1, available) =>
        setLines((current) => {
          const max = Math.max(1, Math.min(MAX_QTY, available ?? MAX_QTY));
          const existing = current.find((l) => l.id === line.id);
          if (existing) {
            return current.map((l) =>
              l.id === line.id ? { ...l, ...line, max, qty: Math.min(max, l.qty + qty) } : l
            );
          }
          return [...current, { ...line, max, qty: Math.min(max, qty) }];
        }),
      setQty: (id, qty) =>
        setLines((current) =>
          qty <= 0
            ? current.filter((l) => l.id !== id)
            : current.map((l) => (l.id === id ? { ...l, qty: Math.min(l.max ?? MAX_QTY, MAX_QTY, qty) } : l))
        ),
      remove: (id) => setLines((current) => current.filter((l) => l.id !== id)),
      // A finished order starts a fresh checkout next time.
      clear: () => {
        setLines([]);
        setCheckoutKey(newCheckoutKey());
      },
      checkoutKey,
    }),
    [lines, open, checkoutKey]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be used inside CartProvider");
  return value;
}
