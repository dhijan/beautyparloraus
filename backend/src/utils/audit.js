// Append-only record of who changed what. Failures are logged, never thrown:
// an audit hiccup must not undo the business action it describes.

const pool = require("../config/db");

async function audit(req, { action, entity, entityId = "", studio = null, details = {} }, db = pool) {
  try {
    await db.query(
      `
      INSERT INTO audit_log (actor, actor_role, action, entity, entity_id, studio, details)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        req?.admin?.username || "system",
        req?.admin?.role || "",
        action,
        entity,
        String(entityId),
        studio,
        JSON.stringify(details),
      ]
    );
  } catch (error) {
    console.error("Audit log write failed:", error.message);
  }
}

module.exports = { audit };
