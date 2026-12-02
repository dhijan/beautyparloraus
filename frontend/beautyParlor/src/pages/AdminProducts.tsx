import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import {
  archiveAdminProduct,
  createAdminProduct,
  deleteAdminProduct,
  exportProducts,
  listAdminCategories,
  listAdminProducts,
  listLocations,
  listStockLines,
  setAdminProductStock,
  updateAdminProduct,
} from "../api/adminApi";
import type { AdminLocation, AdminProduct, ProductInput } from "../api/adminApi";
import type { ProductImage, ShopCategoryRecord } from "../types/shop";
import MediaPicker from "../components/admin/MediaPicker";
import { mediaUrl } from "../lib/media";
import { aud, useAction } from "../lib/adminUi";

interface Form {
  id: number | null;
  variantGroup: string;
  variantLabel: string;
  categoryId: string;
  desc: string;
  price: string;
  salePrice: string;
  tag: string;
  sku: string;
  barcode: string;
  paymentLink: string;
  isActive: boolean;
  isFeatured: boolean;
  images: ProductImage[];
  lowStockThreshold: string;
  stockMode: "keep" | "new" | "link" | "none";
  linkItemId: string;
  opening: Record<string, string>;
  cost: string;
}

const blankForm = (categoryId = ""): Form => ({
  id: null,
  variantGroup: "",
  variantLabel: "",
  categoryId,
  desc: "",
  price: "",
  salePrice: "",
  tag: "",
  sku: "",
  barcode: "",
  paymentLink: "",
  isActive: true,
  isFeatured: false,
  images: [],
  lowStockThreshold: "3",
  stockMode: "new",
  linkItemId: "",
  opening: {},
  cost: "",
});

const toForm = (p: AdminProduct): Form => ({
  id: p.id,
  variantGroup: p.variantGroup,
  variantLabel: p.variantLabel,
  categoryId: p.categoryId ? String(p.categoryId) : "",
  desc: p.desc,
  price: p.price === null ? "" : String(p.price),
  salePrice: p.salePrice === null ? "" : String(p.salePrice),
  tag: p.tag || "",
  sku: p.sku,
  barcode: p.barcode,
  paymentLink: p.paymentLink || "",
  isActive: p.isActive,
  isFeatured: p.isFeatured,
  images: p.images.map((i) => ({ url: i.url, altText: i.altText, isPrimary: i.isPrimary })),
  lowStockThreshold: p.lowStockThreshold === null ? "" : String(p.lowStockThreshold),
  stockMode: "keep",
  linkItemId: p.inventoryItemId || "",
  opening: {},
  cost: "",
});

const STATUS_TABS = [
  ["all", "All"],
  ["active", "On sale"],
  ["inactive", "Hidden"],
  ["archived", "Archived"],
] as const;

function AdminProducts() {
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [categories, setCategories] = useState<ShopCategoryRecord[]>([]);
  const [locations, setLocations] = useState<AdminLocation[]>([]);
  const [stockLines, setStockLines] = useState<{ id: string; name: string; sku: string; cat: string; onHand: number }[]>([]);
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [current, setCurrent] = useState<AdminProduct | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [variantOf, setVariantOf] = useState("");
  const [stockEdit, setStockEdit] = useState({ studio: "", qty: "", kind: "count" as "count" | "receive" | "adjustment", note: "" });
  const [loading, setLoading] = useState(true);
  const { busy, run, Messages, setError } = useAction();

  const load = useCallback(
    () =>
      listAdminProducts({ status, q, category: category ? Number(category) : "" })
        .then(setProducts)
        .finally(() => setLoading(false)),
    [status, q, category]
  );

  useEffect(() => {
    const t = window.setTimeout(() => load().catch((e: Error) => setError(e.message)), 200);
    return () => window.clearTimeout(t);
  }, [load, setError]);

  useEffect(() => {
    listAdminCategories("product").then(setCategories).catch(() => {});
    listLocations().then(setLocations).catch(() => {});
    listStockLines().then(setStockLines).catch(() => {});
  }, []);

  const activeCats = useMemo(() => categories.filter((c) => !c.archived), [categories]);

  const edit = (p: AdminProduct) => {
    setCurrent(p);
    setForm(toForm(p));
    setStockEdit({ studio: locations[0]?.k || "", qty: "", kind: "count", note: "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const addNew = (base?: AdminProduct) => {
    setCurrent(null);
    setVariantOf(base ? base.variantGroup : "");
    setForm(
      base
        ? { ...blankForm(base.categoryId ? String(base.categoryId) : ""), variantGroup: base.variantGroup, desc: base.desc, price: base.price === null ? "" : String(base.price), images: base.images }
        : blankForm(activeCats[0] ? String(activeCats[0].id) : "")
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const set = <K extends keyof Form>(k: K, v: Form[K]) => form && setForm({ ...form, [k]: v });

  function body(f: Form): ProductInput {
    const out: ProductInput = {
      variantGroup: f.variantGroup.trim(),
      variantLabel: f.variantLabel.trim(),
      categoryId: f.categoryId ? Number(f.categoryId) : null,
      desc: f.desc,
      price: f.price === "" ? null : Number(f.price),
      salePrice: f.salePrice === "" ? null : Number(f.salePrice),
      tag: f.tag,
      sku: f.sku,
      barcode: f.barcode,
      paymentLink: f.paymentLink,
      isActive: f.isActive,
      isFeatured: f.isFeatured,
      images: f.images,
      lowStockThreshold: f.lowStockThreshold === "" ? "" : Number(f.lowStockThreshold),
    };
    if (f.stockMode === "new") {
      out.stock = {
        mode: "new",
        opening: Object.fromEntries(Object.entries(f.opening).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])),
        cost: f.cost === "" ? 0 : Number(f.cost),
      };
    } else if (f.stockMode === "link") out.stock = { mode: "link", itemId: f.linkItemId };
    else if (f.stockMode === "none") out.stock = { mode: "none" };
    return out;
  }

  const save = () =>
    form &&
    run(async () => {
      const saved = form.id ? await updateAdminProduct(form.id, body(form)) : await createAdminProduct(body(form));
      await load();
      setCurrent(saved);
      setForm(toForm(saved));
      listStockLines().then(setStockLines).catch(() => {});
    }, form.id ? "Product saved. The shop shows the changes straight away." : "Product added to the shop.");

  const setImages = (images: ProductImage[]) => {
    if (images.length && !images.some((i) => i.isPrimary)) images[0] = { ...images[0], isPrimary: true };
    set("images", images);
  };

  const archive = (p: AdminProduct, archived: boolean) =>
    run(async () => {
      await archiveAdminProduct(p.id, archived);
      await load();
      if (form?.id === p.id) setForm(null);
    }, archived ? `${p.name} archived. It is hidden from the shop but kept for past orders.` : `${p.name} restored.`);

  const remove = (p: AdminProduct) =>
    window.confirm(`Delete ${p.name}? If it was ever ordered it is archived instead, so order history stays complete.`) &&
    run(async () => {
      const r = await deleteAdminProduct(p.id);
      await load();
      setForm(null);
      return r;
    }, "Done.");

  const updateStock = () =>
    current &&
    run(async () => {
      const saved = await setAdminProductStock(current.id, {
        studio: stockEdit.studio,
        qty: Number(stockEdit.qty),
        kind: stockEdit.kind,
        note: stockEdit.note,
      });
      setCurrent(saved);
      setStockEdit({ ...stockEdit, qty: "", note: "" });
      await load();
    }, "Stock updated and recorded in the stock history.");

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Shop</div>
          <h1>Products</h1>
        </div>
        <div className="studio-head-actions">
          <button className="studio-btn ghost" onClick={() => run(exportProducts)} disabled={busy}>
            <i className="fa-solid fa-file-arrow-down" aria-hidden="true"></i> Export to Excel (CSV)
          </button>
          <button className="studio-btn" onClick={() => addNew()}>
            <i className="fa-solid fa-plus" aria-hidden="true"></i> Add product
          </button>
        </div>
      </header>

      <Messages />

      {form && (
        <div className="studio-card console-editor">
          <div className="studio-card-head">
            <h2 className="console-h2">{form.id ? `Edit: ${current?.name}` : variantOf ? `New size or shade of ${variantOf}` : "New product"}</h2>
            <button className="studio-icon-btn" onClick={() => setForm(null)} aria-label="Close editor">
              ×
            </button>
          </div>

          <div className="console-editor-grid">
            <div className="console-fields">
              <label className="studio-field">
                <span>Product name</span>
                <input value={form.variantGroup} onChange={(e) => set("variantGroup", e.target.value)} placeholder="e.g. Gentle Cleansing Gel" maxLength={140} />
              </label>
              <label className="studio-field">
                <span>Size or shade (optional)</span>
                <input value={form.variantLabel} onChange={(e) => set("variantLabel", e.target.value)} placeholder="e.g. 200 mL, Dark Brown" maxLength={80} />
                <small className="studio-muted">Products with the same name and different sizes or shades show as one product with options.</small>
              </label>
              <label className="studio-field">
                <span>Category</span>
                <select value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                  <option value="">Choose…</option>
                  {activeCats.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {!c.isActive ? " (hidden)" : ""}
                    </option>
                  ))}
                </select>
                <small className="studio-muted">
                  Need a new one? <Link to="/admin/product-categories">Product Categories</Link>
                </small>
              </label>
              <label className="studio-field">
                <span>Description</span>
                <textarea rows={5} value={form.desc} onChange={(e) => set("desc", e.target.value)} maxLength={4000} />
              </label>
              <div className="studio-field-grid" style={{ marginTop: 0 }}>
                <label className="studio-field">
                  <span>Price (AUD, incl. GST)</span>
                  <input type="number" min="0" step="0.01" value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="Blank = enquiry only" />
                </label>
                <label className="studio-field">
                  <span>Sale price (optional)</span>
                  <input type="number" min="0" step="0.01" value={form.salePrice} onChange={(e) => set("salePrice", e.target.value)} placeholder="Discounted price" />
                </label>
                <label className="studio-field">
                  <span>Label on picture (optional)</span>
                  <input value={form.tag} onChange={(e) => set("tag", e.target.value)} placeholder="Bestseller" maxLength={80} />
                </label>
              </div>
              <div className="studio-field-grid" style={{ marginTop: 0 }}>
                <label className="studio-field">
                  <span>SKU</span>
                  <input value={form.sku} onChange={(e) => set("sku", e.target.value)} maxLength={60} />
                </label>
                <label className="studio-field">
                  <span>Barcode</span>
                  <input value={form.barcode} onChange={(e) => set("barcode", e.target.value)} maxLength={60} />
                </label>
              </div>
              <label className="console-toggle">
                <input type="checkbox" checked={form.isActive} onChange={(e) => set("isActive", e.target.checked)} />
                <span>On sale in the online shop</span>
              </label>
              <label className="console-toggle">
                <input type="checkbox" checked={form.isFeatured} onChange={(e) => set("isFeatured", e.target.checked)} />
                <span>Feature on the homepage</span>
              </label>
            </div>

            <div className="console-fields">
              <div className="studio-field">
                <span>Pictures</span>
                <div className="console-gallery">
                  {form.images.map((img, i) => (
                    <figure key={`${img.url}-${i}`} className={img.isPrimary ? "primary" : ""}>
                      <img src={mediaUrl(img.url)} alt={img.altText} />
                      <figcaption>
                        {img.isPrimary ? (
                          <span className="studio-badge confirmed">Main picture</span>
                        ) : (
                          <button type="button" className="studio-btn ghost" onClick={() => setImages(form.images.map((x, j) => ({ ...x, isPrimary: j === i })))}>
                            Make main
                          </button>
                        )}
                        <span className="console-sort-btns">
                          <button type="button" className="studio-icon-btn" disabled={i === 0} onClick={() => { const n = [...form.images]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setImages(n); }} aria-label="Move left">
                            ←
                          </button>
                          <button type="button" className="studio-icon-btn" disabled={i === form.images.length - 1} onClick={() => { const n = [...form.images]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setImages(n); }} aria-label="Move right">
                            →
                          </button>
                          <button type="button" className="studio-icon-btn danger" onClick={() => setImages(form.images.filter((_, j) => j !== i))} aria-label="Remove picture">
                            ×
                          </button>
                        </span>
                        <input
                          value={img.altText}
                          onChange={(e) => set("images", form.images.map((x, j) => (j === i ? { ...x, altText: e.target.value } : x)))}
                          placeholder="Description"
                          aria-label="Picture description"
                        />
                      </figcaption>
                    </figure>
                  ))}
                  <button type="button" className="console-gallery-add" onClick={() => setPickerOpen(true)} disabled={form.images.length >= 12}>
                    <i className="fa-solid fa-camera" aria-hidden="true"></i>
                    Add pictures
                  </button>
                </div>
              </div>

              <div className="console-subgroup">
                <span className="studio-eyebrow">Stock</span>
                {form.id && current?.inventoryItemId && form.stockMode === "keep" ? (
                  <>
                    <p className="studio-muted">
                      Tracked as “{current.inventoryItemName}”. {current.stock ?? 0} available online now.
                    </p>
                    <table className="console-table">
                      <tbody>
                        {current.stockByLocation?.map((s) => (
                          <tr key={s.key}>
                            <td>{s.name}</td>
                            <td className="num">{s.qty}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="studio-field-grid">
                      <label className="studio-field">
                        <span>Location</span>
                        <select value={stockEdit.studio} onChange={(e) => setStockEdit({ ...stockEdit, studio: e.target.value })}>
                          {locations.map((l) => (
                            <option key={l.k} value={l.k}>
                              {l.short}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="studio-field">
                        <span>Change</span>
                        <select value={stockEdit.kind} onChange={(e) => setStockEdit({ ...stockEdit, kind: e.target.value as typeof stockEdit.kind })}>
                          <option value="count">Set the count to</option>
                          <option value="receive">Add new stock</option>
                          <option value="adjustment">Correct by (+/−)</option>
                        </select>
                      </label>
                      <label className="studio-field">
                        <span>Quantity</span>
                        <input type="number" step="1" value={stockEdit.qty} onChange={(e) => setStockEdit({ ...stockEdit, qty: e.target.value })} />
                      </label>
                    </div>
                    <label className="studio-field">
                      <span>Reason</span>
                      <input value={stockEdit.note} onChange={(e) => setStockEdit({ ...stockEdit, note: e.target.value })} placeholder="e.g. Stocktake, supplier delivery, damaged" />
                    </label>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                      <button type="button" className="studio-btn ghost" onClick={updateStock} disabled={busy || stockEdit.qty === "" || !stockEdit.studio}>
                        Update stock
                      </button>
                      <button type="button" className="studio-btn ghost" onClick={() => set("stockMode", "none")}>
                        Stop tracking stock
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <label className="studio-field">
                      <span>Track stock for this product</span>
                      <select value={form.stockMode === "keep" ? "none" : form.stockMode} onChange={(e) => set("stockMode", e.target.value as Form["stockMode"])}>
                        <option value="new">Yes, start a new stock count</option>
                        <option value="link">Yes, use an existing stock line</option>
                        <option value="none">No, always available</option>
                      </select>
                    </label>
                    {form.stockMode === "new" && (
                      <>
                        <div className="studio-field-grid">
                          {locations.map((l) => (
                            <label key={l.k} className="studio-field">
                              <span>Opening stock: {l.short}</span>
                              <input type="number" min="0" step="1" value={form.opening[l.k] || ""} onChange={(e) => set("opening", { ...form.opening, [l.k]: e.target.value })} placeholder="0" />
                            </label>
                          ))}
                        </div>
                        <label className="studio-field">
                          <span>Cost price per unit (optional, for stock value)</span>
                          <input type="number" min="0" step="0.01" value={form.cost} onChange={(e) => set("cost", e.target.value)} />
                        </label>
                      </>
                    )}
                    {form.stockMode === "link" && (
                      <label className="studio-field">
                        <span>Stock line</span>
                        <select value={form.linkItemId} onChange={(e) => set("linkItemId", e.target.value)}>
                          <option value="">Choose…</option>
                          {stockLines.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.sku}) · {s.onHand} on hand
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </>
                )}
                {(form.stockMode === "new" || (form.stockMode === "keep" && current?.inventoryItemId) || form.stockMode === "link") && (
                  <label className="studio-field">
                    <span>Low-stock alert when a location has this many or fewer</span>
                    <input type="number" min="0" step="1" value={form.lowStockThreshold} onChange={(e) => set("lowStockThreshold", e.target.value)} />
                  </label>
                )}
              </div>
            </div>
          </div>

          <div className="console-modal-foot">
            {form.id && current && (
              <>
                <button className="studio-btn ghost" onClick={() => addNew(current)} disabled={busy}>
                  Add another size or shade
                </button>
                {current.archived ? (
                  <button className="studio-btn ghost" onClick={() => archive(current, false)} disabled={busy}>
                    Restore
                  </button>
                ) : (
                  <button className="studio-btn ghost" onClick={() => archive(current, true)} disabled={busy}>
                    Archive
                  </button>
                )}
                <button className="studio-btn danger" onClick={() => remove(current)} disabled={busy}>
                  Delete
                </button>
              </>
            )}
            <button className="studio-btn ghost" onClick={() => setForm(null)} disabled={busy}>
              Cancel
            </button>
            <button className="studio-btn" onClick={save} disabled={busy}>
              {busy ? "Saving…" : "Save product"}
            </button>
          </div>

          <MediaPicker
            open={pickerOpen}
            onClose={() => setPickerOpen(false)}
            multiple
            folder="products"
            onSelect={(items) =>
              setImages([...form.images, ...items.map((m) => ({ url: m.url, altText: m.altText, isPrimary: false }))].slice(0, 12))
            }
          />
        </div>
      )}

      <div className="studio-toolbar console-filters">
        <div className="studio-pills">
          {STATUS_TABS.map(([k, label]) => (
            <button key={k} className={status === k ? "active" : ""} onClick={() => setStatus(k)}>
              {label}
            </button>
          ))}
        </div>
        <label className="studio-search">
          <i className="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, SKU or barcode" />
        </label>
        <select className="console-select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div className="studio-card studio-table-card scroll-x">
        <table className="console-table full">
          <thead>
            <tr>
              <th></th>
              <th>Product</th>
              <th>Category</th>
              <th className="num">Price</th>
              <th className="num">Online stock</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7} className="studio-muted">
                  Loading products…
                </td>
              </tr>
            )}
            {!loading && products.length === 0 && (
              <tr>
                <td colSpan={7} className="studio-muted">
                  No products found.
                </td>
              </tr>
            )}
            {products.map((p) => {
              const low = p.stock !== null && p.lowStockThreshold !== null && p.stock > 0 && p.stock <= p.lowStockThreshold;
              return (
                <tr key={p.id} className={form?.id === p.id ? "active" : ""}>
                  <td>{p.imageUrl ? <img className="console-thumb" src={mediaUrl(p.imageUrl)} alt="" /> : <span className="console-thumb empty" />}</td>
                  <td>
                    <strong>{p.variantGroup}</strong>
                    {p.variantLabel && <span className="studio-muted"> · {p.variantLabel}</span>}
                    {p.isFeatured && <span className="studio-badge pending" style={{ marginLeft: 6 }}>Homepage</span>}
                    <div className="studio-muted">{p.sku}</div>
                  </td>
                  <td>{p.categoryName}</td>
                  <td className="num">
                    {p.salePrice !== null ? (
                      <>
                        <s className="studio-muted">{aud(p.price)}</s> {aud(p.salePrice)}
                      </>
                    ) : (
                      aud(p.price)
                    )}
                  </td>
                  <td className="num">
                    {p.stock === null ? (
                      <span className="studio-muted">Not tracked</span>
                    ) : p.stock === 0 ? (
                      <span className="studio-badge cancelled">Out of stock</span>
                    ) : low ? (
                      <span className="studio-badge pending">Low · {p.stock}</span>
                    ) : (
                      p.stock
                    )}
                  </td>
                  <td>
                    {p.archived ? (
                      <span className="studio-badge">Archived</span>
                    ) : p.isActive ? (
                      <span className="studio-badge confirmed">On sale</span>
                    ) : (
                      <span className="studio-badge">Hidden</span>
                    )}
                  </td>
                  <td>
                    <button className="studio-btn ghost" onClick={() => edit(p)}>
                      Edit
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default AdminProducts;
