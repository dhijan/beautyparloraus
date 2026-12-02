import { apiRequest } from "./http";
import type { ProductDetail, ShopCategoryRecord, ShopProduct } from "../types/shop";

export function getShopProducts(params: { featured?: boolean } = {}): Promise<ShopProduct[]> {
  return apiRequest<ShopProduct[]>(`/products${params.featured ? "?featured=1" : ""}`, {}, {
    fallbackError: "Could not load products",
  });
}

export function getShopProduct(id: number | string) {
  return apiRequest<ProductDetail>(`/products/${encodeURIComponent(String(id))}`, {}, {
    fallbackError: "Could not load this product",
  });
}

export function getCategories(kind: "product" | "service" = "product") {
  return apiRequest<ShopCategoryRecord[]>(`/categories?kind=${kind}`);
}

export interface PickupStudio {
  k: string;
  name: string;
  short: string;
  address: string;
}

export interface CheckoutConfig {
  enabled: boolean;
  currency: string;
  deliveryEnabled: boolean;
  /** Standard delivery fee in AUD, or null when only studio pick-up is offered. */
  deliveryFee: number | null;
  /** Goods value at which standard delivery becomes free, or null. */
  freeDeliveryOver: number | null;
  standardEta: string;
  expressEnabled: boolean;
  expressFee: number | null;
  expressEta: string;
  shippingRegions: string[];
  pickupEnabled: boolean;
  pickupEta: string;
  gstRegistered: boolean;
  pickupStudios: PickupStudio[];
  states: string[];
  maxQty: number;
}

export function getCheckoutConfig() {
  return apiRequest<CheckoutConfig>("/checkout/config");
}

export interface CartRequest {
  items: { id: number; qty: number }[];
  fulfilment: "pickup" | "delivery";
  shippingMethod?: "standard" | "express";
  pickupStudio?: string;
  discountCode?: string;
  address?: { state?: string };
}

/** The server's prices for a cart: every figure the customer will pay. */
export interface CheckoutQuote {
  items: { id: number; name: string; qty: number; unitPrice: number; regularPrice: number; lineTotal: number }[];
  subtotal: number;
  discount: number;
  discountCode: string | null;
  discountLabel: string | null;
  delivery: number;
  shippingMethod: "standard" | "express" | "pickup";
  eta: string;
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

export interface CheckoutCustomer {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export interface DeliveryAddress {
  street: string;
  unit: string;
  suburb: string;
  state: string;
  postcode: string;
  country: string;
  instructions: string;
}

/**
 * Sends product ids, quantities, choices and the customer's details. The
 * server prices everything, holds the stock and returns the Stripe-hosted
 * checkout page to redirect to. `checkoutKey` lets a repeated click reuse it.
 */
export function startCheckout(
  body: CartRequest & { checkoutKey: string; customer: CheckoutCustomer; address?: DeliveryAddress }
) {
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
  shippingMethod: string;
  eta: string;
  pickupStudio: string | null;
  email: string;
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
