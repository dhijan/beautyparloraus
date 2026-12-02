// Admin dashboard calls added with Website Management, the Media Library,
// categories, products, locations, settings, the dashboard, accounts and
// backups. Every call sends the signed-in person's token; the server checks
// their role on each request.

import { apiRequest, downloadAdminFile } from "./http";
import type { ProductImage, ShopCategoryRecord } from "../types/shop";
import type { Review } from "../types/review";
import type { HomepageStat } from "../types/homepage";
import type { Booking } from "./bookingApi";
import type { SiteSections } from "../lib/siteContent";

const admin = <T>(path: string, init?: RequestInit) =>
  apiRequest<T>(path, init, { admin: true, fallbackError: "The admin dashboard could not reach the server." });

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

/* ------------------------------------------------------------ dashboard */

export interface DashboardData {
  range: { from: string; to: string };
  today: string;
  role: "owner" | "manager" | "staff";
  scope: string;
  onlineLocation: string;
  todayAppointments: {
    ref: string;
    studio: string;
    studioName: string;
    time: string;
    dur: number;
    status: string;
    name: string;
    staff: string;
    title: string;
    paymentStatus: Booking["paymentStatus"];
    balanceDue: number | null;
  }[];
  upcoming: {
    ref: string;
    studioName: string;
    date: string;
    time: string;
    status: string;
    name: string;
    title: string;
    paymentStatus: Booking["paymentStatus"];
  }[];
  money: null | {
    depositsReceived: number;
    fullPaymentsOnline: number;
    takenInStudio: number;
    bookingRefunds: number;
    outstandingCount: number;
    outstandingAmount: number;
    onlineSales: number;
    onlineOrders: number;
    inStoreSales: number;
    inStoreUnits: number;
    totalSales: number;
  };
  pendingOrders: number;
  lowStock: StockAlert[];
  outOfStock: StockAlert[];
  lowStockCount: number;
  outOfStockCount: number;
  branches: { key: string; name: string; bookings: number; serviceRevenue: number | null; onlineSales: number | null; inStoreSales: number | null }[];
}

export interface StockAlert {
  id: string;
  name: string;
  cat: string;
  studio: string;
  studioName: string;
  qty: number;
  par: number;
}

export const getDashboard = (from?: string, to?: string) =>
  admin<DashboardData>(`/business/dashboard${from && to ? `?from=${from}&to=${to}` : ""}`);

/* ---------------------------------------------------------------- media */

export interface MediaItem {
  id: number;
  url: string;
  kind: "image" | "video";
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  name: string;
  altText: string;
  folder: string;
  uploadedBy: string;
  createdAt: string;
  usage?: string[];
}

export const listMedia = (params: { q?: string; folder?: string; kind?: string; page?: number } = {}) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && query.set(k, String(v)));
  return admin<{ items: MediaItem[]; total: number; page: number; pageSize: number; folders: string[]; storage: string }>(
    `/media?${query}`
  );
};

export function uploadMedia(files: File[], folder = "general", altText = "") {
  const form = new FormData();
  files.forEach((file) => form.append("files", file));
  form.append("folder", folder);
  if (altText) form.append("altText", altText);
  return admin<{ media: MediaItem[]; failed: { name: string; error: string }[] }>("/media", { method: "POST", body: form });
}

export function replaceMedia(id: number, file: File) {
  const form = new FormData();
  form.append("file", file);
  return admin<MediaItem>(`/media/${id}/replace`, { method: "POST", body: form });
}

export const getMediaUsage = (id: number) => admin<MediaItem>(`/media/${id}`);
export const updateMedia = (id: number, body: { altText?: string; folder?: string; name?: string }) =>
  admin<MediaItem>(`/media/${id}`, json("PATCH", body));
export const deleteMedia = (id: number) => admin<void>(`/media/${id}`, json("DELETE"));

/* ----------------------------------------------------------- categories */

export const listAdminCategories = (kind?: "product" | "service") =>
  admin<ShopCategoryRecord[]>(`/categories/admin${kind ? `?kind=${kind}` : ""}`);
export const createCategory = (body: Partial<ShopCategoryRecord> & { kind: "product" | "service"; name: string }) =>
  admin<ShopCategoryRecord>("/categories/admin", json("POST", body));
export const updateCategory = (id: number, body: Partial<ShopCategoryRecord>) =>
  admin<ShopCategoryRecord>(`/categories/admin/${id}`, json("PATCH", body));
export const reorderCategories = (ids: number[]) => admin<{ ok: true }>("/categories/admin/reorder", json("POST", { ids }));
export const archiveCategory = (id: number, archived: boolean) =>
  admin<ShopCategoryRecord>(`/categories/admin/${id}/archive`, json("POST", { archived }));
export const deleteCategory = (id: number) => admin<void>(`/categories/admin/${id}`, json("DELETE"));
export const moveCategoryItems = (id: number, toCategoryId: number) =>
  admin<{ moved: number }>(`/categories/admin/${id}/move`, json("POST", { toCategoryId }));

/* ------------------------------------------------------------- products */

export interface AdminProduct {
  id: number;
  name: string;
  cat: string;
  categoryId: number | null;
  categoryName: string;
  price: number | null;
  salePrice: number | null;
  currentPrice: number | null;
  tag: string | null;
  desc: string;
  imageUrl: string | null;
  images: ProductImage[];
  paymentLink: string | null;
  variantGroup: string;
  variantLabel: string;
  isFeatured: boolean;
  sku: string;
  barcode: string;
  stock: number | null;
  inStock: boolean;
  isActive: boolean;
  inventoryItemId: string | null;
  inventoryItemName: string | null;
  lowStockThreshold: number | null;
  stockByLocation: { key: string; name: string; qty: number }[] | null;
  totalStock: number | null;
  archived: boolean;
  displayOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductInput {
  variantGroup: string;
  variantLabel: string;
  categoryId: number | null;
  desc: string;
  price: number | null;
  salePrice: number | null;
  tag: string;
  sku: string;
  barcode: string;
  paymentLink?: string;
  isActive: boolean;
  isFeatured: boolean;
  images: ProductImage[];
  lowStockThreshold?: number | "";
  stock?: { mode: "new"; opening: Record<string, number>; cost?: number } | { mode: "link"; itemId: string } | { mode: "none" };
}

export const listAdminProducts = (params: { status?: string; q?: string; category?: number | "" } = {}) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && query.set(k, String(v)));
  return admin<AdminProduct[]>(`/products/admin/all?${query}`);
};
export const createAdminProduct = (body: ProductInput) => admin<AdminProduct>("/products/admin", json("POST", body));
export const updateAdminProduct = (id: number, body: Partial<ProductInput>) =>
  admin<AdminProduct>(`/products/admin/${id}`, json("PATCH", body));
export const archiveAdminProduct = (id: number, archived: boolean) =>
  admin<AdminProduct>(`/products/admin/${id}/archive`, json("POST", { archived }));
export const deleteAdminProduct = (id: number) =>
  admin<{ archived?: boolean; deleted?: boolean; message: string }>(`/products/admin/${id}`, json("DELETE"));
export const setAdminProductStock = (id: number, body: { studio: string; qty: number; kind: "count" | "receive" | "adjustment"; note: string }) =>
  admin<AdminProduct>(`/products/admin/${id}/stock`, json("POST", body));
export const exportProducts = () => downloadAdminFile("/products/admin/export.csv", "products.csv");

export const listStockLines = () =>
  admin<{ id: string; name: string; sku: string; cat: string; onHand: number }[]>("/shop/admin/stock-items");

/* -------------------------------------------------------------- content */

export type ContentKey = keyof SiteSections;

export interface ContentSection<K extends ContentKey = ContentKey> {
  key: K;
  draft: SiteSections[K];
  published: SiteSections[K];
  defaults: SiteSections[K];
  hasUnpublishedChanges: boolean;
  updatedAt: string;
  updatedBy: string;
  publishedAt: string | null;
  publishedBy: string;
}

export const listContentSections = () =>
  admin<{ key: ContentKey; hasUnpublishedChanges: boolean; updatedAt: string; publishedAt: string | null; publishedBy: string }[]>(
    "/content/admin"
  );
export const getContentSection = <K extends ContentKey>(key: K) => admin<ContentSection<K>>(`/content/admin/${key}`);
export const saveContentDraft = <K extends ContentKey>(key: K, content: SiteSections[K]) =>
  admin<ContentSection<K>>(`/content/admin/${key}`, json("PUT", { content }));
export const publishContent = <K extends ContentKey>(key: K, content?: SiteSections[K]) =>
  admin<ContentSection<K>>(`/content/admin/${key}/publish`, json("POST", content === undefined ? {} : { content }));
export const discardContent = (key: ContentKey) => admin<ContentSection>(`/content/admin/${key}/discard`, json("POST"));
export const listContentVersions = (key: ContentKey) =>
  admin<{ id: number; publishedAt: string; publishedBy: string }[]>(`/content/admin/${key}/versions`);
export const restoreContentVersion = (key: ContentKey, versionId: number | "defaults") =>
  admin<ContentSection>(`/content/admin/${key}/restore/${versionId}`, json("POST"));

/* ------------------------------------------------------------ locations */

export interface AdminLocation {
  k: string;
  key: string;
  no: string;
  name: string;
  short: string;
  address: string;
  phone: string;
  tel: string;
  email: string;
  hours: string;
  mapUrl: string;
  imageUrl: string;
  badge: string;
  transit: string;
  note: string;
  tags: string[];
  displayOrder: number;
  isActive: boolean;
  pickupEnabled: boolean;
}

export const listLocations = () => admin<AdminLocation[]>("/business/locations");
export const createLocation = (body: Partial<AdminLocation>) => admin<AdminLocation>("/business/locations", json("POST", body));
export const updateLocation = (key: string, body: Partial<AdminLocation>) =>
  admin<AdminLocation>(`/business/locations/${encodeURIComponent(key)}`, json("PATCH", body));

/* ------------------------------------------------------------- settings */

export interface BusinessSettings {
  bookingHoldMinutes: number;
  bookingChangeCutoffHours: number;
  bookingMaxDaysAhead: number;
  allowPayInStore: boolean;
  allowFullPayment: boolean;
  allowDeposit: boolean;
  refundWindowHours: number;
  lateCancelRefund: "none" | "keep_deposit" | "full";
  updatedAt: string | null;
  updatedBy: string;
}

export const getBusinessSettings = () => admin<BusinessSettings>("/business/settings");
export const saveBusinessSettings = (body: Partial<BusinessSettings>) =>
  admin<BusinessSettings>("/business/settings", json("PATCH", body));

export interface ShopSettingsFull {
  deliveryEnabled: boolean;
  deliveryFee: number;
  freeDeliveryOver: number | null;
  standardEta: string;
  expressEnabled: boolean;
  expressFee: number;
  expressEta: string;
  pickupEnabled: boolean;
  pickupEta: string;
  shippingRegions: string[];
  checkoutMinutes: number;
  autoStatusEmails: boolean;
  dispatchStudio: string;
  gstEnabled: boolean;
  businessName: string;
  abn: string;
  businessAddress: string;
  updatedAt: string;
  updatedBy: string;
}

export const getShopSettingsFull = () => admin<ShopSettingsFull>("/shop/admin/settings");
export const saveShopSettingsFull = (body: Partial<ShopSettingsFull>) =>
  admin<ShopSettingsFull>("/shop/admin/settings", json("PATCH", body));

/* ------------------------------------------------------------ discounts */

export interface Discount {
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
  appliesTo: "all" | "products" | "categories";
  productIds: number[];
  categoryIds: number[];
  createdAt: string;
}

export type DiscountInput = Omit<Discount, "id" | "redemptions" | "createdAt" | "maxRedemptions" | "minSubtotal"> & {
  maxRedemptions: number | "" | null;
  minSubtotal: number | "";
};

export const listDiscounts = () => admin<Discount[]>("/shop/admin/discounts");
export const createDiscount = (body: DiscountInput) => admin<Discount>("/shop/admin/discounts", json("POST", body));
export const updateDiscount = (id: number, body: Partial<DiscountInput>) =>
  admin<Discount>(`/shop/admin/discounts/${id}`, json("PATCH", body));

/* -------------------------------------------------------------- reviews */

export const listAdminReviews = () => admin<Review[]>("/reviews/admin/all");
export const createReview = (body: Partial<Review>) => admin<Review>("/reviews/admin", json("POST", body));
export const updateReview = (id: number, body: Partial<Review>) => admin<Review>(`/reviews/admin/${id}`, json("PATCH", body));
export const deleteReview = (id: number) => admin<unknown>(`/reviews/admin/${id}`, json("DELETE"));

export const listAdminStats = () => admin<HomepageStat[]>("/homepage/stats/admin/all");
export const createStat = (body: Partial<HomepageStat>) => admin<HomepageStat>("/homepage/stats/admin", json("POST", body));
export const updateStat = (id: number, body: Partial<HomepageStat>) =>
  admin<HomepageStat>(`/homepage/stats/admin/${id}`, json("PATCH", body));
export const deleteStat = (id: number) => admin<unknown>(`/homepage/stats/admin/${id}`, json("DELETE"));

/* ------------------------------------------------------------- bookings */

export interface BookingRow extends Booking {
  staffName: string;
}

export const listBookings = (params: { studio: string; from?: string; to?: string; status?: string; payment?: string; q?: string }) => {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && query.set(k, String(v)));
  return admin<BookingRow[]>(`/studio/bookings?${query}`);
};
export const recordBookingPayment = (ref: string, amount: number, method: string) =>
  admin<Booking>(`/studio/bookings/${encodeURIComponent(ref)}/payments`, json("POST", { amount, method }));
export const refundBooking = (ref: string, amount?: number) =>
  admin<Booking>(`/studio/bookings/${encodeURIComponent(ref)}/refund`, json("POST", amount === undefined ? {} : { amount }));

/* ----------------------------------------------------------------- staff */

export const createTherapist = (body: { name: string; role: string; studio: string; categoryIds: number[] }) =>
  admin<{ id: string }>("/studio/staff", json("POST", body));
export const updateTherapist = (id: string, body: { name?: string; role?: string; studio?: string; isActive?: boolean }) =>
  admin<{ id: string; upcoming: { ref: string; date: string; time: string; name: string }[] }>(
    `/studio/staff/${encodeURIComponent(id)}/details`,
    json("PATCH", body)
  );
export const setTherapistSkills = (id: string, categoryIds: number[]) =>
  admin<unknown>(`/studio/staff/${encodeURIComponent(id)}/skills`, json("PATCH", { categoryIds }));

/* ------------------------------------------------------------- inventory */

export const createStockLine = (body: {
  name: string;
  cat: "Retail" | "Back bar";
  sku?: string;
  unit?: string;
  cost?: number;
  retail?: number;
  par?: number;
  supplier?: string;
  barcode?: string;
  opening?: Record<string, number>;
}) => admin<{ id: string }>("/studio/inventory/items", json("POST", body));
export const updateStockLine = (id: string, body: Record<string, unknown>) =>
  admin<unknown>(`/studio/inventory/items/${encodeURIComponent(id)}`, json("PATCH", body));
export const recordInStoreSale = (id: string, studio: string, qty: number, unitPrice?: number, note = "") =>
  admin<{ after: number }>(`/studio/inventory/${encodeURIComponent(id)}/move`, json("POST", { studio, qty, kind: "sale", unitPrice, note }));

/* -------------------------------------------------------------- accounts */

export const changeOwnPassword = (currentPassword: string, newPassword: string) =>
  admin<{ token: string }>("/admin/password", json("POST", { currentPassword, newPassword }));
export const forgotPassword = (username: string) =>
  apiRequest<{ message: string }>("/admin/forgot-password", json("POST", { username }));
export const resetPassword = (token: string, password: string) =>
  apiRequest<{ message: string }>("/admin/reset-password", json("POST", { token, password }));
export const getSecurityStatus = () =>
  admin<{ envLoginEnabled: boolean; namedOwners: number; emailEnabled: boolean; stripeMode: "live" | "test" | "off"; sessionHours: string }>(
    "/admin/security"
  );

export interface AuditEntry {
  id: number;
  actor: string;
  role: string;
  action: string;
  entity: string;
  entityId: string;
  studio: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}
export const getAuditLog = () => admin<AuditEntry[]>("/studio/audit");

/* --------------------------------------------------------------- backups */

export const exportCsv = (what: "orders" | "bookings" | "customers" | "stock" | "stock-movements") =>
  downloadAdminFile(`/business/export/${what}`, `${what}.csv`);
export const downloadDatabaseBackup = () => downloadAdminFile("/business/backup/database", "database.dump");
export const downloadMediaBackup = () => downloadAdminFile("/business/backup/media", "media.tar.gz");
