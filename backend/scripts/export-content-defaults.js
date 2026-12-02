// Writes the website content defaults to the frontend as JSON, so the site can
// render the original design while the API is still loading.
//   node scripts/export-content-defaults.js
const fs = require("fs");
const path = require("path");
const { CONTENT_DEFAULTS } = require("../src/db/content-defaults");

const target = path.join(__dirname, "..", "..", "frontend", "beautyParlor", "src", "content", "defaults.json");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, `${JSON.stringify(CONTENT_DEFAULTS, null, 2)}\n`);
console.log(`Wrote ${path.relative(process.cwd(), target)}`);
