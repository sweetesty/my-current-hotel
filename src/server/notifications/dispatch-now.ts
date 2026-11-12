import "server-only";

import { drainNotificationOutbox } from "./dispatch";

/**
 * Send what was just queued, immediately.
 *
 * WHAT THIS USED TO DO, AND WHY IT FAILED
 *
 * It made an authenticated HTTP request to our own /api/cron route, carrying
 * CRON_SECRET. Three failure modes, all silent:
 *
 *   * no CRON_SECRET → it logged a warning and returned, so nothing was ever
 *     sent and the queue grew;
 *   * the loopback fetch had to guess its own origin from request headers,
 *     which is wrong behind a proxy and on any non-default port;
 *   * a 2.5 second timeout, after which it gave up on a send it had started.
 *
 * All of that to reach code running in the same process. It is now a function
 * call: no secret, no network, nothing to misconfigure.
 *
 * A SWEEP IS STILL THE WRONG SHAPE for the common case. A booking
 * confirmation that waits for the next scheduled run is a confirmation that
 * arrives late — on a Hobby plan, where crons run once a day, it arrives
 * tomorrow. These are the messages people wait for with their card statement
 * open. The scheduled route remains as the retry net; this is what makes the
 * ordinary case immediate.
 */
export async function dispatchNotificationsNow(): Promise<void> {
  try {
    const result = await drainNotificationOutbox();

    if (!result.ok) {
      // Visible in the log, invisible to the user: their action succeeded and
      // the message is still queued for the next sweep.
      console.warn("dispatchNotificationsNow:", result.reason);
    }
  } catch (err) {
    /**
     * Never fatal.
     *
     * The caller has already committed the thing that matters — a settled
     * payment, an accepted change. Failing their request because an email
     * provider hiccuped would turn a late message into a lost booking.
     */
    console.warn(
      "dispatchNotificationsNow: dispatch failed —",
      err instanceof Error ? err.message : err,
    );
  }
}
