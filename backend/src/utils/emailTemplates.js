// Branded email templates for orders, bookings and accounts.
//
// Customer-supplied text (names, addresses, product names) is escaped before
// it goes into HTML, so an order or booking cannot inject markup into email.
// Colours follow the website: ink #17140f, cream #f4f2ed, brass #cba37c.

const formatAbn = (abn) => {
  const d = String(abn || "").replace(/\s/g, "");
  return d.length === 11 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : d;
};

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMoney(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

const STATUS_LABELS = {
  awaiting_payment: "Awaiting payment",
  payment_received: "Payment received",
  payment_review: "Payment under review",
  processing: "Processing",
  packed: "Packed",
  shipped: "Shipped",
  delivered: "Delivered",
  ready_for_pickup: "Ready for pick-up",
  collected: "Collected",
  cancelled: "Cancelled",
  refunded: "Refunded",
  expired: "Expired",
  payment_failed: "Payment failed",
};

function formatStatus(status) {
  return STATUS_LABELS[status] || String(status || "").replace(/_/g, " ");
}

const BUSINESS = () => process.env.EMAIL_BUSINESS_NAME || "Brow Beauty Hub";

function button(href, label) {
  return `<p style="margin:24px 0 0;"><a href="${escapeHtml(href)}"
    style="display:inline-block;background:#17140f;color:#f4f2ed;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:14px;">${escapeHtml(label)}</a></p>`;
}

function baseEmailTemplate({ title, message, content }) {
  return `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;background:#eae7e0;">
  <div style="font-family:Arial,Helvetica,sans-serif;background:#eae7e0;padding:28px 12px;">
    <div style="max-width:640px;margin:auto;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #ded8ce;">
      <div style="background:#17140f;color:#f4f2ed;padding:24px 28px;">
        <div style="font-family:Georgia,serif;font-size:26px;letter-spacing:0.01em;">${escapeHtml(BUSINESS())}</div>
        <div style="margin-top:6px;color:#cba37c;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;">${title}</div>
      </div>
      <div style="padding:28px;color:#17140f;">
        <p style="font-size:16px;line-height:1.65;margin:0;">${message}</p>
        ${content || ""}
        <p style="margin-top:28px;font-size:14px;color:#6b6259;line-height:1.6;">
          Thank you,<br/>The ${escapeHtml(BUSINESS())} team
        </p>
      </div>
      <div style="background:#f4f2ed;padding:16px 28px;font-size:12px;color:#6b6259;">
        Precision brows. Flawless results. · Sydney
      </div>
    </div>
  </div>
</body></html>`;
}

function table(rows) {
  return `<table style="width:100%;border-collapse:collapse;margin-top:14px;font-size:14px;">${rows
    .map(
      ([k, v]) => `<tr>
        <td style="padding:8px 10px;color:#6b6259;vertical-align:top;width:38%;border-bottom:1px solid #f0ece5;">${k}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #f0ece5;">${v}</td>
      </tr>`
    )
    .join("")}</table>`;
}

function orderItemsHtml(items = []) {
  return items
    .map(
      (item) => `
        <tr>
          <td style="padding:10px;border-bottom:1px solid #f0ece5;">${escapeHtml(item.name)}</td>
          <td style="padding:10px;border-bottom:1px solid #f0ece5;text-align:center;">${escapeHtml(item.qty)}</td>
          <td style="padding:10px;border-bottom:1px solid #f0ece5;text-align:right;">${formatMoney(Number(item.price) * Number(item.qty))}</td>
        </tr>`
    )
    .join("");
}

/** Subtotal, discount, delivery, total and GST rows shared by emails and invoices. */
function totalsRows(order) {
  const rows = [["Subtotal", formatMoney(order.subtotal)]];
  if (order.discountAmount > 0) {
    rows.push([
      `Discount${order.discountCode ? ` (${escapeHtml(order.discountCode)})` : ""}`,
      `-${formatMoney(order.discountAmount)}`,
    ]);
  }
  if (order.fulfilment === "delivery") {
    const label = order.shippingMethod === "express" ? "Express delivery" : "Delivery";
    rows.push([label, order.deliveryFee > 0 ? formatMoney(order.deliveryFee) : "Free"]);
  } else {
    rows.push(["Studio pick-up", "Free"]);
  }
  rows.push([`<strong>Total (AUD)</strong>`, `<strong>${formatMoney(order.total)}</strong>`]);
  if (order.gstRegistered) {
    rows.push(["Includes GST of", formatMoney(order.gstAmount)]);
  }
  return rows;
}

function totalsHtml(order) {
  return `
    <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:14px;">
      ${totalsRows(order)
        .map(
          ([k, v]) => `
        <tr>
          <td style="padding:6px 10px;text-align:right;">${k}</td>
          <td style="padding:6px 10px;text-align:right;width:120px;">${v}</td>
        </tr>`
        )
        .join("")}
    </table>`;
}

/** One line for a delivery address. */
function addressLine(order) {
  const a = order.deliveryAddress;
  if (a) {
    return [a.unit ? `${a.unit}/${a.street}` : a.street, a.suburb, `${a.state} ${a.postcode}`.trim(), a.country]
      .filter(Boolean)
      .join(", ");
  }
  return [order.customer.address, order.customer.city, order.customer.postcode].filter(Boolean).join(", ");
}

function fulfilmentHtml(order) {
  if (order.fulfilment === "pickup") {
    return `<p style="margin-top:18px;">Collect from: <strong>${escapeHtml(order.pickupStudioName || "your chosen studio")}</strong>.
      We will email you when it is ready${order.shippingEta ? ` (${escapeHtml(order.shippingEta.toLowerCase())})` : ""}.</p>`;
  }
  return `<p style="margin-top:18px;">Delivering to: ${escapeHtml(addressLine(order))}${
    order.shippingEta ? `<br/><span style="color:#6b6259;">Estimated delivery: ${escapeHtml(order.shippingEta)}</span>` : ""
  }</p>`;
}

function orderReceivedTemplate(order, { settings, invoiceUrl } = {}) {
  const message = `Hello ${escapeHtml(order.customer.firstName)}, thank you for your order. Payment has been received
    and your order reference is <strong>${escapeHtml(order.orderNumber)}</strong>.`;

  const content = `
    <h2 style="font-size:18px;font-family:Georgia,serif;font-weight:normal;margin:26px 0 0;">Order summary</h2>
    <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:14px;">
      <thead>
        <tr style="background:#f4f2ed;">
          <th style="padding:10px;text-align:left;">Product</th>
          <th style="padding:10px;text-align:center;">Qty</th>
          <th style="padding:10px;text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>${orderItemsHtml(order.items)}</tbody>
    </table>
    ${totalsHtml(order)}
    ${fulfilmentHtml(order)}
    ${invoiceUrl ? button(invoiceUrl, order.gstRegistered ? "View your tax invoice" : "View your receipt") : ""}
    ${
      settings && settings.businessName
        ? `<p style="font-size:12px;color:#6b6259;margin-top:18px;">${escapeHtml(settings.businessName)}${
            settings.abn ? ` · ABN ${escapeHtml(formatAbn(settings.abn))}` : ""
          }</p>`
        : ""
    }
  `;

  return {
    subject: `Order confirmed - ${order.orderNumber}`,
    html: baseEmailTemplate({ title: "Order confirmation", message, content }),
  };
}

function orderRefundTemplate(order) {
  const full = order.paymentStatus === "refunded";
  const message = `Hello ${escapeHtml(order.customer.firstName)}, we have refunded
    <strong>${formatMoney(order.amountRefunded)}</strong> for order
    <strong>${escapeHtml(order.orderNumber)}</strong>${full ? "" : " (part of the order)"}.`;

  return {
    subject: `Refund processed - ${order.orderNumber}`,
    html: baseEmailTemplate({
      title: "Refund confirmation",
      message,
      content: `<p style="margin-top:16px;">Refunds go back to the original payment method and usually appear within 5 to 10 business days, depending on your bank.</p>`,
    }),
  };
}

const STATUS_COPY = {
  payment_received: "We have received your payment and will start preparing your order.",
  processing: "We are preparing your order.",
  packed: "Your order is packed and will be on its way soon.",
  shipped: "Good news: your order is on its way.",
  delivered: "Your order has been delivered. We hope you love it.",
  ready_for_pickup: "Your order is ready to collect. Please bring your order number.",
  collected: "Your order has been collected. Thank you for shopping with us.",
  cancelled: "Your order has been cancelled. If you paid, any refund is emailed separately.",
  refunded: "Your order has been refunded.",
};

function orderStatusTemplate(order) {
  const status = formatStatus(order.status);
  const message = `Hello ${escapeHtml(order.customer.firstName)}, ${escapeHtml(
    STATUS_COPY[order.status] || `your order is now ${status.toLowerCase()}.`
  )}`;

  const rows = [
    ["Order", `<strong>${escapeHtml(order.orderNumber)}</strong>`],
    ["Status", `<strong>${escapeHtml(status)}</strong>`],
  ];
  if (order.status === "shipped" || order.trackingNumber) {
    if (order.courier) rows.push(["Courier", escapeHtml(order.courier)]);
    if (order.trackingNumber) rows.push(["Tracking number", `<strong>${escapeHtml(order.trackingNumber)}</strong>`]);
  }
  if (order.fulfilment === "pickup") {
    rows.push(["Pick-up from", escapeHtml(order.pickupStudioName || "")]);
  } else {
    rows.push(["Delivering to", escapeHtml(addressLine(order))]);
  }

  return {
    subject: `${status} - order ${order.orderNumber}`,
    html: baseEmailTemplate({
      title: `Order ${status.toLowerCase()}`,
      message,
      content: `${table(rows)}${order.trackingUrl ? button(order.trackingUrl, "Track your parcel") : ""}`,
    }),
  };
}

function passwordResetTemplate({ name, link, minutes }) {
  return {
    subject: `Reset your ${BUSINESS()} admin password`,
    html: baseEmailTemplate({
      title: "Password reset",
      message: `Hello ${escapeHtml(name)}, someone asked to reset the password for your admin account. If that was you, use the button below.`,
      content: `${button(link, "Choose a new password")}
        <p style="margin-top:18px;font-size:13px;color:#6b6259;">The link works once and expires in ${minutes} minutes.
        If you did not ask for this, ignore this email; your password stays the same.</p>`,
    }),
  };
}

module.exports = {
  escapeHtml,
  totalsRows,
  formatMoney,
  formatStatus,
  STATUS_LABELS,
  baseEmailTemplate,
  table,
  button,
  addressLine,
  orderReceivedTemplate,
  orderRefundTemplate,
  orderStatusTemplate,
  passwordResetTemplate,
};
