import { apiRequest } from "./http";
import type { HomepageStat } from "../types/homepage";

export function getHomepageStats(): Promise<HomepageStat[]> {
  return apiRequest<HomepageStat[]>("/homepage/stats", {}, {
    fallbackError: "Could not load homepage stats",
  });
}
