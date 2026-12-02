// Small input helpers shared by the admin controllers.

/**
 * A link or picture address that is safe to put in an href or src:
 *   - empty,
 *   - an https:// address, or
 *   - a path on this site ("/media/...", "/shop", "/book?cat=...").
 * Anything else (javascript:, data:, http:, protocol-relative //host) is refused.
 */
function isSafeUrl(value, { allowMailTel = false } = {}) {
  const v = String(value ?? "").trim();
  if (!v) return true;
  if (/^https:\/\/[^\s"'<>]+$/i.test(v)) return true;
  if (/^\/(?!\/)[^\s"'<>]*$/.test(v)) return true;
  if (allowMailTel && /^(mailto:[^\s"'<>]+|tel:[+\d\s()-]+)$/i.test(v)) return true;
  return false;
}

const cleanText = (value, max) => String(value ?? "").trim().slice(0, max);

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

module.exports = { isSafeUrl, cleanText, ValidationError };
