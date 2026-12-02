// Console sign-in, accounts and passwords.
//
// Security measures:
//   * passwords hashed with scrypt (utils/password.js);
//   * sign-in rate limited per IP (routes) and each account locked for 15
//     minutes after 8 wrong passwords in a row;
//   * sessions are signed tokens that expire (ADMIN_TOKEN_EXPIRES_IN, 12h by
//     default) and are revoked on password change, role change or
//     deactivation;
//   * password reset by email: a single-use random token, stored only as a
//     SHA-256 hash, valid for one hour. The response never reveals whether an
//     account exists.

const crypto = require("crypto");
const pool = require("../config/db");
const { signToken, ROLES } = require("../middleware/adminAuth");
const { isStudio, studioKeys } = require("../services/locationService");
const {
  hashPassword,
  verifyPassword,
  safeEqual,
  passwordProblem,
} = require("../utils/password");
const { audit } = require("../utils/audit");
const { sendEmail } = require("../utils/emailService");
const { passwordResetTemplate } = require("../utils/emailTemplates");
const { siteUrl } = require("../utils/stripe");

const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOCK_AFTER = 8;
const LOCK_MINUTES = 15;
const RESET_MINUTES = 60;

const publicAdmin = (admin) => ({
  username: admin.username,
  name: admin.name || admin.displayName || admin.username,
  role: admin.role,
  studio: admin.studio || null,
  email: admin.email || "",
  source: admin.source,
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

    // Named accounts sign in with their username or their email address.
    const found = await pool.query(
      `SELECT * FROM admin_users WHERE (username = $1 OR (email <> '' AND lower(email) = $1)) AND is_active = TRUE`,
      [username]
    );
    const row = found.rows[0];

    if (row && row.locked_until && new Date(row.locked_until) > new Date()) {
      return res.status(429).json({
        error: `Too many wrong passwords. This account is locked until ${new Date(row.locked_until).toLocaleTimeString("en-AU", { timeZone: "Australia/Sydney", hour: "numeric", minute: "2-digit" })}. You can reset your password instead.`,
      });
    }

    if (row && (await verifyPassword(password, row.password_hash))) {
      await pool.query(
        `UPDATE admin_users SET last_login_at = NOW(), failed_logins = 0, locked_until = NULL WHERE id = $1`,
        [row.id]
      );

      const admin = {
        id: row.id,
        username: row.username,
        displayName: row.display_name,
        email: row.email,
        role: row.role,
        studio: row.studio,
        tokenVersion: row.token_version,
        source: "db",
      };

      return res.json({ token: signToken(admin), admin: publicAdmin(admin) });
    }

    if (row) {
      await pool.query(
        `UPDATE admin_users
         SET failed_logins = failed_logins + 1,
             locked_until = CASE WHEN failed_logins + 1 >= $2 THEN NOW() + ($3::int * INTERVAL '1 minute') ELSE locked_until END
         WHERE id = $1`,
        [row.id, LOCK_AFTER, LOCK_MINUTES]
      );
      await audit({ admin: { username: row.username, role: row.role } }, {
        action: "auth.failed_login",
        entity: "admin_user",
        entityId: row.username,
      });
    }

    // The bootstrap owner from .env, used only before named accounts exist.
    // Leave ADMIN_PASSWORD empty to switch it off (SETUP.bat does).
    const envUser = String(process.env.ADMIN_USERNAME || "").toLowerCase();
    const envPass = process.env.ADMIN_PASSWORD || "";

    if (!row && envUser && envPass && safeEqual(username, envUser) && safeEqual(password, envPass)) {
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

/** Signed-in user changes their own password. Other sessions are signed out. */
async function changeOwnPassword(req, res, next) {
  try {
    if (req.admin.source !== "db") {
      return res.status(409).json({
        error: "This sign-in comes from the setup file. Create your own account in User Management, then change its password.",
      });
    }
    const current = String(req.body?.currentPassword || "");
    const next1 = String(req.body?.newPassword || "");
    const found = await pool.query(`SELECT * FROM admin_users WHERE id = $1`, [req.admin.id]);
    const row = found.rows[0];
    if (!row || !(await verifyPassword(current, row.password_hash))) {
      return res.status(400).json({ error: "Your current password is not correct" });
    }
    const problem = passwordProblem(next1);
    if (problem) return res.status(400).json({ error: problem });
    if (current === next1) return res.status(400).json({ error: "Choose a password you have not used here before" });

    const updated = await pool.query(
      `UPDATE admin_users
       SET password_hash = $2, token_version = token_version + 1, password_changed_at = NOW(),
           failed_logins = 0, locked_until = NULL
       WHERE id = $1 RETURNING *`,
      [row.id, await hashPassword(next1)]
    );
    await audit(req, { action: "user.password_change", entity: "admin_user", entityId: row.username });

    const u = updated.rows[0];
    const admin = {
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      email: u.email,
      role: u.role,
      studio: u.studio,
      tokenVersion: u.token_version,
      source: "db",
    };
    // A fresh session for this device; every other device is signed out.
    res.json({ token: signToken(admin), admin: publicAdmin(admin) });
  } catch (error) {
    next(error);
  }
}

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

/**
 * Emails a reset link if the username or email belongs to an active account
 * with an email address. Always answers the same way.
 */
async function forgotPassword(req, res, next) {
  try {
    const who = String(req.body?.username || req.body?.email || "").trim().toLowerCase().slice(0, 160);
    const reply = {
      message: "If that account exists and has an email address, a reset link is on its way. It works for one hour.",
    };
    if (!who) return res.json(reply);

    const found = await pool.query(
      `SELECT * FROM admin_users WHERE is_active AND email <> '' AND (username = $1 OR lower(email) = $1)`,
      [who]
    );
    const user = found.rows[0];
    if (!user) return res.json(reply);

    const token = crypto.randomBytes(32).toString("base64url");
    await pool.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [user.id]);
    await pool.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + ($3::int * INTERVAL '1 minute'))`,
      [user.id, hashToken(token), RESET_MINUTES]
    );

    const link = `${siteUrl()}/admin/reset-password?token=${encodeURIComponent(token)}`;
    const email = passwordResetTemplate({ name: user.display_name || user.username, link, minutes: RESET_MINUTES });
    try {
      const result = await sendEmail({ to: user.email, subject: email.subject, html: email.html });
      if (result?.skipped) console.warn(`Password reset requested for ${user.username}, but email is turned off.`);
    } catch (error) {
      console.error("Password reset email failed:", error.message);
    }
    await audit({ admin: { username: user.username, role: user.role } }, {
      action: "user.password_reset_request",
      entity: "admin_user",
      entityId: user.username,
    });
    res.json(reply);
  } catch (error) {
    next(error);
  }
}

async function resetPassword(req, res, next) {
  try {
    const token = String(req.body?.token || "");
    const password = String(req.body?.password || "");
    const problem = passwordProblem(password);
    if (!token) return res.status(400).json({ error: "This reset link is not valid" });
    if (problem) return res.status(400).json({ error: problem });

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query(
        `SELECT t.id, t.user_id, u.username FROM password_reset_tokens t
         JOIN admin_users u ON u.id = t.user_id
         WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > NOW() AND u.is_active
         FOR UPDATE OF t`,
        [hashToken(token)]
      );
      const row = found.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return res.status(400).json({ error: "This reset link has expired or was already used. Ask for a new one." });
      }
      await client.query(`UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1`, [row.id]);
      await client.query(
        `UPDATE admin_users
         SET password_hash = $2, token_version = token_version + 1, password_changed_at = NOW(),
             failed_logins = 0, locked_until = NULL
         WHERE id = $1`,
        [row.user_id, await hashPassword(password)]
      );
      await client.query("COMMIT");
      await audit({ admin: { username: row.username } }, {
        action: "user.password_reset",
        entity: "admin_user",
        entityId: row.username,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    res.json({ message: "Your password has been changed. Sign in with the new password." });
  } catch (error) {
    next(error);
  }
}

const formatUser = (row) => ({
  id: row.id,
  username: row.username,
  name: row.display_name,
  email: row.email || "",
  role: row.role,
  studio: row.studio,
  isActive: row.is_active,
  locked: Boolean(row.locked_until && new Date(row.locked_until) > new Date()),
  lastLoginAt: row.last_login_at,
  passwordChangedAt: row.password_changed_at,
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
  if (role !== "owner" && !isStudio(studio, { includeInactive: true })) {
    return `Managers and staff must be assigned to a location (${studioKeys().join(", ")})`;
  }
  return null;
}

function cleanEmail(value) {
  const email = String(value ?? "").trim().toLowerCase().slice(0, 160);
  if (email && !EMAIL_RE.test(email)) return { error: "Enter a valid email address" };
  return { email };
}

async function createUser(req, res, next) {
  try {
    const username = String(req.body?.username || "").trim().toLowerCase();
    const name = String(req.body?.name || "").trim().slice(0, 120);
    const role = String(req.body?.role || "");
    const studio = role === "owner" ? null : String(req.body?.studio || "");
    const password = String(req.body?.password || "");
    const { email, error: emailError } = cleanEmail(req.body?.email);

    if (!USERNAME_RE.test(username)) {
      return res.status(400).json({
        error: "Username must be 3-40 characters: letters, numbers, dot, dash or underscore",
      });
    }

    const problem = emailError || validateRoleStudio(role, studio) || passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });

    const inserted = await pool.query(
      `
      INSERT INTO admin_users (username, display_name, password_hash, role, studio, email, password_changed_at)
      VALUES ($1, $2, $3, $4, $5, $6, NOW())
      ON CONFLICT (username) DO NOTHING
      RETURNING *
      `,
      [username, name, await hashPassword(password), role, studio, email]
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
    if (error.code === "23505") return res.status(409).json({ error: "Another account already uses that email" });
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
    const { email, error: emailError } =
      req.body?.email !== undefined ? cleanEmail(req.body.email) : { email: row.email };

    const problem =
      emailError ||
      validateRoleStudio(role, studio) ||
      (password !== undefined && password !== "" ? passwordProblem(password) : null);
    if (problem) return res.status(400).json({ error: problem });

    if (req.admin.source === "db" && req.admin.id === id && (!isActive || role !== "owner")) {
      return res.status(400).json({ error: "You cannot demote or deactivate your own account" });
    }

    // Never leave the business without an active owner account.
    if (row.role === "owner" && (role !== "owner" || !isActive)) {
      const owners = await pool.query(
        `SELECT COUNT(*)::int AS n FROM admin_users WHERE role = 'owner' AND is_active AND id <> $1`,
        [id]
      );
      if (owners.rows[0].n === 0) {
        return res.status(400).json({ error: "Keep at least one active owner account" });
      }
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
          token_version = token_version + $7,
          email = $8,
          password_changed_at = CASE WHEN $6::text IS NULL THEN password_changed_at ELSE NOW() END,
          failed_logins = CASE WHEN $6::text IS NULL AND NOT $9 THEN failed_logins ELSE 0 END,
          locked_until = CASE WHEN $6::text IS NULL AND NOT $9 THEN locked_until ELSE NULL END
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
        email,
        req.body?.unlock === true,
      ]
    );

    await audit(req, {
      action: "user.update",
      entity: "admin_user",
      entityId: row.username,
      studio,
      details: { role, isActive: Boolean(isActive), passwordReset: Boolean(password), unlock: req.body?.unlock === true },
    });

    res.json(formatUser(updated.rows[0]));
  } catch (error) {
    if (error.code === "23505") return res.status(409).json({ error: "Another account already uses that email" });
    next(error);
  }
}

/** Is the bootstrap .env sign-in still switched on? Shown as a warning to owners. */
async function getSecurityStatus(req, res, next) {
  try {
    const owners = await pool.query(`SELECT COUNT(*)::int AS n FROM admin_users WHERE role = 'owner' AND is_active`);
    res.json({
      envLoginEnabled: Boolean(process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD),
      namedOwners: owners.rows[0].n,
      emailEnabled: process.env.EMAIL_ENABLED === "true" && Boolean(process.env.RESEND_API_KEY),
      stripeMode: /^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY || "")
        ? "live"
        : process.env.STRIPE_SECRET_KEY
          ? "test"
          : "off",
      sessionHours: process.env.ADMIN_TOKEN_EXPIRES_IN || "12h",
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  loginAdmin,
  getAdminProfile,
  changeOwnPassword,
  forgotPassword,
  resetPassword,
  listUsers,
  createUser,
  updateUser,
  getSecurityStatus,
};
