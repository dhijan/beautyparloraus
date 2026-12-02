import { apiRequest, readAdminToken, writeAdminToken } from "./http";

export type AdminRole = "owner" | "manager" | "staff";

export interface AdminSession {
  username: string;
  name: string;
  role: AdminRole;
  /** The studio a manager or staff member is pinned to; null for owners. */
  studio: string | null;
  /** Seconds since the epoch. */
  exp: number;
}

/**
 * Reads the signed-in person from the token payload. This is for the UI only
 * (which links to show); the server checks the signature and role on every
 * request.
 */
export function getAdminSession(): AdminSession | null {
  const token = readAdminToken();
  if (!token) return null;

  try {
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))
    );

    if (!payload.exp || payload.exp * 1000 <= Date.now()) return null;
    if (!["owner", "manager", "staff"].includes(payload.role)) return null;

    return {
      username: payload.username,
      name: payload.name || payload.username,
      role: payload.role,
      studio: payload.studio || null,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export async function loginAdmin(username: string, password: string) {
  const data = await apiRequest<{ token: string }>(
    "/admin/login",
    { method: "POST", body: JSON.stringify({ username, password }) },
    { fallbackError: "Sign-in failed. Please try again." }
  );

  writeAdminToken(data.token);
  // Clear the legacy shared key if an old build left it behind.
  try {
    localStorage.removeItem("bbh_admin_key");
  } catch {
    // ignore
  }

  return data;
}

/** Confirms the token with the server; signs out if it is no longer valid. */
export function verifyAdminSession() {
  return apiRequest<{ admin: Omit<AdminSession, "exp"> }>("/admin/me", {}, { admin: true });
}

export function getAdminToken() {
  return readAdminToken();
}

export function getAdminAuthHeaders(): Record<string, string> {
  const token = readAdminToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function isAdminLoggedIn() {
  return Boolean(getAdminSession());
}

export function logoutAdmin() {
  writeAdminToken(null);
}

/** What each role may open in the console. Mirrors the server's checks. */
export const CAN = {
  dashboard: ["owner", "manager", "staff"],
  bookings: ["owner", "manager", "staff"],
  account: ["owner", "manager", "staff"],
  staffManage: ["owner", "manager"],
  productCategories: ["owner"],
  serviceCategories: ["owner"],
  website: ["owner"],
  media: ["owner"],
  offers: ["owner"],
  reviews: ["owner"],
  settings: ["owner"],
  backup: ["owner"],
  diary: ["owner", "manager", "staff"],
  requests: ["owner", "manager", "staff"],
  clients: ["owner", "manager", "staff"],
  roster: ["owner", "manager", "staff"],
  rosterEdit: ["owner", "manager"],
  treatments: ["owner", "manager", "staff"],
  treatmentsEdit: ["owner"],
  inventory: ["owner", "manager", "staff"],
  inventoryManage: ["owner", "manager"],
  closures: ["owner", "manager", "staff"],
  closuresEdit: ["owner", "manager"],
  reports: ["owner", "manager"],
  orders: ["owner", "manager"],
  products: ["owner"],
  shopSettings: ["owner"],
  team: ["owner"],
} satisfies Record<string, AdminRole[]>;

export function can(session: AdminSession | null, area: keyof typeof CAN) {
  return Boolean(session && (CAN[area] as AdminRole[]).includes(session.role));
}
