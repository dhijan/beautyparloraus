const pool = require("../config/db");
const { audit } = require("../utils/audit");

const CATEGORIES = ["brow", "lash", "skin", "wax", "tattoo", "general"];

const isHttpsUrl = (value) => /^https:\/\/[^\s"'<>]+$/i.test(String(value));

/**
 * Validates the product form. Links must be https URLs: a product link is
 * rendered as an <a href>, so a "javascript:" value would run script on the
 * shop page.
 */
function cleanProduct(body) {
  const name = String(body.name || "").trim();
  const cat = String(body.cat || "").trim();
  const desc = String(body.desc || "").trim();
  const price =
    body.price === "" || body.price === null || body.price === undefined ? null : Number(body.price);
  const imageUrl = String(body.imageUrl || "").trim();
  const paymentLink = String(body.paymentLink || "").trim();

  if (!name || name.length > 150) return { error: "Name is required (up to 150 characters)" };
  if (!CATEGORIES.includes(cat)) return { error: "Choose a valid category" };
  if (!desc) return { error: "Description is required" };
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 10000)) {
    return { error: "Price must be between $0 and $10,000, or empty for enquiry only" };
  }
  if (imageUrl && !isHttpsUrl(imageUrl)) return { error: "Image URL must start with https://" };
  if (paymentLink && !isHttpsUrl(paymentLink)) {
    return { error: "Payment link must start with https://" };
  }

  return {
    value: {
      name,
      cat,
      desc: desc.slice(0, 2000),
      price: price === null ? null : Math.round(price * 100) / 100,
      tag: String(body.tag || "").trim().slice(0, 80) || null,
      imageUrl: imageUrl || null,
      paymentLink: paymentLink || null,
      inventoryItemId: String(body.inventoryItemId || "").trim() || null,
    },
  };
}

function formatProduct(row) {
  return {
    id: row.id,
    name: row.name,
    cat: row.cat,
    price: row.price === null ? null : Number(row.price),
    tag: row.tag,
    desc: row.desc,
    imageUrl: row.imageUrl,
    paymentLink: row.paymentLink,
    inventoryItemId: row.inventoryItemId || null,
    // null = not linked to a stock line (always available);
    // otherwise units on hand across all studios.
    stock: row.stock_total === undefined || row.stock_total === null ? null : Number(row.stock_total),
    isActive: row.is_active,
  };
}

async function getProducts(req, res, next) {
  try {
    const { category, search } = req.query;

    let query = `
      SELECT 
        id,
        name,
        category AS cat,
        price,
        tag,
        description AS desc,
        image_url AS "imageUrl",
        payment_link AS "paymentLink",
        inventory_item_id AS "inventoryItemId",
        is_active,
        (
          SELECT COALESCE(SUM(value::int), 0)
          FROM inventory_items i, jsonb_each_text(i.stock)
          WHERE i.id = products.inventory_item_id
        ) AS stock_total
      FROM products
      WHERE is_active = TRUE
    `;

    const values = [];

    if (category && category !== "all") {
      values.push(category);
      query += ` AND category = $${values.length}`;
    }

    if (search) {
      values.push(`%${search}%`);
      query += ` AND name ILIKE $${values.length}`;
    }

    query += " ORDER BY id ASC";

    const result = await pool.query(query, values);

    res.json(result.rows.map(formatProduct));
  } catch (error) {
    next(error);
  }
}

async function getProductById(req, res, next) {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `
      SELECT 
        id,
        name,
        category AS cat,
        price,
        tag,
        description AS desc,
        image_url AS "imageUrl",
        payment_link AS "paymentLink",
        inventory_item_id AS "inventoryItemId",
        is_active
      FROM products
      WHERE id = $1 AND is_active = TRUE
      `,
      [Number(id) || 0]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Product not found" });
    }

    res.json(formatProduct(result.rows[0]));
  } catch (error) {
    next(error);
  }
}

async function getAdminProducts(req, res, next) {
  try {
    const result = await pool.query(
      `
      SELECT 
        id,
        name,
        category AS cat,
        price,
        tag,
        description AS desc,
        image_url AS "imageUrl",
        payment_link AS "paymentLink",
        inventory_item_id AS "inventoryItemId",
        is_active
      FROM products
      ORDER BY id DESC
      `
    );

    res.json(result.rows.map(formatProduct));
  } catch (error) {
    next(error);
  }
}

async function createProduct(req, res, next) {
  try {
    const { value, error } = cleanProduct(req.body || {});

    if (error) {
      return res.status(400).json({ error });
    }

    const { name, cat, price, tag, desc, imageUrl, paymentLink, inventoryItemId } = value;

    const result = await pool.query(
      `
      INSERT INTO products (
        name,
        category,
        price,
        tag,
        description,
        image_url,
        payment_link,
        inventory_item_id
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING 
        id,
        name,
        category AS cat,
        price,
        tag,
        description AS desc,
        image_url AS "imageUrl",
        payment_link AS "paymentLink",
        inventory_item_id AS "inventoryItemId",
        is_active
      `,
      [name, cat, price, tag, desc, imageUrl, paymentLink, inventoryItemId]
    );

    await audit(req, {
      action: "product.create",
      entity: "product",
      entityId: result.rows[0].id,
      details: { name, price },
    });

    res.status(201).json(formatProduct(result.rows[0]));
  } catch (error) {
    next(error);
  }
}

async function updateProduct(req, res, next) {
  try {
    const { id } = req.params;
    const { value, error } = cleanProduct(req.body || {});

    if (error) {
      return res.status(400).json({ error });
    }

    const { name, cat, price, tag, desc, imageUrl, paymentLink, inventoryItemId } = value;
    const isActive = typeof req.body.isActive === "boolean" ? req.body.isActive : null;
    const before = await pool.query(`SELECT price FROM products WHERE id = $1`, [Number(id)]);

    const result = await pool.query(
      `
      UPDATE products
      SET 
        name = $1,
        category = $2,
        price = $3,
        tag = $4,
        description = $5,
        image_url = $6,
        payment_link = $7,
        is_active = COALESCE($8, is_active),
        inventory_item_id = $10,
        updated_at = NOW()
      WHERE id = $9
      RETURNING 
        id,
        name,
        category AS cat,
        price,
        tag,
        description AS desc,
        image_url AS "imageUrl",
        payment_link AS "paymentLink",
        inventory_item_id AS "inventoryItemId",
        is_active
      `,
      [name, cat, price, tag, desc, imageUrl, paymentLink, isActive, Number(id), inventoryItemId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Product not found" });
    }

    const oldPrice =
      before.rows[0] && before.rows[0].price !== null ? Number(before.rows[0].price) : null;

    await audit(req, {
      action: "product.update",
      entity: "product",
      entityId: id,
      details: {
        name,
        price: oldPrice !== price ? [oldPrice, price] : undefined,
        isActive: isActive ?? undefined,
      },
    });

    res.json(formatProduct(result.rows[0]));
  } catch (error) {
    next(error);
  }
}

async function deleteProduct(req, res, next) {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `
      UPDATE products
      SET is_active = FALSE
      WHERE id = $1
      RETURNING id
      `,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Product not found" });
    }

    await audit(req, { action: "product.hide", entity: "product", entityId: id });

    // Products are hidden, never deleted, so order history keeps its links.
    res.json({ message: "Product hidden from the shop" });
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
  deleteProduct,
};