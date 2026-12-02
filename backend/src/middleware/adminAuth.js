// Console authentication and role-based access control.
//
// Roles:
//   owner   - every studio, every module, staff accounts.
//   manager - one studio: diary, requests, clients, roster, closures, stock,
//             reports, and shop orders.
//   staff   - one studio: diary, requests, walk-ins, check-in, client notes,
//             and recording stock sales or usage.
//
// Managers and staff are pinned to their studio on the server. A request for
// another studio's data is narrowed or refused here, not just hidden in the UI.

const jwt = require("jsonwebtoken");
const pool = require("../config/db");
const { safeEqual } = require("../utils/password");

const ROLES = ["owner", "manager", "staff"];
const JWT_OPTIONS = { issuer: "bbh-api", audience: "bbh-console" };

function signToken(admin) {
  return jwt.sign(
    {
      sub: String(admin.id),
      username: admin.username,
      name: admin.displayName || admin.username,
      role: admin.role,
      studio: admin.studio || null,
      tv: admin.tokenVersion || 0,
      src: admin.source,
    },
    process.env.ADMIN_JWT_SECRET,
    {
      ...JWT_OPTIONS,
      algorithm: "HS256",
      expiresIn: process.env.ADMIN_TOKEN_EXPIRES_IN || "12h",
    }
  );
}

async function fromToken(token) {
  const decoded = jwt.verify(token, process.env.ADMIN_JWT_SECRET, {
    ...JWT_OPTIONS,
    algorithms: ["HS256"],
  });

  if (!ROLES.includes(decoded.role)) return null;

  // Database accounts can be deactivated or have their sessions revoked, so
  // the token alone is not enough.
  if (decoded.src === "db") {
    const result = await pool.query(
      `SELECT id, username, display_name, email, role, studio, is_active, token_version
       FROM admin_users WHERE id = $1`,
      [Number(decoded.sub)]
    );
    const row = result.rows[0];

    if (!row || !row.is_active || row.token_version !== decoded.tv) return null;

    return {
      id: row.id,
      username: row.username,
      name: row.display_name || row.username,
      email: row.email || "",
      role: row.role,
      studio: row.studio,
      source: "db",
    };
  }

  // The bootstrap account from .env. It only stays valid while env login is on.
  if (decoded.src === "env" && process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
    return {
      id: "env",
      username: decoded.username,
      name: decoded.name,
      role: "owner",
      studio: null,
      source: "env",
    };
  }

  return null;
}

async function adminAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";

  if (authHeader.startsWith("Bearer ")) {
    try {
      const admin = await fromToken(authHeader.slice(7).trim());

      if (!admin) {
        return res.status(401).json({ error: "Your session has ended. Please sign in again." });
      }

      req.admin = admin;
      return next();
    } catch {
      return res.status(401).json({ error: "Your session has ended. Please sign in again." });
    }
  }

  // The old shared admin key. Off unless explicitly enabled, and never in
  // production: it cannot be revoked per person and carries no identity.
  const legacyKey = req.headers["x-admin-key"];

  if (
    legacyKey &&
    process.env.ALLOW_LEGACY_ADMIN_KEY === "true" &&
    process.env.NODE_ENV !== "production" &&
    process.env.ADMIN_KEY &&
    safeEqual(legacyKey, process.env.ADMIN_KEY)
  ) {
    req.admin = {
      id: "legacy",
      username: "legacy-key",
      name: "Legacy key",
      role: "owner",
      studio: null,
      source: "legacy",
    };
    return next();
  }

  return res.status(401).json({ error: "Please sign in to the console." });
}

/** Allows the request only for the listed roles. Use after adminAuth. */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.admin || !roles.includes(req.admin.role)) {
      return res
        .status(403)
        .json({ error: "Your account does not have access to this area." });
    }
    return next();
  };
}

/**
 * The studio a read should be limited to. Owners get what they asked for
 * (null means all studios); everyone else always gets their own studio.
 */
function scopeFor(req, requested = req.query?.studio) {
  if (req.admin?.role === "owner") {
    return requested && requested !== "all" ? String(requested) : null;
  }
  return req.admin?.studio || "__none__";
}

/** Can this person change records belonging to `studio`? */
function canAccessStudio(req, studio) {
  if (req.admin?.role === "owner") return true;
  return Boolean(studio) && studio === req.admin?.studio;
}

/** Who is signed in, for notes, stock movements and the audit log. */
const actorOf = (req) => req.admin?.username || "admin";

module.exports = adminAuth;
module.exports.adminAuth = adminAuth;
module.exports.requireRole = requireRole;
module.exports.scopeFor = scopeFor;
module.exports.canAccessStudio = canAccessStudio;
module.exports.actorOf = actorOf;
module.exports.signToken = signToken;
module.exports.ROLES = ROLES;
