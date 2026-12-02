// Online orders in the admin dashboard: status, tracking, notes, refunds and
// returning items to stock.

import { apiRequest } from "./http";
import type { AdminOrder } from "../types/adminOrder";

const request = <T>(path: string, init?: RequestInit) =>
  apiRequest<T>(path, init, {
    admin: true,
    fallbackError: "The admin dashboard could not reach the server.",
  });

export function getOrders(params: { status?: string; q?: string; view?: "all" | "" } = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && query.set(k, v));
  return request<AdminOrder[]>(`/orders/admin?${query}`);
}

export function setOrderStatus(
  id: number,
  body: {
    status: string;
    courier?: string;
    trackingNumber?: string;
    trackingUrl?: string;
    note?: string;
    notify?: boolean;
    restock?: boolean;
  }
) {
  return request<{ order: AdminOrder; emailed: boolean }>(`/orders/admin/${id}/status`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function saveOrderNotes(id: number, adminNotes: string) {
  return request<{ order: AdminOrder }>(`/orders/admin/${id}/notes`, {
    method: "PATCH",
    body: JSON.stringify({ adminNotes }),
  });
}

export function notifyOrder(id: number) {
  return request<{ message?: string }>(`/orders/admin/${id}/notify`, { method: "POST" });
}

export function restockOrder(id: number) {
  return request<{ order: AdminOrder; restored: { itemId: string; studio: string; qty: number }[] }>(`/orders/admin/${id}/restock`, {
    method: "POST",
  });
}

/** Owners: full refund when amount is omitted, otherwise a partial refund. */
export function refundOrder(id: number, amount?: number, restock = false) {
  return request<{ order: AdminOrder }>(`/orders/admin/${id}/refund`, {
    method: "POST",
    body: JSON.stringify({ ...(amount === undefined ? {} : { amount }), restock }),
  });
}
