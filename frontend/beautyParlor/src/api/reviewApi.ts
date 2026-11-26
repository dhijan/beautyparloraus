import { apiRequest } from "./http";
import type { Review } from "../types/review";

export function getFeaturedReviews(): Promise<Review[]> {
  return apiRequest<Review[]>("/reviews/featured", {}, {
    fallbackError: "Could not load reviews",
  });
}
