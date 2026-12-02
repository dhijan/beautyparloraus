// Website content managed in the admin dashboard (Website Management).
//
// The public pages read every editable word and picture through useSection(),
// so a change the owner publishes appears on the next page load — no rebuild
// or redeploy. While the API answers, the last content this browser saw (or
// the original design, on a first visit) is used, so the page never flashes
// empty.
//
// Preview: signed-in owners open the site with ?preview=1 from Website
// Management to see unpublished drafts. A banner shows while previewing.

import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import defaults from "../content/defaults.json";
import { apiRequest, readAdminToken } from "../api/http";

export type SiteSections = typeof defaults;
export type SectionKey = keyof SiteSections;

export interface PublicLocation {
  k: string;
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
}

interface ContentState {
  sections: SiteSections;
  locations: PublicLocation[];
  loaded: boolean;
  preview: boolean;
}

const CACHE_KEY = "bbh_site_content_v1";
const PREVIEW_KEY = "bbh_preview";

// The four studios as the site showed them before locations became editable.
const FALLBACK_LOCATIONS: PublicLocation[] = [
  ["R", "01", "Roselands Shopping Center", "Roselands", "Roselands Shopping Center, Level 2, Roselands Dr, Roselands NSW 2196", "0426 962 461"],
  ["H2", "02", "Hurstville Westfield — Level 2", "Hurstville L2", "Westfield Hurstville, Level 2, Park Rd & Cross St, Hurstville NSW 2220", "0414 205 503"],
  ["H3", "03", "Hurstville Westfield — Level 3", "Hurstville L3", "Westfield Hurstville, Level 3, Shop 437, Park Rd & Cross St, Hurstville NSW 2220", "0414 205 503"],
  ["HB", "04", "Hornsby Westfield", "Hornsby", "Westfield Hornsby, Level 1, 236 Pacific Highway, Hornsby NSW", "02 8417 0814"],
].map(([k, no, name, short, address, phone]) => ({
  k,
  no,
  name,
  short,
  address,
  phone,
  tel: phone.replace(/[^\d+]/g, ""),
  email: defaults.global.email,
  hours: "Mon–Sat: 9am–7pm | Sun: 10am–5pm",
  mapUrl: "",
  imageUrl: "",
  badge: "",
  transit: "",
  note: "",
  tags: [],
}));

function readCache(): Pick<ContentState, "sections" | "locations"> | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
    if (parsed?.sections && Array.isArray(parsed?.locations)) return parsed;
  } catch {
    // ignore
  }
  return null;
}

/** Fills anything missing from what the server sent with the defaults. */
function merge<T>(base: T, value: unknown): T {
  if (Array.isArray(base)) return (Array.isArray(value) ? value : base) as T;
  if (base && typeof base === "object") {
    const source = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    const out: Record<string, unknown> = {};
    for (const [key, sub] of Object.entries(base as Record<string, unknown>)) out[key] = merge(sub, source[key]);
    return out as T;
  }
  return (value === undefined || value === null ? base : value) as T;
}

// eslint-disable-next-line react-refresh/only-export-components
export function isPreviewMode() {
  try {
    if (new URLSearchParams(window.location.search).get("preview") === "1") {
      sessionStorage.setItem(PREVIEW_KEY, "1");
    }
    return sessionStorage.getItem(PREVIEW_KEY) === "1" && Boolean(readAdminToken());
  } catch {
    return false;
  }
}

// eslint-disable-next-line react-refresh/only-export-components
export function exitPreview() {
  try {
    sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    // ignore
  }
  const url = new URL(window.location.href);
  url.searchParams.delete("preview");
  window.location.assign(url.toString());
}

const ContentContext = createContext<ContentState>({
  sections: defaults,
  locations: FALLBACK_LOCATIONS,
  loaded: false,
  preview: false,
});

export function SiteContentProvider({ children, gate = true }: { children: ReactNode; gate?: boolean }) {
  const [cached] = useState(readCache);
  const [state, setState] = useState<ContentState>(() => ({
    sections: cached ? merge(defaults, cached.sections) : defaults,
    locations: cached?.locations?.length ? cached.locations : FALLBACK_LOCATIONS,
    loaded: false,
    preview: false,
  }));
  // A first-time visitor waits briefly for the real content rather than
  // seeing the original design flash and change.
  const [ready, setReady] = useState(Boolean(cached) || !gate);

  useEffect(() => {
    const preview = isPreviewMode();
    const timer = window.setTimeout(() => setReady(true), 1200);

    apiRequest<{ sections: Partial<SiteSections>; locations: PublicLocation[] }>(
      preview ? "/content/preview" : "/content",
      {},
      preview ? { admin: true } : {}
    )
      .then((data) => {
        const sections = merge(defaults, data.sections);
        const locations = data.locations?.length ? data.locations : FALLBACK_LOCATIONS;
        setState({ sections, locations, loaded: true, preview });
        if (!preview) {
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify({ sections, locations }));
          } catch {
            // Storage full or blocked: fine, just no cache.
          }
        }
      })
      .catch(() => setState((s) => ({ ...s, loaded: true })))
      .finally(() => {
        window.clearTimeout(timer);
        setReady(true);
      });

    return () => window.clearTimeout(timer);
  }, []);

  return (
    <ContentContext.Provider value={state}>
      {ready ? children : <div className="bbh-content-wait" aria-busy="true" />}
    </ContentContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSection<K extends SectionKey>(key: K): SiteSections[K] {
  return useContext(ContentContext).sections[key];
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLocations() {
  return useContext(ContentContext).locations;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useContentStatus() {
  const { loaded, preview } = useContext(ContentContext);
  return { loaded, preview };
}

/** Splits text on blank lines into paragraphs, for policies and long copy. */
// eslint-disable-next-line react-refresh/only-export-components
export const paragraphs = (text: string) =>
  String(text || "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
