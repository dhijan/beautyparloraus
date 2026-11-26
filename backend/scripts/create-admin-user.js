// Creates a named console account, or resets an existing one's password.
//
//   npm run admin:user -- --username simran --role owner --name "Simran"
//   npm run admin:user -- --username nadia --role manager --studio R
//   npm run admin:user -- --username tara --role staff --studio H2
//
// The password comes from the NEW_ADMIN_PASSWORD environment variable, or a
// strong one is generated and printed once. Roles: owner, manager, staff.
// Studios: R (Roselands), H2 (Hurstville L2), H3 (Hurstville L3), HB (Hornsby).

require("../src/config/env");

const crypto = require("crypto");
const pool = require("../src/config/db");
const { migrate } = require("../src/db/migrate");
const { hashPassword, passwordProblem } = require("../src/utils/password");
const { STUDIOS } = require("../src/db/salon-data");

function arg(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
}

async function main() {
  const username = String(arg("username") || "").trim().toLowerCase();
  const role = String(arg("role") || "staff");
  const studio = role === "owner" ? null : arg("studio");
  const name = arg("name") || username;

  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    throw new Error("--username must be 3-40 characters: letters, numbers, dot, dash or underscore");
  }
  if (!["owner", "manager", "staff"].includes(role)) {
    throw new Error("--role must be owner, manager or staff");
  }
  if (role !== "owner" && !STUDIOS.some((s) => s.k === studio)) {
    throw new Error(`--studio must be one of ${STUDIOS.map((s) => s.k).join(", ")}`);
  }

  const generated = !process.env.NEW_ADMIN_PASSWORD;
  const password =
    process.env.NEW_ADMIN_PASSWORD || `${crypto.randomBytes(9).toString("base64url")}7a`;
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);

  await migrate({ seed: false, log: () => {} });

  const result = await pool.query(
    `
    INSERT INTO admin_users (username, display_name, password_hash, role, studio)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (username) DO UPDATE
      SET password_hash = EXCLUDED.password_hash,
          role = EXCLUDED.role,
          studio = EXCLUDED.studio,
          display_name = EXCLUDED.display_name,
          is_active = TRUE,
          token_version = admin_users.token_version + 1
    RETURNING (xmax = 0) AS created
    `,
    [username, name, await hashPassword(password), role, studio]
  );

  console.log(
    `${result.rows[0].created ? "Created" : "Updated"} ${role} account "${username}"${
      studio ? ` for studio ${studio}` : ""
    }.`
  );
  if (generated) {
    console.log(`Temporary password (shown once): ${password}`);
  }
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
