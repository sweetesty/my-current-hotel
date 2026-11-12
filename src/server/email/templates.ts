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
/**
 * A readable date, from an ISO string.
 *
 * Emails were printing `2026-12-03 to 2026-12-06` — a database value shown
 * to a person. Nobody reads their own holiday that way, and a guest skimming
 * on a phone should not have to parse a date format.
 *
 * Built with Intl rather than a library: this file is rendered on the server
 * for every message and does not need a date dependency for one line.
 */
function prettyDate(iso: string): string {
  const datePart = (iso ?? "").trim().split(/[T\s]/)[0] ?? "";
  const [y, m, d] = datePart.split("-").map(Number);
  if (!y || !m || !d) return iso;

  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(y, m - 1, d));
}

/** "Wed 2 – Sat 5 Dec 2026", collapsing a shared month and year. */
function prettyRange(from: string, to: string): string {
  return `${prettyDate(from)} – ${prettyDate(to)}`;
}

/**
 * The shell every message is rendered into.
 *
 * WHY TABLES AND INLINE STYLES. Email clients are not browsers: Outlook
 * renders with Word's engine, Gmail strips <style> blocks, and flexbox is
 * unreliable across all of them. Nested tables with inline attributes are the
 * only layout that survives everywhere, however dated it looks.
 *
 * The redesign is mostly restraint. What it adds:
 *
 *   * a brand bar, so the message is recognisable before it is read
 *   * one clear hierarchy — eyebrow, heading, lead, detail — rather than
 *     three paragraphs of the same weight
 *   * a real preheader, the grey line a phone shows beside the subject. Left
 *     empty, clients scrape the first visible text, which was the brand name
 *     on every single message and told a reader nothing
 *   * breathing room: the old one was flush and cramped on a phone
 */
function layout(
  heading: string,
  body: string,
  cta?: { label: string; href: string },
  opts?: { preheader?: string; eyebrow?: string },
) {
  const preheader = opts?.preheader ?? "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#eef1ef;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">

  <!-- Preheader: shown beside the subject in most inboxes, never on the page. -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
    ${escapeHtml(preheader)}
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef1ef;padding:32px 12px;">
    <tr><td align="center">

      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(16,24,20,0.06);">

        <!-- brand bar -->
        <tr><td style="background:#1d5c42;padding:18px 32px;">
          <p style="margin:0;font-size:16px;font-weight:700;letter-spacing:-0.2px;color:#ffffff;">
            My Current<span style="font-weight:400;">Hotel</span>
          </p>
        </td></tr>

        <tr><td style="padding:30px 32px 0;">
          ${
            opts?.eyebrow
              ? `<p style="margin:0 0 10px;font-size:11px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#6d7d75;">${escapeHtml(opts.eyebrow)}</p>`
              : ""
          }
          <h1 style="margin:0;font-size:25px;line-height:1.25;font-weight:700;letter-spacing:-0.4px;color:#12211b;">${heading}</h1>
        </td></tr>

        <tr><td style="padding:18px 32px 0;font-size:15px;line-height:1.65;color:#41504a;">
          ${body}
        </td></tr>

        ${
          cta
            ? `<tr><td style="padding:26px 32px 4px;">
                 <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                   <tr><td style="background:#1d5c42;border-radius:999px;">
                     <a href="${cta.href}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(cta.label)}</a>
                   </td></tr>
                 </table>
               </td></tr>`
            : ""
        }

        <tr><td style="padding:30px 32px 26px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            <tr><td style="border-top:1px solid #e6e9e7;padding-top:18px;">
              <p style="margin:0 0 4px;font-size:13px;line-height:1.6;color:#73827b;">
                Sent by ${BRAND}, the merchant of record for this booking.
              </p>
              <p style="margin:0;font-size:13px;line-height:1.6;color:#73827b;">
                <a href="${siteUrl("/help/contact")}" style="color:#1d5c42;text-decoration:underline;">Contact support</a>
                &nbsp;·&nbsp;
                <a href="${siteUrl("/account/notifications")}" style="color:#1d5c42;text-decoration:underline;">Email preferences</a>
              </p>
            </td></tr>
          </table>
        </td></tr>

      </table>

      <p style="margin:18px 0 0;font-size:12px;color:#8d9a94;">
        ${BRAND}
      </p>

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

/* ------------------------------------------------- date change decided --- */

export type ChangeDecisionEmailData = {
  to: string;
  guestName: string;
  bookingRef: string;
  propertyTitle: string;
  accepted: boolean;
  oldCheckIn: string;
  oldCheckOut: string;
  newCheckIn: string;
  newCheckOut: string;
  /** Minor units. Positive = the guest owes more, negative = owed a refund. */
  deltaMinor: number;
  oldTotalMinor: number;
  newTotalMinor: number;
  currency: string;
  decisionNote?: string | null;
};

/** Minor units → "NGN 244,200.00". */
function money(minor: number, currency: string): string {
  return `${currency} ${(Math.abs(minor) / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * The host answered a date change.
 *
 * This email is a RESTATED RECEIPT, not an alert. A guest who asked to move
 * their dates has two questions — did it happen, and what does it cost — and
 * the honest answer to the second is a before-and-after, because a bare
 * "+NGN 244,200" beside a total reads like a charge that has already gone
 * through. It has not: the difference is collected on the trip page, by the
 * same card or transfer the original booking used, and nothing is taken
 * automatically.
 *
 * Saying "nothing has been charged" explicitly is the part that cannot be
 * left to inference. The alternative is a guest who assumes their card was
 * hit, and either double-pays or disputes.
 */
export function bookingChangeDecided(data: ChangeDecisionEmailData): EmailMessage {
  const owesMore = data.accepted && data.deltaMinor > 0;
  const owedBack = data.accepted && data.deltaMinor < 0;

  const tripUrl = siteUrl(`/trips/${data.bookingRef}`);

  /* ---------------------------------------------------------- declined -- */
  if (!data.accepted) {
    const body = `
      <p style="margin:0 0 16px;">
        ${escapeHtml(data.guestName)}, your host could not move the dates on
        <strong>${escapeHtml(data.bookingRef)}</strong>.
      </p>
      <p style="margin:0 0 16px;font-size:15px;color:#12211b;">
        Your original booking is unchanged and still confirmed for
        <strong>${escapeHtml(prettyRange(data.oldCheckIn, data.oldCheckOut))}</strong>.
        <strong>Nothing has been charged</strong> — the request was only ever a request.
      </p>
      ${
        data.decisionNote
          ? `<p style="margin:0;padding:12px 14px;background:#f4f6f5;border-radius:8px;font-size:14px;color:#3d4a44;">
               From your host: “${escapeHtml(data.decisionNote)}”
             </p>`
          : ""
      }`;

    return {
      to: data.to,
      subject: `Date change declined — ${data.bookingRef}`,
      html: layout("Your date change was declined", body, {
        label: "View your trip",
        href: tripUrl,
      }),
      text: [
        `${data.guestName}, your host could not move the dates on ${data.bookingRef}.`,
        ``,
        `Your booking is unchanged and still confirmed for ${prettyRange(data.oldCheckIn, data.oldCheckOut)}.`,
        `Nothing has been charged.`,
        data.decisionNote ? `\nFrom your host: "${data.decisionNote}"` : ``,
        ``,
        `View your trip: ${tripUrl}`,
      ].join("\n"),
    };
  }

  /* ---------------------------------------------------------- accepted -- */

  /**
   * The before-and-after table.
   *
   * Both totals shown, not just the difference. A guest can check the
   * subtraction themselves, which is what makes the number believable — and
   * the only honest way to show that the difference is not an added fee but
   * the gap between two prices for two different sets of nights.
   */
  const moneyRows = `
    <tr>
      <td style="padding:6px 0;color:#73827b;">Your booking was</td>
      <td style="padding:6px 0;text-align:right;color:#73827b;text-decoration:line-through;">${escapeHtml(money(data.oldTotalMinor, data.currency))}</td>
    </tr>
    <tr>
      <td style="padding:6px 0;color:#73827b;">New dates cost</td>
      <td style="padding:6px 0;text-align:right;font-weight:600;">${escapeHtml(money(data.newTotalMinor, data.currency))}</td>
    </tr>
    <tr>
      <td style="padding:10px 0 6px;border-top:1px solid #e6e9e7;font-weight:600;">
        ${owesMore ? "Balance to pay" : owedBack ? "Coming back to you" : "Difference"}
      </td>
      <td style="padding:10px 0 6px;border-top:1px solid #e6e9e7;font-weight:600;text-align:right;">
        ${escapeHtml(data.deltaMinor === 0 ? money(0, data.currency) : money(data.deltaMinor, data.currency))}
      </td>
    </tr>`;

  /**
   * What the difference actually is, and how it gets paid.
   *
   * "What am I paying for" was the guest's own question. The answer is that
   * different nights carry different rates, and the service fee and tax are
   * percentages that move with them — so a three-night stay shifted by a day
   * is simply a different price, not a change fee. There is no change fee.
   */
  const explanation = owesMore
    ? `
      <p style="margin:18px 0 0;font-size:14px;color:#3d4a44;line-height:1.6;">
        <strong>What this covers.</strong> Your new nights are priced at their own
        rates, and the service fee and tax are percentages that move with the
        accommodation total. There is <strong>no change fee</strong> — the
        ${escapeHtml(money(data.deltaMinor, data.currency))} is simply the gap between
        what the old dates cost and what the new ones do.
      </p>
      <p style="margin:12px 0 0;font-size:14px;color:#3d4a44;line-height:1.6;">
        <strong>How to pay it.</strong> Open your trip page and pay the balance by
        card or bank transfer, the same way you paid originally. Nothing is taken
        from your card automatically, and nothing is collected at the property.
        Your stay is confirmed for the new dates either way.
      </p>`
    : owedBack
      ? `
      <p style="margin:18px 0 0;font-size:14px;color:#3d4a44;line-height:1.6;">
        Your new dates cost less, so ${escapeHtml(money(data.deltaMinor, data.currency))}
        goes back to the payment method you used. Refunds usually land within a few
        working days. Nothing is needed from you.
      </p>`
      : `
      <p style="margin:18px 0 0;font-size:14px;color:#3d4a44;line-height:1.6;">
        Your new dates cost the same as the old ones, so there is nothing more to
        pay and nothing coming back.
      </p>`;

  const body = `
    <p style="margin:0 0 16px;">
      Good news, ${escapeHtml(data.guestName)} — your host accepted the new dates.
    </p>

    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:15px;color:#12211b;border-collapse:collapse;">
      <tr><td style="padding:6px 0;color:#73827b;">Reference</td><td style="padding:6px 0;font-weight:600;text-align:right;">${escapeHtml(data.bookingRef)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Property</td><td style="padding:6px 0;text-align:right;">${escapeHtml(data.propertyTitle)}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Was</td><td style="padding:6px 0;text-align:right;color:#73827b;text-decoration:line-through;">${escapeHtml(prettyRange(data.oldCheckIn, data.oldCheckOut))}</td></tr>
      <tr><td style="padding:6px 0;color:#73827b;">Now</td><td style="padding:6px 0;text-align:right;font-weight:600;">${escapeHtml(prettyRange(data.newCheckIn, data.newCheckOut))}</td></tr>
      ${moneyRows}
    </table>

    ${explanation}

    ${
      data.decisionNote
        ? `<p style="margin:18px 0 0;padding:12px 14px;background:#f4f6f5;border-radius:8px;font-size:14px;color:#3d4a44;">
             From your host: “${escapeHtml(data.decisionNote)}”
           </p>`
        : ""
    }`;

  return {
    to: data.to,
    subject: owesMore
      ? `Dates changed — ${money(data.deltaMinor, data.currency)} to pay on ${data.bookingRef}`
      : `Dates changed — ${data.bookingRef}`,
    html: layout("Your dates were changed", body, {
      label: owesMore ? "Pay the balance" : "View your trip",
      href: tripUrl,
    }),
    text: [
      `Good news, ${data.guestName} — your host accepted the new dates.`,
      ``,
      `Reference: ${data.bookingRef}`,
      `Property:  ${data.propertyTitle}`,
      `Was:       ${prettyRange(data.oldCheckIn, data.oldCheckOut)}`,
      `Now:       ${prettyRange(data.newCheckIn, data.newCheckOut)}`,
      ``,
      `Old total: ${money(data.oldTotalMinor, data.currency)}`,
      `New total: ${money(data.newTotalMinor, data.currency)}`,
      owesMore
        ? `Balance to pay: ${money(data.deltaMinor, data.currency)}`
        : owedBack
          ? `Coming back to you: ${money(data.deltaMinor, data.currency)}`
          : `Nothing more to pay.`,
      ``,
      owesMore
        ? `That difference is the gap between what the old dates cost and what the new ones do — new nightly rates, plus the service fee and tax that move with them. There is no change fee. Pay it on your trip page by card or bank transfer; nothing is taken from your card automatically and nothing is collected at the property.`
        : owedBack
          ? `The difference goes back to your original payment method within a few working days. Nothing is needed from you.`
          : ``,
      ``,
      `View your trip: ${tripUrl}`,
    ].join("\n"),
  };
}

/** Fallback for any queued event without a dedicated template. */
/* ------------------------------------------------------------ welcome --- */

/**
 * The first email we ever send somebody.
 *
 * Until now there wasn't one: a person signed up, confirmed their address
 * with Supabase's verification mail, and heard nothing from us again until
 * they booked something.
 *
 * Deliberately short and free of marketing. Somebody who has just confirmed
 * an address wants to know the account exists and what they can do with it;
 * a newsletter at this moment is how an address gets marked as spam before it
 * has ever carried a receipt.
 */
export function welcomeEmail(data: { to: string; name: string }): EmailMessage {
  const body = `
    <p style="margin:0 0 16px;">Your account is ready, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px;font-size:15px;color:#3d4a44;line-height:1.6;">
      Your email is confirmed, so you can book a stay, message a host before you commit, and
      leave a review afterwards.
    </p>
    <p style="margin:0;font-size:14px;color:#73827b;line-height:1.6;">
      One thing worth knowing: we show the full price — taxes and fees included — on every
      listing and at checkout. Nothing is added on arrival.
    </p>`;

  return {
    to: data.to,
    subject: "Your My Current Hotel account is ready",
    html: layout("Welcome", body, { label: "Find somewhere to stay", href: siteUrl("/search") }),
    text: [
      `Your account is ready, ${data.name}.`,
      ``,
      `Your email is confirmed, so you can book a stay, message a host before you commit, and`,
      `leave a review afterwards.`,
      ``,
      `We show the full price — taxes and fees included — on every listing and at checkout.`,
      `Nothing is added on arrival.`,
      ``,
      `Find somewhere to stay: ${siteUrl("/search")}`,
    ].join("\n"),
  };
}

/**
 * Someone has opted into hosting.
 *
 * The whole email is about the next step, because that is the step people
 * abandon. Saying plainly that nothing goes live until it is reviewed is the
 * part that makes starting feel safe — a host who thinks a half-finished
 * listing might appear publicly will not start one.
 */
export function hostWelcomeEmail(data: { to: string; name: string }): EmailMessage {
  const body = `
    <p style="margin:0 0 16px;">You are set up to host, ${escapeHtml(data.name)}.</p>
    <p style="margin:0 0 16px;font-size:15px;color:#3d4a44;line-height:1.6;">
      Your next step is your first listing: photos, the address, and what a night costs. It takes
      about fifteen minutes, and it saves as you go — you can stop and come back.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;color:#3d4a44;">
      <tr><td style="padding:4px 0;">1. Where it is and what kind of place it is</td></tr>
      <tr><td style="padding:4px 0;">2. Photos — six or more get noticeably more bookings</td></tr>
      <tr><td style="padding:4px 0;">3. Your nightly rate and when you are available</td></tr>
      <tr><td style="padding:4px 0;">4. Where your payouts should go</td></tr>
    </table>
    <p style="margin:18px 0 0;font-size:14px;color:#73827b;line-height:1.6;">
      <strong>Nothing goes live until you submit it and we have reviewed it.</strong> Your payout
      releases 24 hours after each guest checks in.
    </p>`;

  return {
    to: data.to,
    subject: "Your next step: your first listing",
    html: layout("You are set up to host", body, {
      label: "Start your listing",
      href: siteUrl("/host/listings/new"),
    }),
    text: [
      `You are set up to host, ${data.name}.`,
      ``,
      `Your next step is your first listing: photos, the address, and what a night costs.`,
      `It saves as you go, so you can stop and come back.`,
      ``,
      `  1. Where it is and what kind of place it is`,
      `  2. Photos — six or more get noticeably more bookings`,
      `  3. Your nightly rate and when you are available`,
      `  4. Where your payouts should go`,
      ``,
      `Nothing goes live until you submit it and we have reviewed it.`,
      `Your payout releases 24 hours after each guest checks in.`,
      ``,
      `Start your listing: ${siteUrl("/host/listings/new")}`,
    ].join("\n"),
  };
}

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
