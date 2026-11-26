// The shop side of the console: retail orders and the product catalogue.
// Same console token as the studio calls, different route prefix.

import { apiRequest } from "./http";
import type { AdminOrder } from "../types/adminOrder";
import type { AdminProduct, AdminProductForm } from "../types/adminProducts";

const request = <T>(path: string, init?: RequestInit) =>
  apiRequest<T>(path, init, {
    admin: true,
    fallbackError: "The console could not reach the server.",
  });

export function getOrders() {
  return request<AdminOrder[]>("/orders/admin");
}

export function setOrderStatus(id: number, status: string) {
  return request<{ order: AdminOrder }>(`/orders/admin/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
}

export function notifyOrder(id: number) {
  return request<{ message?: string }>(`/orders/admin/${id}/notify`, {
    method: "POST",
  });
}

export function getProducts() {
  return request<AdminProduct[]>("/products/admin/all");
}

// The form keeps price as a string; "" means "enquiry only", which the API
// stores as NULL. Convert here so neither page has to remember.
const productBody = (form: AdminProductForm) => ({
  ...form,
  price: form.price === "" ? null : Number(form.price),
});

export function createProduct(form: AdminProductForm) {
  return request<AdminProduct>("/products/admin", {
    method: "POST",
    body: JSON.stringify(productBody(form)),
  });
}

export function updateProduct(id: number, form: AdminProductForm) {
  return request<AdminProduct>(`/products/admin/${id}`, {
    method: "PATCH",
    body: JSON.stringify(productBody(form)),
  });
}

export function deleteProduct(id: number) {
  return request<{ message: string }>(`/products/admin/${id}`, {
    method: "DELETE",
  });
}

/* Store settings, discount codes and refunds (owners). */

export interface ShopSettings {
  deliveryEnabled: boolean;
  deliveryFee: number;
  freeDeliveryOver: number | null;
  dispatchStudio: string;
  gstEnabled: boolean;
  businessName: string;
  abn: string;
  businessAddress: string;
  updatedAt: string;
  updatedBy: string;
}

export interface DiscountCode {
  id: number;
  code: string;
  description: string;
  kind: "percent" | "fixed";
  amount: number;
  minSubtotal: number;
  maxRedemptions: number | null;
  redemptions: number;
  startsOn: string | null;
  endsOn: string | null;
  isActive: boolean;
}

export interface StockItemOption {
  id: string;
  name: string;
  sku: string;
  cat: string;
  onHand: number;
}

export function getShopSettings() {
  return request<ShopSettings>("/shop/admin/settings");
}

export function saveShopSettings(body: Partial<Omit<ShopSettings, "updatedAt" | "updatedBy">>) {
  return request<ShopSettings>("/shop/admin/settings", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function getDiscountCodes() {
  return request<DiscountCode[]>("/shop/admin/discounts");
}

export function createDiscountCode(body: {
  code: string;
  description: string;
  kind: "percent" | "fixed";
  amount: number;
  minSubtotal: number | "";
  maxRedemptions: number | "";
  startsOn: string;
  endsOn: string;
}) {
  return request<DiscountCode>("/shop/admin/discounts", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function setDiscountActive(id: number, isActive: boolean) {
  return request<DiscountCode>(`/shop/admin/discounts/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ isActive }),
  });
}

export function getStockItemOptions() {
  return request<StockItemOption[]>("/shop/admin/stock-items");
}

/** Refunds through Stripe. Leave `amount` out for the full remaining amount. */
export function refundOrder(id: number, amount?: number) {
  return request<{ order: AdminOrder }>(`/orders/admin/${id}/refund`, {
    method: "POST",
    body: JSON.stringify(amount === undefined ? {} : { amount }),
  });
}
