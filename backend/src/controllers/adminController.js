const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");
const { signToken, ROLES } = require("../middleware/adminAuth");
const {
  hashPassword,
  verifyPassword,
  safeEqual,
  passwordProblem,
} = require("../utils/password");
const { audit } = require("../utils/audit");

const STUDIO_KEYS = STUDIOS.map((s) => s.k);
const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

const publicAdmin = (admin) => ({
  username: admin.username,
  name: admin.name || admin.displayName || admin.username,
  role: admin.role,
  studio: admin.studio || null,
});

async function loginAdmin(req, res, next) {
  try {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required" });
    }

    if (!process.env.ADMIN_JWT_SECRET) {
      return res.status(503).json({ error: "Console sign-in is not configured" });
    }

    // Named staff accounts first.
    const found = await pool.query(
      `SELECT * FROM admin_users WHERE username = $1 AND is_active = TRUE`,
      [username]
    );
    const row = found.rows[0];

    if (row && (await verifyPassword(password, row.password_hash))) {
      await pool.query(`UPDATE admin_users SET last_login_at = NOW() WHERE id = $1`, [row.id]);

      const admin = {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        role: row.role,
        studio: row.studio,
        tokenVersion: row.token_version,
        source: "db",
      };

      return res.json({ token: signToken(admin), admin: publicAdmin(admin) });
    }

    // The bootstrap owner from .env, used to sign in the first time and create
    // named accounts. Leave ADMIN_PASSWORD empty to switch it off.
    const envUser = String(process.env.ADMIN_USERNAME || "").toLowerCase();
    const envPass = process.env.ADMIN_PASSWORD || "";

    if (
      !row &&
      envUser &&
      envPass &&
      safeEqual(username, envUser) &&
      safeEqual(password, envPass)
    ) {
      const admin = {
        id: "env",
        username: envUser,
        displayName: "Owner",
        role: "owner",
        studio: null,
        source: "env",
      };

      return res.json({ token: signToken(admin), admin: publicAdmin(admin) });
    }

    return res.status(401).json({ error: "Incorrect username or password" });
  } catch (error) {
    next(error);
  }
}

function getAdminProfile(req, res) {
  res.json({ admin: publicAdmin(req.admin) });
}

const formatUser = (row) => ({
  id: row.id,
  username: row.username,
  name: row.display_name,
  role: row.role,
  studio: row.studio,
  isActive: row.is_active,
  lastLoginAt: row.last_login_at,
  createdAt: row.created_at,
});

async function listUsers(req, res, next) {
  try {
    const result = await pool.query(`SELECT * FROM admin_users ORDER BY role, username`);
    res.json(result.rows.map(formatUser));
  } catch (error) {
    next(error);
  }
}

function validateRoleStudio(role, studio) {
  if (!ROLES.includes(role)) return "Role must be owner, manager or staff";
  if (role !== "owner" && !STUDIO_KEYS.includes(studio)) {
    return "Managers and staff must be assigned to a studio";
  }
  return null;
}

async function createUser(req, res, next) {
  try {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const name = String(req.body?.name || "").trim().slice(0, 120);
    const role = String(req.body?.role || "");
    const studio = role === "owner" ? null : String(req.body?.studio || "");
    const password = String(req.body?.password || "");

    if (!USERNAME_RE.test(username)) {
      return res.status(400).json({
        error: "Username must be 3-40 characters: letters, numbers, dot, dash or underscore",
      });
    }

    const problem = validateRoleStudio(role, studio) || passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });

    const inserted = await pool.query(
      `
      INSERT INTO admin_users (username, display_name, password_hash, role, studio)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (username) DO NOTHING
      RETURNING *
      `,
      [username, name, await hashPassword(password), role, studio]
    );

    if (inserted.rowCount === 0) {
      return res.status(409).json({ error: "That username is already taken" });
    }

    await audit(req, {
      action: "user.create",
      entity: "admin_user",
      entityId: username,
      studio,
      details: { role },
    });

    res.status(201).json(formatUser(inserted.rows[0]));
  } catch (error) {
    next(error);
  }
}

async function updateUser(req, res, next) {
  try {
    const id = Number(req.params.id);
    const current = await pool.query(`SELECT * FROM admin_users WHERE id = $1`, [id]);

    if (current.rowCount === 0) {
      return res.status(404).json({ error: "Unknown account" });
    }

    const row = current.rows[0];
    const role = req.body?.role ?? row.role;
    const studio = role === "owner" ? null : req.body?.studio ?? row.studio;
    const isActive = req.body?.isActive ?? row.is_active;
    const name = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 120) : row.display_name;
    const password = req.body?.password;

    const problem =
      validateRoleStudio(role, studio) ||
      (password !== undefined && password !== "" ? passwordProblem(password) : null);
    if (problem) return res.status(400).json({ error: problem });

    if (req.admin.source === "db" && req.admin.id === id && (!isActive || role !== "owner")) {
      return res.status(400).json({ error: "You cannot demote or deactivate your own account" });
    }

    // Any change to access signs the person out of existing sessions.
    const revoke =
      role !== row.role || studio !== row.studio || !isActive || Boolean(password);

    const updated = await pool.query(
      `
      UPDATE admin_users
      SET role = $2,
          studio = $3,
          is_active = $4,
          display_name = $5,
          password_hash = COALESCE($6, password_hash),
          token_version = token_version + $7
      WHERE id = $1
      RETURNING *
      `,
      [
        id,
        role,
        studio,
        Boolean(isActive),
        name,
        password ? await hashPassword(password) : null,
        revoke ? 1 : 0,
      ]
    );

    await audit(req, {
      action: "user.update",
      entity: "admin_user",
      entityId: row.username,
      studio,
      details: { role, isActive: Boolean(isActive), passwordReset: Boolean(password) },
    });

    res.json(formatUser(updated.rows[0]));
  } catch (error) {
    next(error);
  }
}

module.exports = {
  loginAdmin,
  getAdminProfile,
  listUsers,
  createUser,
  updateUser,
};
