// Website content managed from Website Management in the admin dashboard.
//
// Each section (home, about, lookbook, policies, ...) is stored twice:
//   draft      what the owner is editing. Saved with "Save draft".
//   published  what visitors see. "Publish" copies the draft over it and keeps
//              the previous version in site_content_versions for rollback.
// "Preview" shows the public site using drafts, for signed-in staff only.
// "Discard changes" copies the published version back over the draft.
//
// Content is validated against the shape of the defaults in
// db/content-defaults.js: unknown fields are dropped, text is length-limited,
// and every link or picture address must be https:// or a path on this site.
// The public site renders it as text (React escapes it), so no HTML from the
// editor ever reaches a visitor's browser.

const pool = require("../config/db");
const { audit } = require("../utils/audit");
const { isSafeUrl } = require("../utils/validate");
const { CONTENT_DEFAULTS } = require("../db/content-defaults");
const { studios } = require("../services/locationService");

const KEYS = Object.keys(CONTENT_DEFAULTS);

// Templates for list items whose default list is empty.
const ITEM_TEMPLATES = {
  "home.offers.items": { title: "", text: "", image: "", buttonText: "", link: "" },
  "home.services.featured": "",
  "about.team": { name: "", role: "", studio: "", image: "" },
};

// Fields rendered as a link or a picture address.
const URL_KEY = /(url|image|link|video|logo|instagram|facebook|tiktok)$/i;
const MAX_TEXT = 20000;
const MAX_ITEMS = 100;

class ContentError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

/**
 * Returns `value` reshaped to match `template`: same keys, same types. Missing
 * fields take the template's value; unknown fields are dropped.
 */
function sanitize(template, value, path) {
  if (Array.isArray(template)) {
    if (!Array.isArray(value)) return template;
    if (value.length > MAX_ITEMS) throw new ContentError(`Too many items in ${path}`);
    const itemTemplate = template.length ? template[0] : ITEM_TEMPLATES[path];
    if (itemTemplate === undefined) return [];
    return value.map((item, i) => sanitize(itemTemplate, item, `${path}[${i}]`));
  }

  if (template && typeof template === "object") {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const out = {};
    for (const [key, sub] of Object.entries(template)) {
      out[key] = sanitize(sub, source[key], `${path}.${key}`);
    }
    return out;
  }

  if (typeof template === "boolean") return value === undefined ? template : Boolean(value);

  if (typeof template === "number") {
    if (value === undefined || value === null || value === "") return template;
    const n = Number(value);
    if (!Number.isFinite(n)) throw new ContentError(`${path} must be a number`);
    return n;
  }

  // Strings.
  if (value === undefined || value === null) return template;
  const text = String(value).replace(/\r\n/g, "\n").slice(0, MAX_TEXT);
  const field = path.replace(/\[\d+\]$/, "").split(".").pop();
  if (URL_KEY.test(field) && !isSafeUrl(text, { allowMailTel: /link$/i.test(field) })) {
    throw new ContentError(
      `"${text.slice(0, 60)}" is not an allowed address. Use a page on this site (starting with /), an https:// link, or a picture from the Media Library.`
    );
  }
  return text;
}

function cleanSection(key, content) {
  // Note: path names use the section key, so ITEM_TEMPLATES can address lists.
  return sanitize(CONTENT_DEFAULTS[key], content, key);
}

function formatRow(row) {
  return {
    key: row.key,
    draft: row.draft,
    published: row.published,
    hasUnpublishedChanges: JSON.stringify(row.draft) !== JSON.stringify(row.published),
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    publishedAt: row.published_at,
    publishedBy: row.published_by,
  };
}

/** Fills in any field added to the defaults after this content was saved. */
const withDefaults = (key, content) => sanitize(CONTENT_DEFAULTS[key], content, key);

function publicLocations() {
  return studios().map((s) => ({
    k: s.k,
    no: s.no,
    name: s.name,
    short: s.short,
    address: s.address,
    phone: s.phone,
    tel: s.tel,
    email: s.email,
    hours: s.hours,
    mapUrl: s.mapUrl,
    imageUrl: s.imageUrl,
    badge: s.badge,
    transit: s.transit,
    note: s.note,
    tags: s.tags,
  }));
}

/** Public: every published section plus the location list, in one request. */
async function getPublishedContent(req, res, next) {
  try {
    const result = await pool.query(`SELECT key, published FROM site_content`);
    const sections = {};
    for (const row of result.rows) {
      if (KEYS.includes(row.key)) {
        try {
          sections[row.key] = withDefaults(row.key, row.published);
        } catch {
          sections[row.key] = CONTENT_DEFAULTS[row.key];
        }
      }
    }
    for (const key of KEYS) if (!sections[key]) sections[key] = CONTENT_DEFAULTS[key];

    // Short cache: a published change shows within seconds, with no rebuild.
    res.set("Cache-Control", "public, max-age=15");
    res.json({ sections, locations: publicLocations() });
  } catch (error) {
    next(error);
  }
}

/** Staff preview: the same, with drafts in place of published content. */
async function getPreviewContent(req, res, next) {
  try {
    const result = await pool.query(`SELECT key, draft FROM site_content`);
    const sections = {};
    for (const row of result.rows) {
      if (KEYS.includes(row.key)) sections[row.key] = withDefaults(row.key, row.draft);
    }
    for (const key of KEYS) if (!sections[key]) sections[key] = CONTENT_DEFAULTS[key];
    res.set("Cache-Control", "no-store");
    res.json({ sections, locations: publicLocations(), preview: true });
  } catch (error) {
    next(error);
  }
}

async function ensureRow(key) {
  await pool.query(
    `INSERT INTO site_content (key, draft, published, published_at, published_by)
     VALUES ($1, $2, $2, NOW(), 'setup') ON CONFLICT (key) DO NOTHING`,
    [key, JSON.stringify(CONTENT_DEFAULTS[key])]
  );
}

function checkKey(req, res) {
  if (!KEYS.includes(req.params.key)) {
    res.status(404).json({ error: "Unknown website section" });
    return false;
  }
  return true;
}

async function listSections(req, res, next) {
  try {
    const result = await pool.query(`SELECT * FROM site_content ORDER BY key`);
    res.json(
      result.rows
        .filter((r) => KEYS.includes(r.key))
        .map((r) => {
          const f = formatRow(r);
          return {
            key: f.key,
            hasUnpublishedChanges: f.hasUnpublishedChanges,
            updatedAt: f.updatedAt,
            updatedBy: f.updatedBy,
            publishedAt: f.publishedAt,
            publishedBy: f.publishedBy,
          };
        })
    );
  } catch (error) {
    next(error);
  }
}

async function getSection(req, res, next) {
  try {
    if (!checkKey(req, res)) return;
    await ensureRow(req.params.key);
    const result = await pool.query(`SELECT * FROM site_content WHERE key = $1`, [req.params.key]);
    const row = formatRow(result.rows[0]);
    res.json({
      ...row,
      draft: withDefaults(row.key, row.draft),
      published: withDefaults(row.key, row.published),
      defaults: CONTENT_DEFAULTS[row.key],
    });
  } catch (error) {
    next(error);
  }
}

async function saveDraft(req, res, next) {
  try {
    if (!checkKey(req, res)) return;
    const key = req.params.key;
    const content = cleanSection(key, req.body?.content);
    await ensureRow(key);
    const result = await pool.query(
      `UPDATE site_content SET draft = $2, updated_at = NOW(), updated_by = $3 WHERE key = $1 RETURNING *`,
      [key, JSON.stringify(content), req.admin.username]
    );
    await audit(req, { action: "content.save", entity: "site_content", entityId: key });
    res.json(formatRow(result.rows[0]));
  } catch (error) {
    if (error instanceof ContentError) return res.status(400).json({ error: error.message });
    next(error);
  }
}

/** Publish: optionally saves the content sent with it first. */
async function publishSection(req, res, next) {
  try {
    if (!checkKey(req, res)) return;
    const key = req.params.key;
    await ensureRow(key);

    const client = await pool.connect();
    let row;
    try {
      await client.query("BEGIN");
      if (req.body?.content !== undefined) {
        await client.query(
          `UPDATE site_content SET draft = $2, updated_at = NOW(), updated_by = $3 WHERE key = $1`,
          [key, JSON.stringify(cleanSection(key, req.body.content)), req.admin.username]
        );
      }
      const current = await client.query(`SELECT * FROM site_content WHERE key = $1 FOR UPDATE`, [key]);
      await client.query(
        `INSERT INTO site_content_versions (key, content, published_by) VALUES ($1, $2, $3)`,
        [key, JSON.stringify(current.rows[0].published), current.rows[0].published_by || "setup"]
      );
      const updated = await client.query(
        `UPDATE site_content SET published = draft, published_at = NOW(), published_by = $2
         WHERE key = $1 RETURNING *`,
        [key, req.admin.username]
      );
      row = updated.rows[0];
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    await audit(req, { action: "content.publish", entity: "site_content", entityId: key });
    res.json(formatRow(row));
  } catch (error) {
    if (error instanceof ContentError) return res.status(400).json({ error: error.message });
    next(error);
  }
}

async function discardDraft(req, res, next) {
  try {
    if (!checkKey(req, res)) return;
    const result = await pool.query(
      `UPDATE site_content SET draft = published, updated_at = NOW(), updated_by = $2 WHERE key = $1 RETURNING *`,
      [req.params.key, req.admin.username]
    );
    if (!result.rows[0]) return res.status(404).json({ error: "Unknown website section" });
    await audit(req, { action: "content.discard", entity: "site_content", entityId: req.params.key });
    res.json(formatRow(result.rows[0]));
  } catch (error) {
    next(error);
  }
}

async function listVersions(req, res, next) {
  try {
    if (!checkKey(req, res)) return;
    const result = await pool.query(
      `SELECT id, published_at, published_by FROM site_content_versions WHERE key = $1
       ORDER BY published_at DESC, id DESC LIMIT 30`,
      [req.params.key]
    );
    res.json(result.rows.map((r) => ({ id: r.id, publishedAt: r.published_at, publishedBy: r.published_by })));
  } catch (error) {
    next(error);
  }
}

/** Loads an older published version (or the original defaults) into the draft. */
async function restoreVersion(req, res, next) {
  try {
    if (!checkKey(req, res)) return;
    const key = req.params.key;
    let content;
    if (req.params.versionId === "defaults") {
      content = CONTENT_DEFAULTS[key];
    } else {
      const found = await pool.query(`SELECT content FROM site_content_versions WHERE id = $1 AND key = $2`, [
        Number(req.params.versionId),
        key,
      ]);
      if (!found.rows[0]) return res.status(404).json({ error: "Version not found" });
      content = withDefaults(key, found.rows[0].content);
    }
    const result = await pool.query(
      `UPDATE site_content SET draft = $2, updated_at = NOW(), updated_by = $3 WHERE key = $1 RETURNING *`,
      [key, JSON.stringify(content), req.admin.username]
    );
    await audit(req, { action: "content.restore", entity: "site_content", entityId: key, details: { version: req.params.versionId } });
    res.json(formatRow(result.rows[0]));
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getPublishedContent,
  getPreviewContent,
  listSections,
  getSection,
  saveDraft,
  publishSection,
  discardDraft,
  listVersions,
  restoreVersion,
  sanitize,
  cleanSection,
  KEYS,
};
