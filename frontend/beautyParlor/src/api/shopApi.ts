import { apiRequest } from "./http";
import type { ShopProduct } from "../types/shop";

export async function getShopProducts(): Promise<ShopProduct[]> {
  const data = await apiRequest<ShopProduct[]>("/products", {}, {
    fallbackError: "Could not load products",
  });

  return data.map((product) => ({
    ...product,
    price: product.price === null ? null : Number(product.price),
  }));
}

export interface CheckoutConfig {
  enabled: boolean;
  currency: string;
  deliveryEnabled: boolean;
  /** Flat delivery fee in AUD, or null when only studio pick-up is offered. */
  deliveryFee: number | null;
  /** Goods value at which delivery becomes free, or null. */
  freeDeliveryOver: number | null;
  gstRegistered: boolean;
  pickupStudios: { k: string; name: string; short: string }[];
  maxQty: number;
}

export function getCheckoutConfig() {
  return apiRequest<CheckoutConfig>("/checkout/config");
}

export interface CartRequest {
  items: { id: number; qty: number }[];
  fulfilment: "pickup" | "delivery";
  pickupStudio?: string;
  discountCode?: string;
}

/** The server's prices for a cart: every figure the customer will pay. */
export interface CheckoutQuote {
  items: { id: number; name: string; qty: number; unitPrice: number; lineTotal: number }[];
  subtotal: number;
  discount: number;
  discountCode: string | null;
  discountLabel: string | null;
  delivery: number;
  freeDelivery: boolean;
  total: number;
  gstIncluded: number;
  gstRegistered: boolean;
  currency: string;
}

export function getQuote(body: CartRequest) {
  return apiRequest<CheckoutQuote>("/checkout/quote", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * Sends only product ids, quantities and choices. The server prices
 * everything and returns the Stripe-hosted checkout page to redirect to.
 * `checkoutKey` lets a repeated click reuse the same checkout.
 */
export function startCheckout(body: CartRequest & { checkoutKey: string }) {
  return apiRequest<{ url: string; orderNumber: string; reused?: boolean }>("/checkout", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** Closes an abandoned checkout so it can no longer be paid. */
export function cancelCheckout(orderNumber: string, checkoutKey: string) {
  return apiRequest<{ status: string }>("/checkout/cancel", {
    method: "POST",
    body: JSON.stringify({ orderNumber, checkoutKey }),
  });
}

export interface CheckoutStatus {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paid: boolean;
  fulfilment: "pickup" | "delivery";
  pickupStudio: string | null;
  items: { name: string; qty: number; price: number }[];
  subtotal: number;
  discount: number;
  discountCode: string | null;
  deliveryFee: number;
  total: number;
  gstIncluded: number;
  gstRegistered: boolean;
  invoiceUrl: string | null;
}

export function getCheckoutStatus(sessionId: string) {
  return apiRequest<CheckoutStatus>(`/checkout/session/${encodeURIComponent(sessionId)}`);
}
