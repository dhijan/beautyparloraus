// Display helpers for the shop. Products, categories and their pictures come
// from the database (managed under Products and Categories in the admin).

/** Shown when a product has no picture yet. */
export const FALLBACK_PRODUCT_IMAGE =
  "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=400&q=80";

export function fmtPrice(price: number | null | undefined) {
  if (price === null || price === undefined) return "Enquire";
  if (price === 0) return "POA";
  return `$${price.toFixed(2)}`;
}
