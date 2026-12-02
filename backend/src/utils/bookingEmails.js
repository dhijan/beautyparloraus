// Booking notifications. Sent after the booking change is committed, never
// awaited by the request that caused them, and logged to email_logs. A failed
// email never undoes or blocks a booking or a payment.

const pool = require("../config/db");
const { studioByKey } = require("../services/locationService");
const { sendEmail } = require("./emailService");
const { escapeHtml, formatMoney, baseEmailTemplate, table, button } = require("./emailTemplates");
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
  paid_full: "Booking confirmed and paid in full",
  deposit_paid: "Booking confirmed: deposit received",
  declined: "We could not confirm your booking",
  cancelled: "Your appointment has been cancelled",
  moved: "Your appointment has been rescheduled",
  refunded: "Your booking refund",
  slot_lost: "Your payment has been refunded",
  payment_failed: "Your booking payment did not go through",
};

const INTRO = {
  received:
    "Thanks for booking with us. The studio will confirm your request shortly, usually within the hour during opening times.",
  confirmed: "Your appointment is confirmed. We look forward to seeing you.",
  paid_full: "Your appointment is confirmed and fully paid. There is nothing more to pay on the day.",
  deposit_paid: "Your appointment is confirmed. We have received your deposit; the rest is paid at the studio.",
  declined:
    "Unfortunately the studio could not take this booking. Please choose another time online or call us and we will find you a spot.",
  cancelled: "Your appointment has been cancelled.",
  moved: "Your appointment has a new time. The details are below.",
  refunded: "We have refunded money for your booking.",
  slot_lost:
    "Your payment came through after your reserved time had been released, and the time was taken by someone else. We have refunded you in full. Please book another time.",
  payment_failed: "Your payment did not go through, so the time we were holding has been released. You are welcome to book again.",
};

function paymentRows(booking) {
  const rows = [["Total", `${formatMoney(booking.price)} AUD`]];
  if (booking.amountPaid > 0) rows.push(["Paid", formatMoney(booking.amountPaid)]);
  if (booking.amountRefunded > 0) rows.push(["Refunded", formatMoney(booking.amountRefunded)]);
  const live = ["pending", "confirmed"].includes(booking.status);
  if (live) rows.push(["To pay at the studio", `<strong>${formatMoney(booking.balanceDue)}</strong>`]);
  return rows;
}

function bookingTemplate(kind, booking, extra = {}) {
  const studio = studioByKey(booking.studio);
  const manageUrl = `${siteUrl()}/manage?ref=${encodeURIComponent(booking.ref)}`;
  const items = (booking.items || [])
    .map((item) => `${escapeHtml(item.title)} (${item.dur} min)`)
    .join("<br/>");

  let intro = INTRO[kind];
  if (kind === "cancelled" && extra.refundCents > 0) {
    intro += ` We have refunded ${formatMoney(extra.refundCents / 100)} to your original payment method; it usually appears within 5 to 10 business days.`;
  } else if (kind === "cancelled" && extra.forfeitedCents > 0) {
    intro += ` Because the cancellation was inside our cancellation window, ${formatMoney(extra.forfeitedCents / 100)} paid online is not refundable, as set out in our cancellation policy.`;
  }

  const rows = [
    ["Reference", `<strong>${escapeHtml(booking.ref)}</strong>`],
    ["Treatment", items || "Appointment"],
    ["When", `${longDate(booking.date)} at ${t12(booking.time)}`],
    ["Studio", studio ? `${escapeHtml(studio.name)}<br/>${escapeHtml(studio.address)}` : ""],
    ...paymentRows(booking),
  ];

  const showManage = !["cancelled", "declined", "slot_lost", "payment_failed"].includes(kind);

  return {
    subject: `${SUBJECTS[kind]} - ${booking.ref}`,
    html: baseEmailTemplate({
      title: SUBJECTS[kind],
      message: `Hello ${escapeHtml(String(booking.name || "").split(" ")[0] || "there")}, ${escapeHtml(intro)}`,
      content: `${table(rows)}${
        showManage
          ? `<p style="margin-top:18px;font-size:14px;">Show your reference or QR pass at reception. To reschedule or cancel, use Manage booking.</p>${button(manageUrl, "Manage booking")}`
          : button(`${siteUrl()}/book`, "Book another time")
      }`,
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
function notifyBooking(kind, booking, extra = {}) {
  if (!booking?.email || !SUBJECTS[kind]) return;

  let email;
  try {
    email = bookingTemplate(kind, booking, extra);
  } catch (error) {
    console.error(`Booking email (${kind}) could not be built:`, error.message);
    return;
  }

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

module.exports = { notifyBooking, bookingTemplate, SUBJECTS };
