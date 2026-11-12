"use client";

import * as React from "react";
import Link from "next/link";
import { Info, Send, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { BookingStatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/safe-image";

import type { Message, Thread } from "@/lib/data/types";
import type { ThreadContext } from "@/server/queries/thread-context";
import { formatDate, formatDateRange, formatRelativeTime } from "@/lib/format";
import { cn, initials } from "@/lib/utils";
import { sendMessageAction } from "@/server/actions/message";

function dayKey(iso: string) {
  return iso.slice(0, 10);
}

function Bubble({
  message,
  isMine,
  context,
}: {
  message: Message;
  isMine: boolean;
  context: ThreadContext;
}) {
  const sender = context.people[message.senderId];

  if (message.isSystem) {
    return (
      <li className="flex justify-center">
        <p className="flex max-w-lg items-start gap-2 rounded-lg bg-bg-muted px-3.5 py-2 text-center text-body-sm text-fg-muted">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="text-left">{message.body}</span>
        </p>
      </li>
    );
  }

  return (
    <li className={cn("flex gap-2.5", isMine && "flex-row-reverse")}>
      <span className="relative mt-auto flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-subtle text-caption font-semibold text-brand-subtle-fg">
        {sender?.avatarUrl ? (
          <SafeImage
            src={sender.avatarUrl}
            alt=""
            fill
            sizes="32px"
            className="object-cover"
            wrapperClassName="absolute inset-0"
          />
        ) : (
          initials(sender?.displayName ?? "?")
        )}
      </span>

      <div className={cn("max-w-[78%] space-y-1", isMine && "items-end text-right")}>
        <div
          className={cn(
            "rounded-2xl px-4 py-2.5 text-body",
            isMine
              ? "rounded-br-sm bg-brand text-brand-fg"
              : "rounded-bl-sm bg-bg-muted text-fg",
          )}
        >
          <p className="whitespace-pre-wrap text-left">{message.body}</p>
        </div>
        <p className="px-1 text-caption text-fg-subtle">
          {!isMine && `${sender?.givenName ?? "Guest"} · `}
          {new Date(message.createdAt).toLocaleTimeString("en-GB", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>
      </div>
    </li>
  );
}

export function ThreadView({
  thread,
  currentUserId,
  basePath = "/messages",
  context,
}: {
  thread: Thread;
  currentUserId: string;
  basePath?: string;
  /** Resolved on the server — see getThreadContext. */
  context: ThreadContext;
}) {
  const [draft, setDraft] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [messages, setMessages] = React.useState(thread.messages);
  const endRef = React.useRef<HTMLDivElement>(null);

  /*
   * Reset when a different thread is selected. Done during render rather than
   * in an effect so the new thread paints in one pass instead of briefly
   * showing the previous conversation's messages.
   */
  const [lastThreadId, setLastThreadId] = React.useState(thread.id);
  if (thread.id !== lastThreadId) {
    setLastThreadId(thread.id);
    setMessages(thread.messages);
    setDraft("");
  }

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const other = context.people[thread.participantIds.find((id) => id !== currentUserId) ?? ""];
  const property = thread.propertyId ? context.properties[thread.propertyId] : undefined;
  const booking = thread.bookingId ? context.bookings[thread.bookingId] : undefined;
  const preBooking = !booking || booking.status === "hold";

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = draft.trim();
    if (!body) return;

    /**
     * No optimistic append.
     *
     * On a pre-booking thread the server strips contact details, so the stored
     * message is not the text that was typed. Showing the original and then
     * replacing it reads as the platform editing someone's words behind their
     * back — and if the send fails, an optimistic message sits there looking
     * delivered. The round trip is one insert; waiting for it is honest.
     */
    setDraft("");
    setSending(true);

    const result = await sendMessageAction({ threadId: thread.id, body });
    setSending(false);

    if (!result.ok) {
      setDraft(body); // Give them their text back rather than losing it.
      toast.error("Not sent", { description: result.error });
      return;
    }

    setMessages((prev) => [
      ...prev,
      {
        id: result.message.id,
        threadId: thread.id,
        senderId: currentUserId,
        body: result.message.body,
        createdAt: result.message.createdAt,
      },
    ]);

    if (result.message.flagged) {
      toast.warning("Contact details removed", {
        description:
          "Phone numbers and email addresses stay hidden until the booking is confirmed. It keeps your payment protected.",
      });
    }
  }

  const grouped = messages.reduce<Record<string, Message[]>>((acc, m) => {
    (acc[dayKey(m.createdAt)] ??= []).push(m);
    return acc;
  }, {});

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* ----------------------------------------------------------- header */}
      <header className="flex items-start justify-between gap-4 border-b border-border-subtle p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-subtle font-semibold text-brand-subtle-fg">
            {other?.avatarUrl ? (
              <SafeImage
                src={other.avatarUrl}
                alt=""
                fill
                sizes="40px"
                className="object-cover"
                wrapperClassName="absolute inset-0"
              />
            ) : (
              initials(other?.displayName ?? "?")
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate text-body font-semibold text-fg">{other?.displayName}</p>
            <p className="truncate text-body-sm text-fg-muted">
              {other?.responseTimeMins
                ? `Usually replies in ${
                    other.responseTimeMins < 60
                      ? `${other.responseTimeMins} minutes`
                      : `${Math.round(other.responseTimeMins / 60)} hours`
                  }`
                : "Usually replies within a few hours"}
            </p>
          </div>
        </div>

        {property && (
          <Button variant="secondary" size="sm" asChild className="shrink-0">
            <Link href={`/rooms/${property.slug}`}>View listing</Link>
          </Button>
        )}
      </header>

      {/* ------------------------------------------------- booking context */}
      {booking && property && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-border-subtle bg-bg-subtle px-4 py-2.5 text-body-sm">
          <BookingStatusBadge status={booking.status} size="sm" />
          <span className="text-fg-muted tnum">{booking.ref}</span>
          <span className="text-fg tnum">
            {formatDateRange(booking.checkIn, booking.checkOut, "en-GB")}
          </span>
          <span className="text-fg-muted tnum">
            {booking.adults + booking.children} guests · {booking.nights} nights
          </span>
          <Link
            href={`${basePath === "/messages" ? `/trips/${booking.ref}` : `/host/reservations/${booking.ref}`}`}
            className="ml-auto font-medium text-brand underline-offset-4 hover:underline"
          >
            Reservation details
          </Link>
        </div>
      )}

      {/* --------------------------------------------------------- messages */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {Object.entries(grouped).map(([day, items]) => (
          <section key={day} className="mb-6 last:mb-0">
            <p className="mb-4 text-center">
              <span className="rounded-full bg-bg-muted px-3 py-1 text-caption text-fg-muted">
                {formatDate(day, "en-GB", "long")}
              </span>
            </p>
            <ul className="space-y-4">
              {items.map((m) => (
                <Bubble context={context} key={m.id} message={m} isMine={m.senderId === currentUserId} />
              ))}
            </ul>
          </section>
        ))}
        <div ref={endRef} />
      </div>

      {/* --------------------------------------------------------- composer */}
      <div className="border-t border-border-subtle p-4">
        {preBooking && (
          <p className="mb-3 flex items-start gap-2 rounded-lg bg-warning-bg px-3 py-2 text-body-sm text-warning-fg">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            Phone numbers, emails and external links are hidden until a booking is confirmed.
            Bookings arranged off-platform aren&apos;t covered by our guarantee.
          </p>
        )}

        <form onSubmit={send} className="flex items-end gap-2">
          <label htmlFor="composer" className="sr-only">
            Write a message
          </label>
          <textarea
            id="composer"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(e);
            }}
            rows={2}
            placeholder={`Message ${other?.givenName ?? ""}…`}
            className="min-h-11 flex-1 resize-y rounded-md border border-border bg-surface px-3 py-2.5 text-body text-fg placeholder:text-fg-subtle hover:border-border-strong focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
          />
          {/*
            * The paperclip has been removed rather than left as a placeholder.
            *
            * It opened a toast saying attachments arrive "once the storage
            * bucket is connected", which invited people to keep tapping a
            * control that does nothing. There is no attachments table and no
            * bucket — the feature is not half-built, it is unbuilt.
            *
            * It is also not a small feature to add here. Message bodies are
            * redacted server-side (0028 revokes SELECT on `body` and exposes
            * only `body_redacted`) to stop contact details moving off-platform
            * before a booking is confirmed. An image attachment walks straight
            * past that — a phone number in a photograph is not something a
            * regex sees — so attachments need a deliberate decision about
            * moderation before they ship, not a bucket.
            */}
          <Button
            type="submit"
            size="icon"
            disabled={!draft.trim() || sending}
            loading={sending}
            aria-label="Send message"
          >
            <Send aria-hidden />
          </Button>
        </form>
        <p className="mt-1.5 text-caption text-fg-subtle">Ctrl / ⌘ + Enter to send</p>
      </div>
    </div>
  );
}
