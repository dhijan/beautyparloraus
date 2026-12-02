// Product management, the media library and editable website content.

async function up(db) {
  await db.query(`
    -- Products: sale price, codes, featuring, safe archiving and variants.
    ALTER TABLE products ADD COLUMN IF NOT EXISTS sale_price NUMERIC(10, 2);
    ALTER TABLE products ADD COLUMN IF NOT EXISTS sku VARCHAR(60) NOT NULL DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS barcode VARCHAR(60) NOT NULL DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS archived_at TIMESTAMP;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS display_order INTEGER NOT NULL DEFAULT 0;
    -- Products that are sizes or shades of one another share a variant_group,
    -- and each shows its own variant_label ("200 mL", "Dark Brown").
    ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_group VARCHAR(160);
    ALTER TABLE products ADD COLUMN IF NOT EXISTS variant_label VARCHAR(80) NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS products_variant_group_idx ON products (variant_group);

    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_sale_price_valid') THEN
        ALTER TABLE products ADD CONSTRAINT products_sale_price_valid
          CHECK (sale_price IS NULL OR (sale_price >= 0 AND (price IS NULL OR sale_price < price))) NOT VALID;
      END IF;
    END $$;

    CREATE TABLE IF NOT EXISTS product_images (
      id SERIAL PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      alt_text VARCHAR(300) NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      is_primary BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS product_images_product_idx ON product_images (product_id, position);
    CREATE UNIQUE INDEX IF NOT EXISTS product_images_one_primary
      ON product_images (product_id) WHERE is_primary;

    -- Media library. Files live on the media volume (or S3-compatible storage);
    -- this table is the catalogue of them.
    CREATE TABLE IF NOT EXISTS media (
      id SERIAL PRIMARY KEY,
      storage VARCHAR(10) NOT NULL DEFAULT 'local',
      storage_key TEXT NOT NULL,
      url TEXT NOT NULL UNIQUE,
      kind VARCHAR(10) NOT NULL CHECK (kind IN ('image', 'video')),
      mime VARCHAR(60) NOT NULL,
      size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
      width INTEGER,
      height INTEGER,
      original_name VARCHAR(200) NOT NULL DEFAULT '',
      alt_text VARCHAR(300) NOT NULL DEFAULT '',
      folder VARCHAR(60) NOT NULL DEFAULT 'general',
      uploaded_by VARCHAR(80) NOT NULL DEFAULT '',
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS media_recent_idx ON media (created_at DESC);
    CREATE INDEX IF NOT EXISTS media_folder_idx ON media (folder);

    -- Website content. Each section has a draft the owner edits and a
    -- published copy the public site reads; Publish copies one to the other.
    CREATE TABLE IF NOT EXISTS site_content (
      key VARCHAR(40) PRIMARY KEY,
      draft JSONB NOT NULL DEFAULT '{}',
      published JSONB NOT NULL DEFAULT '{}',
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_by VARCHAR(80) NOT NULL DEFAULT '',
      published_at TIMESTAMP,
      published_by VARCHAR(80) NOT NULL DEFAULT ''
    );

    -- Every published version, so a bad edit can be rolled back.
    CREATE TABLE IF NOT EXISTS site_content_versions (
      id SERIAL PRIMARY KEY,
      key VARCHAR(40) NOT NULL,
      content JSONB NOT NULL,
      published_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      published_by VARCHAR(80) NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS site_content_versions_key_idx ON site_content_versions (key, published_at DESC);
  `);

  // Variants: the catalogue stored sizes as "Base Name - Size".
  await db.query(`
    UPDATE products
    SET variant_group = CASE WHEN position(' - ' IN name) > 0
                             THEN left(name, length(name) - position(' - ' IN reverse(name)) - 2)
                             ELSE name END,
        variant_label = CASE WHEN position(' - ' IN name) > 0
                             THEN right(name, position(' - ' IN reverse(name)) - 1)
                             ELSE '' END
    WHERE variant_group IS NULL
  `);

  // Existing single image URLs become the primary gallery image.
  await db.query(`
    INSERT INTO product_images (product_id, url, position, is_primary)
    SELECT id, image_url, 0, TRUE FROM products p
    WHERE image_url IS NOT NULL AND image_url <> ''
      AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = p.id)
  `);

  // The homepage showed the first four products; feature those.
  await db.query(`
    UPDATE products SET is_featured = TRUE
    WHERE id IN (SELECT id FROM products WHERE is_active = TRUE ORDER BY id LIMIT 4)
      AND NOT EXISTS (SELECT 1 FROM products WHERE is_featured)
  `);
  await db.query(`UPDATE products SET display_order = id WHERE display_order = 0`);
}

module.exports = { up };
