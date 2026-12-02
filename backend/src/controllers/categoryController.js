// Product and service categories.
//
// Categories are identified by their id, never their name, so renaming one
// keeps every product, treatment, booking and staff qualification attached.
// A category with products or services in it cannot be archived until they
// are moved; one that was never used can be deleted outright.

const pool = require("../config/db");
const { audit } = require("../utils/audit");
const { isSafeUrl } = require("../utils/validate");
const { slugify } = require("../db/migrations/002_categories");

const KINDS = ["product", "service"];

class CategoryError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function handle(res, next, error) {
  if (error instanceof CategoryError) return res.status(error.status).json({ error: error.message, ...error.extra });
  return next(error);
}

const COUNTS = `
  (SELECT COUNT(*)::int FROM products p WHERE p.category_id = c.id AND p.archived_at IS NULL) AS product_count,
  (SELECT COUNT(*)::int FROM products p WHERE p.category_id = c.id AND p.archived_at IS NULL AND p.is_active) AS active_product_count,
  (SELECT COUNT(*)::int FROM treatments t WHERE t.category_id = c.id AND t.archived_at IS NULL) AS service_count,
  (SELECT COUNT(*)::int FROM treatments t WHERE t.category_id = c.id AND t.archived_at IS NULL AND t.is_active) AS active_service_count
`;

function formatCategory(row) {
  return {
    id: row.id,
    kind: row.kind,
    slug: row.slug,
    name: row.name,
    description: row.description,
    imageUrl: row.image_url,
    parentId: row.parent_id,
    displayOrder: row.display_order,
    isActive: row.is_active,
    archived: Boolean(row.archived_at),
    itemCount: row.kind === "product" ? row.product_count ?? 0 : row.service_count ?? 0,
    activeItemCount: row.kind === "product" ? row.active_product_count ?? 0 : row.active_service_count ?? 0,
  };
}

/** Public: active categories with something in them, for the shop and menu. */
async function listCategories(req, res, next) {
  try {
    const kind = KINDS.includes(req.query.kind) ? req.query.kind : "product";
    const result = await pool.query(
      `SELECT c.*, ${COUNTS} FROM categories c
       WHERE c.kind = $1 AND c.is_active AND c.archived_at IS NULL
       ORDER BY c.display_order, c.name`,
      [kind]
    );
    res.json(
      result.rows
        .map(formatCategory)
        .filter((c) => c.activeItemCount > 0 || result.rows.some((r) => r.parent_id === c.id))
    );
  } catch (error) {
    next(error);
  }
}

async function listAdminCategories(req, res, next) {
  try {
    const kind = KINDS.includes(req.query.kind) ? req.query.kind : null;
    const result = await pool.query(
      `SELECT c.*, ${COUNTS} FROM categories c
       WHERE ($1::text IS NULL OR c.kind = $1)
       ORDER BY c.kind, (c.archived_at IS NOT NULL), c.display_order, c.name`,
      [kind]
    );
    res.json(result.rows.map(formatCategory));
  } catch (error) {
    next(error);
  }
}

async function getOne(id, db = pool) {
  const result = await db.query(`SELECT c.*, ${COUNTS} FROM categories c WHERE c.id = $1`, [id]);
  return result.rows[0] ? formatCategory(result.rows[0]) : null;
}

async function checkFields(body, db, { creating, current }) {
  const out = {};
  const kind = creating ? body.kind : current.kind;
  if (creating && !KINDS.includes(kind)) throw new CategoryError(400, "Choose product or service category");

  if (creating || body.name !== undefined) {
    const name = String(body.name || "").trim().replace(/\s+/g, " ");
    if (name.length < 2 || name.length > 120) throw new CategoryError(400, "Category name must be 2 to 120 characters");
    const clash = await db.query(
      `SELECT 1 FROM categories WHERE kind = $1 AND lower(name) = lower($2) AND id <> $3`,
      [kind, name, current?.id || 0]
    );
    if (clash.rowCount) throw new CategoryError(409, "There is already a category with that name");
    out.name = name;
  }
  if (creating || body.description !== undefined) out.description = String(body.description || "").trim().slice(0, 2000);
  if (creating || body.imageUrl !== undefined) {
    const url = String(body.imageUrl || "").trim();
    if (!isSafeUrl(url)) throw new CategoryError(400, "Choose the picture from the Media Library");
    out.image_url = url;
  }
  if (body.parentId !== undefined) {
    if (body.parentId === null || body.parentId === "") out.parent_id = null;
    else {
      const parent = await db.query(`SELECT id, kind, parent_id FROM categories WHERE id = $1`, [Number(body.parentId)]);
      const p = parent.rows[0];
      if (!p || p.kind !== kind) throw new CategoryError(400, "Choose a parent category of the same type");
      if (current && (p.id === current.id || p.parent_id === current.id)) {
        throw new CategoryError(400, "A category cannot sit inside itself");
      }
      out.parent_id = p.id;
    }
  }
  if (body.displayOrder !== undefined) {
    const n = Number(body.displayOrder);
    if (!Number.isInteger(n) || n < 0 || n > 100000) throw new CategoryError(400, "Display order must be a whole number");
    out.display_order = n;
  }
  if (body.isActive !== undefined) out.is_active = Boolean(body.isActive);
  return { out, kind };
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

async function createCategory(req, res, next) {
  try {
    const id = await inTransaction(async (db) => {
      const { out, kind } = await checkFields(req.body || {}, db, { creating: true });
      let slug = slugify(out.name);
      const taken = await db.query(`SELECT slug FROM categories WHERE kind = $1 AND slug LIKE $2`, [kind, `${slug}%`]);
      if (taken.rows.some((r) => r.slug === slug)) slug = `${slug}-${taken.rowCount + 1}`;
      const cols = Object.keys(out);
      const inserted = await db.query(
        `INSERT INTO categories (kind, slug, ${cols.join(", ")}${out.display_order === undefined ? ", display_order" : ""})
         VALUES ($1::text, $2, ${cols.map((_, i) => `$${i + 3}`).join(", ")}${
           out.display_order === undefined
             ? ", (SELECT COALESCE(MAX(display_order), 0) + 1 FROM categories WHERE kind = $1::text)"
             : ""
         })
         RETURNING id`,
        [kind, slug, ...cols.map((c) => out[c])]
      );
      return inserted.rows[0].id;
    });
    const category = await getOne(id);
    await audit(req, { action: "category.create", entity: "category", entityId: id, details: { name: category.name, kind: category.kind } });
    res.status(201).json(category);
  } catch (error) {
    handle(res, next, error);
  }
}

async function updateCategory(req, res, next) {
  try {
    const id = Number(req.params.id);
    const current = await getOne(id);
    if (!current) return res.status(404).json({ error: "Category not found" });

    await inTransaction(async (db) => {
      const { out } = await checkFields(req.body || {}, db, { creating: false, current });
      const cols = Object.keys(out);
      if (!cols.length) return;
      await db.query(
        `UPDATE categories SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(", ")}, updated_at = NOW() WHERE id = $1`,
        [id, ...cols.map((c) => out[c])]
      );

      // Renaming a service category: the menu text and staff skill names
      // follow. Qualifications themselves are stored by id and are unaffected.
      if (out.name && out.name !== current.name && current.kind === "service") {
        await db.query(`UPDATE treatments SET label = $2 WHERE category_id = $1`, [id, out.name]);
        await db.query(
          `UPDATE staff SET cats = (
             SELECT COALESCE(jsonb_agg(c.name ORDER BY c.display_order), '[]'::jsonb)
             FROM categories c WHERE c.kind = 'service' AND staff.category_ids @> to_jsonb(c.id))
           WHERE category_ids @> to_jsonb($1::int)`,
          [id]
        );
      }
    });

    const category = await getOne(id);
    await audit(req, {
      action: "category.update",
      entity: "category",
      entityId: id,
      details: { name: current.name !== category.name ? [current.name, category.name] : undefined, isActive: category.isActive },
    });
    res.json(category);
  } catch (error) {
    handle(res, next, error);
  }
}

/** Saves a new order for a list of categories (drag to reorder). */
async function reorderCategories(req, res, next) {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
    if (!ids.length) return res.status(400).json({ error: "Send the categories in their new order" });
    await inTransaction(async (db) => {
      for (const [index, id] of ids.entries()) {
        await db.query(`UPDATE categories SET display_order = $2, updated_at = NOW() WHERE id = $1`, [id, index + 1]);
      }
    });
    await audit(req, { action: "category.reorder", entity: "category", entityId: ids.join(",") });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
}

/**
 * Archive or restore. Archiving is refused while live products or services
 * are still in the category, so nothing silently disappears from the site.
 */
async function archiveCategory(req, res, next) {
  try {
    const id = Number(req.params.id);
    const archived = Boolean(req.body?.archived);
    const current = await getOne(id);
    if (!current) return res.status(404).json({ error: "Category not found" });

    if (archived && current.itemCount > 0) {
      return res.status(409).json({
        error: `Move or archive the ${current.itemCount} ${current.kind === "product" ? "product(s)" : "service(s)"} in "${current.name}" first.`,
      });
    }
    await pool.query(
      `UPDATE categories SET archived_at = ${archived ? "COALESCE(archived_at, NOW())" : "NULL"}, updated_at = NOW()
       WHERE id = $1`,
      [id]
    );
    await audit(req, { action: archived ? "category.archive" : "category.restore", entity: "category", entityId: id });
    res.json(await getOne(id));
  } catch (error) {
    next(error);
  }
}

/** Deletes a category that was never used; anything else must be archived. */
async function deleteCategory(req, res, next) {
  try {
    const id = Number(req.params.id);
    const used = await pool.query(
      `SELECT (SELECT COUNT(*) FROM products WHERE category_id = $1)
            + (SELECT COUNT(*) FROM treatments WHERE category_id = $1)
            + (SELECT COUNT(*) FROM categories WHERE parent_id = $1) AS n`,
      [id]
    );
    if (Number(used.rows[0].n) > 0) {
      return res.status(409).json({ error: "This category has been used, so archive it instead of deleting it." });
    }
    const removed = await pool.query(`DELETE FROM categories WHERE id = $1 RETURNING name`, [id]);
    if (!removed.rows[0]) return res.status(404).json({ error: "Category not found" });
    await audit(req, { action: "category.delete", entity: "category", entityId: id, details: { name: removed.rows[0].name } });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

/** Moves every product or service from one category to another. */
async function moveItems(req, res, next) {
  try {
    const from = await getOne(Number(req.params.id));
    const to = await getOne(Number(req.body?.toCategoryId));
    if (!from || !to || from.kind !== to.kind) return res.status(400).json({ error: "Choose a category of the same type" });

    const moved = await inTransaction(async (db) => {
      if (from.kind === "product") {
        const r = await db.query(`UPDATE products SET category_id = $2, category = $3 WHERE category_id = $1`, [from.id, to.id, to.slug.slice(0, 50)]);
        return r.rowCount;
      }
      const r = await db.query(`UPDATE treatments SET category_id = $2, label = $3 WHERE category_id = $1`, [from.id, to.id, to.name]);
      return r.rowCount;
    });
    await audit(req, { action: "category.move_items", entity: "category", entityId: from.id, details: { to: to.id, moved } });
    res.json({ moved });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  listCategories,
  listAdminCategories,
  createCategory,
  updateCategory,
  reorderCategories,
  archiveCategory,
  deleteCategory,
  moveItems,
};
