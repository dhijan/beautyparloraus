// Public booking flow. The reference code is the guest's only credential —
// there are no accounts, so every /manage call is keyed on it.

import { apiRequest } from "./http";

export interface Studio {
  k: string;
  no: string;
  name: string;
  short: string;
  address: string;
  hours: string;
  phone?: string;
  tel?: string;
  email?: string;
  mapUrl?: string;
  imageUrl?: string;
}

export interface Treatment {
  number: string;
  label: string;
  title: string;
  dur: number;
  price: number;
  description: string;
  isActive: boolean;
  categoryId: number | null;
  imageUrl: string;
  displayOrder?: number;
  /** Location keys this treatment is offered at; empty = everywhere. */
  locations: string[];
  archived?: boolean;
}

export interface Therapist {
  id: string;
  name: string;
  role: string;
  studio: string;
  /** Category names this therapist is qualified for (display). */
  cats?: string[];
  /** Category ids this therapist is qualified for. */
  categoryIds?: number[];
}

export interface Slot {
  time: string;
  ok: boolean;
  staffId: string | null;
}

export interface BookingItem {
  treatment: string;
  title: string;
  dur: number;
  price: number;
}

export type PaymentOption = "full" | "deposit" | "in_store";

export interface Booking {
  ref: string;
  studio: string;
  /** The first treatment; see `items` for every treatment in the visit. */
  treatment: string;
  staffId: string;
  date: string;
  time: string;
  dur: number;
  price: number;
  deposit: number;
  name: string;
  phone: string;
  email: string;
  notes: string;
  status: "pending" | "confirmed" | "completed" | "cancelled" | "declined" | "awaiting_payment" | "expired";
  paid: boolean;
  paymentOption: PaymentOption;
  paymentStatus: "unpaid" | "deposit_paid" | "paid" | "partially_refunded" | "refunded";
  amountPaid: number;
  amountRefunded: number;
  onlineAmount: number;
  balanceDue: number;
  holdExpiresAt?: string | null;
  channel: string;
  checkedInAt?: string | null;
  createdAt: string;
  items: BookingItem[];
}

/** What the guest may still do online, decided by the server. */
export interface BookingPolicy {
  cutoffHours: number;
  canReschedule: boolean;
  canCancel: boolean;
  depositAtRisk: boolean;
  canPayDeposit: boolean;
  canResumePayment: boolean;
  refundWindowHours: number;
  lateCancelRefund: "none" | "keep_deposit" | "full";
}

export interface BookingDetail {
  booking: Booking;
  treatment: Treatment | null;
  therapist: { id: string; name: string } | null;
  studio: Studio | null;
  policy: BookingPolicy;
}

export interface BookingConfig {
  studios: Studio[];
  treatments: Treatment[];
  categories: string[];
  categoryRecords: { id: number; name: string; description: string; imageUrl: string }[];
  staff: Therapist[];
  policy: {
    today: string;
    maxDaysAhead: number;
    cutoffHours: number;
    maxTreatments: number;
    onlineDeposits: boolean;
    onlinePayments: boolean;
    paymentOptions: PaymentOption[];
    depositPercent: number;
    holdMinutes: number;
    refundWindowHours: number;
    lateCancelRefund: "none" | "keep_deposit" | "full";
  };
}

export function getBookingConfig() {
  return apiRequest<BookingConfig>("/booking/config");
}

export function getSlots(params: {
  studio: string;
  date: string;
  treatments: string[];
  staff?: string;
}) {
  const query = new URLSearchParams({
    studio: params.studio,
    date: params.date,
    treatments: params.treatments.join(","),
    staff: params.staff || "any",
  });

  return apiRequest<{ dur: number; staff: Therapist[]; slots: Slot[] }>(
    `/booking/slots?${query}`
  );
}

export function createBooking(body: {
  studio: string;
  treatments: string[];
  staffId: string;
  date: string;
  time: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
  paymentOption: PaymentOption;
}) {
  return apiRequest<Booking & { policy: BookingPolicy; checkoutUrl?: string }>("/booking", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** check=true asks the server to confirm a just-made payment with Stripe. */
export function findBooking(ref: string, check = false) {
  return apiRequest<BookingDetail>(`/booking/${encodeURIComponent(ref.trim())}${check ? "?check=1" : ""}`);
}

export function getMoveSlots(ref: string, date?: string) {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  return apiRequest<{ date: string; slots: Slot[] }>(
    `/booking/${encodeURIComponent(ref)}/slots${query}`
  );
}

export function moveBooking(ref: string, date: string, time: string) {
  return apiRequest<Booking & { policy: BookingPolicy }>(`/booking/${encodeURIComponent(ref)}`, {
    method: "PATCH",
    body: JSON.stringify({ date, time }),
  });
}

export function cancelBooking(ref: string) {
  return apiRequest<
    Booking & { policy: BookingPolicy; depositForfeited: boolean; refunded: number; refundPending: boolean }
  >(
    `/booking/${encodeURIComponent(ref)}`,
    { method: "DELETE" }
  );
}

/** Starts Stripe Checkout for the deposit; resolves to the hosted page URL. */
export function startDepositPayment(ref: string) {
  return apiRequest<{ url: string }>(`/booking/${encodeURIComponent(ref)}/deposit`, {
    method: "POST",
  });
}
