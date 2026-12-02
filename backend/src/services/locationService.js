// Salon locations, read from the database and cached in memory.
//
// Almost every request needs to know which studios exist (to validate a key,
// show a name, scope a manager). Reading the table each time would be wasteful,
// so the list is loaded at startup, refreshed by the background job every
// minute, and reloaded straight away whenever an owner edits a location.
//
// The keys (R, H2, H3, HB, ...) never change once created: bookings, staff,
// stock counts and staff accounts refer to them.

const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");

const telOf = (phone) => String(phone || "").replace(/[^\d+]/g, "");

function formatLocation(row) {
  return {
    k: row.key,
    key: row.key,
    no: row.no,
    name: row.name,
    short: row.short,
    address: row.address,
    phone: row.phone,
    tel: telOf(row.phone),
    email: row.email,
    hours: row.hours,
    mapUrl: row.map_url,
    imageUrl: row.image_url,
    badge: row.badge,
    transit: row.transit,
    note: row.note,
    tags: Array.isArray(row.tags) ? row.tags : [],
    displayOrder: row.display_order,
    isActive: row.is_active,
    pickupEnabled: row.pickup_enabled,
  };
}

// Until the first load (or if the table is missing), the original four.
let cache = STUDIOS.map((s, i) =>
  formatLocation({
    key: s.k,
    no: s.no,
    name: s.name,
    short: s.short,
    address: s.address,
    phone: "",
    email: "",
    hours: s.hours,
    map_url: "",
    image_url: "",
    badge: "",
    transit: "",
    note: "",
    tags: [],
    display_order: i + 1,
    is_active: true,
    pickup_enabled: true,
  })
);

async function loadLocations(db = pool) {
  try {
    const result = await db.query(`SELECT * FROM locations ORDER BY display_order, key`);
    if (result.rows.length) cache = result.rows.map(formatLocation);
  } catch (error) {
    if (error.code !== "42P01") throw error; // table not created yet
  }
  return cache;
}

/** Locations in display order. Inactive ones only when asked for. */
function studios({ includeInactive = false } = {}) {
  return includeInactive ? cache : cache.filter((s) => s.isActive);
}

/** Keys that may be used for new bookings, stock and orders. */
function studioKeys({ includeInactive = false } = {}) {
  return studios({ includeInactive }).map((s) => s.k);
}

/** Any location ever created, including inactive ones, by key. */
const studioByKey = (key) => cache.find((s) => s.k === key) || null;
const studioName = (key) => studioByKey(key)?.name || key;
const studioShort = (key) => studioByKey(key)?.short || key;
const isStudio = (key, opts) => studioKeys(opts).includes(key);

/** The fields the booking flow and console have always used. */
const publicStudio = (s) =>
  s && {
    k: s.k,
    no: s.no,
    name: s.name,
    short: s.short,
    address: s.address,
    hours: s.hours,
    phone: s.phone,
    tel: s.tel,
    email: s.email,
    mapUrl: s.mapUrl,
    imageUrl: s.imageUrl,
    badge: s.badge,
    transit: s.transit,
    note: s.note,
    tags: s.tags,
    pickupEnabled: s.pickupEnabled,
  };

module.exports = {
  formatLocation,
  loadLocations,
  studios,
  studioKeys,
  studioByKey,
  studioName,
  studioShort,
  isStudio,
  publicStudio,
};
