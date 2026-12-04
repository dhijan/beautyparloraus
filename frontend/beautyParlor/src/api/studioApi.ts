// Studio console API. Every call is staff-only and carries the console token;
// the server limits managers and staff to their own studio.

import { apiRequest } from "./http";
import type { AdminRole } from "./adminAuthApi";
import type { Booking, Studio, Therapist, Treatment } from "./bookingApi";

export interface RosterTherapist extends Therapist {
  /** Working window per weekday index ("0".."6"). Missing key = day off. */
  hours: Record<string, [string, string]>;
  cats: string[];
}

export interface Block {
  id: number;
  studio: string;
  staffId: string;
  date: string;
  from: string;
  to: string;
  reason: string;
}

export interface AffectedBooking {
  ref: string;
  time: string;
  name: string;
  phone: string;
  studio: string;
}

export interface DayView {
  date: string;
  today: string;
  times: string[];
  staff: RosterTherapist[];
  bookings: Booking[];
  blocks: Block[];
  kpis: {
    bookings: number;
    pendingToday: number;
    checkedIn: number;
    revenue: number;
    utilisation: number;
    therapists: number;
    awaiting: number;
  };
}

export interface RequestRow extends Booking {
  treatmentTitle: string;
  staffName: string;
}

export interface ClientRow {
  phone: string;
  name: string;
  email: string;
  visits: number;
  upcoming: number;
  spend: number;
  lastSeen: string | null;
}

export interface ClientDetail {
  phone: string;
  name: string;
  email: string;
  history: RequestRow[];
  notes: { id: number; body: string; author: string; createdAt: string }[];
}

export interface InventoryRow {
  id: string;
  name: string;
  cat: string;
  sku: string;
  unit: string;
  cost: number;
  retail: number;
  par: number;
  supplier: string;
  onHand: number;
  onOrder: number;
  state: "ok" | "low" | "out";
  atCost: number;
  atRetail: number;
  suggested: number;
  split: { key: string; qty: number; low: boolean }[];
}

export interface StockMove {
  id: number;
  itemId: string;
  itemName: string;
  studio: string;
  qty: number;
  kind: string;
  note: string;
  reference: string;
  balanceAfter: number | null;
  movedOn: string;
  createdAt: string;
  who: string;
}

export interface InventoryView {
  scope: string;
  kpis: {
    tracked: number;
    needing: number;
    out: number;
    atCost: number;
    atRetail: number;
    onOrder: number;
    openOrders: number;
  };
  alerts: { id: string; name: string; state: "low" | "out"; onHand: number; par: number }[];
  rows: InventoryRow[];
  orders: {
    id: number;
    itemId: string;
    itemName: string;
    supplier: string;
    studio: string;
    qty: number;
    value: number;
    placed: string;
    eta: string | null;
    status: string;
    createdBy: string;
    receivedBy: string;
  }[];
  moves: StockMove[];
}

export interface Reports {
  range: { from: string | null; to: string | null };
  kpis: {
    completedRevenue: number;
    completedCount: number;
    bookedRevenue: number;
    confirmedCount: number;
    averageTicket: number;
    lostCount: number;
    cancellationRate: number;
    depositsTaken: number;
    shopRevenue: number | null;
    shopOrders: number | null;
  };
  studios: { key: string; name: string; revenue: number }[];
  treatments: {
    number: string;
    title: string;
    bookings: number;
    revenue: number;
  }[];
  staff: { id: string; name: string; studio: string; utilisation: number }[];
}

export interface TeamMember {
  id: number;
  username: string;
  name: string;
  role: AdminRole;
  studio: string | null;
  isActive: boolean;
  email: string;
  locked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

const request = <T>(path: string, init?: RequestInit) =>
  apiRequest<T>(`/studio${path}`, init, {
    admin: true,
    fallbackError: "The studio console could not reach the server.",
  });

const post = (body: unknown, method = "POST"): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

const scope = (studio: string) => (studio && studio !== "all" ? `studio=${studio}` : "");

export function getStudioContext() {
  return request<{
    studios: Studio[];
    treatments: Treatment[];
    staff: RosterTherapist[];
    times: string[];
    today: string;
  }>("/context");
}

export function getDayView(date: string, studio: string) {
  return request<DayView>(`/day?date=${date}&${scope(studio)}`);
}

export function getRequests(studio: string) {
  return request<RequestRow[]>(`/requests?${scope(studio)}`);
}

export function getBookingDetail(ref: string) {
  return request<{
    booking: Booking;
    treatment: Treatment | null;
    therapist: RosterTherapist | null;
    studio: Studio | null;
    today: string;
  }>(`/bookings/${encodeURIComponent(ref)}`);
}

export function updateBooking(
  ref: string,
  body: { status?: string; date?: string; time?: string; staffId?: string; checkIn?: boolean }
) {
  return request<Booking>(`/bookings/${encodeURIComponent(ref)}`, post(body, "PATCH"));
}

export function createWalkIn(body: {
  studio: string;
  treatments: string[];
  staffId: string;
  date: string;
  time: string;
  name: string;
  phone: string;
  email?: string;
  channel: "walk-in" | "phone";
}) {
  return request<Booking>("/bookings", post(body));
}

export function getClients(studio: string, q = "") {
  return request<ClientRow[]>(`/clients?${scope(studio)}&q=${encodeURIComponent(q)}`);
}

export function getClient(phone: string) {
  return request<ClientDetail>(`/clients/${encodeURIComponent(phone)}`);
}

export function addClientNote(phone: string, body: string) {
  return request<{ id: number; body: string; author: string; createdAt: string }>(
    `/clients/${encodeURIComponent(phone)}/notes`,
    post({ body })
  );
}

/** One therapist at a given studio and hours for a single date. */
export interface Shift {
  id: number;
  staffId: string;
  staffName: string;
  homeStudio: string;
  date: string;
  studio: string;
  from: string;
  to: string;
}

export function setShift(body: { staffId: string; date: string; studio: string; from: string; to: string }) {
  return request<Shift>("/shifts", post(body));
}

export function deleteShift(id: number) {
  return request<void>(`/shifts/${id}`, { method: "DELETE" });
}

export function getRoster(studio: string) {
  return request<{ staff: RosterTherapist[]; shifts: Shift[]; hourOptions: string[] }>(
    `/roster?${scope(studio)}`
  );
}

export function updateStaffHours(id: string, hours: Record<string, [string, string]>) {
  return request<
    RosterTherapist & { conflicts: { ref: string; date: string; time: string; name: string }[] }
  >(`/staff/${id}`, post({ hours }, "PATCH"));
}

export function updateStaffSkills(id: string, cats: string[]) {
  return request<RosterTherapist>(`/staff/${id}/skills`, post({ cats }, "PATCH"));
}

export function getTreatments(archived = false) {
  return request<Treatment[]>(`/treatments${archived ? "?archived=1" : ""}`);
}

export function updateTreatment(
  number: string,
  body: {
    dur?: number;
    price?: number;
    isActive?: boolean;
    title?: string;
    label?: string;
    description?: string;
    categoryId?: number;
    imageUrl?: string;
    locations?: string[];
    displayOrder?: number;
    archived?: boolean;
  }
) {
  return request<Treatment>(`/treatments/${number}`, post(body, "PATCH"));
}

export function createTreatment(body: {
  title: string;
  label?: string;
  categoryId?: number;
  imageUrl?: string;
  locations?: string[];
  dur: number;
  price: number;
  description: string;
}) {
  return request<Treatment>("/treatments", post(body));
}

export function getBlocks(studio = "all") {
  return request<Block[]>(`/blocks?${scope(studio)}`);
}

export function createBlock(body: {
  studio: string;
  staffId: string;
  date: string;
  from: string;
  to: string;
  reason: string;
}) {
  return request<Block & { affected: AffectedBooking[] }>("/blocks", post(body));
}

export function deleteBlock(id: number) {
  return request<void>(`/blocks/${id}`, { method: "DELETE" });
}

export function getReports(studio: string, range: { from?: string; to?: string } = {}) {
  const params = new URLSearchParams();
  if (studio && studio !== "all") params.set("studio", studio);
  if (range.from) params.set("from", range.from);
  if (range.to) params.set("to", range.to);
  return request<Reports>(`/reports?${params}`);
}

export function getInventory(params: { studio: string; tab: string; q: string }) {
  const query = new URLSearchParams({
    studio: params.studio,
    tab: params.tab,
    q: params.q,
  });

  return request<InventoryView>(`/inventory?${query}`);
}

export function getItemHistory(id: string, studio: string) {
  return request<StockMove[]>(`/inventory/${id}/history?${scope(studio)}`);
}

export function adjustStock(
  id: string,
  body: { studio: string; qty: number; kind: string; note?: string; unitPrice?: number }
) {
  return request<{ delta: number; after: number }>(`/inventory/${id}/move`, post(body));
}

export function transferStock(
  id: string,
  body: { from: string; to: string; qty: number; note?: string }
) {
  return request<{ reference: string }>(`/inventory/${id}/transfer`, post(body));
}

export function setPar(id: string, par: number) {
  return request<InventoryRow>(`/inventory/${id}`, post({ par }, "PATCH"));
}

export function orderStock(id: string, body: { studio: string; qty: number }) {
  return request<{ id: number; qty: number }>(`/inventory/${id}/order`, post(body));
}

export function receiveOrder(id: number) {
  return request<{ delta: number }>(`/inventory/orders/${id}/receive`, { method: "POST" });
}

export function cancelOrder(id: number) {
  return request<void>(`/inventory/orders/${id}`, { method: "DELETE" });
}

/* Team accounts (owners only) */

const adminRequest = <T>(path: string, init?: RequestInit) =>
  apiRequest<T>(`/admin${path}`, init, { admin: true });

export function getTeam() {
  return adminRequest<TeamMember[]>("/users");
}

export function createTeamMember(body: {
  username: string;
  name: string;
  role: AdminRole;
  studio: string | null;
  password: string;
  email?: string;
}) {
  return adminRequest<TeamMember>("/users", post(body));
}

export function updateTeamMember(
  id: number,
  body: Partial<{ name: string; role: AdminRole; studio: string | null; isActive: boolean; password: string; email: string; unlock: boolean }>
) {
  return adminRequest<TeamMember>(`/users/${id}`, post(body, "PATCH"));
}
