// Product and service categories become their own records with stable ids.
//
// Before: products.category was one of six hard-coded keys, and a treatment's
// category was its free-text `label`, which staff qualifications also stored
// as text. Renaming a category would have silently unqualified every
// therapist.
//
// After: categories(id) is the identity. Products and treatments point at it,
// and staff qualifications are stored as category ids. The old text columns
// stay (kept in step by the API) so nothing that reads them breaks.

const U = (id) => `https://images.unsplash.com/${id}?w=900&q=80`;

const PRODUCT_CATEGORIES = [
  ["brow", "Brow", U("photo-1616683693504-3ea7e9ad6fec")],
  ["lash", "Lash", U("photo-1616683693504-3ea7e9ad6fec")],
  ["skin", "Skin Care", U("photo-1620916566398-39f1143ab7be")],
  ["wax", "Wax & Tools", U("photo-1560066984-138dadb4c035")],
  ["tattoo", "Tattoo & PMU", U("photo-1487412947147-5cebf100ffc2")],
  ["general", "General Beauty", U("photo-1596462502278-27bfdc403348")],
];

// The picture the Services page showed for each menu category.
const SERVICE_IMAGES = {
  "BROW TATTOO": U("photo-1616683693504-3ea7e9ad6fec"),
  "BROW LAMINATION": U("photo-1512207736890-6ffed8a84e8d"),
  "BROW HENNA (VEGAN)": U("photo-1595475207225-428b62bda831"),
  TINT: U("photo-1583001931096-959e9a1a6223"),
  "EYELASH EXTENSION": U("photo-1583241800698-e8ab01c85729"),
  "LASH LIFT": U("photo-1590156206657-aec9b1e8d2ce"),
  "ASAP FACIALS (AUSTRALIAN KIT)": U("photo-1570172619644-dfd03ed5d881"),
  "HYDRA FACIAL": U("photo-1596755389378-c31d21fd1273"),
  "HERBAL FACIALS (INDIAN KIT)": U("photo-1512290923902-8a9f81dc236c"),
  WAXING: U("photo-1519824145371-296894a0daa9"),
  "HENNA MEHENDI": U("photo-1600180758890-6b94519a8ba6"),
  MAKEUP: U("photo-1487412947147-5cebf100ffc2"),
  "OIL HEAD MASSAGE": U("photo-1544161515-4ab6ce6db874"),
};

const slugify = (text) =>
  String(text)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "category";

async function up(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id SERIAL PRIMARY KEY,
      kind VARCHAR(10) NOT NULL CHECK (kind IN ('product', 'service')),
      slug VARCHAR(80) NOT NULL,
      name VARCHAR(120) NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      parent_id INTEGER REFERENCES categories (id) ON DELETE SET NULL,
      display_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      archived_at TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT categories_kind_slug_key UNIQUE (kind, slug),
      CONSTRAINT categories_not_own_parent CHECK (parent_id IS NULL OR parent_id <> id)
    );
    CREATE INDEX IF NOT EXISTS categories_kind_idx ON categories (kind, display_order);

    ALTER TABLE products ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES categories (id);
    CREATE INDEX IF NOT EXISTS products_category_idx ON products (category_id);

    ALTER TABLE treatments ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES categories (id);
    ALTER TABLE treatments ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT '';
    ALTER TABLE treatments ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0;
    -- Location keys this treatment is offered at. Empty = every location.
    ALTER TABLE treatments ADD COLUMN IF NOT EXISTS locations JSONB NOT NULL DEFAULT '[]';
    ALTER TABLE treatments ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP;
    ALTER TABLE treatments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;

    -- Qualifications by category id. The old text list (cats) is kept in step.
    ALTER TABLE staff ADD COLUMN IF NOT EXISTS category_ids JSONB NOT NULL DEFAULT '[]';
  `);

  // Product categories: the six the shop used, then anything else in use.
  for (const [index, [slug, name, image]] of PRODUCT_CATEGORIES.entries()) {
    await db.query(
      `INSERT INTO categories (kind, slug, name, image_url, display_order)
       VALUES ('product', $1, $2, $3, $4) ON CONFLICT (kind, slug) DO NOTHING`,
      [slug, name, image, index + 1]
    );
  }
  const extraProduct = await db.query(
    `SELECT DISTINCT category FROM products
     WHERE category IS NOT NULL AND category NOT IN (SELECT slug FROM categories WHERE kind = 'product')`
  );
  for (const [index, row] of extraProduct.rows.entries()) {
    await db.query(
      `INSERT INTO categories (kind, slug, name, display_order)
       VALUES ('product', $1, $2, $3) ON CONFLICT (kind, slug) DO NOTHING`,
      [slugify(row.category), row.category, 100 + index]
    );
  }
  await db.query(`
    UPDATE products p SET category_id = c.id
    FROM categories c
    WHERE c.kind = 'product' AND p.category_id IS NULL
      AND (c.slug = p.category OR c.slug = regexp_replace(lower(p.category), '[^a-z0-9]+', '-', 'g'))
  `);

  // Service categories: every distinct menu label, in menu order.
  const labels = await db.query(
    `SELECT label, MIN(number) AS first FROM treatments GROUP BY label ORDER BY MIN(number)`
  );
  for (const [index, row] of labels.rows.entries()) {
    await db.query(
      `INSERT INTO categories (kind, slug, name, image_url, display_order)
       VALUES ('service', $1, $2, $3, $4) ON CONFLICT (kind, slug) DO NOTHING`,
      [slugify(row.label), row.label, SERVICE_IMAGES[row.label] || "", index + 1]
    );
  }
  await db.query(`
    UPDATE treatments t SET category_id = c.id
    FROM categories c
    WHERE c.kind = 'service' AND c.name = t.label AND t.category_id IS NULL
  `);
  // Keep the menu in its existing order.
  await db.query(`
    UPDATE treatments SET display_order = CASE WHEN number ~ '^[0-9]+$' THEN number::int ELSE 999 END
    WHERE display_order = 0
  `);

  // Staff qualifications: text labels -> category ids.
  const staff = await db.query(`SELECT id, cats FROM staff`);
  const cats = await db.query(`SELECT id, name FROM categories WHERE kind = 'service'`);
  const idByName = Object.fromEntries(cats.rows.map((c) => [c.name, c.id]));
  for (const s of staff.rows) {
    const ids = (Array.isArray(s.cats) ? s.cats : [])
      .map((label) => idByName[label])
      .filter(Boolean);
    await db.query(`UPDATE staff SET category_ids = $2 WHERE id = $1`, [s.id, JSON.stringify(ids)]);
  }
}

module.exports = { up, slugify };
