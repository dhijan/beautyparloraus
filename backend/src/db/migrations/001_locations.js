// Salon locations become editable data. The four existing studio keys
// (R, H2, H3, HB) are kept exactly, because bookings, staff, stock counts and
// staff accounts all refer to them.

const { STUDIOS } = require("../salon-data");

const U = (id) => `https://images.unsplash.com/${id}?w=600&q=80`;

// What the public Locations page showed before it became editable.
const DETAILS = {
  R: {
    name: "Roselands Shopping Center",
    phone: "0426 962 461",
    image: U("photo-1600948836101-f9ffda59d250"),
    badge: "Flagship",
    address: "Roselands Shopping Center, Level 2, Roselands Dr, Roselands NSW 2196",
    transit: "Free centre parking, Level 2",
    tags: ["Brow & threading studio", "Lash suite", "Henna artist on site"],
    note: "",
    map: "https://www.google.com/maps/search/?api=1&query=Roselands+Shopping+Centre+Roselands+Dr+Roselands+NSW+2196",
  },
  H2: {
    name: "Hurstville Westfield — Level 2",
    phone: "0414 205 503",
    image: U("photo-1522337360788-8b13dee7a37e"),
    badge: "",
    address: "Westfield Hurstville, Level 2, Park Rd & Cross St, Hurstville NSW 2220",
    transit: "4 min walk from Hurstville Station",
    tags: ["Walk-ins welcome", "Lash infills", "Waxing rooms"],
    note: "Bookings required for Brow Tattoo, Facials, Lash Extensions, Makeup & Full Body Wax",
    map: "https://www.google.com/maps/search/?api=1&query=Westfield+Hurstville+Park+Rd+Cross+St+Hurstville+NSW+2220",
  },
  H3: {
    name: "Hurstville Westfield — Level 3",
    phone: "0414 205 503",
    image: U("photo-1522337360788-8b13dee7a37e"),
    badge: "",
    address: "Westfield Hurstville, Level 3, Shop 437, Park Rd & Cross St, Hurstville NSW 2220",
    transit: "Rooftop parking, Level 5 lift",
    tags: ["Skin treatment rooms", "Hydrafacial", "LED therapy"],
    note: "",
    map: "https://www.google.com/maps/search/?api=1&query=Westfield+Hurstville+Park+Rd+Cross+St+Hurstville+NSW+2220",
  },
  HB: {
    name: "Hornsby Westfield",
    phone: "02 8417 0814",
    image: U("photo-1487412947147-5cebf100ffc2"),
    badge: "",
    address: "Westfield Hornsby, Level 1, 236 Pacific Highway, Hornsby NSW",
    transit: "Opposite Hornsby Station, Level 1",
    tags: ["Full service menu", "Bridal bookings", "Parking on site"],
    note: "",
    map: "https://www.google.com/maps/search/?api=1&query=236+Pacific+Highway+Hornsby+NSW",
  },
};

async function up(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS locations (
      key VARCHAR(8) PRIMARY KEY,
      no VARCHAR(4) NOT NULL DEFAULT '',
      name VARCHAR(160) NOT NULL,
      short VARCHAR(80) NOT NULL,
      address TEXT NOT NULL DEFAULT '',
      phone VARCHAR(40) NOT NULL DEFAULT '',
      email VARCHAR(160) NOT NULL DEFAULT '',
      hours TEXT NOT NULL DEFAULT '',
      map_url TEXT NOT NULL DEFAULT '',
      image_url TEXT NOT NULL DEFAULT '',
      badge VARCHAR(60) NOT NULL DEFAULT '',
      transit VARCHAR(200) NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      tags JSONB NOT NULL DEFAULT '[]',
      display_order INTEGER NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      pickup_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  for (const [index, s] of STUDIOS.entries()) {
    const d = DETAILS[s.k] || {};
    await db.query(
      `
      INSERT INTO locations (key, no, name, short, address,
                             phone, email, hours, map_url, image_url, badge, transit, note,
                             tags, display_order)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      ON CONFLICT (key) DO NOTHING
      `,
      [
        s.k,
        s.no,
        d.name || s.name,
        s.short,
        d.address || s.address,
        d.phone || "",
        "eyebrowbeautyhub@gmail.com",
        "Mon–Sat: 9am–7pm | Sun: 10am–5pm",
        d.map || "",
        d.image || "",
        d.badge || "",
        d.transit || "",
        d.note || "",
        JSON.stringify(d.tags || []),
        index + 1,
      ]
    );
  }
}

module.exports = { up };
