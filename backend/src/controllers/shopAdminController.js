// Owner settings for the online store: delivery, GST tax invoices and
// discount codes.

const pool = require("../config/db");
const { actorOf } = require("../middleware/adminAuth");
const { audit } = require("../utils/audit");
const {
  ShopError,
  checkDiscountInput,
  formatDiscount,
  getSettings,
  updateSettings,
} = require("../services/shopService");

function handle(res, next, error) {
  if (error instanceof ShopError) return res.status(error.status).json({ error: error.message });
  return next(error);
}

async function readSettings(req, res, next) {
  try {
    res.json(await getSettings());
  } catch (error) {
    next(error);
  }
}

async function saveSettings(req, res, next) {
  try {
    const { before, after } = await updateSettings(req.body || {}, actorOf(req));

    await audit(req, {
      action: "shop.settings",
      entity: "shop_settings",
      entityId: "1",
      details: Object.fromEntries(
        Object.keys(after)
          .filter((k) => !["updatedAt", "updatedBy"].includes(k) && before[k] !== after[k])
          .map((k) => [k, [before[k], after[k]]])
      ),
    });

    res.json(after);
  } catch (error) {
    handle(res, next, error);
  }
}

async function listDiscounts(req, res, next) {
  try {
    const result = await pool.query(`SELECT * FROM discount_codes ORDER BY is_active DESC, created_at DESC`);
    res.json(result.rows.map(formatDiscount));
  } catch (error) {
    next(error);
  }
}

async function createDiscount(req, res, next) {
  try {
    const d = checkDiscountInput(req.body || {});

    const inserted = await pool.query(
      `
      INSERT INTO discount_codes
        (code, description, kind, amount, min_subtotal, max_redemptions, starts_on, ends_on, created_by,
         applies_to, product_ids, category_ids, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      ON CONFLICT (code) DO NOTHING
      RETURNING *
      `,
      [d.code, d.description, d.kind, d.amount, d.minSubtotal, d.maxRedemptions, d.startsOn, d.endsOn, actorOf(req),
       d.appliesTo, JSON.stringify(d.productIds), JSON.stringify(d.categoryIds), req.body?.isActive !== false]
    );

    if (inserted.rowCount === 0) {
      return res.status(409).json({ error: "That code already exists" });
    }

    await audit(req, { action: "discount.create", entity: "discount_code", entityId: d.code, details: d });
    res.status(201).json(formatDiscount(inserted.rows[0]));
  } catch (error) {
    handle(res, next, error);
  }
}

/**
 * Edits a code, or just switches it on or off ({ isActive } alone). Codes are
 * never deleted, so old orders keep their record. The code text itself cannot
 * change once created.
 */
async function setDiscountActive(req, res, next) {
  try {
    const body = req.body || {};
    const onlyToggle = Object.keys(body).every((k) => k === "isActive");
    let updated;
    if (onlyToggle) {
      updated = await pool.query(
        `UPDATE discount_codes SET is_active = $2, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [Number(req.params.id), Boolean(body.isActive)]
      );
    } else {
      const current = await pool.query(`SELECT * FROM discount_codes WHERE id = $1`, [Number(req.params.id)]);
      if (!current.rows[0]) return res.status(404).json({ error: "Unknown code" });
      const merged = { ...formatDiscount(current.rows[0]), ...body, code: current.rows[0].code };
      const d = checkDiscountInput(merged);
      updated = await pool.query(
        `UPDATE discount_codes
         SET description = $2, kind = $3, amount = $4, min_subtotal = $5, max_redemptions = $6,
             starts_on = $7, ends_on = $8, applies_to = $9, product_ids = $10, category_ids = $11,
             is_active = $12, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [Number(req.params.id), d.description, d.kind, d.amount, d.minSubtotal, d.maxRedemptions, d.startsOn,
         d.endsOn, d.appliesTo, JSON.stringify(d.productIds), JSON.stringify(d.categoryIds),
         body.isActive === undefined ? current.rows[0].is_active : Boolean(body.isActive)]
      );
    }

    if (updated.rowCount === 0) return res.status(404).json({ error: "Unknown code" });

    await audit(req, {
      action: onlyToggle ? (body.isActive ? "discount.enable" : "discount.disable") : "discount.update",
      entity: "discount_code",
      entityId: updated.rows[0].code,
    });
    res.json(formatDiscount(updated.rows[0]));
  } catch (error) {
    handle(res, next, error);
  }
}

/** Stock lines a shop product can be linked to. */
async function listStockItems(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT id, name, sku, cat, stock FROM inventory_items WHERE archived_at IS NULL ORDER BY cat DESC, name`
    );
    res.json(
      result.rows.map((r) => ({
        id: r.id,
        name: r.name,
        sku: r.sku,
        cat: r.cat,
        onHand: Object.values(r.stock || {}).reduce((n, q) => n + Number(q || 0), 0),
      }))
    );
  } catch (error) {
    next(error);
  }
}

module.exports = {
  readSettings,
  saveSettings,
  listDiscounts,
  createDiscount,
  setDiscountActive,
  listStockItems,
  getSettings,
};
