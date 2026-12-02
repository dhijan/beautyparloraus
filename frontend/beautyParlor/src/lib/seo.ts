// Page titles and meta descriptions, edited by the owner in Website Management
// under "SEO".

import { useEffect } from "react";
import { useSection } from "./siteContent";
import type { SiteSections } from "./siteContent";

type SeoKey = keyof SiteSections["seo"];

function setMeta(name: string, content: string) {
  let tag = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.name = name;
    document.head.appendChild(tag);
  }
  tag.content = content;
}

function setOg(property: string, content: string) {
  let tag = document.querySelector<HTMLMetaElement>(`meta[property="${property}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute("property", property);
    document.head.appendChild(tag);
  }
  tag.content = content;
}

/** Sets the title and description for a page from the SEO settings. */
export function useSeo(page: SeoKey | null, override?: { title?: string; description?: string }) {
  const seo = useSection("seo");
  const global = useSection("global");
  const entry = page ? seo[page] : null;
  const title = override?.title || entry?.title || global.businessName;
  const description = override?.description || entry?.description || seo.home.description;

  useEffect(() => {
    document.title = title;
    setMeta("description", description);
    setOg("og:title", title);
    setOg("og:description", description);
  }, [title, description]);
}
