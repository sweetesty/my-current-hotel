import { isIP } from "node:net";

/**
 * iCalendar parsing and the address guard for fetching feeds.
 *
 * Separate from the route so both can be tested directly. They are the two
 * places calendar sync can get it wrong expensively: the parser decides which
 * nights a host cannot sell, and the address guard decides where our server
 * can be pointed.
 */

const PRIVATE_V4 =
  /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;

/**
 * Whether an address is one we are willing to fetch from.
 *
 * The URL is checked when the host saves it, but that check is not sufficient
 * on its own: the hostname is resolved at FETCH time, and a name that
 * resolved publicly then can resolve to 169.254.169.254 now. DNS rebinding is
 * precisely an attack on the gap between those two moments, so the decision
 * has to be made against the resolved address.
 */
export function isPublicAddress(address: string): boolean {
  if (isIP(address) === 4) return !PRIVATE_V4.test(address);

  const v6 = address.toLowerCase();
  if (v6 === "::1" || v6 === "::") return false;
  // Unique-local (fc00::/7) and link-local (fe80::/10).
  if (/^f[cd]/.test(v6) || /^fe[89ab]/.test(v6)) return false;
  // IPv4-mapped — re-check the embedded address rather than trusting the
  // shape, since ::ffff:127.0.0.1 is still loopback.
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return !PRIVATE_V4.test(mapped[1]!);
  return true;
}

/**
 * The blocked dates an iCalendar declares.
 *
 * Deliberately a small parser rather than a dependency: we need DTSTART and
 * DTEND from VEVENTs and nothing else, and an .ics file is untrusted input
 * from a third party.
 */
export function blockedDates(ics: string): string[] {
  // RFC 5545 line folding: a continuation starts with a space or tab.
  const lines = ics.replace(/\r\n[ \t]/g, "").replace(/\n[ \t]/g, "").split(/\r?\n/);

  const dates = new Set<string>();
  let start: Date | null = null;
  let end: Date | null = null;
  let inEvent = false;

  for (const line of lines) {
    const upper = line.toUpperCase();

    if (upper.startsWith("BEGIN:VEVENT")) {
      inEvent = true;
      start = null;
      end = null;
      continue;
    }

    if (upper.startsWith("END:VEVENT")) {
      if (start && end) {
        /**
         * DTEND is EXCLUSIVE in iCalendar — a checkout date, not a night.
         * Treating it as inclusive blocks one night too many on every
         * imported booking, quietly costing the host a sellable night per
         * reservation, forever.
         */
        for (let d = new Date(start); d < end; d.setUTCDate(d.getUTCDate() + 1)) {
          dates.add(d.toISOString().slice(0, 10));
        }
      }
      inEvent = false;
      continue;
    }

    if (!inEvent) continue;

    if (upper.startsWith("DTSTART")) start = parseIcsDate(line);
    else if (upper.startsWith("DTEND")) end = parseIcsDate(line);
  }

  return [...dates].sort();
}

function parseIcsDate(line: string): Date | null {
  const value = line.slice(line.indexOf(":") + 1).trim();
  const m = value.match(/^(\d{4})(\d{2})(\d{2})/);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}
