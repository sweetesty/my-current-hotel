import "server-only";

import type { EmailMessage } from "./send";

/**
 * Email templates.
 *
 * Plain functions returning HTML and text, not a component library. Email
 * clients support roughly 2003-era HTML — no flexbox, no grid, inline styles
 * only, tables for layout in the worst of them. A React renderer would fight
 * that rather than help.
 *
 * Every template ships BOTH html and text. A text part is not optional: some
 * clients prefer it, spam filters weight its absence, and a booking
 * confirmation that arrives blank is worse than one that arrives plain.
 */

const BRAND = "My Current Hotel";

function siteUrl(path = "") {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? "https://mycurrenthotel.com";
  return `${base}${path}`;
}

/**
 * Shared shell.
 *
 * Inline styles only — Gmail strips <style> blocks. Max width 600px because
 * that is what the narrowest desktop preview pane shows without scrolling.
 */
function layout(heading: string, body: string, cta?: { label: string; href: string }) {
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:#f5f6f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6f5;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;">
        <tr><td style="padding:28px 32px 8px;">
          <p style="margin:0;font-size:15px;font-weight:600;color:#1d5c42;">${BRAND}</p>
        </td></tr>
        <tr><td style="padding:8px 32px 0;">
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#12211b;">${heading}</h1>
        </td></tr>
        <tr><td style="padding:0 32px 8px;font-size:15px;line-height:1.6;color:#41504a;">
          ${body}
        </td></tr>
        ${
          cta
            ? `<tr><td style="padding:16px 32px 8px;">
                 <a href="${cta.href}" style="display:inline-block;background:#1d5c42;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:999px;font-size:15px;font-weight:600;">${cta.label}</a>
               </td></tr>`
            : ""
        }
        <tr><td style="padding:24px 32px 28px;border-top:1px solid #e6e9e7;margin-top:16px;">
          <p style="margin:0;font-size:13px;line-height:1.5;color:#73827b;">
            ${BRAND} · <a href="${siteUrl("/help/contact")}" style="color:#1d5c42;">Contact support</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/* --------------------------------------------------------------- types --- */

export type BookingEmailData = {
  guestName: string;
  guestEmail: string;
  bookingRef: string;
  propertyTitle: string;
  city: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number;
  totalFormatted: string;
  hostName?: string;
};

/* ----------------------------------------------------------- templates --- */

/**
 * Booking confirmed.
 *
 * Leads with the REFERENCE, not a greeting. This is the email someone opens
 * at an airport gate looking for one number, and burying it under a welcome
 * paragraph makes them scroll on a phone with one hand.
 */
export function bookingConfirmed(data: BookingEmailData): EmailMessage {
  const dates = `${data.checkIn} to ${data.checkOut}`;

  const body = `
    <p style="margin:0 0 16px;">Your stay is confirmed, ${escapeHtml(data.guestName)}.</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:15px;color:#12211b;border-collapse:collapse;">
      <tr><td style="padding:6px 0;color:#73827b;">Reference</td><td style="padding:6px 0;font-weight:600;text-align:right;">${escapeHtml(data.bookingRef)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Property</td><td style="padding:6px 0;text-align:right;">${escapeHtml(data.propertyTitle)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Where</td><td style="padding:6px 0;text-align:right;">${escapeHtml(data.city)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Dates</td><td style="padding:6px 0;text-align:right;">${escapeHtml(dates)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Nights</td><td style="padding:6px 0;text-align:right;">${data.nights}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Guests</td><td style="padding:6px 0;text-align:right;">${data.guests}</td></tr>
      <tr><td style="padding:10px 0 6px;border-top:1px solid #e6e9e7;font-weight:600;">Total paid</td><td style="padding:10px 0 6px;border-top:1px solid #e6e9e7;font-weight:600;text-align:right;">${escapeHtml(data.totalFormatted)}</td></tr>
    </table>
    <p style="margin:18px 0 0;font-size:14px;color:#73827b;">
      The exact address${data.hostName ? ` and ${escapeHtml(data.hostName)}'s contact details` : ""} are on your trip page.
    </p>`;

  const text = [
    `Your stay is confirmed, ${data.guestName}.`,
    ``,
    `Reference: ${data.bookingRef}`,
    `Property:  ${data.propertyTitle}`,
    `Where:     ${data.city}`,
    `Dates:     ${dates} (${data.nights} nights)`,
    `Guests:    ${data.guests}`,
    `Total:     ${data.totalFormatted}`,
    ``,
    `View your trip: ${siteUrl(`/trips/${data.bookingRef}`)}`,
  ].join("\n");

  return {
    to: data.guestEmail,
    subject: `Booking confirmed — ${data.bookingRef}`,
    html: layout("Your stay is confirmed", body, {
      label: "View your trip",
      href: siteUrl(`/trips/${data.bookingRef}`),
    }),
    text,
  };
}

/** A new confirmed reservation, for the host. */
export function hostNewBooking(
  data: BookingEmailData & { hostEmail: string },
): EmailMessage {
  const body = `
    <p style="margin:0 0 16px;">You have a new confirmed booking.</p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:15px;color:#12211b;">
      <tr><td style="padding:6px 0;color:#73827b;">Reference</td><td style="padding:6px 0;font-weight:600;text-align:right;">${escapeHtml(data.bookingRef)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Property</td><td style="padding:6px 0;text-align:right;">${escapeHtml(data.propertyTitle)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Guest</td><td style="padding:6px 0;text-align:right;">${escapeHtml(data.guestName)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Dates</td><td style="padding:6px 0;text-align:right;">${escapeHtml(data.checkIn)} to ${escapeHtml(data.checkOut)}</td></tr>
    </table>
    <p style="margin:18px 0 0;font-size:14px;color:#73827b;">
      Your payout releases 24 hours after check-in.
    </p>`;

  return {
    to: data.hostEmail,
    subject: `New booking — ${data.bookingRef}`,
    html: layout("New confirmed booking", body, {
      label: "Open reservation",
      href: siteUrl(`/host/reservations/${data.bookingRef}`),
    }),
    text: `New confirmed booking.\n\nReference: ${data.bookingRef}\nProperty: ${data.propertyTitle}\nGuest: ${data.guestName}\nDates: ${data.checkIn} to ${data.checkOut}\n\n${siteUrl(`/host/reservations/${data.bookingRef}`)}`,
  };
}

/** Fallback for any queued event without a dedicated template. */
export function genericNotification(opts: {
  to: string;
  title: string;
  body: string;
  link?: string;
}): EmailMessage {
  return {
    to: opts.to,
    subject: opts.title,
    html: layout(
      escapeHtml(opts.title),
      `<p style="margin:0;">${escapeHtml(opts.body)}</p>`,
      opts.link ? { label: "Open", href: siteUrl(opts.link) } : undefined,
    ),
    text: `${opts.title}\n\n${opts.body}${opts.link ? `\n\n${siteUrl(opts.link)}` : ""}`,
  };
}

/* ----------------------------------------------------------- escaping --- */

/**
 * Every interpolated value is escaped.
 *
 * A property title or guest name is user-controlled. Unescaped, a listing
 * called `<script>` would not execute in a mail client, but a stray `<` still
 * corrupts the layout — and the same string is one copy-paste away from a
 * context where it does execute.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
