// Display helpers for the shop. Products, categories and their pictures come
// from the database (managed under Products and Categories in the admin).

import type { ShopProduct } from "../types/shop";

/** Shown when a product has no picture yet. */
export const FALLBACK_PRODUCT_IMAGE =
  "https://images.unsplash.com/photo-1596462502278-27bfdc403348?w=400&q=80";

export function fmtPrice(price: number | null | undefined) {
  if (price === null || price === undefined) return "Enquire";
  if (price === 0) return "POA";
  return `$${price.toFixed(2)}`;
}

// With cart checkout on, anything with a price can be bought. Without it,
// the shop falls back to each product's own Stripe Payment Link. Anything
// else becomes an email enquiry.
export function isBuyable(product: ShopProduct, cartCheckout: boolean) {
  const priced = product.currentPrice !== null && product.currentPrice > 0;
  return priced && (cartCheckout || Boolean(product.paymentLink));
}

export interface ProductGroup {
  key: string;
  name: string;
  cat: string;
  categoryName: string;
  variants: ShopProduct[];
  minPrice: number;
  buyable: boolean;
}

/** Sizes and shades of one product are shown as one card. */
export function groupVariants(products: ShopProduct[], cartCheckout: boolean): ProductGroup[] {
  const groups = new Map<string, ProductGroup>();

  for (const product of products) {
    const key = product.variantGroup || product.name;
    const group = groups.get(key);
    if (group) group.variants.push(product);
    else
      groups.set(key, {
        key,
        name: key,
        cat: product.cat,
        categoryName: product.categoryName,
        variants: [product],
        minPrice: 0,
        buyable: false,
      });
  }

  for (const group of groups.values()) {
    group.minPrice = Math.min(...group.variants.map((v) => Number(v.currentPrice ?? Infinity)));
    group.buyable = group.variants.some((v) => isBuyable(v, cartCheckout));
  }

  return [...groups.values()];
}

/**
 * The variant a card opens on: the cheapest buyable size in stock. The home
 * page preview and the shop share this, so both quote the same price for the
 * same product.
 */
export function defaultVariant(group: ProductGroup, cartCheckout: boolean) {
  const buyable = group.variants
    .filter((v) => isBuyable(v, cartCheckout))
    .sort((a, b) => Number(b.inStock) - Number(a.inStock) || Number(a.currentPrice) - Number(b.currentPrice));

  return buyable[0] || group.variants[0];
}
