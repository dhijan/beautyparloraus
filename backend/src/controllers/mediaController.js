// Media Library: upload, list, describe, replace and delete pictures and
// videos.
//
// Every upload is checked on the server three ways before it is stored:
//   1. size limit (images 15 MB, videos 100 MB);
//   2. the file's first bytes (its real signature), not the name or the type
//      the browser claims;
//   3. images are fully decoded by sharp. Anything that is not a real JPEG,
//      PNG or WebP fails here. The decoded picture is re-encoded, which drops
//      hidden metadata (GPS location, camera details) and any data appended to
//      the file, auto-rotates phone photos and shrinks very large pictures to
//      at most 2400 px for fast pages.
//
// Files in use by a product, category, service, location or website page
// cannot be deleted; the API lists where they are used instead.

const multer = require("multer");
const sharp = require("sharp");
const pool = require("../config/db");
const { audit } = require("../utils/audit");
const { actorOf } = require("../middleware/adminAuth");
const storage = require("../services/mediaStorage");

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_DIMENSION = 2400;
const FOLDERS = ["general", "products", "categories", "services", "homepage", "about", "gallery", "locations", "team", "logo"];

sharp.cache(false);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 10, fields: 10, fieldSize: 2000 },
});

class MediaError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

/** Identifies a file from its first bytes. */
function sniff(buffer) {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { kind: "image", format: "jpeg" };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: "image", format: "png" };
  }
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    return { kind: "image", format: "webp" };
  }
  if (buffer.toString("ascii", 4, 8) === "ftyp") {
    const brand = buffer.toString("ascii", 8, 12);
    // MP4 family brands. QuickTime (.mov, brand "qt  ") is refused: most
    // browsers other than Safari cannot play it.
    if (/^(isom|iso2|iso4|iso5|iso6|mp41|mp42|avc1|dash|M4V |MSNV|mmp4)$/.test(brand)) {
      return { kind: "video", format: "mp4" };
    }
    return null;
  }
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    return { kind: "video", format: "webm" };
  }
  return null;
}

const MIME = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mp4: "video/mp4", webm: "video/webm" };
const EXT = { jpeg: "jpg", png: "png", webp: "webp", mp4: "mp4", webm: "webm" };

/** Validates, optimises and stores one uploaded file. Returns the media row. */
async function processUpload(file, { folder, altText, actor }) {
  const type = sniff(file.buffer);
  if (!type) {
    throw new MediaError(
      415,
      `"${file.originalname}" is not a supported file. Use JPG, PNG or WebP pictures, or MP4 or WebM videos.`
    );
  }

  let buffer = file.buffer;
  let width = null;
  let height = null;

  if (type.kind === "image") {
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw new MediaError(413, `"${file.originalname}" is larger than 15 MB. Please use a smaller picture.`);
    }
    try {
      const image = sharp(buffer, { failOn: "error", limitInputPixels: 60_000_000 });
      const meta = await image.metadata();
      if (meta.format !== type.format) throw new Error("format mismatch");

      let pipeline = image.rotate().resize({
        width: MAX_DIMENSION,
        height: MAX_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      });
      if (type.format === "jpeg") pipeline = pipeline.jpeg({ quality: 82, mozjpeg: true });
      else if (type.format === "png") pipeline = pipeline.png({ compressionLevel: 9 });
      else pipeline = pipeline.webp({ quality: 82 });

      const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });
      buffer = data;
      width = info.width;
      height = info.height;
    } catch {
      throw new MediaError(415, `"${file.originalname}" could not be read as a picture. It may be damaged.`);
    }
  } else if (buffer.length > MAX_VIDEO_BYTES) {
    throw new MediaError(413, `"${file.originalname}" is larger than 100 MB. Please compress the video first.`);
  }

  const saved = await storage.saveFile(buffer, { ext: EXT[type.format], mime: MIME[type.format] });

  try {
    const inserted = await pool.query(
      `
      INSERT INTO media (storage, storage_key, url, kind, mime, size_bytes, width, height,
                         original_name, alt_text, folder, uploaded_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
      `,
      [
        saved.storage,
        saved.key,
        saved.url,
        type.kind,
        MIME[type.format],
        buffer.length,
        width,
        height,
        String(file.originalname || "").replace(/[^\w .()-]/g, "_").slice(0, 200),
        String(altText || "").trim().slice(0, 300),
        FOLDERS.includes(folder) ? folder : "general",
        actor,
      ]
    );
    return inserted.rows[0];
  } catch (error) {
    await storage.deleteFile(saved).catch(() => {});
    throw error;
  }
}

function formatMedia(row, usage) {
  return {
    id: row.id,
    url: row.url,
    kind: row.kind,
    mime: row.mime,
    size: row.size_bytes,
    width: row.width,
    height: row.height,
    name: row.original_name,
    altText: row.alt_text,
    folder: row.folder,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
    ...(usage ? { usage } : {}),
  };
}

function handle(res, next, error) {
  if (error instanceof MediaError) {
    return res.status(error.status).json({ error: error.message, ...error.extra });
  }
  if (error instanceof multer.MulterError) {
    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? "That file is too large. Pictures up to 15 MB, videos up to 100 MB."
        : error.code === "LIMIT_FILE_COUNT"
          ? "Upload up to 10 files at a time."
          : "The upload could not be read. Please try again.";
    return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: message });
  }
  return next(error);
}

/** Runs multer and turns its errors into friendly messages. */
const receive = (field, many) => (req, res, next) => {
  const handler = many ? upload.array(field, 10) : upload.single(field);
  handler(req, res, (error) => (error ? handle(res, next, error) : next()));
};

/**
 * Where a file is used. Text search is enough because every reference stores
 * the file's URL exactly as the Media Library issued it.
 */
async function usageOf(url, db = pool) {
  const like = `%${url.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const result = await db.query(
    `
    SELECT 'Product: ' || p.name AS place FROM product_images i JOIN products p ON p.id = i.product_id WHERE i.url = $1
    UNION SELECT 'Product: ' || name FROM products WHERE image_url = $1
    UNION SELECT 'Category: ' || name FROM categories WHERE image_url = $1
    UNION SELECT 'Service: ' || title FROM treatments WHERE image_url = $1
    UNION SELECT 'Location: ' || name FROM locations WHERE image_url = $1
    UNION SELECT 'Website: ' || key FROM site_content WHERE draft::text LIKE $2 OR published::text LIKE $2
    `,
    [url, like]
  );
  return result.rows.map((r) => r.place);
}

async function uploadMedia(req, res, next) {
  try {
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: "Choose at least one file to upload" });

    const saved = [];
    const failed = [];
    for (const file of files) {
      try {
        saved.push(
          formatMedia(
            await processUpload(file, {
              folder: req.body?.folder,
              altText: req.body?.altText,
              actor: actorOf(req),
            })
          )
        );
      } catch (error) {
        if (!(error instanceof MediaError)) throw error;
        failed.push({ name: file.originalname, error: error.message });
      }
    }

    if (!saved.length) {
      return res.status(415).json({ error: failed[0]?.error || "Nothing could be uploaded", failed });
    }

    await audit(req, {
      action: "media.upload",
      entity: "media",
      entityId: saved.map((m) => m.id).join(","),
      details: { count: saved.length, failed: failed.length },
    });

    res.status(201).json({ media: saved, failed });
  } catch (error) {
    handle(res, next, error);
  }
}

async function listMedia(req, res, next) {
  try {
    const q = String(req.query.q || "").trim().slice(0, 80);
    const folder = FOLDERS.includes(req.query.folder) ? req.query.folder : null;
    const kind = ["image", "video"].includes(req.query.kind) ? req.query.kind : null;
    const page = Math.max(1, Number(req.query.page) || 1);
    const size = 60;

    const where = `
      WHERE ($1 = '' OR original_name ILIKE $2 OR alt_text ILIKE $2)
        AND ($3::text IS NULL OR folder = $3)
        AND ($4::text IS NULL OR kind = $4)
    `;
    const params = [q, `%${q}%`, folder, kind];

    const [rows, count] = await Promise.all([
      pool.query(
        `SELECT * FROM media ${where} ORDER BY created_at DESC, id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`,
        params
      ),
      pool.query(`SELECT COUNT(*)::int AS n FROM media ${where}`, params),
    ]);

    res.json({
      items: rows.rows.map((r) => formatMedia(r)),
      total: count.rows[0].n,
      page,
      pageSize: size,
      folders: FOLDERS,
      storage: storage.DRIVER,
    });
  } catch (error) {
    next(error);
  }
}

async function getMediaUsage(req, res, next) {
  try {
    const found = await pool.query(`SELECT * FROM media WHERE id = $1`, [Number(req.params.id)]);
    if (!found.rows[0]) return res.status(404).json({ error: "File not found" });
    res.json(formatMedia(found.rows[0], await usageOf(found.rows[0].url)));
  } catch (error) {
    next(error);
  }
}

async function updateMedia(req, res, next) {
  try {
    const altText = req.body?.altText;
    const folder = req.body?.folder;
    const name = req.body?.name;
    if (folder !== undefined && !FOLDERS.includes(folder)) {
      return res.status(400).json({ error: "Choose a valid folder" });
    }
    const updated = await pool.query(
      `
      UPDATE media
      SET alt_text = COALESCE($2, alt_text),
          folder = COALESCE($3, folder),
          original_name = COALESCE($4, original_name),
          updated_at = NOW()
      WHERE id = $1
      RETURNING *
      `,
      [
        Number(req.params.id),
        altText === undefined ? null : String(altText).trim().slice(0, 300),
        folder === undefined ? null : folder,
        name === undefined ? null : String(name).replace(/[^\w .()-]/g, "_").slice(0, 200),
      ]
    );
    if (!updated.rows[0]) return res.status(404).json({ error: "File not found" });

    // Product galleries keep their own alt text; fill any that are blank.
    if (altText !== undefined) {
      await pool.query(
        `UPDATE product_images SET alt_text = $2 WHERE url = $1 AND alt_text = ''`,
        [updated.rows[0].url, String(altText).trim().slice(0, 300)]
      );
    }

    res.json(formatMedia(updated.rows[0]));
  } catch (error) {
    next(error);
  }
}

/**
 * Replaces a file with a new upload everywhere it is used: products,
 * categories, services, locations and website pages all switch to the new
 * file at once. The new file gets a new address, so no browser keeps showing
 * the old picture from its cache.
 */
async function replaceMedia(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ error: "Choose the new file" });

    const found = await pool.query(`SELECT * FROM media WHERE id = $1`, [Number(req.params.id)]);
    const old = found.rows[0];
    if (!old) return res.status(404).json({ error: "File not found" });

    const fresh = await processUpload(req.file, {
      folder: old.folder,
      altText: old.alt_text,
      actor: actorOf(req),
    });
    if (fresh.kind !== old.kind) {
      await pool.query(`DELETE FROM media WHERE id = $1`, [fresh.id]);
      await storage.deleteFile({ storage: fresh.storage, key: fresh.storage_key }).catch(() => {});
      return res.status(400).json({ error: `Replace a ${old.kind} with another ${old.kind}` });
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const swap = [old.url, fresh.url];
      await client.query(`UPDATE product_images SET url = $2 WHERE url = $1`, swap);
      await client.query(`UPDATE products SET image_url = $2 WHERE image_url = $1`, swap);
      await client.query(`UPDATE categories SET image_url = $2 WHERE image_url = $1`, swap);
      await client.query(`UPDATE treatments SET image_url = $2 WHERE image_url = $1`, swap);
      await client.query(`UPDATE locations SET image_url = $2 WHERE image_url = $1`, swap);
      // URLs never contain quotes or backslashes, so a text swap inside the
      // JSON is exact and keeps it valid.
      await client.query(
        `UPDATE site_content
         SET draft = replace(draft::text, $1, $2)::jsonb,
             published = replace(published::text, $1, $2)::jsonb
         WHERE draft::text LIKE '%' || $1 || '%' OR published::text LIKE '%' || $1 || '%'`,
        swap
      );
      // The old row now points at the new file; the temporary row goes.
      await client.query(`DELETE FROM media WHERE id = $1`, [fresh.id]);
      await client.query(
        `UPDATE media SET storage = $2, storage_key = $3, url = $4, mime = $5, size_bytes = $6,
                          width = $7, height = $8, original_name = $9, updated_at = NOW()
         WHERE id = $1`,
        [old.id, fresh.storage, fresh.storage_key, fresh.url, fresh.mime, fresh.size_bytes,
         fresh.width, fresh.height, fresh.original_name]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      await storage.deleteFile({ storage: fresh.storage, key: fresh.storage_key }).catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    await storage.deleteFile({ storage: old.storage, key: old.storage_key }).catch((error) =>
      console.warn("Old media file could not be removed:", error.message)
    );

    await audit(req, { action: "media.replace", entity: "media", entityId: old.id, details: { from: old.url, to: fresh.url } });

    const now = await pool.query(`SELECT * FROM media WHERE id = $1`, [old.id]);
    res.json(formatMedia(now.rows[0], await usageOf(now.rows[0].url)));
  } catch (error) {
    handle(res, next, error);
  }
}

async function deleteMedia(req, res, next) {
  try {
    const found = await pool.query(`SELECT * FROM media WHERE id = $1`, [Number(req.params.id)]);
    const row = found.rows[0];
    if (!row) return res.status(404).json({ error: "File not found" });

    const usage = await usageOf(row.url);
    if (usage.length) {
      return res.status(409).json({
        error: "This file is still in use, so it was not deleted. Replace or remove it on these pages first.",
        usage,
      });
    }

    await pool.query(`DELETE FROM media WHERE id = $1`, [row.id]);
    await storage.deleteFile({ storage: row.storage, key: row.storage_key });

    await audit(req, { action: "media.delete", entity: "media", entityId: row.id, details: { url: row.url } });
    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  receive,
  sniff,
  processUpload,
  usageOf,
  uploadMedia,
  listMedia,
  getMediaUsage,
  updateMedia,
  replaceMedia,
  deleteMedia,
  FOLDERS,
};
