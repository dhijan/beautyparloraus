// One fetch wrapper for the whole app, so every call handles errors, empty
// responses and expired console sessions the same way.

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

const ADMIN_TOKEN_KEY = "bbh_admin_token";

export function readAdminToken() {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function writeAdminToken(token: string | null) {
  try {
    if (token) localStorage.setItem(ADMIN_TOKEN_KEY, token);
    else localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // Storage blocked: the session simply will not survive a reload.
  }
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

interface Options {
  /** Send the console token and treat 401 as "signed out". */
  admin?: boolean;
  fallbackError?: string;
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
  { admin = false, fallbackError = "Something went wrong. Please try again." }: Options = {}
): Promise<T> {
  const headers: Record<string, string> = {};

  // Uploads (FormData) set their own multipart content type.
  if (init.body && !(init.body instanceof FormData)) headers["Content-Type"] = "application/json";

  if (admin) {
    const token = readAdminToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your connection and try again.");
  }

  if (response.status === 204) return undefined as T;

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (admin && response.status === 401) {
      // The session expired or was revoked: drop it and send the person to
      // sign in, rather than leaving every panel showing an error.
      writeAdminToken(null);
      if (!window.location.pathname.startsWith("/admin/login")) {
        window.location.assign("/admin/login?expired=1");
      }
    }

    throw new ApiError(response.status, data.error || fallbackError, data);
  }

  return data as T;
}

/** Downloads a file from an admin endpoint (CSV exports, backups). */
export async function downloadAdminFile(path: string, fallbackName: string) {
  const token = readAdminToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new ApiError(response.status, data.error || "The download could not be made.", data);
  }
  const disposition = response.headers.get("Content-Disposition") || "";
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] || fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
