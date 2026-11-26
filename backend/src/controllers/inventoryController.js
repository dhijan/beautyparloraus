// Stock and inventory for the studio console: on-hand counts per studio,
// reorder points, purchase orders, transfers and the movement log.
//
// Every change goes through applyMove() inside a transaction with the item row
// locked, and writes a stock_moves row with the studio, signed quantity,
// reason, reference, who did it and the balance after. Stock can never go
// below zero: a deduction larger than what is on hand is refused, not clamped,
// so the log always adds up.

const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");
const { fromSqlDate } = require("../utils/schedule");
const { scopeFor, canAccessStudio, actorOf } = require("../middleware/adminAuth");
const { audit } = require("../utils/audit");

const STUDIO_KEYS = STUDIOS.map((s) => s.k);
const studioName = (key) => STUDIOS.find((s) => s.k === key)?.short || key;

// How each kind of movement treats the quantity it is given.
const KINDS = {
  receive: "in", // delivery outside a purchase order
  sale: "out", // sold over the counter
  usage: "out", // used on a client (back bar)
  damaged: "out",
  expired: "out",
  wastage: "out", // older name for damaged/expired, still accepted
  adjustment: "signed", // correction up or down, needs a reason
  count: "absolute", // stocktake: the counted figure replaces on-hand
  // Transfer legs, only ever written by transferStock().
  transfer_out: "out",
  transfer_in: "in",
};

const INTERNAL_KINDS = ["transfer_out", "transfer_in"];

// Staff can record what leaves the shelf; managers handle everything else.
const STAFF_KINDS = ["sale", "usage", "damaged", "expired"];

class StockError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function formatItem(row) {
  return {
    id: row.id,
    name: row.name,
    cat: row.cat,
    sku: row.sku,
    unit: row.unit,
    cost: Number(row.cost),
    retail: Number(row.retail),
    par: row.par,
    supplier: row.supplier,
    stock: row.stock || {},
  };
}

const stockIn = (item, studio) =>
  studio
    ? Number(item.stock[studio] || 0)
    : STUDIO_KEYS.reduce((n, k) => n + Number(item.stock[k] || 0), 0);

const parIn = (item, studio) => (studio ? item.par : item.par * STUDIO_KEYS.length);

function stateOf(item, studio) {
  const on = stockIn(item, studio);
  if (on === 0) return "out";
  return on <= parIn(item, studio) ? "low" : "ok";
}

function formatMove(m) {
  return {
    id: m.id,
    itemId: m.item_id,
    itemName: m.item_name,
    studio: m.studio,
    qty: m.qty,
    kind: m.kind,
    note: m.note || "",
    reference: m.reference || "",
    balanceAfter: m.balance_after,
    movedOn: fromSqlDate(m.moved_on),
    createdAt: m.created_at,
    who: m.who,
  };
}

async function getInventory(req, res, next) {
  try {
    const studio = scopeFor(req);
    const tab = req.query.tab || "all";
    const query = String(req.query.q || "").trim().toLowerCase();

    const [items, orders, moves] = await Promise.all([
      pool.query(`SELECT * FROM inventory_items ORDER BY id ASC`),
      pool.query(
        `
        SELECT o.*, i.name AS item_name, i.supplier, i.cost
        FROM purchase_orders o
        JOIN inventory_items i ON i.id = o.item_id
        WHERE ($1::text IS NULL OR o.studio = $1)
          AND (o.status = 'ordered' OR o.placed >= CURRENT_DATE - 30)
        ORDER BY (o.status = 'ordered') DESC, o.placed DESC
        LIMIT 30
        `,
        [studio]
      ),
      pool.query(
        `
        SELECT m.*, i.name AS item_name
        FROM stock_moves m
        JOIN inventory_items i ON i.id = m.item_id
        WHERE ($1::text IS NULL OR m.studio = $1)
        ORDER BY m.created_at DESC
        LIMIT 25
        `,
        [studio]
      ),
    ]);

    const all = items.rows.map(formatItem);

    const onOrderFor = (id) =>
      orders.rows
        .filter((o) => o.status === "ordered" && o.item_id === id)
        .reduce((n, o) => n + o.qty, 0);

    const rows = all
      .filter((item) => {
        if (tab === "retail" && item.cat !== "Retail") return false;
        if (tab === "back" && item.cat !== "Back bar") return false;
        if (tab === "low" && stateOf(item, studio) === "ok") return false;
        if (query && !`${item.name} ${item.sku} ${item.supplier}`.toLowerCase().includes(query))
          return false;
        return true;
      })
      .map((item) => {
        const onHand = stockIn(item, studio);
        return {
          ...item,
          onHand,
          onOrder: onOrderFor(item.id),
          state: stateOf(item, studio),
          atCost: onHand * item.cost,
          atRetail: onHand * item.retail,
          // Order back up to twice par (per studio), never less than par.
          suggested: Math.max(parIn(item, studio) * 2 - onHand - onOrderFor(item.id), item.par),
          split: STUDIOS.filter((s) => !studio || s.k === studio).map((s) => ({
            key: s.k,
            qty: Number(item.stock[s.k] || 0),
            low: Number(item.stock[s.k] || 0) <= item.par,
          })),
        };
      });

    const needing = all.filter((item) => stateOf(item, studio) !== "ok");
    const out = all.filter((item) => stateOf(item, studio) === "out");
    const open = orders.rows.filter((o) => o.status === "ordered");

    res.json({
      scope: studio || "all",
      kpis: {
        tracked: all.length,
        needing: needing.length,
        out: out.length,
        atCost: all.reduce((n, item) => n + stockIn(item, studio) * item.cost, 0),
        atRetail: all.reduce((n, item) => n + stockIn(item, studio) * item.retail, 0),
        onOrder: open.reduce((n, o) => n + o.qty, 0),
        openOrders: open.length,
      },
      // Low-stock alert list for the dashboard banner.
      alerts: needing.map((item) => ({
        id: item.id,
        name: item.name,
        state: stateOf(item, studio),
        onHand: stockIn(item, studio),
        par: parIn(item, studio),
      })),
      rows,
      orders: orders.rows.map((o) => ({
        id: o.id,
        itemId: o.item_id,
        itemName: o.item_name,
        supplier: o.supplier,
        studio: o.studio,
        qty: o.qty,
        value: Number(o.unit_cost ?? o.cost) * o.qty,
        placed: fromSqlDate(o.placed),
        eta: o.eta ? fromSqlDate(o.eta) : null,
        status: o.status,
        createdBy: o.created_by,
        receivedBy: o.received_by,
      })),
      moves: moves.rows.map(formatMove),
    });
  } catch (error) {
    next(error);
  }
}

async function getItemHistory(req, res, next) {
  try {
    const studio = scopeFor(req);

    const result = await pool.query(
      `
      SELECT m.*, i.name AS item_name
      FROM stock_moves m
      JOIN inventory_items i ON i.id = m.item_id
      WHERE m.item_id = $1 AND ($2::text IS NULL OR m.studio = $2)
      ORDER BY m.created_at DESC
      LIMIT 200
      `,
      [req.params.id, studio]
    );

    res.json(result.rows.map(formatMove));
  } catch (error) {
    next(error);
  }
}

/**
 * Applies one stock change on an open transaction. `qty` is interpreted per
 * KINDS: "in" and "out" use its size, "signed" uses it as given, "absolute"
 * treats it as the counted figure. Returns the new balance and the delta.
 */
async function applyMove(db, { itemId, studio, qty, kind, who, note = "", reference = "" }) {
  const locked = await db.query(`SELECT * FROM inventory_items WHERE id = $1 FOR UPDATE`, [itemId]);

  if (locked.rowCount === 0) throw new StockError(404, "Unknown item");

  const item = formatItem(locked.rows[0]);
  const before = Number(item.stock[studio] || 0);
  const mode = KINDS[kind];

  let after;
  if (mode === "absolute") after = qty;
  else if (mode === "in") after = before + Math.abs(qty);
  else if (mode === "out") after = before - Math.abs(qty);
  else after = before + qty;

  if (after < 0) {
    throw new StockError(
      409,
      `Only ${before} of ${item.name} on hand at ${studioName(studio)}. Do a stocktake if the count is wrong.`
    );
  }

  const delta = after - before;

  const updated = await db.query(
    `
    UPDATE inventory_items
    SET stock = jsonb_set(stock, ARRAY[$2::text], to_jsonb($3::int), TRUE)
    WHERE id = $1
    RETURNING *
    `,
    [itemId, studio, after]
  );

  if (delta !== 0 || mode === "absolute") {
    await db.query(
      `
      INSERT INTO stock_moves (item_id, studio, qty, kind, who, note, reference, unit_cost, balance_after)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      `,
      [itemId, studio, delta, kind, who, note, reference, item.cost, after]
    );
  }

  return { item: formatItem(updated.rows[0]), delta, before, after };
}

async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

function handle(res, next, error) {
  if (error instanceof StockError) return res.status(error.status).json({ error: error.message });
  return next(error);
}

async function adjustStock(req, res, next) {
  try {
    const { studio, qty, kind = "count" } = req.body || {};
    const note = String(req.body?.note || "").trim().slice(0, 300);

    if (!STUDIO_KEYS.includes(studio)) {
      return res.status(400).json({ error: "Unknown studio" });
    }
    if (!canAccessStudio(req, studio)) {
      return res.status(403).json({ error: "You can only change your own studio's stock" });
    }
    if (!KINDS[kind] || INTERNAL_KINDS.includes(kind)) {
      return res.status(400).json({ error: "Unknown movement type" });
    }
    if (req.admin.role === "staff" && !STAFF_KINDS.includes(kind)) {
      return res.status(403).json({ error: "Ask a manager to record that change" });
    }

    const amount = Number(qty);

    if (!Number.isInteger(amount) || Math.abs(amount) > 10000) {
      return res.status(400).json({ error: "Quantity must be a whole number" });
    }
    if (KINDS[kind] === "absolute" && amount < 0) {
      return res.status(400).json({ error: "A stocktake count cannot be negative" });
    }
    if (KINDS[kind] !== "absolute" && amount === 0) {
      return res.status(400).json({ error: "Quantity cannot be zero" });
    }
    if (kind === "adjustment" && !note) {
      return res.status(400).json({ error: "Give a reason for the adjustment" });
    }

    const result = await withTransaction((db) =>
      applyMove(db, { itemId: req.params.id, studio, qty: amount, kind, who: actorOf(req), note })
    );

    await audit(req, {
      action: `stock.${kind}`,
      entity: "inventory_item",
      entityId: req.params.id,
      studio,
      details: { delta: result.delta, after: result.after, note },
    });

    res.json(result);
  } catch (error) {
    handle(res, next, error);
  }
}

/** Moves stock between studios as one transaction: out of one, into the other. */
async function transferStock(req, res, next) {
  try {
    const { from, to } = req.body || {};
    const amount = Number(req.body?.qty);
    const note = String(req.body?.note || "").trim().slice(0, 300);

    if (!STUDIO_KEYS.includes(from) || !STUDIO_KEYS.includes(to) || from === to) {
      return res.status(400).json({ error: "Choose two different studios" });
    }
    if (!Number.isInteger(amount) || amount <= 0 || amount > 10000) {
      return res.status(400).json({ error: "Transfer at least one unit" });
    }
    // A manager can send stock out of their studio, not pull it from another.
    if (!canAccessStudio(req, from)) {
      return res.status(403).json({ error: "You can only transfer stock out of your own studio" });
    }

    const reference = `TRF-${Date.now().toString(36).toUpperCase()}`;
    const who = actorOf(req);

    const result = await withTransaction(async (db) => {
      const out = await applyMove(db, {
        itemId: req.params.id,
        studio: from,
        qty: amount,
        kind: "transfer_out",
        who,
        note: note || `To ${studioName(to)}`,
        reference,
      });
      const into = await applyMove(db, {
        itemId: req.params.id,
        studio: to,
        qty: amount,
        kind: "transfer_in",
        who,
        note: note || `From ${studioName(from)}`,
        reference,
      });
      return { item: into.item, reference, fromAfter: out.after, toAfter: into.after };
    });

    await audit(req, {
      action: "stock.transfer",
      entity: "inventory_item",
      entityId: req.params.id,
      studio: from,
      details: { from, to, qty: amount, reference },
    });

    res.json(result);
  } catch (error) {
    handle(res, next, error);
  }
}

async function setPar(req, res, next) {
  try {
    const par = Number(req.body?.par);

    if (!Number.isInteger(par) || par < 0 || par > 10000) {
      return res.status(400).json({ error: "Par must be a whole number, zero or more" });
    }

    // Par is one figure shared by every studio, so only owners change it.
    if (req.admin.role !== "owner") {
      return res.status(403).json({ error: "Only the owner can change reorder points" });
    }

    const updated = await pool.query(
      `UPDATE inventory_items SET par = $2 WHERE id = $1 RETURNING *`,
      [req.params.id, par]
    );

    if (updated.rowCount === 0) {
      return res.status(404).json({ error: "Unknown item" });
    }

    await audit(req, {
      action: "stock.par",
      entity: "inventory_item",
      entityId: req.params.id,
      details: { par },
    });

    res.json(formatItem(updated.rows[0]));
  } catch (error) {
    next(error);
  }
}

async function createOrder(req, res, next) {
  try {
    const { studio } = req.body || {};
    const amount = Number(req.body?.qty);
    const note = String(req.body?.note || "").trim().slice(0, 300);

    if (!STUDIO_KEYS.includes(studio)) {
      return res.status(400).json({ error: "Unknown studio" });
    }
    if (!canAccessStudio(req, studio)) {
      return res.status(403).json({ error: "You can only order for your own studio" });
    }
    if (!Number.isInteger(amount) || amount <= 0 || amount > 10000) {
      return res.status(400).json({ error: "Order at least one unit" });
    }

    const item = await pool.query(`SELECT cost FROM inventory_items WHERE id = $1`, [req.params.id]);
    if (item.rowCount === 0) {
      return res.status(404).json({ error: "Unknown item" });
    }

    const inserted = await pool.query(
      `
      INSERT INTO purchase_orders (item_id, studio, qty, eta, unit_cost, created_by, note)
      VALUES ($1, $2, $3, CURRENT_DATE + 4, $4, $5, $6)
      RETURNING *
      `,
      [req.params.id, studio, amount, item.rows[0].cost, actorOf(req), note]
    );

    await audit(req, {
      action: "purchase_order.create",
      entity: "purchase_order",
      entityId: inserted.rows[0].id,
      studio,
      details: { itemId: req.params.id, qty: amount },
    });

    res.status(201).json({ id: inserted.rows[0].id, qty: amount, studio });
  } catch (error) {
    next(error);
  }
}

/** Marks a purchase order delivered and books the units in — atomically. */
async function receiveOrder(req, res, next) {
  try {
    const result = await withTransaction(async (db) => {
      const found = await db.query(
        `SELECT * FROM purchase_orders WHERE id = $1 AND status = 'ordered' FOR UPDATE`,
        [Number(req.params.id)]
      );

      if (found.rowCount === 0) throw new StockError(404, "No open order with that id");

      const order = found.rows[0];

      if (!canAccessStudio(req, order.studio)) {
        throw new StockError(403, "That order belongs to another studio");
      }

      await db.query(
        `
        UPDATE purchase_orders
        SET status = 'received', received_at = NOW(), received_by = $2
        WHERE id = $1
        `,
        [order.id, actorOf(req)]
      );

      return applyMove(db, {
        itemId: order.item_id,
        studio: order.studio,
        qty: order.qty,
        kind: "receive",
        who: actorOf(req),
        reference: `PO-${order.id}`,
      });
    });

    res.json(result);
  } catch (error) {
    handle(res, next, error);
  }
}

/** Cancels an open purchase order. The row is kept, marked cancelled. */
async function cancelOrder(req, res, next) {
  try {
    const found = await pool.query(
      `SELECT * FROM purchase_orders WHERE id = $1 AND status = 'ordered'`,
      [Number(req.params.id)]
    );

    if (found.rowCount === 0) {
      return res.status(404).json({ error: "No open order with that id" });
    }
    if (!canAccessStudio(req, found.rows[0].studio)) {
      return res.status(403).json({ error: "That order belongs to another studio" });
    }

    await pool.query(
      `UPDATE purchase_orders SET status = 'cancelled' WHERE id = $1 AND status = 'ordered'`,
      [found.rows[0].id]
    );

    await audit(req, {
      action: "purchase_order.cancel",
      entity: "purchase_order",
      entityId: found.rows[0].id,
      studio: found.rows[0].studio,
    });

    res.status(204).end();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getInventory,
  getItemHistory,
  adjustStock,
  transferStock,
  setPar,
  createOrder,
  receiveOrder,
  cancelOrder,
  applyMove,
};
