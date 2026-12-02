import { downloadDatabaseBackup, downloadMediaBackup, exportCsv } from "../api/adminApi";
import { useAction } from "../lib/adminUi";

const EXPORTS = [
  ["orders", "Orders", "Every online order with customer, address, totals and tracking."],
  ["bookings", "Bookings", "Every appointment with payment status, amounts paid and still due."],
  ["customers", "Customers", "Names, phone numbers and emails of clients and shoppers."],
  ["stock", "Stock levels", "Every stock line with the count at each location."],
  ["stock-movements", "Stock history", "Every sale, delivery, transfer and adjustment."],
] as const;

/** Spreadsheets for the accountant, and full backups to keep somewhere safe. */
function AdminBackup() {
  const { busy, run, Messages } = useAction();

  return (
    <div className="studio-page">
      <header className="studio-head">
        <div>
          <div className="studio-eyebrow">Owner</div>
          <h1>Backup and export</h1>
        </div>
      </header>

      <Messages />

      <div className="studio-split even">
        <div className="studio-card">
          <span className="studio-eyebrow">Spreadsheets (open in Excel)</span>
          <ul className="console-plain-list">
            {EXPORTS.map(([key, label, text]) => (
              <li key={key}>
                <span>
                  <strong>{label}</strong>
                  <div className="studio-muted">{text}</div>
                </span>
                <button className="studio-btn ghost" disabled={busy} onClick={() => run(() => exportCsv(key), `${label} downloaded.`)}>
                  Download
                </button>
              </li>
            ))}
          </ul>
          <p className="studio-muted">Products and stock can also be exported from the Products page.</p>
        </div>

        <div className="studio-card">
          <span className="studio-eyebrow">Full backups</span>
          <ul className="console-plain-list">
            <li>
              <span>
                <strong>Database</strong>
                <div className="studio-muted">Bookings, orders, customers, products, stock, website text and accounts.</div>
              </span>
              <button className="studio-btn ghost" disabled={busy} onClick={() => run(downloadDatabaseBackup, "Database backup downloaded. Keep it somewhere safe.")}>
                Download
              </button>
            </li>
            <li>
              <span>
                <strong>Pictures and videos</strong>
                <div className="studio-muted">Everything uploaded to the Media Library.</div>
              </span>
              <button className="studio-btn ghost" disabled={busy} onClick={() => run(downloadMediaBackup, "Media backup downloaded.")}>
                Download
              </button>
            </li>
          </ul>
          <p className="studio-muted">
            Backups contain customers' personal details. Store them securely and never email them. On the office computer, BACKUP.bat makes both
            backups in one go, and RESTORE.bat puts one back. On the live website, daily backups run automatically on the server (see DEPLOYMENT.md).
          </p>
        </div>
      </div>
    </div>
  );
}

export default AdminBackup;
