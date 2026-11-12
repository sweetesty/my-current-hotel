"use client";

import * as React from "react";
import { MessageSquare, Search } from "lucide-react";

import { ThreadView } from "./thread-view";
import { EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import type { Thread } from "@/lib/data/types";
import type { ThreadContext } from "@/server/queries/thread-context";
import { formatRelativeTime } from "@/lib/format";
import { cn, initials } from "@/lib/utils";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "booking", label: "Bookings" },
  { key: "inquiry", label: "Enquiries" },
] as const;

/**
 * Split-pane inbox: list and thread side by side at lg, a single pane that
 * swaps on mobile. Shared by the guest inbox and the host inbox; only the
 * `basePath` and current user differ.
 */
export function Inbox({
  threads,
  currentUserId,
  basePath = "/messages",
  initialThreadId,
  context,
}: {
  threads: Thread[];
  currentUserId: string;
  basePath?: string;
  initialThreadId?: string;
  /**
   * Who and what these threads are about, resolved on the server.
   *
   * This component looked everything up in `usersById` / `propertiesById` —
   * the fixture maps — which return undefined for a real uuid. A conversation
   * with an actual host rendered as "?" with no name and no listing title.
   */
  context: ThreadContext;
}) {
  const [selectedId, setSelectedId] = React.useState<string | null>(
    initialThreadId ?? threads[0]?.id ?? null,
  );
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]["key"]>("all");

  const visible = threads.filter((t) => {
    if (filter === "unread" && !t.unreadFor.includes(currentUserId)) return false;
    if (filter === "booking" && t.context !== "booking") return false;
    if (filter === "inquiry" && t.context !== "inquiry") return false;

    if (!query.trim()) return true;
    const q = query.toLowerCase();
    const other = context.people[t.participantIds.find((id) => id !== currentUserId) ?? ""];
    return (
      t.subject.toLowerCase().includes(q) ||
      (other?.displayName ?? "").toLowerCase().includes(q) ||
      t.messages.some((m) => m.body.toLowerCase().includes(q))
    );
  });

  const selected = threads.find((t) => t.id === selectedId) ?? null;

  return (
    <div className="grid h-[calc(100dvh-13rem)] min-h-[520px] overflow-hidden rounded-xl border border-border bg-surface lg:grid-cols-[340px_1fr]">
      {/* ------------------------------------------------------- list pane */}
      <div
        className={cn(
          "flex min-h-0 flex-col border-border-subtle lg:border-r",
          selected && "hidden lg:flex",
        )}
      >
        <div className="space-y-3 border-b border-border-subtle p-3">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search messages"
            leadingIcon={<Search aria-hidden />}
            aria-label="Search messages"
          />
          <div className="flex gap-1.5" role="tablist" aria-label="Filter conversations">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                role="tab"
                aria-selected={filter === f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-full px-3 py-1 text-body-sm font-medium transition-colors",
                  filter === f.key
                    ? "bg-brand text-brand-fg"
                    : "bg-bg-muted text-fg-muted hover:text-fg",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <ul className="min-h-0 flex-1 divide-y divide-border-subtle overflow-y-auto">
          {visible.map((t) => {
            const other = context.people[t.participantIds.find((id) => id !== currentUserId) ?? ""];
            const property = t.propertyId ? context.properties[t.propertyId] : undefined;
            /**
             * A thread can legitimately have NO messages.
             *
             * This was asserted non-null with `!`, which held only while every
             * thread was seeded with a conversation already in it. Opening one
             * from "Message your host" creates it empty — by design, so the
             * guest writes the first line rather than the platform putting
             * words in their mouth — and the list then crashed on
             * `last.isSystem` before rendering anything.
             */
            const last = t.messages[t.messages.length - 1];
            const unread = t.unreadFor.includes(currentUserId);
            const isSelected = t.id === selectedId;

            return (
              <li key={t.id}>
                <button
                  onClick={() => setSelectedId(t.id)}
                  aria-current={isSelected ? "true" : undefined}
                  className={cn(
                    "flex w-full gap-3 p-3 text-left transition-colors",
                    isSelected ? "bg-brand-subtle" : "hover:bg-bg-subtle",
                  )}
                >
                  <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-subtle text-body-sm font-semibold text-brand-subtle-fg">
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
                    {unread && (
                      <span className="absolute -right-0.5 -top-0.5 size-3 rounded-full border-2 border-surface bg-brand" />
                    )}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span
                        className={cn(
                          "truncate text-body",
                          unread ? "font-semibold text-fg" : "text-fg",
                        )}
                      >
                        {other?.displayName}
                      </span>
                      <span className="shrink-0 text-caption text-fg-subtle">
                        {formatRelativeTime(t.lastMessageAt)}
                      </span>
                    </span>
                    {property && (
                      <span className="block truncate text-caption text-fg-subtle">
                        {property.title}
                      </span>
                    )}
                    <span
                      className={cn(
                        "mt-0.5 line-clamp-2 block text-body-sm",
                        unread ? "font-medium text-fg" : "text-fg-muted",
                      )}
                    >
                      {!last ? (
                        // Says what the thread IS, rather than showing a blank
                        // row that looks like a loading failure.
                        <span className="italic text-fg-subtle">No messages yet</span>
                      ) : last.isSystem ? (
                        last.body
                      ) : (
                        `${last.senderId === currentUserId ? "You: " : ""}${last.body}`
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>

        {visible.length === 0 && (
          <div className="p-6">
            <EmptyState
              icon={MessageSquare}
              size="sm"
              title="Nothing here"
              description={
                query
                  ? `No conversations match “${query}”.`
                  : "No conversations in this filter yet."
              }
            />
          </div>
        )}
      </div>

      {/* ----------------------------------------------------- thread pane */}
      <div className={cn("min-h-0", !selected && "hidden lg:block")}>
        {selected ? (
          <>
            <button
              onClick={() => setSelectedId(null)}
              className="w-full border-b border-border-subtle px-4 py-2.5 text-left text-body-sm font-medium text-brand lg:hidden"
            >
              ← All conversations
            </button>
            <ThreadView context={context} thread={selected} currentUserId={currentUserId} basePath={basePath} />
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-8">
            <EmptyState
              icon={MessageSquare}
              size="sm"
              title="Select a conversation"
              description="Pick a thread on the left to read it and reply."
              className="border-0 bg-transparent"
            />
          </div>
        )}
      </div>
    </div>
  );
}
