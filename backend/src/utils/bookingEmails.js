// Booking notifications. Sent after the booking change is committed, never
// awaited by the request that caused them, and logged to email_logs. A failed
// email never undoes or blocks a booking.

const pool = require("../config/db");
const { STUDIOS } = require("../db/salon-data");
const { sendEmail } = require("./emailService");
const { escapeHtml, formatMoney, baseEmailTemplate } = require("./emailTemplates");
const { t12, dParts } = require("./schedule");
const { siteUrl } = require("./stripe");

const WD = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const longDate = (date) => {
  const d = dParts(date);
  return `${WD[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`;
};

const SUBJECTS = {
  received: "Booking request received",
  confirmed: "Your appointment is confirmed",
  declined: "We could not confirm your booking",
  cancelled: "Your appointment has been cancelled",
  moved: "Your appointment has moved",
  deposit_paid: "Deposit received",
};

const INTRO = {
  received:
    "Thanks for booking with us. The studio will confirm your request shortly, usually within the hour during opening times.",
  confirmed: "Your appointment is confirmed. We look forward to seeing you.",
  declined:
    "Unfortunately the studio could not take this booking. Please choose another time online or call us and we will find you a spot.",
  cancelled: "Your appointment has been cancelled.",
  moved: "Your appointment has a new time. The details are below.",
  deposit_paid: "We have received your deposit. It comes off your final bill on the day.",
};

function bookingTemplate(kind, booking) {
  const studio = STUDIOS.find((s) => s.k === booking.studio);
  const manageUrl = `${siteUrl()}/manage?ref=${encodeURIComponent(booking.ref)}`;
  const items = (booking.items || [])
    .map((item) => `${escapeHtml(item.title)} (${item.dur} min)`)
    .join("<br/>");

  const rows = [
    ["Reference", `<strong>${escapeHtml(booking.ref)}</strong>`],
    ["Treatment", items || "Appointment"],
    ["When", `${longDate(booking.date)} at ${t12(booking.time)}`],
    ["Studio", studio ? `${escapeHtml(studio.name)}<br/>${escapeHtml(studio.address)}` : ""],
    ["Total", `${formatMoney(booking.price)} AUD`],
  ]
    .map(
      ([k, v]) => `
        <tr>
          <td style="padding:8px 10px; color:#75656b; vertical-align:top;">${k}</td>
          <td style="padding:8px 10px;">${v}</td>
        </tr>`
    )
    .join("");

  const content = `
    <table style="width:100%; border-collapse:collapse; margin-top:12px;">${rows}</table>
    ${
      kind === "cancelled" || kind === "declined"
        ? ""
        : `<p style="margin-top:18px;">Show your reference or QR pass at reception. To move or cancel, visit
           <a href="${escapeHtml(manageUrl)}">${escapeHtml(manageUrl)}</a>.</p>`
    }
  `;

  return {
    subject: `${SUBJECTS[kind]} - ${booking.ref}`,
    html: baseEmailTemplate({
      title: SUBJECTS[kind],
      message: `Hello ${escapeHtml(String(booking.name || "").split(" ")[0] || "there")}, ${INTRO[kind]}`,
      content,
    }),
  };
}

async function logEmail({ bookingRef, emailType, toEmail, subject, status, providerMessageId, errorMessage }) {
  await pool
    .query(
      `
      INSERT INTO email_logs (booking_ref, email_type, to_email, subject, status, provider_message_id, error_message)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [bookingRef, emailType, toEmail, subject, status, providerMessageId || null, errorMessage || null]
    )
    .catch((error) => console.error("Email log write failed:", error.message));
}

/** Fire-and-forget: the caller does not wait for, or fail on, the email. */
function notifyBooking(kind, booking) {
  if (!booking?.email || !SUBJECTS[kind]) return;

  const email = bookingTemplate(kind, booking);

  sendEmail({ to: booking.email, subject: email.subject, html: email.html })
    .then((result) => {
      if (result?.skipped) return;
      return logEmail({
        bookingRef: booking.ref,
        emailType: `booking_${kind}`,
        toEmail: booking.email,
        subject: email.subject,
        status: "sent",
        providerMessageId: result?.id || result?.data?.id,
      });
    })
    .catch((error) => {
      console.error(`Booking email (${kind}) failed:`, error.message);
      return logEmail({
        bookingRef: booking.ref,
        emailType: `booking_${kind}`,
        toEmail: booking.email,
        subject: email.subject,
        status: "failed",
        errorMessage: error.message,
      });
    });
}

module.exports = { notifyBooking, bookingTemplate };
