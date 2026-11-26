const formatAbn = (abn) => {
  const d = String(abn || "").replace(/\s/g, "");
  return d.length === 11 ? `${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : d;
};

// Customer-supplied text (names, product names from Stripe) is escaped before
// it goes into HTML, so an order or booking cannot inject markup into email.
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

function formatStatus(status) {
  return String(status || "pending")
    .replace(/_/g, " ")
    .toLowerCase();
}

function orderItemsHtml(items = []) {
  return items
    .map(
      (item) => `
        <tr>
          <td style="padding: 10px; border-bottom: 1px solid #f1d6df;">
            ${escapeHtml(item.name)}
          </td>
          <td style="padding: 10px; border-bottom: 1px solid #f1d6df; text-align:center;">
            ${escapeHtml(item.qty)}
          </td>
          <td style="padding: 10px; border-bottom: 1px solid #f1d6df; text-align:right;">
            ${formatMoney(Number(item.price) * Number(item.qty))}
          </td>
        </tr>
      `
    )
    .join("");
}

function baseEmailTemplate({ title, message, content }) {
  return `
    <div style="font-family: Arial, sans-serif; background:#fff8fb; padding:30px;">
      <div style="max-width:650px; margin:auto; background:white; border-radius:18px; overflow:hidden; border:1px solid #f1d6df;">
        <div style="background:#9e4f68; color:white; padding:24px;">
          <h1 style="margin:0; font-size:24px;">Brow Beauty Hub</h1>
          <p style="margin:6px 0 0;">${title}</p>
        </div>

        <div style="padding:28px; color:#2c2026;">
          <p style="font-size:16px; line-height:1.7;">${message}</p>
          ${content || ""}

          <p style="margin-top:28px; font-size:14px; color:#75656b;">
            Thank you,<br/>
            Brow Beauty Hub Team
          </p>
        </div>
      </div>
    </div>
  `;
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
    rows.push(["Delivery", order.deliveryFee > 0 ? formatMoney(order.deliveryFee) : "Free"]);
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
    <table style="width:100%; border-collapse:collapse; margin-top:12px;">
      ${totalsRows(order)
        .map(
          ([k, v]) => `
        <tr>
          <td style="padding:6px 10px; text-align:right;">${k}</td>
          <td style="padding:6px 10px; text-align:right; width:120px;">${v}</td>
        </tr>`
        )
        .join("")}
    </table>`;
}

function orderReceivedTemplate(order, { settings, invoiceUrl } = {}) {
  const message = `
    Hello ${escapeHtml(order.customer.firstName)}, thank you. Payment for your order
    <strong>${escapeHtml(order.orderNumber)}</strong> has been received.
  `;

  const content = `
    <h2 style="font-size:18px;">Order summary</h2>

    <table style="width:100%; border-collapse:collapse; margin-top:12px;">
      <thead>
        <tr style="background:#fff0f5;">
          <th style="padding:10px; text-align:left;">Product</th>
          <th style="padding:10px; text-align:center;">Qty</th>
          <th style="padding:10px; text-align:right;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${orderItemsHtml(order.items)}
      </tbody>
    </table>

    ${totalsHtml(order)}

    ${
      order.fulfilment === "pickup"
        ? `<p style="margin-top:18px;">Collect from: <strong>${escapeHtml(order.pickupStudioName || "your chosen studio")}</strong>. We will email you when it is ready.</p>`
        : `<p style="margin-top:18px;">Delivering to: ${escapeHtml(
            [order.customer.address, order.customer.city, order.customer.postcode].filter(Boolean).join(", ")
          )}</p>`
    }

    ${
      invoiceUrl
        ? `<p style="margin-top:18px;"><a href="${escapeHtml(invoiceUrl)}">${
            order.gstRegistered ? "View or print your tax invoice" : "View or print your receipt"
          }</a></p>`
        : ""
    }

    ${
      settings && settings.businessName
        ? `<p style="font-size:12px; color:#75656b; margin-top:18px;">${escapeHtml(settings.businessName)}${
            settings.abn ? ` · ABN ${escapeHtml(formatAbn(settings.abn))}` : ""
          }</p>`
        : ""
    }
  `;

  return {
    subject: `Order confirmed - ${order.orderNumber}`,
    html: baseEmailTemplate({
      title: "Order Confirmation",
      message,
      content,
    }),
  };
}

function orderRefundTemplate(order) {
  const full = order.paymentStatus === "refunded";
  const message = `
    Hello ${escapeHtml(order.customer.firstName)}, we have refunded
    <strong>${formatMoney(order.amountRefunded)}</strong> for order
    <strong>${escapeHtml(order.orderNumber)}</strong>${full ? "" : " (part of the order)"}.
  `;

  return {
    subject: `Refund processed - ${order.orderNumber}`,
    html: baseEmailTemplate({
      title: "Refund",
      message,
      content: `<p>Refunds go back to the original payment method and usually appear within 5 to 10 business days, depending on your bank.</p>`,
    }),
  };
}

function orderStatusTemplate(order) {
  const status = formatStatus(order.status);

  const message = `
    Hello ${escapeHtml(order.customer.firstName)}, your order
    <strong>${escapeHtml(order.orderNumber)}</strong> has been updated to
    <strong>${escapeHtml(status)}</strong>.
  `;

  const content = `
    <p style="background:#fff0f5; padding:14px 18px; border-radius:12px;">
      Current status: <strong>${escapeHtml(status)}</strong>
    </p>
  `;

  return {
    subject: `Order Status Updated - ${order.orderNumber}`,
    html: baseEmailTemplate({
      title: "Order Status Update",
      message,
      content,
    }),
  };
}

module.exports = {
  escapeHtml,
  totalsRows,
  orderRefundTemplate,
  formatMoney,
  baseEmailTemplate,
  orderReceivedTemplate,
  orderStatusTemplate,
};
