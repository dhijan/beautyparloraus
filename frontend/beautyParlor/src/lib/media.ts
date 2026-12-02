// Picture and video addresses from the Media Library are stored as site paths
// ("/media/2026/11/abc.jpg"). Behind Nginx (Docker, production) those load
// from the same site. When the website and API run on different addresses
// (local development) they are loaded from the API's address instead.

import { API_BASE_URL } from "../api/http";

const API_ORIGIN = /^https?:\/\//.test(API_BASE_URL)
  ? API_BASE_URL.replace(/\/api\/?$/, "")
  : "";

export function mediaUrl(url: string | null | undefined): string {
  const value = String(url || "");
  if (value.startsWith("/media/")) return `${API_ORIGIN}${value}`;
  return value;
}

/** Is this link on our own site (React Router) rather than an external page? */
export const isInternalLink = (link: string) => /^\/(?!\/)/.test(link || "");
