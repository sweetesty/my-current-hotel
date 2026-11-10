#!/usr/bin/env node
/**
 * set-auth-email-templates.mjs — replace Supabase's stock auth emails
 *
 *   node scripts/set-auth-email-templates.mjs
 *
 * Out of the box Supabase sends its own unbranded template: no logo, no
 * product name, a "powered by Supabase" footer and an "Opt out of these
 * emails" link pointing at Supabase. For a confirmation email — the very
 * first thing a new user ever receives from the product — that reads like a
 * phishing attempt rather than a welcome.
 *
 * These templates reuse the shell from src/server/email/templates.ts so a
 * confirmation and a booking confirmation look like the same company sent
 * them.
 *
 * Idempotent: run it again after changing the copy.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const env = {};
for (const line of readFileSync(join(root, ".env.local"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
  if (m) env[m[1]] = m[2];
}

const REF = env.NEXT_PUBLIC_SUPABASE_URL.replace(/^https:\/\//, "").split(".")[0];
const SITE = env.NEXT_PUBLIC_SITE_URL || "https://mycurrenthotel.com";
const BRAND = "My Current Hotel";

/**
 * Every link points at OUR OWN /auth/confirm, not at `{{ .ConfirmationURL }}`.
 *
 * ConfirmationURL points at Supabase's /verify, which redirects with the
 * session in the URL FRAGMENT — `#access_token=…`. A fragment is never sent
 * to a server by any browser, so:
 *
 *   - /auth/callback saw no code and bounced to ?error=missing_code: a
 *     sign-in link that arrives, looks correct, and does nothing
 *   - the only way to pick the token up would be client JavaScript putting it
 *     in localStorage, readable by any script on the page — the entire reason
 *     this app keeps sessions in httpOnly cookies written by the server
 *
 * `{{ .TokenHash }}` is the same one-time token as a query parameter, which
 * does reach the server. /auth/confirm exchanges it with verifyOtp and sets
 * the normal cookies.
 *
 * `{{ .TokenHash }}` must survive into the stored template verbatim — Supabase
 * fills it in at send time.
 */
function confirmUrl(type) {
  return `${SITE}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}`;
}

/**
 * The same shell as the application's own emails.
 */
function layout(heading, body, cta) {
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
               </td></tr>
               <tr><td style="padding:4px 32px 8px;font-size:13px;line-height:1.5;color:#73827b;">
                 Or paste this into your browser:<br>
                 <span style="color:#41504a;word-break:break-all;">${cta.href}</span>
               </td></tr>`
            : ""
        }
        <tr><td style="padding:24px 32px 28px;border-top:1px solid #e6e9e7;">
          <p style="margin:0;font-size:13px;line-height:1.5;color:#73827b;">
            ${BRAND} · <a href="${SITE}/help/contact" style="color:#1d5c42;">Contact support</a>
          </p>
          <p style="margin:8px 0 0;font-size:13px;line-height:1.5;color:#73827b;">
            If you did not request this, you can ignore this email and nothing will happen.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/**
 * Subjects say what the email IS, not what the product is.
 *
 * "Confirm your email address" beats "Welcome to My Current Hotel" in an
 * inbox: someone scanning for the link they just asked for finds it faster.
 */
const templates = {
  mailer_subjects_confirmation: "Confirm your email address",
  mailer_templates_confirmation_content: layout(
    "Confirm your email address",
    `<p style="margin:0 0 12px;">Thanks for signing up. Confirm this address and your account is ready.</p>
     <p style="margin:0;">The link works once and expires in 24 hours.</p>`,
    { label: "Confirm email address", href: confirmUrl("signup") },
  ),

  mailer_subjects_magic_link: "Your sign-in link",
  mailer_templates_magic_link_content: layout(
    "Sign in to your account",
    `<p style="margin:0 0 12px;">Here is the sign-in link you asked for.</p>
     <p style="margin:0;">It works once and expires in an hour. Nobody else can use it.</p>`,
    { label: "Sign in", href: confirmUrl("magiclink") },
  ),

  mailer_subjects_recovery: "Reset your password",
  mailer_templates_recovery_content: layout(
    "Reset your password",
    `<p style="margin:0 0 12px;">Use the link below to choose a new password.</p>
     <p style="margin:0;">It works once and expires in an hour. Your current password keeps working until you change it.</p>`,
    { label: "Choose a new password", href: confirmUrl("recovery") },
  ),

  mailer_subjects_email_change: "Confirm your new email address",
  mailer_templates_email_change_content: layout(
    "Confirm your new email address",
    `<p style="margin:0 0 12px;">Confirm this address to finish moving your account to it.</p>
     <p style="margin:0;">Until you do, your old address stays in place.</p>`,
    { label: "Confirm new address", href: confirmUrl("email_change") },
  ),

  mailer_subjects_invite: `You have been invited to ${BRAND}`,
  mailer_templates_invite_content: layout(
    "You have been invited",
    `<p style="margin:0 0 12px;">Someone has invited you to ${BRAND}.</p>
     <p style="margin:0;">Accept the invitation to set up your account.</p>`,
    { label: "Accept invitation", href: confirmUrl("invite") },
  ),

  mailer_subjects_reauthentication: "Your verification code",
  mailer_templates_reauthentication_content: layout(
    "Confirm it is you",
    `<p style="margin:0 0 12px;">Enter this code to confirm this action:</p>
     <p style="margin:0;font-size:28px;font-weight:700;letter-spacing:4px;color:#12211b;">{{ .Token }}</p>
     <p style="margin:12px 0 0;">It expires in a few minutes.</p>`,
  ),
};

const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/config/auth`, {
  method: "PATCH",
  headers: {
    Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(templates),
});

if (!res.ok) {
  console.error("Failed:", res.status, JSON.stringify(await res.json()).slice(0, 400));
  process.exit(1);
}

const after = await (
  await fetch(`https://api.supabase.com/v1/projects/${REF}/config/auth`, {
    headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}` },
  })
).json();

console.log("\nAuth email templates\n");
for (const key of Object.keys(templates)) {
  const value = after[key] ?? "";
  const branded = key.includes("content") ? value.includes(BRAND) : value.length > 0;
  const stock = /powered by Supabase|Opt out of these emails/i.test(value);
  console.log(
    `  ${branded && !stock ? "\x1b[32mOK  \x1b[0m" : "\x1b[31mBAD \x1b[0m"} ${key.replace("mailer_", "").replace("templates_", "").replace("_content", "")}`,
  );
}
console.log("\n\x1b[32mSupabase now sends your templates, not its own.\x1b[0m\n");
