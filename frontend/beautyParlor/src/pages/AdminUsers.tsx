import { useEffect, useState } from "react";
import { getAuditLog, getSecurityStatus } from "../api/adminApi";
import type { AuditEntry } from "../api/adminApi";
import AdminTeam from "./AdminTeam";
import { fmtDateTime } from "../lib/adminUi";

const ACTION_LABELS: Record<string, string> = {
  "product.create": "added a product",
  "product.update": "changed a product",
  "product.archive": "archived a product",
  "content.publish": "published website changes",
  "content.save": "saved a website draft",
  "order.status": "changed an order status",
  "order.refund": "refunded an order",
  "booking.update": "changed a booking",
  "booking.payment": "recorded a payment",
  "booking.refund": "refunded a booking",
  "user.create": "created an account",
  "user.update": "changed an account",
  "user.password_change": "changed their password",
  "auth.failed_login": "had a failed sign-in",
  "media.upload": "uploaded files",
  "media.delete": "deleted a file",
  "settings.business": "changed booking settings",
  "shop.settings": "changed shop settings",
};

/** Accounts, security status and the record of who changed what. */
function AdminUsers() {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof getSecurityStatus>> | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);

  useEffect(() => {
    getSecurityStatus().then(setStatus).catch(() => {});
    getAuditLog().then(setAudit).catch(() => {});
  }, []);

  return (
    <>
      {status?.envLoginEnabled && (
        <div className="studio-page" style={{ marginBottom: 14 }}>
          <p className="studio-error" role="alert">
            The setup sign-in from the server settings file is still switched on.
            {status.namedOwners > 0
              ? " You already have your own owner account, so ask your developer to clear ADMIN_PASSWORD and restart."
              : " Create your own owner account below first."}
          </p>
        </div>
      )}

      <AdminTeam />

      <div className="studio-page" style={{ marginTop: 14 }}>
        <div className="studio-card">
          <span className="studio-eyebrow">Recent activity (audit log)</span>
          <p className="studio-muted">
            Sessions sign out after {status?.sessionHours || "12h"}. Accounts lock for 15 minutes after 8 wrong passwords.
          </p>
          <table className="console-table full">
            <tbody>
              {audit.slice(0, 60).map((a) => (
                <tr key={a.id}>
                  <td className="mono">{fmtDateTime(a.createdAt)}</td>
                  <td>
                    <strong>{a.actor}</strong> {ACTION_LABELS[a.action] || a.action.replace(/[._]/g, " ")}
                  </td>
                  <td className="studio-muted">
                    {a.entity} {a.entityId}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export default AdminUsers;
