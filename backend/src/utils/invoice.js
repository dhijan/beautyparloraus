// Printable receipt / tax invoice for a paid online order.
//
// When the owner turns on GST in Shop settings, the page is titled
// "Tax invoice" and shows what the ATO requires for a sale under $1,000:
// the seller's identity and ABN, the date of issue, what was sold with
// quantity and price, the GST amount, and that prices include GST.
// Orders taken while GST was off are issued as plain receipts.

const { STUDIOS } = require("../db/salon-data");
const { escapeHtml, formatMoney, totalsRows } = require("./emailTemplates");
const { formatAbn } = require("../services/shopService");

function invoiceHtml(order, settings) {
  const isTaxInvoice = order.gstRegistered && settings.abn;
  const title = isTaxInvoice ? "Tax invoice" : "Receipt";
  const issued = new Date(order.paidAt || order.createdAt).toLocaleDateString("en-AU", {
    timeZone: "Australia/Sydney",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const studio = STUDIOS.find((s) => s.k === order.pickupStudio);
  const customer = [order.customer.firstName, order.customer.lastName].filter(Boolean).join(" ");

  const items = order.items
    .map(
      (item) => `
      <tr>
        <td>${escapeHtml(item.name)}${isTaxInvoice ? " <span class=\"muted\">(taxable)</span>" : ""}</td>
        <td class="num">${item.qty}</td>
        <td class="num">${formatMoney(item.price)}</td>
        <td class="num">${formatMoney(item.price * item.qty)}</td>
      </tr>`
    )
    .join("");

  const totals = totalsRows(order)
    .map(([k, v]) => `<tr><td colspan="3" class="num">${k}</td><td class="num">${v}</td></tr>`)
    .join("");

  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} ${escapeHtml(order.orderNumber)} - ${escapeHtml(settings.businessName)}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; color: #17140f; background: #f4f2ed; margin: 0; padding: 24px; }
  main { max-width: 760px; margin: 0 auto; background: #fff; padding: 32px; border-radius: 12px; }
  h1 { margin: 0 0 4px; font-size: 26px; }
  .muted { color: #75656b; font-size: 13px; }
  .grid { display: flex; flex-wrap: wrap; gap: 24px; justify-content: space-between; margin: 24px 0; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: 8px 6px; border-bottom: 1px solid #eee; text-align: left; vertical-align: top; }
  .num { text-align: right; white-space: nowrap; }
  .print { margin-top: 24px; }
  @media print { body { background: #fff; padding: 0; } main { padding: 0; } .print { display: none; } }
</style>
</head>
<body>
<main>
  <h1>${title}</h1>
  <div class="muted">${isTaxInvoice ? "Prices include GST" : "Prices in Australian dollars"}</div>

  <div class="grid">
    <div>
      <strong>${escapeHtml(settings.businessName)}</strong><br>
      ${settings.abn ? `ABN ${escapeHtml(formatAbn(settings.abn))}<br>` : ""}
      ${escapeHtml(settings.businessAddress || "").replace(/\n/g, "<br>")}
    </div>
    <div>
      <strong>${isTaxInvoice ? "Invoice" : "Receipt"} no.</strong> ${escapeHtml(order.orderNumber)}<br>
      <strong>Date issued</strong> ${escapeHtml(issued)}<br>
      ${customer ? `<strong>Customer</strong> ${escapeHtml(customer)}<br>` : ""}
      ${order.customer.email ? `${escapeHtml(order.customer.email)}<br>` : ""}
      <strong>${order.fulfilment === "pickup" ? "Pick-up" : "Delivery"}</strong>
      ${escapeHtml(
        order.fulfilment === "pickup"
          ? studio?.name || "Studio"
          : [order.customer.address, order.customer.city, order.customer.postcode].filter(Boolean).join(", ")
      )}
    </div>
  </div>

  <table>
    <thead>
      <tr><th>Item</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr>
    </thead>
    <tbody>${items}</tbody>
    <tfoot>${totals}</tfoot>
  </table>

  ${
    order.amountRefunded > 0
      ? `<p class="muted">Refunded: ${formatMoney(order.amountRefunded)}</p>`
      : ""
  }
  <p class="muted">Paid by card through Stripe. Order ${escapeHtml(order.orderNumber)}.</p>

  <p class="print muted">To keep a copy, use your browser's Print option and choose "Save as PDF".</p>
</main>
</body>
</html>`;
}

module.exports = { invoiceHtml };
