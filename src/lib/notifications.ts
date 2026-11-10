/**
 * Notification catalogue.
 *
 * Every event the platform can emit, with the channels it is allowed to use and
 * whether a user may switch it off. Transactional events (a booking confirmed, a
 * payment taken, a payout sent) are NOT optional on email — a marketplace that
 * lets you silence your own receipts creates disputes it cannot defend.
 */

export type Channel = "in_app" | "email" | "push" | "sms";

export type NotificationEvent = {
  key: string;
  label: string;
  description: string;
  audience: ("guest" | "host" | "admin")[];
  channels: Channel[];
  /** Channels the user cannot disable, because the record matters legally or financially. */
  required: Channel[];
  category: "bookings" | "payments" | "messages" | "reminders" | "account" | "marketing";
};

export const NOTIFICATION_EVENTS: NotificationEvent[] = [
  /* ------------------------------------------------------------ bookings */
  {
    key: "booking_confirmed",
    label: "Booking confirmed",
    description: "Your reservation is secured and paid for.",
    audience: ["guest", "host"],
    channels: ["in_app", "email", "push"],
    required: ["email"],
    category: "bookings",
  },
  {
    key: "booking_requested",
    label: "New booking request",
    description: "A guest has asked to book and is waiting on your answer.",
    audience: ["host"],
    channels: ["in_app", "email", "push", "sms"],
    required: ["email"],
    category: "bookings",
  },
  {
    key: "booking_request_accepted",
    label: "Request accepted",
    description: "The host said yes — payment is taken and your dates are held.",
    audience: ["guest"],
    channels: ["in_app", "email", "push"],
    required: ["email"],
    category: "bookings",
  },
  {
    key: "booking_request_declined",
    label: "Request declined",
    description: "The host couldn't take your dates. Nothing was charged.",
    audience: ["guest"],
    channels: ["in_app", "email", "push"],
    required: ["email"],
    category: "bookings",
  },
  {
    key: "booking_modified",
    label: "Booking changed",
    description: "Dates, guests or rooms were altered on a confirmed reservation.",
    audience: ["guest", "host"],
    channels: ["in_app", "email", "push"],
    required: ["email"],
    category: "bookings",
  },
  {
    key: "booking_cancelled_by_guest",
    label: "Guest cancelled",
    description: "A guest cancelled. Your calendar has reopened for those nights.",
    audience: ["host"],
    channels: ["in_app", "email", "push"],
    required: ["email"],
    category: "bookings",
  },
  {
    key: "booking_cancelled_by_host",
    label: "Host cancelled",
    description: "Your host had to cancel. You've been refunded in full.",
    audience: ["guest"],
    channels: ["in_app", "email", "push", "sms"],
    required: ["email", "sms"],
    category: "bookings",
  },
  {
    key: "hold_expiring",
    label: "Your hold is about to expire",
    description: "Payment wasn't completed — the dates release in a few minutes.",
    audience: ["guest"],
    channels: ["in_app", "email", "push"],
    required: [],
    category: "bookings",
  },

  /* ------------------------------------------------------------ payments */
  {
    key: "payment_succeeded",
    label: "Payment received",
    description: "We've taken your payment and are holding it until check-in.",
    audience: ["guest"],
    channels: ["in_app", "email"],
    required: ["email"],
    category: "payments",
  },
  {
    key: "payment_failed",
    label: "Payment failed",
    description: "Your bank declined the charge. Your dates are not yet secured.",
    audience: ["guest"],
    channels: ["in_app", "email", "push", "sms"],
    required: ["email"],
    category: "payments",
  },
  {
    key: "refund_issued",
    label: "Refund sent",
    description: "Money is on its way back to your original payment method.",
    audience: ["guest"],
    channels: ["in_app", "email"],
    required: ["email"],
    category: "payments",
  },
  {
    key: "payout_scheduled",
    label: "Payout scheduled",
    description: "Earnings have cleared and are queued for your next transfer.",
    audience: ["host"],
    channels: ["in_app", "email"],
    required: [],
    category: "payments",
  },
  {
    key: "payout_sent",
    label: "Payout sent",
    description: "Funds have left us and should reach your bank within 24 hours.",
    audience: ["host"],
    channels: ["in_app", "email"],
    required: ["email"],
    category: "payments",
  },
  {
    key: "payout_held",
    label: "Payout on hold",
    description: "A payout is held while a claim is reviewed. We explain why.",
    audience: ["host"],
    channels: ["in_app", "email", "push"],
    required: ["email"],
    category: "payments",
  },

  /* ------------------------------------------------------------ messages */
  {
    key: "message_received",
    label: "New message",
    description: "Someone replied in one of your conversations.",
    audience: ["guest", "host"],
    channels: ["in_app", "email", "push"],
    required: [],
    category: "messages",
  },
  {
    key: "message_unanswered",
    label: "Unanswered message nudge",
    description: "A guest has been waiting more than 12 hours for a reply.",
    audience: ["host"],
    channels: ["in_app", "email", "push"],
    required: [],
    category: "messages",
  },

  /* ----------------------------------------------------------- reminders */
  {
    key: "checkin_reminder",
    label: "Check-in reminder",
    description: "Sent 48 hours out, with your address and access instructions.",
    audience: ["guest"],
    channels: ["in_app", "email", "push"],
    required: [],
    category: "reminders",
  },
  {
    key: "arrival_today",
    label: "Guest arriving today",
    description: "A summary of today's arrivals and their expected times.",
    audience: ["host"],
    channels: ["in_app", "email", "push"],
    required: [],
    category: "reminders",
  },
  {
    key: "checkout_reminder",
    label: "Check-out reminder",
    description: "Sent the evening before, with the check-out time and instructions.",
    audience: ["guest"],
    channels: ["in_app", "push"],
    required: [],
    category: "reminders",
  },
  {
    key: "review_due",
    label: "Time to review",
    description: "You have 14 days after check-out to leave a review.",
    audience: ["guest", "host"],
    channels: ["in_app", "email", "push"],
    required: [],
    category: "reminders",
  },
  {
    key: "review_published",
    label: "Review published",
    description: "Both reviews are in, so they're now visible to everyone.",
    audience: ["guest", "host"],
    channels: ["in_app", "email"],
    required: [],
    category: "reminders",
  },
  {
    key: "calendar_gap",
    label: "Calendar gaps",
    description: "Weekly nudge about unbooked nights in the next fortnight.",
    audience: ["host"],
    channels: ["in_app", "email"],
    required: [],
    category: "reminders",
  },

  /* ------------------------------------------------------------- account */
  {
    key: "listing_approved",
    label: "Listing approved",
    description: "Your listing passed review and is live in search.",
    audience: ["host"],
    channels: ["in_app", "email", "push"],
    required: ["email"],
    category: "account",
  },
  {
    key: "listing_changes_requested",
    label: "Changes requested",
    description: "Our review team needs something fixed before it can publish.",
    audience: ["host"],
    channels: ["in_app", "email"],
    required: ["email"],
    category: "account",
  },
  {
    key: "identity_verified",
    label: "Identity verified",
    description: "Your identity check completed.",
    audience: ["guest", "host"],
    channels: ["in_app", "email"],
    required: ["email"],
    category: "account",
  },
  {
    key: "security_alert",
    label: "Security alert",
    description: "A new sign-in, a password change, or a payout account change.",
    audience: ["guest", "host", "admin"],
    channels: ["in_app", "email", "sms"],
    required: ["email"],
    category: "account",
  },

  /* ----------------------------------------------------------- marketing */
  {
    key: "price_drop",
    label: "Price drops on saved places",
    description: "When somewhere on a wishlist gets cheaper for your dates.",
    audience: ["guest"],
    channels: ["in_app", "email", "push"],
    required: [],
    category: "marketing",
  },
  {
    key: "destination_ideas",
    label: "Destination ideas",
    description: "Occasional suggestions based on where you've stayed.",
    audience: ["guest"],
    channels: ["email"],
    required: [],
    category: "marketing",
  },
];

export const NOTIFICATION_CATEGORIES: {
  key: NotificationEvent["category"];
  label: string;
  description: string;
}[] = [
  { key: "bookings", label: "Bookings", description: "Confirmations, changes and cancellations." },
  { key: "payments", label: "Payments & payouts", description: "Charges, refunds and transfers." },
  { key: "messages", label: "Messages", description: "Replies in your conversations." },
  { key: "reminders", label: "Reminders", description: "Check-in, check-out and reviews." },
  { key: "account", label: "Account & listings", description: "Approvals, verification and security." },
  { key: "marketing", label: "Ideas & offers", description: "Entirely optional. Off by default." },
];

export const CHANNEL_LABELS: Record<Channel, string> = {
  in_app: "In app",
  email: "Email",
  push: "Push",
  sms: "SMS",
};

export function eventsFor(audience: "guest" | "host" | "admin") {
  return NOTIFICATION_EVENTS.filter((e) => e.audience.includes(audience));
}

export function isRequired(event: NotificationEvent, channel: Channel) {
  return event.required.includes(channel);
}

/** Marketing is opt-in; everything else defaults on where the channel is supported. */
export function defaultEnabled(event: NotificationEvent, channel: Channel) {
  if (!event.channels.includes(channel)) return false;
  if (event.required.includes(channel)) return true;
  if (event.category === "marketing") return false;
  if (channel === "sms") return false;
  return true;
}
