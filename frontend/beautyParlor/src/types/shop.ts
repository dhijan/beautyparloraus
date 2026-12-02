/** A category slug ("brow", "skin", or one the owner created). */
export type ShopCategory = string;

export interface ProductImage {
  id?: number;
  url: string;
  altText: string;
  isPrimary: boolean;
}

export interface ShopProduct {
  id: number;
  name: string;
  cat: ShopCategory;
  categoryId: number | null;
  categoryName: string;
  /** Regular price; null = enquiry only. */
  price: number | null;
  /** Discounted price when on sale, otherwise null. */
  salePrice: number | null;
  /** What the customer pays now. */
  currentPrice: number | null;
  tag: string | null;
  desc: string;
  imageUrl?: string | null;
  images: ProductImage[];
  paymentLink?: string | null;
  variantGroup: string;
  variantLabel: string;
  isFeatured: boolean;
  sku: string;
  /** Units available for online orders; null when stock is not tracked. */
  stock?: number | null;
  inStock: boolean;
}

export interface ProductDetail extends ShopProduct {
  variants: ShopProduct[];
  pickupAvailability: { key: string; name: string; available: number }[];
}

export interface ShopCategoryRecord {
  id: number;
  kind: "product" | "service";
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  parentId: number | null;
  displayOrder: number;
  isActive: boolean;
  archived: boolean;
  itemCount: number;
  activeItemCount: number;
}
