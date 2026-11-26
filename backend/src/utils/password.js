// Password hashing with Node's built-in scrypt, so no native dependency is
// needed. Stored format: scrypt$<N>$<r>$<p>$<salt b64>$<hash b64>.

const crypto = require("crypto");

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

function scrypt(password, salt, keylen, options) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (error, derived) =>
      error ? reject(error) : resolve(derived)
    );
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(String(password), salt, KEYLEN, { N, r: R, p: P });

  return ["scrypt", N, R, P, salt.toString("base64"), hash.toString("base64")].join("$");
}

async function verifyPassword(password, stored) {
  const parts = String(stored || "").split("$");

  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(String(password), Buffer.from(saltB64, "base64"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });

  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** Constant-time string comparison for secrets held in environment variables. */
function safeEqual(a, b) {
  const left = crypto.createHash("sha256").update(String(a ?? "")).digest();
  const right = crypto.createHash("sha256").update(String(b ?? "")).digest();
  return crypto.timingSafeEqual(left, right);
}

/** Minimum bar for console passwords. */
function passwordProblem(password) {
  const value = String(password || "");
  if (value.length < 10) return "Password must be at least 10 characters";
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    return "Password must contain letters and numbers";
  }
  return null;
}

module.exports = { hashPassword, verifyPassword, safeEqual, passwordProblem };
