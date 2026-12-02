import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { getCheckoutConfig, getShopProduct } from "../api/shopApi";
import type { ProductDetail as Detail } from "../types/shop";
import { FALLBACK_PRODUCT_IMAGE, fmtPrice } from "../data/shopProducts";
import { useCart } from "../lib/cart";
import { mediaUrl } from "../lib/media";
import { useSeo } from "../lib/seo";
import { useSection } from "../lib/siteContent";

/** One product: pictures, description, price, options and availability. */
function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const cart = useCart();
  const global = useSection("global");

  const [product, setProduct] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [image, setImage] = useState(0);
  const [qty, setQty] = useState(1);
  const [checkoutOn, setCheckoutOn] = useState(false);
  const [added, setAdded] = useState(false);

  useSeo("shop", product ? { title: `${product.name} | ${global.businessName}`, description: product.desc.slice(0, 160) } : undefined);

  useEffect(() => {
    let live = true;
    getShopProduct(id || "")
      .then((p) => {
        if (!live) return;
        setError("");
        setProduct(p);
        setImage(Math.max(0, p.images.findIndex((i) => i.isPrimary)));
        setQty(1);
      })
      .catch((e: Error) => live && setError(e.message));
    getCheckoutConfig()
      .then((c) => live && setCheckoutOn(c.enabled))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);

  if (error) {
    return (
      <main className="bbh-page">
        <Link to="/shop" className="bbh-back">
          ← Back to the shop
        </Link>
        <p className="bbh-state" role="alert">
          {error}
        </p>
      </main>
    );
  }

  if (!product) {
    return (
      <main className="bbh-page">
        <p className="bbh-state" role="status">
          Loading product…
        </p>
      </main>
    );
  }

  const pictures = product.images.length ? product.images : [{ url: product.imageUrl || "", altText: product.name, isPrimary: true }];
  const current = pictures[Math.min(image, pictures.length - 1)];
  const buyable = checkoutOn && product.currentPrice !== null && product.currentPrice > 0;
  const max = product.stock === null || product.stock === undefined ? 10 : Math.min(10, product.stock);

  return (
    <main className="bbh-page">
      <Link to={`/shop?category=${encodeURIComponent(product.cat)}`} className="bbh-back">
        ← {product.categoryName || "Back to the shop"}
      </Link>

      <div className="bbh-product" style={{ marginTop: 24 }}>
        <div className="bbh-product-gallery">
          <div className="bbh-thumb main">
            <img src={mediaUrl(current?.url) || FALLBACK_PRODUCT_IMAGE} alt={current?.altText || product.name} />
            {product.salePrice !== null && <span className="tag ink">Sale</span>}
          </div>
          {pictures.length > 1 && (
            <div className="bbh-product-thumbs" role="list">
              {pictures.map((pic, index) => (
                <button
                  key={`${pic.url}-${index}`}
                  className={index === image ? "active" : ""}
                  onClick={() => setImage(index)}
                  aria-label={`Show picture ${index + 1}`}
                >
                  <img src={mediaUrl(pic.url)} alt="" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bbh-product-info">
          <span className="bbh-meta">{product.categoryName}</span>
          <h1 className="bbh-display bbh-h2" style={{ marginTop: 10 }}>
            {product.variantGroup}
          </h1>

          <div className="bbh-price" style={{ fontSize: 26, marginTop: 14 }}>
            {product.salePrice !== null && <s className="bbh-was">{fmtPrice(product.price)}</s>} {fmtPrice(product.currentPrice)}
            <span className="bbh-meta" style={{ marginLeft: 10 }}>
              AUD incl. GST
            </span>
          </div>

          <p className="bbh-lede" style={{ marginTop: 18, whiteSpace: "pre-line" }}>
            {product.desc}
          </p>

          {product.variants.length > 1 && (
            <div className="bbh-sizes" role="radiogroup" aria-label="Options" style={{ marginTop: 18 }}>
              {product.variants.map((option) => (
                <button
                  key={option.id}
                  role="radio"
                  aria-checked={option.id === product.id}
                  className={option.id === product.id ? "active" : ""}
                  onClick={() => navigate(`/shop/product/${option.id}`, { replace: true })}
                >
                  {option.variantLabel || "Standard"}
                  {!option.inStock ? " · sold out" : ""}
                </button>
              ))}
            </div>
          )}

          <p className="bbh-note" style={{ marginTop: 16 }} role="status">
            {product.stock === null || product.stock === undefined
              ? "In stock"
              : product.stock === 0
                ? "Out of stock for delivery"
                : product.stock <= 3
                  ? `Only ${product.stock} left`
                  : "In stock"}
            {product.sku ? ` · SKU ${product.sku}` : ""}
          </p>

          {product.pickupAvailability.length > 0 && (
            <ul className="bbh-product-pickup">
              {product.pickupAvailability.map((s) => (
                <li key={s.key}>
                  <span>{s.name}</span>
                  <span className="bbh-meta">{s.available > 0 ? "Available to collect" : "Not in stock"}</span>
                </li>
              ))}
            </ul>
          )}

          {buyable ? (
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginTop: 22 }}>
              <div className="bbh-qty" role="group" aria-label="Quantity">
                <button onClick={() => setQty(Math.max(1, qty - 1))} aria-label="One fewer" disabled={qty <= 1}>
                  −
                </button>
                <span aria-live="polite">{qty}</span>
                <button onClick={() => setQty(Math.min(max, qty + 1))} aria-label="One more" disabled={qty >= max}>
                  +
                </button>
              </div>
              <button
                className="bbh-btn"
                disabled={!product.inStock}
                onClick={() => {
                  cart.add(
                    { id: product.id, name: product.name, price: Number(product.currentPrice), imageUrl: product.imageUrl },
                    qty,
                    product.stock ?? undefined
                  );
                  setAdded(true);
                  window.setTimeout(() => setAdded(false), 1800);
                }}
              >
                {!product.inStock ? "Out of stock" : added ? "Added to cart ✓" : "Add to cart"}
              </button>
              {cart.count > 0 && (
                <button className="bbh-btn outline" onClick={() => cart.setOpen(true)}>
                  View cart ({cart.count})
                </button>
              )}
            </div>
          ) : product.paymentLink ? (
            <a className="bbh-btn" href={product.paymentLink} rel="noopener noreferrer" style={{ marginTop: 22 }}>
              Buy now
            </a>
          ) : (
            <a
              className="bbh-btn"
              style={{ marginTop: 22 }}
              href={`mailto:${global.email}?subject=${encodeURIComponent(`Product enquiry — ${product.name}`)}`}
            >
              Enquire
            </a>
          )}
        </div>
      </div>
    </main>
  );
}

export default ProductDetail;
