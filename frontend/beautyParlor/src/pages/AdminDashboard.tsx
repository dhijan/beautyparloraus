import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { getDashboard } from "../api/adminApi";
import type { DashboardData } from "../api/adminApi";
import { getAdminSession } from "../api/adminAuthApi";
import { PAYMENT_LABEL, STATUS_LABEL, dLabel, t12 } from "../lib/booking";
import { aud, useAction } from "../lib/adminUi";

const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const RANGES = [
  ["today", "Today"],
  ["month", "This month"],
  ["30", "Last 30 days"],
] as const;

function rangeFor(key: string) {
  const t = today();
  if (key === "today") return [t, t];
  if (key === "month") return [`${t.slice(0, 8)}01`, t];
  const d = new Date(`${t}T12:00:00`);
  d.setDate(d.getDate() - 29);
  return [d.toISOString().slice(0, 10), t];
}

/** The admin home page: today's appointments, takings, orders and stock alerts. */
function AdminDashboard() {
  const session = getAdminSession();
  const [range, setRange] = useState<string>("month");
  const [data, setData] = useState<DashboardData | null>(null);
  const { Messages, setError } = useAction();

  useEffect(() => {
    const [from, to] = rangeFor(range);
    getDashboard(from, to)
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [range, setError]);

  const m = data?.money;

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">
            {data?.scope && data.scope !== "all" ? `Your location: ${data.branches[0]?.name || data.scope}` : "All locations"}
          </div>
          <h1>Good to see you{session?.name ? `, ${session.name.split(" ")[0]}` : ""}</h1>
        </div>
        {m && (
          <div className="studio-pills">
            {RANGES.map(([k, label]) => (
              <button key={k} className={range === k ? "active" : ""} onClick={() => setRange(k)}>
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      <Messages />

      {!data ? (
        <p className="studio-muted">Loading the dashboard…</p>
      ) : (
        <>
          <div className="studio-kpis">
            <Link className="studio-kpi console-kpi-link" to="/admin/diary">
              <span className="studio-eyebrow">Today&apos;s appointments</span>
              <div className="studio-kpi-value">
                <strong className="console-kpi">{data.todayAppointments.length}</strong>
              </div>
            </Link>
            <Link className="studio-kpi console-kpi-link" to="/admin/bookings">
              <span className="studio-eyebrow">Next 7 days</span>
              <div className="studio-kpi-value">
                <strong className="console-kpi">{data.upcoming.length}</strong>
              </div>
            </Link>
            {m && (
              <>
                <div className="studio-kpi">
                  <span className="studio-eyebrow">Total takings</span>
                  <div className="studio-kpi-value">
                    <strong className="console-kpi">{aud(m.totalSales)}</strong>
                  </div>
                </div>
                <div className="studio-kpi">
                  <span className="studio-eyebrow">Online product sales</span>
                  <div className="studio-kpi-value">
                    <strong className="console-kpi">{aud(m.onlineSales)}</strong>
                  </div>
                  <span className="studio-muted">{m.onlineOrders} orders</span>
                </div>
                <div className="studio-kpi">
                  <span className="studio-eyebrow">In-store product sales</span>
                  <div className="studio-kpi-value">
                    <strong className="console-kpi">{aud(m.inStoreSales)}</strong>
                  </div>
                  <span className="studio-muted">{m.inStoreUnits} units</span>
                </div>
                <div className="studio-kpi">
                  <span className="studio-eyebrow">Booking deposits received</span>
                  <div className="studio-kpi-value">
                    <strong className="console-kpi">{aud(m.depositsReceived)}</strong>
                  </div>
                  <span className="studio-muted">plus {aud(m.fullPaymentsOnline)} paid in full online</span>
                </div>
                <Link className="studio-kpi console-kpi-link" to="/admin/bookings?payment=balance_due">
                  <span className="studio-eyebrow">Still to collect at the studio</span>
                  <div className="studio-kpi-value">
                    <strong className="console-kpi">{aud(m.outstandingAmount)}</strong>
                  </div>
                  <span className="studio-muted">{m.outstandingCount} upcoming appointments</span>
                </Link>
              </>
            )}
            {data.role !== "staff" && (
              <Link className="studio-kpi console-kpi-link" to="/admin/orders">
                <span className="studio-eyebrow">Orders to pack or send</span>
                <div className="studio-kpi-value">
                  <strong className="console-kpi">{data.pendingOrders}</strong>
                </div>
              </Link>
            )}
            <Link className="studio-kpi console-kpi-link" to="/admin/inventory?tab=low">
              <span className="studio-eyebrow">Stock alerts</span>
              <div className="studio-kpi-value">
                <strong className="console-kpi">{data.outOfStockCount}</strong>
                <span className="studio-muted">out</span>
                <strong className="console-kpi">{data.lowStockCount}</strong>
                <span className="studio-muted">low</span>
              </div>
            </Link>
          </div>

          <div className="studio-split even">
            <div className="studio-card">
              <div className="studio-card-head">
                <span className="studio-eyebrow">Today · {dLabel(data.today)}</span>
                <Link to="/admin/diary" className="studio-muted">
                  Open calendar →
                </Link>
              </div>
              {data.todayAppointments.length === 0 ? (
                <p className="studio-muted">No appointments today.</p>
              ) : (
                <table className="console-table full">
                  <tbody>
                    {data.todayAppointments.map((a) => (
                      <tr key={a.ref}>
                        <td className="mono">{t12(a.time)}</td>
                        <td>
                          <strong>{a.name}</strong>
                          <div className="studio-muted">
                            {a.title} · {a.staff}
                            {data.scope === "all" ? ` · ${a.studioName}` : ""}
                          </div>
                        </td>
                        <td>
                          <span className={`studio-badge ${a.status}`}>{STATUS_LABEL[a.status as keyof typeof STATUS_LABEL] || a.status}</span>
                        </td>
                        <td>
                          <span className={`console-pay ${a.paymentStatus}`}>{PAYMENT_LABEL[a.paymentStatus]}</span>
                          {a.balanceDue ? <div className="studio-muted">{aud(a.balanceDue)} due</div> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="studio-card">
              <div className="studio-card-head">
                <span className="studio-eyebrow">Coming up</span>
                <Link to="/admin/bookings" className="studio-muted">
                  All bookings →
                </Link>
              </div>
              {data.upcoming.length === 0 ? (
                <p className="studio-muted">Nothing booked in the next week yet.</p>
              ) : (
                <table className="console-table full">
                  <tbody>
                    {data.upcoming.map((a) => (
                      <tr key={a.ref}>
                        <td className="mono">
                          {dLabel(a.date)} {t12(a.time)}
                        </td>
                        <td>
                          <strong>{a.name}</strong>
                          <div className="studio-muted">
                            {a.title} · {a.studioName}
                          </div>
                        </td>
                        <td>
                          <span className={`console-pay ${a.paymentStatus}`}>{PAYMENT_LABEL[a.paymentStatus]}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="studio-split even">
            <div className="studio-card">
              <div className="studio-card-head">
                <span className="studio-eyebrow">Stock needing attention</span>
                <Link to="/admin/inventory" className="studio-muted">
                  Inventory →
                </Link>
              </div>
              {data.outOfStock.length + data.lowStock.length === 0 ? (
                <p className="studio-muted">Everything is above its low-stock level.</p>
              ) : (
                <table className="console-table full">
                  <tbody>
                    {[...data.outOfStock, ...data.lowStock].slice(0, 12).map((s) => (
                      <tr key={`${s.id}-${s.studio}`}>
                        <td>
                          <strong>{s.name}</strong>
                          <div className="studio-muted">
                            {s.cat === "Retail" ? "Retail" : "Salon use"} · {s.studioName}
                          </div>
                        </td>
                        <td className="num">
                          {s.qty === 0 ? <span className="studio-badge cancelled">Out of stock</span> : <span className="studio-badge pending">{s.qty} left</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="studio-card">
              <span className="studio-eyebrow">By location</span>
              <table className="console-table full">
                <thead>
                  <tr>
                    <th>Location</th>
                    <th className="num">Bookings</th>
                    {m && <th className="num">Services completed</th>}
                    {m && <th className="num">Online sales</th>}
                    {m && <th className="num">In-store sales</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.branches.map((b) => (
                    <tr key={b.key}>
                      <td>{b.name}</td>
                      <td className="num">{b.bookings}</td>
                      {m && <td className="num">{aud(b.serviceRevenue)}</td>}
                      {m && <td className="num">{aud(b.onlineSales)}</td>}
                      {m && <td className="num">{aud(b.inStoreSales)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              {m && <p className="studio-muted">Online orders are counted at the location that sends them ({data.onlineLocation} for deliveries).</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default AdminDashboard;
