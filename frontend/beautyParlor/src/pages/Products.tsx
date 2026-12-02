import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { FALLBACK_PRODUCT_IMAGE, fmtPrice } from "../data/shopProducts";
import { cancelCheckout, getCategories, getCheckoutConfig, getShopProducts } from "../api/shopApi";
import { useCart } from "../lib/cart";
import { useSection } from "../lib/siteContent";
import { useSeo } from "../lib/seo";
import { mediaUrl } from "../lib/media";
import SmartLink from "../components/SmartLink";
import type { ShopCategoryRecord, ShopProduct } from "../types/shop";

const PAGE_SIZE = 12;

// With cart checkout on, anything with a price can be bought. Without it,
// the shop falls back to each product's own Stripe Payment Link. Anything
// else becomes an email enquiry.
function isBuyable(product: ShopProduct, cartCheckout: boolean) {
  const priced = product.currentPrice !== null && product.currentPrice > 0;
  return priced && (cartCheckout || Boolean(product.paymentLink));
}

interface ProductGroup {
  key: string;
  name: string;
  cat: string;
  categoryName: string;
  variants: ShopProduct[];
  minPrice: number;
  buyable: boolean;
}

/** Sizes and shades of one product are shown as one card. */
function groupVariants(products: ShopProduct[], cartCheckout: boolean): ProductGroup[] {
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

function Products() {
  const page = useSection("shopPage");
  const global = useSection("global");
  useSeo("shop");

  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [categories, setCategories] = useState<ShopCategoryRecord[]>([]);
  const [checkoutOn, setCheckoutOn] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  const [params, setParams] = useSearchParams();
  const cart = useCart();
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [loadError, setLoadError] = useState("");

  const activeFilter = params.get("category") || "all";
  const [activeSort, setActiveSort] = useState("default");
  const [searchQuery, setSearchQuery] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [inStockOnly, setInStockOnly] = useState(false);

  // group key -> chosen variant id
  const [chosen, setChosen] = useState<Record<string, number>>({});

  // Back from Stripe without paying (older links): close that checkout so it
  // can no longer be paid. The cart itself stays as it was.
  const cancelledOrder = params.get("checkout") === "cancelled" ? params.get("order") : null;
  const { checkoutKey } = cart;
  useEffect(() => {
    if (cancelledOrder) cancelCheckout(cancelledOrder, checkoutKey).catch(() => {});
  }, [cancelledOrder, checkoutKey]);

  useEffect(() => {
    async function load() {
      try {
        const [list, config, cats] = await Promise.all([
          getShopProducts(),
          getCheckoutConfig().catch(() => null),
          getCategories("product").catch(() => []),
        ]);
        setCheckoutOn(Boolean(config?.enabled));
        setProducts(list);
        setCategories(cats);
      } catch {
        setLoadError("Could not load products. Please try again shortly.");
      } finally {
        setLoadingProducts(false);
      }
    }

    load();
  }, []);

  // Only offer filters for categories that actually have products, in the
  // order the owner set.
  const filters = useMemo(() => {
    const used = new Set(products.map((p) => p.cat));
    return categories.filter((c) => used.has(c.slug));
  }, [products, categories]);

  const groups = useMemo(() => {
    let list = products;

    if (activeFilter !== "all") list = list.filter((product) => product.cat === activeFilter);

    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      list = list.filter((product) =>
        `${product.name} ${product.desc} ${product.categoryName}`.toLowerCase().includes(query)
      );
    }

    if (inStockOnly) list = list.filter((product) => product.inStock);

    const grouped = groupVariants(list, checkoutOn);

    // Sorting uses the group's lowest price, so picking a different size never
    // reshuffles the grid under the cursor.
    if (activeSort === "az") grouped.sort((a, b) => a.name.localeCompare(b.name));
    if (activeSort === "za") grouped.sort((a, b) => b.name.localeCompare(a.name));
    if (activeSort === "lohi") grouped.sort((a, b) => a.minPrice - b.minPrice);
    if (activeSort === "hilo") grouped.sort((a, b) => b.minPrice - a.minPrice);

    // Enquiry-only products always sink to the bottom, whatever the sort.
    return grouped.sort((a, b) => Number(b.buyable) - Number(a.buyable));
  }, [products, activeFilter, activeSort, searchQuery, checkoutOn, inStockOnly]);

  const pageCount = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const currentPage = Math.min(pageNo, pageCount);
  const visibleGroups = groups.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Default to the cheapest buyable variant in stock.
  const selectedVariant = (group: ProductGroup) => {
    const picked = group.variants.find((v) => v.id === chosen[group.key]);
    if (picked) return picked;

    const buyable = group.variants
      .filter((v) => isBuyable(v, checkoutOn))
      .sort((a, b) => Number(b.inStock) - Number(a.inStock) || Number(a.currentPrice) - Number(b.currentPrice));

    return buyable[0] || group.variants[0];
  };

  const enquireHref = (product: ShopProduct) =>
    `mailto:${global.email}?subject=${encodeURIComponent(`Product enquiry — ${product.name}`)}`;

  const setFilter = (slug: string) => {
    const next = new URLSearchParams(params);
    if (slug === "all") next.delete("category");
    else next.set("category", slug);
    setParams(next, { replace: true });
    setPageNo(1);
  };

  return (
    <main className="bbh-page">
      <div className="bbh-page-head">
        <div>
          <Link to="/" className="bbh-back">
            ← Back home
          </Link>

          <h1 className="bbh-display bbh-h1 bbh-fade-up">
            {page.title} <em>{page.titleEmphasis}</em>
          </h1>

          <p className="bbh-lede bbh-fade-up" style={{ maxWidth: 440, marginTop: 18, animationDelay: "0.12s" }}>
            {page.lede}
          </p>
        </div>

        <div className="bbh-filters">
          <button className={activeFilter === "all" ? "active" : ""} aria-pressed={activeFilter === "all"} onClick={() => setFilter("all")}>
            All
          </button>
          {filters.map((cat) => (
            <button
              key={cat.id}
              className={activeFilter === cat.slug ? "active" : ""}
              aria-pressed={activeFilter === cat.slug}
              onClick={() => setFilter(cat.slug)}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", marginTop: 40 }}>
        <label className="bbh-search" style={{ flex: "1 1 280px" }}>
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input
            type="search"
            placeholder="Search products…"
            aria-label="Search products"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              setPageNo(1);
            }}
          />
        </label>

        <label className="bbh-search" style={{ flex: "0 0 auto" }}>
          <span className="bbh-meta">Sort</span>
          <select
            value={activeSort}
            aria-label="Sort products"
            onChange={(event) => {
              setActiveSort(event.target.value);
              setPageNo(1);
            }}
            style={{ border: 0, background: "transparent", font: "inherit", color: "inherit", outline: "none", cursor: "pointer" }}
          >
            <option value="default">Default</option>
            <option value="az">Name A–Z</option>
            <option value="za">Name Z–A</option>
            <option value="lohi">Price: Low–High</option>
            <option value="hilo">Price: High–Low</option>
          </select>
        </label>

        <label className="bbh-search" style={{ flex: "0 0 auto", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => {
              setInStockOnly(e.target.checked);
              setPageNo(1);
            }}
            style={{ width: "auto" }}
          />
          <span className="bbh-meta">In stock only</span>
        </label>
      </div>

      {params.get("checkout") === "cancelled" && (
        <p className="bbh-note" role="status" style={{ marginTop: 22 }}>
          Checkout was cancelled — nothing was charged and your cart is saved.{" "}
          {cart.count > 0 && (
            <button className="bbh-btn sm outline" onClick={() => cart.setOpen(true)}>
              View cart
            </button>
          )}
        </p>
      )}

      {loadError ? (
        <p className="bbh-state">{loadError}</p>
      ) : (
        <p className="bbh-note" style={{ marginTop: 22 }}>
          {loadingProducts
            ? "Loading products…"
            : `Showing ${visibleGroups.length} of ${groups.length} product${groups.length !== 1 ? "s" : ""}`}
        </p>
      )}

      <div className="bbh-grid-3" style={{ marginTop: 24 }}>
        {visibleGroups.map((group, index) => {
          const variant = selectedVariant(group);
          const buyable = isBuyable(variant, checkoutOn);
          const low = variant.stock !== null && variant.stock !== undefined && variant.stock > 0 && variant.stock <= 3;

          return (
            <article key={group.key} className="bbh-prod bbh-shop-card bbh-glass bbh-lift" data-reveal={index % 3}>
              <Link to={`/shop/product/${variant.id}`} className="bbh-thumb" aria-label={`View ${group.name}`}>
                <img
                  src={mediaUrl(variant.imageUrl) || FALLBACK_PRODUCT_IMAGE}
                  alt={variant.images.find((i) => i.isPrimary)?.altText || group.name}
                  loading="lazy"
                />
                {variant.salePrice !== null ? (
                  <span className="tag ink">Sale</span>
                ) : (
                  variant.tag && <span className="tag ink">{variant.tag}</span>
                )}
              </Link>

              <span className="cat">{group.categoryName}</span>

              <h3>
                <Link to={`/shop/product/${variant.id}`} style={{ color: "inherit", textDecoration: "none" }}>
                  {group.name}
                </Link>
              </h3>

              <p>{variant.desc}</p>

              {group.variants.length > 1 && (
                <div className="bbh-sizes" role="radiogroup" aria-label={`Options for ${group.name}`}>
                  {group.variants.map((option) => (
                    <button
                      key={option.id}
                      role="radio"
                      aria-checked={option.id === variant.id}
                      className={option.id === variant.id ? "active" : ""}
                      onClick={() => setChosen({ ...chosen, [group.key]: option.id })}
                      title={option.inStock ? undefined : "Out of stock"}
                    >
                      {option.variantLabel || "Standard"}
                      {!option.inStock ? " · sold out" : ""}
                    </button>
                  ))}
                </div>
              )}

              <div className="bbh-shop-foot">
                <div className="meta">
                  <span className="bbh-price">
                    {variant.salePrice !== null && <s className="bbh-was">{fmtPrice(variant.price)}</s>}{" "}
                    {fmtPrice(variant.currentPrice)}
                  </span>
                  {group.variants.length === 1 && variant.variantLabel && <span className="sub">{variant.variantLabel}</span>}
                  {low && <span className="sub">Only {variant.stock} left</span>}
                </div>

                {buyable && checkoutOn && !variant.inStock ? (
                  <button className="bbh-btn sm bbh-sold-out" disabled>
                    Out of stock
                  </button>
                ) : buyable && checkoutOn ? (
                  <button
                    className="bbh-btn sm"
                    onClick={() => {
                      cart.add(
                        {
                          id: variant.id,
                          name: variant.name,
                          price: Number(variant.currentPrice),
                          imageUrl: variant.imageUrl,
                        },
                        1,
                        variant.stock ?? undefined
                      );
                      setAdded(variant.id);
                      window.setTimeout(() => setAdded(null), 1600);
                    }}
                  >
                    {added === variant.id ? "Added ✓" : "Add to cart"}
                  </button>
                ) : buyable ? (
                  <a className="bbh-btn sm" href={variant.paymentLink as string} rel="noopener noreferrer">
                    Buy now
                  </a>
                ) : (
                  <a className="bbh-btn sm" href={enquireHref(variant)}>
                    Enquire
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {pageCount > 1 && (
        <nav className="bbh-pager" aria-label="Product pages">
          <button className="bbh-btn sm outline" onClick={() => setPageNo(currentPage - 1)} disabled={currentPage === 1}>
            ← Prev
          </button>

          <span className="bbh-note">
            Page {currentPage} of {pageCount}
          </span>

          <button className="bbh-btn sm outline" onClick={() => setPageNo(currentPage + 1)} disabled={currentPage === pageCount}>
            Next →
          </button>
        </nav>
      )}

      <p className="bbh-note" style={{ marginTop: 26, textAlign: "center" }}>
        All prices are in Australian dollars. Payments are processed securely by Stripe — you will be redirected to
        complete your purchase.
      </p>

      <div className="bbh-dark bbh-cta-split" data-reveal="0" style={{ marginTop: 64 }}>
        <div className="bbh-dark-glow" data-parallax="-0.04"></div>

        <div>
          <div className="bbh-eyebrow light">{page.consultEyebrow}</div>

          <h2 className="bbh-display" style={{ marginTop: 18, fontSize: "clamp(30px,3.6vw,50px)" }}>
            {page.consultTitle} <em style={{ color: "var(--bbh-brass)" }}>{page.consultTitleEmphasis}</em>
          </h2>

          <p style={{ margin: "16px 0 0", maxWidth: 460, fontSize: 15, lineHeight: 1.62, color: "rgba(242,239,233,.62)" }}>
            {page.consultText}
          </p>
        </div>

        <SmartLink className="bbh-btn cream" to={page.consultButton.link}>
          {page.consultButton.text}
        </SmartLink>
      </div>

      <div className="bbh-perks">
        {page.perks.map((perk, index) => (
          <div key={`${perk.title}-${index}`} className="bbh-perk bbh-glass" data-reveal={index}>
            <span className="mark">{perk.mark}</span>
            <div>
              <h4>{perk.title}</h4>
              <p>{perk.text}</p>
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}

export default Products;
