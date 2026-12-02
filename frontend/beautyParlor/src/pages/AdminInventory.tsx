import { useCallback, useEffect, useState } from "react";

import {
  adjustStock,
  cancelOrder,
  getInventory,
  getStudioContext,
  orderStock,
  receiveOrder,
  setPar,
  transferStock,
} from "../api/studioApi";
import type { InventoryView } from "../api/studioApi";
import type { Studio } from "../api/bookingApi";
import StudioBar from "../components/admin/StudioBar";
import { createStockLine } from "../api/adminApi";
import { useStudioScope } from "../lib/studioScope";
import { dLabel, money } from "../lib/booking";
import { can, getAdminSession } from "../api/adminAuthApi";

const TABS = [
  ["all", "All items"],
  ["retail", "Retail"],
  ["back", "Back bar"],
  ["low", "Needs attention"],
] as const;

// Staff record what leaves the shelf; managers handle the rest.
const KINDS = [
  ["sale", "In-store sale", false],
  ["usage", "Used", false],
  ["damaged", "Damaged", false],
  ["expired", "Expired", false],
  ["receive", "Receive", true],
  ["transfer", "Transfer", true],
  ["adjustment", "Adjust", true],
  ["count", "Stocktake", true],
  ["return", "Customer return", true],
] as const;

const KIND_LABEL: Record<string, string> = {
  receive: "Received",
  sale: "Sold",
  usage: "Used in service",
  wastage: "Wastage",
  damaged: "Damaged",
  expired: "Expired",
  adjustment: "Adjustment",
  count: "Stocktake",
  transfer_out: "Transferred out",
  transfer_in: "Transferred in",
  return: "Returned to stock",
};

const OUTGOING = ["sale", "usage", "damaged", "expired"];

function AdminInventory() {
  const [studio, setStudio] = useStudioScope();
  const [studios, setStudios] = useState<Studio[]>([]);
  const [tab, setTab] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<InventoryView | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");

  const session = getAdminSession();
  const isManager = can(session, "inventoryManage");
  const isOwner = session?.role === "owner";

  const [move, setMove] = useState({
    kind: "sale",
    itemId: "",
    studio: "R",
    toStudio: "H2",
    qty: "1",
    note: "",
    price: "",
  });
  const [newItem, setNewItem] = useState<null | { name: string; cat: "Retail" | "Back bar"; sku: string; unit: string; cost: string; retail: string; par: string; supplier: string }>(null);

  const load = useCallback(async () => {
    try {
      const view = await getInventory({ studio, tab, q: query });
      setData(view);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [studio, tab, query]);

  useEffect(() => {
    getStudioContext()
      .then((ctx) => setStudios(ctx.studios))
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    // Deferred so the fetch's state updates never run inside the effect body.
    const timer = window.setTimeout(load, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  // With "All studios" selected there is no single shelf to add to, so the
  // movement form asks which one.
  const oneStudio = studio !== "all";
  // Default the movement form to the first listed item.
  const moveItemId = move.itemId || data?.rows[0]?.id || "";
  const target = oneStudio ? studio : move.studio;

  async function run(action: () => Promise<unknown>, message?: string) {
    try {
      await action();
      setNotice(message || "");
      setError("");
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const studioShort = (key: string) => studios.find((s) => s.k === key)?.short || key;

  async function applyMove() {
    const raw = Math.round(Number(move.qty));
    const item = data?.rows.find((r) => r.id === moveItemId);

    if (!moveItemId || !Number.isFinite(raw) || (raw === 0 && move.kind !== "count")) {
      setNotice("Enter a quantity first.");
      return;
    }
    if (move.kind === "adjustment" && !move.note.trim()) {
      setNotice("Give a reason for the adjustment.");
      return;
    }

    if (move.kind === "transfer") {
      if (move.toStudio === target) {
        setNotice("Choose a different studio to send to.");
        return;
      }
      await run(
        () =>
          transferStock(moveItemId, {
            from: target,
            to: move.toStudio,
            qty: Math.abs(raw),
            note: move.note.trim(),
          }),
        `Moved ${Math.abs(raw)} × ${item?.name || "item"} from ${studioShort(target)} to ${studioShort(move.toStudio)}.`
      );
      return;
    }

    // Deductions and receipts use the size; adjustments are signed; a
    // stocktake is the counted figure.
    const qty =
      move.kind === "adjustment"
        ? raw
        : move.kind === "count" || move.kind === "receive" || move.kind === "return"
          ? Math.abs(raw)
          : -Math.abs(raw);

    await run(
      () =>
        adjustStock(moveItemId, {
          studio: target,
          qty,
          kind: move.kind,
          note: move.note.trim(),
          ...(move.kind === "sale" && move.price !== "" ? { unitPrice: Number(move.price) } : {}),
        }),
      `${KIND_LABEL[move.kind]} · ${item?.name || "item"} at ${studioShort(target)}.`
    );
    setMove((m) => ({ ...m, note: "", price: "" }));
  }

  async function addStockLine() {
    if (!newItem) return;
    await run(async () => {
      await createStockLine({
        name: newItem.name,
        cat: newItem.cat,
        sku: newItem.sku,
        unit: newItem.unit,
        cost: Number(newItem.cost || 0),
        retail: Number(newItem.retail || 0),
        par: Number(newItem.par || 0),
        supplier: newItem.supplier,
      });
      setNewItem(null);
    }, `${newItem.name} added. Record a delivery to put stock on the shelf.`);
  }

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Studio console</div>
          <h1>Stock &amp; inventory</h1>
        </div>

        <div className="studio-head-actions">
          {isOwner && (
            <button
              className="studio-btn ghost"
              onClick={() =>
                setNewItem(newItem ? null : { name: "", cat: "Back bar", sku: "", unit: "", cost: "", retail: "", par: "3", supplier: "" })
              }
            >
              {newItem ? "Close" : "＋ New stock line"}
            </button>
          )}
          <StudioBar studios={studios} studio={studio} onChange={setStudio} />
        </div>
      </header>

      {newItem && (
        <div className="studio-card">
          <span className="studio-eyebrow">New stock line</span>
          <p className="studio-muted">
            Retail products sold online are added under Products, which creates their stock line for you. Use this for salon-use
            consumables and in-store-only items.
          </p>
          <div className="studio-field-grid">
            <label className="studio-field">
              <span>Name</span>
              <input value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Type</span>
              <select value={newItem.cat} onChange={(e) => setNewItem({ ...newItem, cat: e.target.value as "Retail" | "Back bar" })}>
                <option value="Back bar">Salon use (back bar)</option>
                <option value="Retail">Retail</option>
              </select>
            </label>
            <label className="studio-field">
              <span>SKU</span>
              <input value={newItem.sku} onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Unit</span>
              <input value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} placeholder="e.g. box of 100" />
            </label>
            <label className="studio-field">
              <span>Cost ($)</span>
              <input type="number" min="0" step="0.01" value={newItem.cost} onChange={(e) => setNewItem({ ...newItem, cost: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Retail price ($)</span>
              <input type="number" min="0" step="0.01" value={newItem.retail} onChange={(e) => setNewItem({ ...newItem, retail: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Low-stock level</span>
              <input type="number" min="0" step="1" value={newItem.par} onChange={(e) => setNewItem({ ...newItem, par: e.target.value })} />
            </label>
            <label className="studio-field">
              <span>Supplier</span>
              <input value={newItem.supplier} onChange={(e) => setNewItem({ ...newItem, supplier: e.target.value })} />
            </label>
          </div>
          <div className="studio-card-foot">
            <button className="studio-btn" onClick={addStockLine} disabled={newItem.name.trim().length < 2}>
              Add stock line
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="studio-error" role="alert">
          {error}
        </p>
      )}

      {data && data.alerts.length > 0 && (
        <p className="studio-note" role="status">
          <strong>Low stock:</strong>{" "}
          {data.alerts
            .slice(0, 6)
            .map((a) => `${a.name} (${a.onHand}${a.state === "out" ? ", out" : ""})`)
            .join(" · ")}
          {data.alerts.length > 6 ? ` and ${data.alerts.length - 6} more` : ""}
        </p>
      )}

      {data && (
        <div className="studio-kpis">
          {[
            {
              label: "Items tracked",
              value: String(data.kpis.tracked),
              sub: oneStudio
                ? studios.find((s) => s.k === studio)?.short || studio
                : "All studios",
            },
            {
              label: "Needs reordering",
              value: String(data.kpis.needing),
              sub: `${data.kpis.out} out of stock`,
              warn: data.kpis.needing > 0,
            },
            {
              label: "Stock at cost",
              value: money(data.kpis.atCost),
              sub: `${money(data.kpis.atRetail)} at retail`,
            },
            {
              label: "On order",
              value: String(data.kpis.onOrder),
              sub: `${data.kpis.openOrders} open purchase orders`,
            },
          ].map((k) => (
            <div className="studio-kpi" key={k.label}>
              <div className="studio-eyebrow">{k.label}</div>
              <div className={`studio-kpi-value ${k.warn ? "warn" : ""}`}>
                <span>{k.value}</span>
              </div>
              <div className="studio-muted">{k.sub}</div>
            </div>
          ))}
        </div>
      )}

      <div className="studio-card studio-toolbar">
        <div className="studio-pills">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              className={tab === key ? "active" : ""}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <input
          className="studio-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search item or SKU"
        />
      </div>

      <div className="studio-card studio-table-card scroll-x">
        <div className="studio-table-head studio-inv-row">
          <span>Item</span>
          <span>Type</span>
          <span>On hand</span>
          <span>Par</span>
          <span>At cost</span>
          <span>Status</span>
          <span>Reorder</span>
        </div>

        {loading ? (
          <p className="studio-muted studio-pad">Counting the shelves…</p>
        ) : data?.rows.length === 0 ? (
          <p className="studio-muted studio-pad">Nothing matches that filter.</p>
        ) : (
          data?.rows.map((r) => (
            <div className="studio-table-row studio-inv-row" key={r.id}>
              <span className="studio-cell-stack">
                <span>{r.name}</span>
                <span className="studio-eyebrow">
                  {r.sku} · {r.unit} · {r.supplier}
                </span>
              </span>

              <span className="studio-muted">{r.cat}</span>

              {oneStudio ? (
                <span className="studio-stepper">
                  {isManager && (
                    <button
                      aria-label={`Remove one ${r.name}`}
                      disabled={r.onHand === 0}
                      onClick={() =>
                        run(() =>
                          adjustStock(r.id, {
                            studio,
                            qty: -1,
                            kind: "adjustment",
                            note: "Quick correction (−1)",
                          })
                        )
                      }
                    >
                      −
                    </button>
                  )}
                  <em>{r.onHand}</em>
                  {isManager && (
                    <button
                      aria-label={`Add one ${r.name}`}
                      onClick={() =>
                        run(() =>
                          adjustStock(r.id, {
                            studio,
                            qty: 1,
                            kind: "adjustment",
                            note: "Quick correction (+1)",
                          })
                        )
                      }
                    >
                      ＋
                    </button>
                  )}
                  {r.onOrder > 0 && (
                    <span className="studio-eyebrow">+{r.onOrder} in</span>
                  )}
                </span>
              ) : (
                <span className="studio-split-stock">
                  <em>{r.onHand}</em>
                  {r.split.map((s) => (
                    <span key={s.key} className={s.low ? "low" : ""}>
                      {s.key} {s.qty}
                    </span>
                  ))}
                </span>
              )}

              <input
                className="studio-par"
                type="number"
                min="0"
                defaultValue={r.par}
                disabled={!isOwner}
                aria-label={`Reorder point for ${r.name}`}
                title={isOwner ? "Reorder point per studio" : "Only the owner changes reorder points"}
                onBlur={(e) => {
                  const par = Number(e.target.value);
                  if (par !== r.par) run(() => setPar(r.id, par));
                }}
              />

              <span className="mono">{money(r.atCost)}</span>

              <span className={`studio-stock-state ${r.state}`}>
                {r.state === "ok" ? "In stock" : r.state === "low" ? "Low" : "Out"}
              </span>

              <button
                className={`studio-reorder ${r.state === "ok" ? "" : "urgent"}`}
                disabled={!isManager || r.suggested <= 0}
                onClick={() =>
                  run(
                    () => orderStock(r.id, { studio: target, qty: r.suggested }),
                    `${r.suggested} units ordered for ${
                      studios.find((s) => s.k === target)?.short || target
                    }.`
                  )
                }
              >
                {r.state === "ok" ? "Order" : "Reorder"} {r.suggested}
              </button>
            </div>
          ))
        )}
      </div>

      <div className="studio-split narrow-left">
        <div className="studio-card">
          <span className="studio-eyebrow">Log a stock movement</span>

          <div className="studio-pills tight">
            {KINDS.filter(([, , managerOnly]) => isManager || !managerOnly).map(([key, label]) => (
              <button
                key={key}
                className={move.kind === key ? "active" : ""}
                onClick={() => {
                  setMove({ ...move, kind: key });
                  setNotice("");
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="studio-field-stack">
            <label className="studio-field">
              <span>Item</span>
              <select
                value={moveItemId}
                onChange={(e) => setMove({ ...move, itemId: e.target.value })}
              >
                {data?.rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="studio-field">
              <span>Studio</span>
              <select
                value={target}
                disabled={oneStudio}
                onChange={(e) => setMove({ ...move, studio: e.target.value })}
              >
                {studios.map((s) => (
                  <option key={s.k} value={s.k}>
                    {s.short}
                  </option>
                ))}
              </select>
            </label>

            {move.kind === "transfer" && (
              <label className="studio-field">
                <span>Send to</span>
                <select
                  value={move.toStudio}
                  onChange={(e) => setMove({ ...move, toStudio: e.target.value })}
                >
                  {studios
                    .filter((s) => s.k !== target)
                    .map((s) => (
                      <option key={s.k} value={s.k}>
                        {s.short}
                      </option>
                    ))}
                </select>
              </label>
            )}

            <label className="studio-field">
              <span>
                {move.kind === "count"
                  ? "Counted on hand"
                  : move.kind === "adjustment"
                    ? "Change (use − to reduce)"
                    : "Quantity"}
              </span>
              <input
                type="number"
                min={move.kind === "adjustment" ? undefined : "0"}
                step="1"
                value={move.qty}
                onChange={(e) => setMove({ ...move, qty: e.target.value })}
              />
            </label>

            {move.kind === "sale" && (
              <label className="studio-field">
                <span>Sold for, each ($, optional)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={move.price}
                  onChange={(e) => setMove({ ...move, price: e.target.value })}
                  placeholder="Normal retail price"
                />
              </label>
            )}

            <label className="studio-field">
              <span>{move.kind === "adjustment" ? "Reason (required)" : "Note (optional)"}</span>
              <input
                value={move.note}
                maxLength={300}
                onChange={(e) => setMove({ ...move, note: e.target.value })}
                placeholder={
                  move.kind === "damaged"
                    ? "e.g. dropped, broken seal"
                    : move.kind === "expired"
                      ? "e.g. batch expiry date"
                      : move.kind === "adjustment"
                        ? "e.g. found in back room"
                        : ""
                }
              />
            </label>

            <button className="studio-btn full" onClick={applyMove}>
              {move.kind === "count"
                ? "Set counted quantity"
                : move.kind === "receive" || move.kind === "return"
                  ? "Add to stock"
                  : move.kind === "transfer"
                    ? "Transfer stock"
                    : move.kind === "adjustment"
                      ? "Apply adjustment"
                      : OUTGOING.includes(move.kind)
                        ? "Deduct from stock"
                        : "Save"}
            </button>

            <span className="studio-muted" role="status">
              {notice}
            </span>
          </div>
        </div>

        <div className="studio-stack">
          <div className="studio-card">
            <div className="studio-card-head">
              <span className="studio-eyebrow">Purchase orders</span>
              <span className="studio-muted">
                {data?.kpis.openOrders
                  ? `${data.kpis.openOrders} awaiting delivery`
                  : "Nothing on the way"}
              </span>
            </div>

            <div className="studio-order-list">
              {data?.orders.length === 0 && (
                <p className="studio-muted">
                  No open orders. Hit reorder on any low line above.
                </p>
              )}

              {data?.orders.map((o) => (
                <div className="studio-order" key={o.id}>
                  <span className="studio-mark">
                    {o.status === "ordered" ? "◷" : "✓"}
                  </span>

                  <div>
                    <strong>
                      {o.qty} × {o.itemName}
                    </strong>
                    <div className="studio-eyebrow">
                      {studios.find((s) => s.k === o.studio)?.short || o.studio} ·{" "}
                      {o.supplier} · {money(o.value)}
                      {o.eta ? ` · eta ${dLabel(o.eta)}` : ""}
                    </div>
                  </div>

                  {o.status === "ordered" && isManager ? (
                    <div className="studio-order-actions">
                      <button
                        className="studio-btn solid"
                        onClick={() => run(() => receiveOrder(o.id))}
                      >
                        Receive
                      </button>
                      <button
                        className="studio-btn ghost"
                        onClick={() => run(() => cancelOrder(o.id))}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <span className={`studio-stock-state ${o.status === "received" ? "ok" : o.status === "cancelled" ? "out" : "low"}`}>
                      {o.status === "received" ? "Received" : o.status === "cancelled" ? "Cancelled" : "On order"}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="studio-card">
            <span className="studio-eyebrow">Recent movements</span>

            <div className="studio-moves">
              {data?.moves.length === 0 && (
                <p className="studio-muted">Nothing logged yet.</p>
              )}

              {data?.moves.map((m) => (
                <div key={m.id}>
                  <div>
                    <span>{m.itemName}</span>
                    <div className="studio-eyebrow">
                      {KIND_LABEL[m.kind] || m.kind} ·{" "}
                      {studios.find((s) => s.k === m.studio)?.short || m.studio} ·{" "}
                      {dLabel(m.movedOn)} · {m.who}
                      {m.balanceAfter !== null ? ` · now ${m.balanceAfter}` : ""}
                    </div>
                    {(m.note || m.reference) && (
                      <div className="studio-eyebrow">
                        {[m.note, m.reference].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </div>
                  <span className={`mono ${m.qty > 0 ? "up" : "down"}`}>
                    {m.qty > 0 ? "+" : ""}
                    {m.qty}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminInventory;
