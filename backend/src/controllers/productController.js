// Product catalogue: the public shop and the owner's product management.
//
// A product can be a variant (a size or shade) of a product family: products
// with the same variant_group are shown as one card with a choice of
// variant_label. Each variant has its own price, SKU and stock.
//
// Stock: a product is linked to an inventory line (inventory_item_id). Its
// availability online is what is on the shelf at the online fulfilment
// location (Shop settings) minus units held by unpaid checkouts. Products not
// linked to a stock line are "not tracked" and always available.

const pool = require("../config/db");
const { audit } = require("../utils/audit");
const { actorOf } = require("../middleware/adminAuth");
const { isSafeUrl } = require("../utils/validate");
const { studios } = require("../services/locationService");
const { getSettings, availableUnits, effectivePriceCents } = require("../services/shopService");
const { createItemRecord, applyMove, StockError } = require("./inventoryController");

class ProductError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function handle(res, next, error) {
  if (error instanceof ProductError || error instanceof StockError) {
    return res.status(error.status).json({ error: error.message });
  }
  return next(error);
}

const PRODUCT_SELECT = `
  SELECT p.*, c.slug AS category_slug, c.name AS category_name, c.is_active AS category_active,
         c.archived_at AS category_archived,
         i.stock AS item_stock, i.par AS item_par, i.name AS item_name, i.sku AS item_sku
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN inventory_items i ON i.id = p.inventory_item_id
`;

async function imagesFor(ids, db = pool) {
  if (!ids.length) return {};
  const result = await db.query(
    `SELECT * FROM product_images WHERE product_id = ANY($1) ORDER BY product_id, is_primary DESC, position, id`,
    [ids]
  );
  const out = {};
  for (const row of result.rows) {
    (out[row.product_id] ||= []).push({
      id: row.id,
      url: row.url,
      altText: row.alt_text,
      isPrimary: row.is_primary,
      position: row.position,
    });
  }
  return out;
}

const money = (v) => (v === null || v === undefined ? null : Number(v));

/** The shape both the shop and the admin read. */
function formatProduct(row, images = [], { available = null, admin = false } = {}) {
  const primary = images.find((i) => i.isPrimary) || images[0] || null;
  const price = money(row.price);
  const salePrice = money(row.sale_price);
  const onSale = salePrice !== null && price !== null && salePrice < price;
  const tracked = Boolean(row.inventory_item_id);

  const base = {
    id: row.id,
    name: row.name,
    // Category slug: kept as "cat" for the existing shop components.
    cat: row.category_slug || row.category,
    categoryId: row.category_id,
    categoryName: row.category_name || row.category,
    price,
    salePrice: onSale ? salePrice : null,
    // What the customer pays now, in dollars.
    currentPrice: effectivePriceCents(row) === null ? null : effectivePriceCents(row) / 100,
    tag: row.tag,
    desc: row.description,
    imageUrl: primary ? primary.url : row.image_url || null,
    images,
    paymentLink: row.payment_link,
    variantGroup: row.variant_group || row.name,
    variantLabel: row.variant_label || "",
    isFeatured: row.is_featured,
    sku: row.sku || "",
    // null = not tracked (always available); otherwise units available for
    // online orders right now.
    stock: tracked ? available : null,
    inStock: !tracked || (available ?? 0) > 0,
    isActive: row.is_active,
  };

  if (!admin) return base;

  const stock = row.item_stock || {};
  return {
    ...base,
    barcode: row.barcode || "",
    inventoryItemId: row.inventory_item_id || null,
    inventoryItemName: row.item_name || null,
    lowStockThreshold: row.item_par ?? null,
    stockByLocation: tracked
      ? studios({ includeInactive: true }).map((s) => ({ key: s.k, name: s.short, qty: Number(stock[s.k] || 0) }))
      : null,
    totalStock: tracked ? Object.values(stock).reduce((n, q) => n + Number(q || 0), 0) : null,
    archived: Boolean(row.archived_at),
    displayOrder: row.display_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Units available for online orders, per product row. */
async function onlineAvailability(rows, db = pool) {
  const settings = await getSettings(db);
  const free = await availableUnits(db, rows.map((r) => ({ inventory_item_id: r.inventory_item_id, stock: r.item_stock })), settings.dispatchStudio);
  return (row) => (row.inventory_item_id ? free[row.inventory_item_id] ?? 0 : null);
}

/* -------------------------------------------------------------- public */

async function getProducts(req, res, next) {
  try {
    const { category, search, featured } = req.query;
    const values = [];
    let where = `p.is_active = TRUE AND p.archived_at IS NULL
                 AND COALESCE(c.is_active, TRUE) AND c.archived_at IS NULL`;

    if (category && category !== "all") {
      values.push(String(category));
      where += ` AND (c.slug = $${values.length} OR c.id::text = $${values.length} OR p.category = $${values.length})`;
    }
    if (search) {
      values.push(`%${String(search).slice(0, 80)}%`);
      where += ` AND (p.name ILIKE $${values.length} OR p.description ILIKE $${values.length})`;
    }
    if (featured === "1") where += ` AND p.is_featured = TRUE`;

    const result = await pool.query(
      `${PRODUCT_SELECT} WHERE ${where} ORDER BY p.display_order, p.id`,
      values
    );
    const [images, availability] = await Promise.all([
      imagesFor(result.rows.map((r) => r.id)),
      onlineAvailability(result.rows),
    ]);

    res.set("Cache-Control", "no-cache");
    res.json(result.rows.map((row) => formatProduct(row, images[row.id], { available: availability(row) })));
  } catch (error) {
    next(error);
  }
}

/** One product with its gallery, its variants and pick-up availability. */
async function getProductById(req, res, next) {
  try {
    const id = Number(req.params.id) || 0;
    const found = await pool.query(
      `${PRODUCT_SELECT} WHERE p.id = $1 AND p.is_active = TRUE AND p.archived_at IS NULL`,
      [id]
    );
    const row = found.rows[0];
    if (!row) return res.status(404).json({ error: "Product not found" });

    const siblings = await pool.query(
      `${PRODUCT_SELECT}
       WHERE p.variant_group = $1 AND p.is_active = TRUE AND p.archived_at IS NULL
       ORDER BY p.display_order, p.id`,
      [row.variant_group || row.name]
    );
    const all = siblings.rows.length ? siblings.rows : [row];
    const [images, availability] = await Promise.all([
      imagesFor(all.map((r) => r.id)),
      onlineAvailability(all),
    ]);

    // Pick-up availability per studio (on the shelf minus held units).
    const pickup = [];
    if (row.inventory_item_id) {
      for (const s of studios().filter((x) => x.pickupEnabled)) {
        const free = await availableUnits(pool, [{ inventory_item_id: row.inventory_item_id, stock: row.item_stock }], s.k);
        pickup.push({ key: s.k, name: s.short, available: free[row.inventory_item_id] ?? 0 });
      }
    }

    res.json({
      ...formatProduct(row, images[row.id], { available: availability(row) }),
      variants: all.map((r) => formatProduct(r, images[r.id], { available: availability(r) })),
      pickupAvailability: pickup,
    });
  } catch (error) {
    next(error);
  }
}

/* --------------------------------------------------------------- admin */

async function getAdminProducts(req, res, next) {
  try {
    const status = String(req.query.status || "all");
    const q = String(req.query.q || "").trim().slice(0, 80);
    const category = req.query.category ? Number(req.query.category) : null;

    const result = await pool.query(
      `
      ${PRODUCT_SELECT}
      WHERE ($1 = 'all' AND p.archived_at IS NULL
             OR $1 = 'active' AND p.is_active AND p.archived_at IS NULL
             OR $1 = 'inactive' AND NOT p.is_active AND p.archived_at IS NULL
             OR $1 = 'archived' AND p.archived_at IS NOT NULL
             OR $1 = 'everything')
        AND ($2 = '' OR p.name ILIKE $3 OR p.sku ILIKE $3 OR p.barcode ILIKE $3)
        AND ($4::int IS NULL OR p.category_id = $4)
      ORDER BY p.variant_group, p.display_order, p.id
      `,
      [status, q, `%${q}%`, category]
    );

    const [images, availability] = await Promise.all([
      imagesFor(result.rows.map((r) => r.id)),
      onlineAvailability(result.rows),
    ]);

    res.json(
      result.rows.map((row) =>
        formatProduct(row, images[row.id], { available: availability(row), admin: true })
      )
    );
  } catch (error) {
    next(error);
  }
}

async function getAdminProduct(id, db = pool) {
  const found = await db.query(`${PRODUCT_SELECT} WHERE p.id = $1`, [id]);
  if (!found.rows[0]) return null;
  const [images, availability] = await Promise.all([imagesFor([id], db), onlineAvailability(found.rows, db)]);
  return formatProduct(found.rows[0], images[id], { available: availability(found.rows[0]), admin: true });
}

const priceOrNull = (value, label) => {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100000) throw new ProductError(400, `${label} must be between $0 and $100,000`);
  return Math.round(n * 100) / 100;
};

/** Validates the product form. Pictures must come from the Media Library or https. */
async function cleanProduct(body, db, { creating, current = null }) {
  const out = {};

  const group =
    body.variantGroup !== undefined ? String(body.variantGroup).trim() : body.name !== undefined ? String(body.name).trim() : null;
  const label = body.variantLabel !== undefined ? String(body.variantLabel).trim().slice(0, 80) : null;

  if (creating || group !== null || label !== null) {
    const g = (group ?? current?.variantGroup ?? "").slice(0, 140);
    const l = label ?? current?.variantLabel ?? "";
    if (g.length < 2) throw new ProductError(400, "Enter the product name");
    out.variant_group = g;
    out.variant_label = l;
    // The full name customers see in the cart and on receipts.
    out.name = (l ? `${g} - ${l}` : g).slice(0, 150);
  }

  if (creating || body.categoryId !== undefined || body.cat !== undefined) {
    // categoryId is the stable id; older screens sent the category slug as "cat".
    const cat =
      body.categoryId !== undefined
        ? await db.query(`SELECT id, slug FROM categories WHERE id = $1 AND kind = 'product'`, [Number(body.categoryId)])
        : await db.query(`SELECT id, slug FROM categories WHERE slug = $1 AND kind = 'product'`, [String(body.cat || "")]);
    if (!cat.rows[0]) throw new ProductError(400, "Choose a category");
    out.category_id = cat.rows[0].id;
    out.category = cat.rows[0].slug.slice(0, 50);
  }

  if (creating || body.desc !== undefined || body.description !== undefined) {
    const desc = String(body.desc ?? body.description ?? "").trim();
    if (!desc) throw new ProductError(400, "Write a short description");
    out.description = desc.slice(0, 4000);
  }

  if (creating || body.price !== undefined) out.price = priceOrNull(body.price, "Price");
  if (creating || body.salePrice !== undefined) out.sale_price = priceOrNull(body.salePrice, "Sale price");
  const price = out.price !== undefined ? out.price : current?.price ?? null;
  const sale = out.sale_price !== undefined ? out.sale_price : current?.salePrice ?? null;
  if (sale !== null && (price === null || sale >= price)) {
    throw new ProductError(400, "The sale price must be lower than the normal price");
  }

  for (const [key, col, max] of [["tag", "tag", 80], ["sku", "sku", 60], ["barcode", "barcode", 60]]) {
    if (creating || body[key] !== undefined) {
      const v = String(body[key] ?? "").trim().slice(0, max);
      out[col] = key === "tag" ? v || null : v;
    }
  }
  if (creating || body.paymentLink !== undefined) {
    const link = String(body.paymentLink ?? "").trim();
    if (link && !/^https:\/\/[^\s"'<>]+$/i.test(link)) throw new ProductError(400, "Payment link must start with https://");
    out.payment_link = link || null;
  }
  if (body.isActive !== undefined) out.is_active = Boolean(body.isActive);
  if (body.isFeatured !== undefined) out.is_featured = Boolean(body.isFeatured);
  if (body.displayOrder !== undefined) {
    const n = Number(body.displayOrder);
    if (!Number.isInteger(n) || n < 0) throw new ProductError(400, "Display order must be a whole number");
    out.display_order = n;
  }

  return out;
}

/** Saves the gallery: replaces the list, keeps exactly one primary picture. */
async function saveImages(db, productId, images) {
  if (!Array.isArray(images)) return;
  if (images.length > 12) throw new ProductError(400, "Up to 12 pictures per product");
  const clean = images
    .map((img) => ({ url: String(img?.url || "").trim(), alt: String(img?.altText || "").trim().slice(0, 300), primary: Boolean(img?.isPrimary) }))
    .filter((img) => img.url);
  for (const img of clean) {
    if (!isSafeUrl(img.url)) throw new ProductError(400, "Pictures must come from the Media Library");
  }
  if (clean.length && !clean.some((i) => i.primary)) clean[0].primary = true;
  let seenPrimary = false;
  for (const img of clean) {
    if (img.primary && seenPrimary) img.primary = false;
    if (img.primary) seenPrimary = true;
  }

  await db.query(`DELETE FROM product_images WHERE product_id = $1`, [productId]);
  for (const [position, img] of clean.entries()) {
    await db.query(
      `INSERT INTO product_images (product_id, url, alt_text, position, is_primary) VALUES ($1, $2, $3, $4, $5)`,
      [productId, img.url, img.alt, position, img.primary]
    );
  }
  // Older screens and emails read products.image_url: keep it as the primary.
  const primary = clean.find((i) => i.primary);
  await db.query(`UPDATE products SET image_url = $2 WHERE id = $1`, [productId, primary ? primary.url : null]);
}

/**
 * Stock tracking for a product:
 *   stock.mode = "new"    create a Retail stock line with opening counts
 *   stock.mode = "link"   use an existing stock line (stock.itemId)
 *   stock.mode = "none"   not tracked (always available)
 * lowStockThreshold sets the stock line's reorder level.
 */
async function applyStockChoice(db, productId, body, product, actor) {
  let choice = body.stock;
  // Older screens linked a stock line with inventoryItemId.
  if (!choice && body.inventoryItemId !== undefined) {
    choice = body.inventoryItemId ? { mode: "link", itemId: body.inventoryItemId } : { mode: "none" };
  }
  if (choice && typeof choice === "object") {
    if (choice.mode === "link") {
      const found = await db.query(`SELECT id FROM inventory_items WHERE id = $1`, [String(choice.itemId || "")]);
      if (!found.rows[0]) throw new ProductError(400, "Choose the stock line to link");
      await db.query(`UPDATE products SET inventory_item_id = $2 WHERE id = $1`, [productId, found.rows[0].id]);
    } else if (choice.mode === "new") {
      const item = await createItemRecord(
        db,
        {
          name: product.name,
          cat: "Retail",
          sku: product.sku,
          barcode: product.barcode,
          retail: product.price ?? 0,
          cost: choice.cost ?? 0,
          par: body.lowStockThreshold ?? 3,
          unit: product.variantLabel || "",
          supplier: choice.supplier || "",
        },
        choice.opening || {},
        actor
      );
      await db.query(`UPDATE products SET inventory_item_id = $2 WHERE id = $1`, [productId, item.id]);
    } else if (choice.mode === "none") {
      await db.query(`UPDATE products SET inventory_item_id = NULL WHERE id = $1`, [productId]);
    }
  }

  if (body.lowStockThreshold !== undefined && body.lowStockThreshold !== "") {
    const par = Number(body.lowStockThreshold);
    if (!Number.isInteger(par) || par < 0 || par > 10000) throw new ProductError(400, "Low-stock alert level must be a whole number");
    await db.query(
      `UPDATE inventory_items SET par = $2 WHERE id = (SELECT inventory_item_id FROM products WHERE id = $1)`,
      [productId, par]
    );
  }
}

async function inTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function createProduct(req, res, next) {
  try {
    const body = req.body || {};
    const id = await inTransaction(async (db) => {
      const fields = await cleanProduct(body, db, { creating: true });
      const cols = Object.keys(fields);
      const inserted = await db.query(
        `INSERT INTO products (${cols.join(", ")}, display_order)
         VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")},
                 (SELECT COALESCE(MAX(display_order), 0) + 1 FROM products))
         RETURNING id`,
        cols.map((c) => fields[c])
      );
      const productId = inserted.rows[0].id;
      await saveImages(db, productId, body.images || []);
      await applyStockChoice(
        db,
        productId,
        { ...body, stock: body.stock || { mode: "new", opening: {} } },
        { name: fields.name, sku: fields.sku, barcode: fields.barcode, price: fields.price, variantLabel: fields.variant_label },
        actorOf(req)
      );
      return productId;
    });

    const product = await getAdminProduct(id);
    await audit(req, {
      action: "product.create",
      entity: "product",
      entityId: id,
      details: { name: product.name, price: product.price },
    });
    res.status(201).json(product);
  } catch (error) {
    handle(res, next, error);
  }
}

async function updateProduct(req, res, next) {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    const current = await getAdminProduct(id);
    if (!current) return res.status(404).json({ error: "Product not found" });

    await inTransaction(async (db) => {
      const fields = await cleanProduct(body, db, { creating: false, current });
      const cols = Object.keys(fields);
      if (cols.length) {
        await db.query(
          `UPDATE products SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(", ")}, updated_at = NOW() WHERE id = $1`,
          [id, ...cols.map((c) => fields[c])]
        );
      }
      if (body.images !== undefined) await saveImages(db, id, body.images);
      await applyStockChoice(
        db,
        id,
        body,
        {
          name: fields.name || current.name,
          sku: fields.sku ?? current.sku,
          barcode: fields.barcode ?? current.barcode,
          price: fields.price !== undefined ? fields.price : current.price,
          variantLabel: fields.variant_label ?? current.variantLabel,
        },
        actorOf(req)
      );
      // A linked stock line follows the product's retail price.
      if (fields.price !== undefined && fields.price !== null) {
        await db.query(
          `UPDATE inventory_items SET retail = $2 WHERE id = (SELECT inventory_item_id FROM products WHERE id = $1)`,
          [id, fields.price]
        );
      }
    });

    const product = await getAdminProduct(id);
    await audit(req, {
      action: "product.update",
      entity: "product",
      entityId: id,
      details: {
        name: product.name,
        price: current.price !== product.price ? [current.price, product.price] : undefined,
        salePrice: current.salePrice !== product.salePrice ? [current.salePrice, product.salePrice] : undefined,
        isActive: current.isActive !== product.isActive ? product.isActive : undefined,
      },
    });
    res.json(product);
  } catch (error) {
    handle(res, next, error);
  }
}

/** Archive (hide everywhere, keep for history) or restore. */
async function setArchived(req, res, next) {
  try {
    const archived = Boolean(req.body?.archived);
    const updated = await pool.query(
      `UPDATE products SET archived_at = ${archived ? "COALESCE(archived_at, NOW())" : "NULL"},
              is_featured = CASE WHEN $2 THEN FALSE ELSE is_featured END, updated_at = NOW()
       WHERE id = $1 RETURNING id`,
      [Number(req.params.id), archived]
    );
    if (!updated.rows[0]) return res.status(404).json({ error: "Product not found" });
    await audit(req, { action: archived ? "product.archive" : "product.restore", entity: "product", entityId: req.params.id });
    res.json(await getAdminProduct(Number(req.params.id)));
  } catch (error) {
    next(error);
  }
}

/**
 * Delete: a product that was ever ordered is archived instead, so order
 * history, invoices and reports keep it. A product never sold is removed.
 */
async function deleteProduct(req, res, next) {
  try {
    const id = Number(req.params.id);
    const used = await pool.query(`SELECT 1 FROM order_items WHERE product_id = $1 LIMIT 1`, [id]);

    if (used.rowCount > 0) {
      const archived = await pool.query(
        `UPDATE products SET archived_at = COALESCE(archived_at, NOW()), is_active = FALSE, is_featured = FALSE
         WHERE id = $1 RETURNING id`,
        [id]
      );
      if (!archived.rows[0]) return res.status(404).json({ error: "Product not found" });
      await audit(req, { action: "product.archive", entity: "product", entityId: id });
      return res.json({ archived: true, message: "This product has past orders, so it was archived instead of deleted." });
    }

    const removed = await pool.query(`DELETE FROM products WHERE id = $1 RETURNING name`, [id]);
    if (!removed.rows[0]) return res.status(404).json({ error: "Product not found" });
    await audit(req, { action: "product.delete", entity: "product", entityId: id, details: { name: removed.rows[0].name } });
    res.json({ deleted: true, message: "Product deleted" });
  } catch (error) {
    next(error);
  }
}

/** Sets stock for a product at one location (a stocktake count), with a reason. */
async function setProductStock(req, res, next) {
  try {
    const product = await getAdminProduct(Number(req.params.id));
    if (!product) return res.status(404).json({ error: "Product not found" });
    if (!product.inventoryItemId) return res.status(409).json({ error: "Turn on stock tracking for this product first" });

    const qty = Number(req.body?.qty);
    const studio = String(req.body?.studio || "");
    const kind = ["count", "receive", "adjustment"].includes(req.body?.kind) ? req.body.kind : "count";
    const note = String(req.body?.note || "").trim().slice(0, 300);
    if (!studios({ includeInactive: true }).some((s) => s.k === studio)) return res.status(400).json({ error: "Choose a location" });
    if (!Number.isInteger(qty) || (kind === "count" ? qty < 0 : qty === 0) || Math.abs(qty) > 10000) {
      return res.status(400).json({ error: "Enter a whole number" });
    }
    if (kind === "adjustment" && !note) return res.status(400).json({ error: "Give a reason for the adjustment" });

    await inTransaction((db) =>
      applyMove(db, { itemId: product.inventoryItemId, studio, qty, kind, who: actorOf(req), note: note || "Updated from Products" })
    );
    await audit(req, { action: `stock.${kind}`, entity: "inventory_item", entityId: product.inventoryItemId, studio, details: { qty, note } });
    res.json(await getAdminProduct(product.id));
  } catch (error) {
    handle(res, next, error);
  }
}

const csvCell = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Leading = + - @ would run as a formula in Excel.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Products and stock as a spreadsheet (CSV, opens in Excel). */
async function exportProducts(req, res, next) {
  try {
    const result = await pool.query(`${PRODUCT_SELECT} ORDER BY p.variant_group, p.id`);
    const locs = studios({ includeInactive: true });
    const header = [
      "ID", "Name", "Variant", "Category", "SKU", "Barcode", "Price", "Sale price", "Active", "Featured",
      "Archived", "Stock tracked", ...locs.map((l) => `Stock ${l.short}`), "Total stock", "Low-stock level",
    ];
    const lines = [header.map(csvCell).join(",")];
    for (const r of result.rows) {
      const stock = r.item_stock || {};
      const tracked = Boolean(r.inventory_item_id);
      lines.push(
        [
          r.id, r.name, r.variant_label, r.category_name || r.category, r.sku, r.barcode,
          r.price, r.sale_price, r.is_active ? "Yes" : "No", r.is_featured ? "Yes" : "No",
          r.archived_at ? "Yes" : "No", tracked ? "Yes" : "No",
          ...locs.map((l) => (tracked ? Number(stock[l.k] || 0) : "")),
          tracked ? Object.values(stock).reduce((n, q) => n + Number(q || 0), 0) : "",
          tracked ? r.item_par : "",
        ].map(csvCell).join(",")
      );
    }
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="products-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(`﻿${lines.join("\r\n")}`);
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getProducts,
  getProductById,
  getAdminProducts,
  createProduct,
  updateProduct,
  setArchived,
  deleteProduct,
  setProductStock,
  exportProducts,
  formatProduct,
  csvCell,
};
