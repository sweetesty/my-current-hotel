"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle, Bell, BellOff, Calendar, Check, CheckCheck, MessageSquare,
  Settings, Star, Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { formatDate, formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Notification, User } from "@/lib/data/types";
import { markNotificationsReadAction } from "@/server/actions/notifications";

const ICONS = {
  booking: Calendar,
  message: MessageSquare,
  payout: Wallet,
  review: Star,
  alert: AlertTriangle,
  system: Bell,
} as const;

const TONES: Record<Notification["icon"], string> = {
  booking: "bg-brand-subtle text-brand-subtle-fg",
  message: "bg-info-bg text-info-fg",
  payout: "bg-success-bg text-success-fg",
  review: "bg-accent-subtle text-accent-subtle-fg",
  alert: "bg-warning-bg text-warning-fg",
  system: "bg-bg-muted text-fg-muted",
};

const FILTERS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
] as const;

/**
 * Groups the feed into Today / This week / Earlier rather than a flat list.
 *
 * `now` is passed in rather than read from the clock so the grouping cannot
 * drift between the server render and hydration. It was previously pinned to
 * a literal `new Date("2026-11-02T12:00:00Z")`, which meant the headings were
 * computed against a fixed day in the past: a notification from this morning
 * filed itself under Earlier, and one labelled "Today" could be a fortnight
 * old.
 */
function bucketOf(iso: string, now: number) {
  const days = (now - new Date(iso).getTime()) / 86_400_000;
  if (days < 1) return "Today";
  if (days < 7) return "This week";
  return "Earlier";
}

export function NotificationsFeed({ user, initialItems }: { user: User; initialItems: Notification[] }) {
  const [items, setItems] = React.useState(initialItems);
  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]["key"]>("all");

  const unread = items.filter((n) => !n.readAt);
  const visible = filter === "unread" ? unread : items;

  /**
   * Optimistic locally, then written.
   *
   * Both of these used to update React state and nothing else, so "Mark all
   * read" emptied the list until the next refresh brought every item back.
   * The local update stays — the row should grey out the instant it is
   * clicked — but it is now followed by a write, and reverted if that write
   * fails rather than leaving the screen disagreeing with the database.
   */
  async function markRead(id: string) {
    const previous = items;
    setItems((prev) =>
      prev.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)),
    );

    const res = await markNotificationsReadAction({ ids: [id] });
    if (!res.ok) setItems(previous);
  }

  async function markAllRead() {
    const previous = items;
    const count = unread.length;
    const now = new Date().toISOString();
    setItems((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: now })));

    const res = await markNotificationsReadAction({});
    if (!res.ok) {
      setItems(previous);
      toast.error(res.error);
      return;
    }

    toast.success("All caught up", {
      description: `${count} notification${count === 1 ? "" : "s"} marked as read.`,
    });
  }

  // Stable for the life of the mount, so rows do not hop between headings
  // while the page is open.
  const [now] = React.useState(() => Date.now());

  const grouped = visible.reduce<Record<string, Notification[]>>((acc, n) => {
    const key = bucketOf(n.createdAt, now);
    (acc[key] ??= []).push(n);
    return acc;
  }, {});

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Notifications"
      subtitle={
        unread.length > 0
          ? `${unread.length} unread`
          : "Nothing unread — you're up to date"
      }
      actions={
        <>
          {unread.length > 0 && (
            <Button
              variant="secondary"
              onClick={markAllRead}
              leadingIcon={<CheckCheck aria-hidden />}
            >
              Mark all read
            </Button>
          )}
          <Button variant="secondary" asChild leadingIcon={<Settings aria-hidden />}>
            <Link href="/account/notifications">Preferences</Link>
          </Button>
        </>
      }
    >
      <div className="max-w-3xl space-y-5">
        <div className="flex gap-1.5" role="tablist" aria-label="Filter notifications">
          {FILTERS.map((f) => {
            const count = f.key === "unread" ? unread.length : items.length;
            return (
              <button
                key={f.key}
                role="tab"
                aria-selected={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-body-sm font-medium transition-colors",
                  filter === f.key
                    ? "bg-brand text-brand-fg"
                    : "bg-bg-muted text-fg-muted hover:text-fg",
                )}
              >
                {f.label} <span className="tnum">({count})</span>
              </button>
            );
          })}
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={filter === "unread" ? CheckCheck : BellOff}
            title={filter === "unread" ? "Nothing unread" : "No notifications yet"}
            description={
              filter === "unread"
                ? "You've read everything. New updates about your bookings and messages will appear here."
                : "Booking confirmations, host replies, payment receipts and check-in reminders all land here."
            }
            primaryAction={
              filter === "unread"
                ? { label: "Show all", onClick: () => setFilter("all") }
                : { label: "Find somewhere to stay", href: "/search" }
            }
          />
        ) : (
          Object.entries(grouped).map(([bucket, group]) => (
            <section key={bucket}>
              <h2 className="mb-2 px-1 text-overline text-fg-subtle">{bucket}</h2>
              <Card className="overflow-hidden">
                <ul className="divide-y divide-border-subtle">
                  {group.map((n) => {
                    const Icon = ICONS[n.icon];
                    const isUnread = !n.readAt;
                    return (
                      <li key={n.id} className="relative">
                        <Link
                          href={n.href}
                          onClick={() => markRead(n.id)}
                          className={cn(
                            "flex gap-3.5 p-4 transition-colors",
                            isUnread ? "bg-brand-subtle/35 hover:bg-brand-subtle/55" : "hover:bg-bg-subtle",
                          )}
                        >
                          <span
                            className={cn(
                              "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full",
                              TONES[n.icon],
                            )}
                          >
                            <Icon className="size-4" aria-hidden />
                          </span>

                          <span className="min-w-0 flex-1">
                            <span className="flex items-start justify-between gap-3">
                              <span
                                className={cn(
                                  "text-body",
                                  isUnread ? "font-semibold text-fg" : "text-fg",
                                )}
                              >
                                {n.title}
                              </span>
                              <span className="shrink-0 whitespace-nowrap text-caption text-fg-subtle">
                                {formatRelativeTime(n.createdAt)}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-body-sm text-fg-muted">{n.body}</span>
                            <span className="mt-1 block text-caption text-fg-subtle">
                              {formatDate(n.createdAt.slice(0, 10), "en-GB", "long")}
                            </span>
                          </span>

                          {isUnread && (
                            <span
                              className="mt-2 size-2 shrink-0 rounded-full bg-brand"
                              aria-label="Unread"
                            />
                          )}
                        </Link>

                        {isUnread && (
                          <button
                            type="button"
                            onClick={() => markRead(n.id)}
                            className="absolute bottom-3 right-3 z-10 rounded-md p-1.5 text-fg-subtle opacity-0 transition-opacity hover:bg-bg-muted hover:text-fg focus-visible:opacity-100 md:group-hover:opacity-100"
                            aria-label={`Mark "${n.title}" as read`}
                          >
                            <Check className="size-3.5" aria-hidden />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </section>
          ))
        )}

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="text-body font-medium text-fg">Too many notifications?</p>
              <p className="text-body-sm text-fg-muted">
                Choose exactly which events reach you, and on which channels.
              </p>
            </div>
            <Button variant="secondary" size="sm" asChild>
              <Link href="/account/notifications">Manage preferences</Link>
            </Button>
          </div>
        </Card>

        <p className="px-1 text-body-sm text-fg-subtle">
          <Badge tone="outline" size="sm" className="mr-2">
            Note
          </Badge>
          Receipts, payment failures and cancellation notices are always sent by email. Those are
          records you may need later, so they can&apos;t be switched off.
        </p>
      </div>
    </DashboardShell>
  );
}
