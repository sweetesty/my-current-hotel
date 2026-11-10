"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { MessageSquare, Star, ThumbsUp, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/feedback";
import { RatingBars, RatingScore } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import type { Property, Review } from "@/lib/data/types";
import { usersById } from "@/lib/data/users";
import { formatDate, formatNumber, ratingLabel } from "@/lib/format";
import { cn, initials } from "@/lib/utils";

const TRIP_LABELS: Record<string, string> = {
  solo: "Solo traveller",
  couple: "Couple",
  family: "Family",
  business: "Business trip",
  friends: "Group of friends",
};

function Avatar({ userId, size = 40 }: { userId: string; size?: number }) {
  const user = usersById[userId];
  return (
    <span
      className="relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-subtle text-body-sm font-semibold text-brand-subtle-fg"
      style={{ width: size, height: size }}
    >
      {user?.avatarUrl ? (
        <SafeImage
          src={user.avatarUrl}
          alt=""
          fill
          sizes={`${size}px`}
          className="object-cover"
          wrapperClassName="absolute inset-0"
        />
      ) : (
        initials(user?.displayName ?? "?")
      )}
    </span>
  );
}

function ReviewCard({ review, clamp = true }: { review: Review; clamp?: boolean }) {
  const author = usersById[review.authorId];
  const [expanded, setExpanded] = React.useState(!clamp);
  const isLong = review.body.length > 280;

  return (
    <article className="space-y-3">
      <header className="flex items-start gap-3">
        <Avatar userId={review.authorId} />
        <div className="min-w-0 flex-1">
          <p className="text-body font-semibold text-fg">{author?.displayName ?? "Guest"}</p>
          <p className="text-body-sm text-fg-muted">
            {author?.city ? `${author.city}, ` : ""}
            {author?.countryCode}
            {review.tripType && ` · ${TRIP_LABELS[review.tripType]}`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star
              key={i}
              className={cn(
                "size-3.5",
                i < review.ratingOverall ? "fill-accent text-accent" : "fill-transparent text-border-strong",
              )}
              aria-hidden
            />
          ))}
          <span className="sr-only">{review.ratingOverall} out of 5</span>
        </div>
      </header>

      <p className="text-body-sm text-fg-subtle">
        Stayed {formatDate(review.stayedOn, "en-GB")}
        {review.publishedAt && ` · Reviewed ${formatDate(review.publishedAt.slice(0, 10), "en-GB")}`}
      </p>

      <p className={cn("text-body text-fg", !expanded && isLong && "line-clamp-4")}>{review.body}</p>

      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="text-body-sm font-medium text-brand underline underline-offset-4"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}

      {review.response && (
        <div className="rounded-lg border-l-2 border-brand bg-bg-subtle p-3.5">
          <p className="mb-1 flex items-center gap-2 text-body-sm font-semibold text-fg">
            <Avatar userId={review.response.authorId} size={24} />
            Response from {usersById[review.response.authorId]?.displayName ?? "the host"}
          </p>
          <p className="text-body-sm text-fg-muted">{review.response.body}</p>
        </div>
      )}

      {review.helpfulCount > 0 && (
        <p className="flex items-center gap-1.5 text-body-sm text-fg-subtle tnum">
          <ThumbsUp className="size-3.5" aria-hidden />
          {review.helpfulCount} found this helpful
        </p>
      )}
    </article>
  );
}

export function ReviewsSection({
  property,
  reviews,
}: {
  property: Property;
  reviews: Review[];
}) {
  const [open, setOpen] = React.useState(false);

  if (!reviews.length) {
    return (
      <EmptyState
        icon={MessageSquare}
        size="sm"
        title="No reviews yet"
        description="This is a new listing. Reviews appear here once guests have completed a stay — only people who actually stayed can leave one."
      />
    );
  }

  const preview = reviews.slice(0, 6);

  // Distribution across the five star bands, for the histogram.
  const distribution = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: reviews.filter((r) => Math.round(r.ratingOverall) === star).length,
  }));

  return (
    <div className="space-y-8">
      <div className="grid gap-8 lg:grid-cols-[320px_1fr]">
        <div className="space-y-5">
          <RatingScore value={property.ratingAvg} count={property.ratingCount} />
          <p className="text-body-sm text-fg-muted">
            {ratingLabel(property.ratingAvg)} — based on {formatNumber(property.ratingCount)} verified
            stays. Only guests who completed a booking can review.
          </p>
          <ul className="space-y-1.5">
            {distribution.map(({ star, count }) => (
              <li key={star} className="flex items-center gap-3">
                <span className="w-10 shrink-0 text-body-sm text-fg-muted tnum">{star} ★</span>
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg-muted">
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ width: `${reviews.length ? (count / reviews.length) * 100 : 0}%` }}
                  />
                </span>
                <span className="w-6 shrink-0 text-right text-body-sm text-fg-subtle tnum">{count}</span>
              </li>
            ))}
          </ul>
        </div>

        <RatingBars ratings={property.ratingBreakdown as unknown as Record<string, number>} />
      </div>

      <div className="grid gap-x-10 gap-y-8 border-t border-border-subtle pt-8 md:grid-cols-2">
        {preview.map((r) => (
          <ReviewCard key={r.id} review={r} />
        ))}
      </div>

      {reviews.length > preview.length && (
        <Dialog.Root open={open} onOpenChange={setOpen}>
          <Dialog.Trigger asChild>
            <Button variant="secondary">Show all {reviews.length} reviews</Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/45 animate-fade-in" />
            <Dialog.Content className="fixed inset-x-0 bottom-0 z-50 flex max-h-[88vh] flex-col rounded-t-2xl border-t border-border bg-surface animate-slide-up sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[85vh] sm:max-w-3xl sm:rounded-2xl sm:border">
              <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
                <Dialog.Title className="text-h2">
                  {formatNumber(reviews.length)} reviews
                </Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Close reviews">
                    <X aria-hidden />
                  </Button>
                </Dialog.Close>
              </div>
              <div className="flex-1 space-y-8 overflow-y-auto px-6 py-6">
                {reviews.map((r) => (
                  <ReviewCard key={r.id} review={r} clamp={false} />
                ))}
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}
