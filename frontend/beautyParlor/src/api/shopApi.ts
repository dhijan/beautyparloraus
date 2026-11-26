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
  /** Flat delivery fee in AUD, or null when only studio pick-up is offered. */
  deliveryFee: number | null;
  pickupStudios: { k: string; name: string; short: string }[];
  maxQty: number;
}

export function getCheckoutConfig() {
  return apiRequest<CheckoutConfig>("/checkout/config");
}

/**
 * Sends only product ids and quantities. The server prices everything and
 * returns the Stripe-hosted checkout page to redirect to.
 */
export function startCheckout(body: {
  items: { id: number; qty: number }[];
  fulfilment: "pickup" | "delivery";
  pickupStudio?: string;
}) {
  return apiRequest<{ url: string; orderNumber: string }>("/checkout", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface CheckoutStatus {
  orderNumber: string;
  status: string;
  paid: boolean;
  fulfilment: "pickup" | "delivery";
  pickupStudio: string | null;
  items: { name: string; qty: number; price: number }[];
  deliveryFee: number;
  total: number;
}

export function getCheckoutStatus(sessionId: string) {
  return apiRequest<CheckoutStatus>(`/checkout/session/${encodeURIComponent(sessionId)}`);
}
