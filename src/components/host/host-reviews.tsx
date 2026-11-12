"use client";

import * as React from "react";

import type { Property, Review, User } from "@/lib/data/types";
import Link from "next/link";
import { MessageSquare, Star } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { postReviewReplyAction } from "@/server/actions/review-reply";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { hostNav } from "@/components/layout/host-nav";
import { hostTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { Textarea } from "@/components/ui/form";
import { RatingBars, RatingScore } from "@/components/ui/rating";
import { SafeImage } from "@/components/ui/safe-image";
import { usersById } from "@/lib/data/users";
import { formatDate, formatRating } from "@/lib/format";
import { cn } from "@/lib/utils";

export function HostReviews({
  host,
  properties,
  propertyMap,
  reviews,
}: {
  host: User;
  properties: Property[];
  propertyMap: Record<string, Property>;
  reviews: Review[];
}) {

  const [replyingTo, setReplyingTo] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  const [pending, startTransition] = React.useTransition();
  const router = useRouter();
  const [replied, setReplied] = React.useState<Set<string>>(new Set());

  const unanswered = reviews.filter((r) => !r.response && !replied.has(r.id));

  const published = properties.filter((p) => p.ratingCount > 0);
  const weightedAvg = published.length
    ? published.reduce((s, p) => s + p.ratingAvg * p.ratingCount, 0) /
      published.reduce((s, p) => s + p.ratingCount, 0)
    : 0;
  const totalCount = published.reduce((s, p) => s + p.ratingCount, 0);

  // Average each category across properties, weighted by review volume.
  const categories = ["cleanliness", "accuracy", "checkIn", "communication", "location", "value"] as const;
  const breakdown = Object.fromEntries(
    categories.map((c) => [
      c,
      published.length
        ? published.reduce((s, p) => s + p.ratingBreakdown[c] * p.ratingCount, 0) /
          published.reduce((s, p) => s + p.ratingCount, 0)
        : 0,
    ]),
  ) as Record<string, number>;

  /**
   * Posts the reply.
   *
   * This added the review id to a local Set and announced "Response
   * published". Nothing was written, so the reply vanished on reload and the
   * host believed they had answered a complaint that still sits unanswered
   * under their listing.
   */
  function postReply(reviewId: string) {
    const body = draft.trim();
    if (!body) return;

    startTransition(async () => {
      const result = await postReviewReplyAction({ reviewId, body });

      if (!result.ok) {
        // The draft is KEPT. Clearing a reply somebody just wrote because the
        // network hiccuped is how you lose it twice.
        toast.error(result.error);
        return;
      }

      setReplied((prev) => new Set(prev).add(reviewId));
      setReplyingTo(null);
      setDraft("");
      toast.success("Response published", {
        description: "Guests see your reply directly beneath their review.",
      });
      router.refresh();
    });
  }

  return (
    <DashboardShell
      user={host}
      role="host"
      tabs={hostTabs(host.id)}
      groups={hostNav(host.id)}
      title="Reviews"
      subtitle={
        totalCount > 0
          ? `${formatRating(weightedAvg)} average across ${totalCount} reviews`
          : "No reviews yet"
      }
    >
      <div className="space-y-6">
        {totalCount > 0 && (
          <div className="grid gap-5 lg:grid-cols-3">
            <Card>
              <div className="p-5">
                <RatingScore value={weightedAvg} count={totalCount} />
                <p className="mt-4 text-body-sm text-fg-muted">
                  Only guests who completed a stay can review. Neither side sees the other&apos;s
                  review until both are submitted or the 14-day window closes.
                </p>
              </div>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader title="Category scores" description="Weighted across all your properties" />
              <div className="px-5 pb-5">
                <RatingBars ratings={breakdown} />
                {breakdown.value < 4.6 && (
                  <p className="mt-4 rounded-lg bg-warning-bg px-3 py-2 text-body-sm text-warning-fg">
                    Value is your lowest score. That usually means the price is fine but expectations
                    were set slightly too high — worth a pass over your photos and description.
                  </p>
                )}
              </div>
            </Card>
          </div>
        )}

        {unanswered.length > 0 && (
          <Card className="border-brand/30 bg-brand-subtle">
            <div className="p-4">
              <p className="text-body font-semibold text-brand-subtle-fg">
                {unanswered.length} review{unanswered.length === 1 ? "" : "s"} without a response
              </p>
              <p className="mt-1 text-body-sm text-brand-subtle-fg/85">
                Replying — especially to critical reviews — is read by future guests and visibly
                raises conversion.
              </p>
            </div>
          </Card>
        )}

        {reviews.length === 0 ? (
          <EmptyState
            icon={Star}
            title="No reviews yet"
            description="After a guest checks out they have 14 days to review. Their review and yours publish together."
            primaryAction={{ label: "View reservations", href: "/host/reservations" }}
          />
        ) : (
          <ul className="space-y-4">
            {reviews.map((review) => {
              const author = usersById[review.authorId]!;
              const property = propertyMap[review.propertyId]!;
              const hasResponse = !!review.response || replied.has(review.id);

              return (
                <li key={review.id}>
                  <Card>
                    <div className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex min-w-0 gap-3">
                          <span className="relative size-11 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                            <SafeImage
                              src={author.avatarUrl}
                              alt=""
                              fill
                              sizes="44px"
                              className="object-cover"
                              wrapperClassName="absolute inset-0"
                            />
                          </span>
                          <div className="min-w-0">
                            <p className="text-body font-semibold text-fg">{author.displayName}</p>
                            <p className="text-body-sm text-fg-muted">
                              Stayed {formatDate(review.stayedOn, "en-GB")} ·{" "}
                              <Link
                                href={`/host/listings/${property.id}`}
                                className="underline-offset-4 hover:text-fg hover:underline"
                              >
                                {property.title}
                              </Link>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={cn(
                                "size-4",
                                i < review.ratingOverall
                                  ? "fill-accent text-accent"
                                  : "fill-transparent text-border-strong",
                              )}
                              aria-hidden
                            />
                          ))}
                          <span className="sr-only">{review.ratingOverall} out of 5</span>
                        </div>
                      </div>

                      <p className="mt-3 text-body text-fg">{review.body}</p>

                      {review.response && (
                        <div className="mt-4 rounded-lg border-l-2 border-brand bg-bg-subtle p-3.5">
                          <p className="mb-1 text-body-sm font-semibold text-fg">Your response</p>
                          <p className="text-body-sm text-fg-muted">{review.response.body}</p>
                        </div>
                      )}

                      {replied.has(review.id) && !review.response && (
                        <div className="mt-4 rounded-lg border-l-2 border-success bg-success-bg p-3.5">
                          <p className="text-body-sm font-semibold text-success-fg">
                            Your response has been published.
                          </p>
                        </div>
                      )}

                      {!hasResponse && (
                        <div className="mt-4">
                          {replyingTo === review.id ? (
                            <div className="space-y-3">
                              <label htmlFor={`reply-${review.id}`} className="sr-only">
                                Your response
                              </label>
                              <Textarea
                                id={`reply-${review.id}`}
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                placeholder="Thank them, address anything specific, and keep it short. Future guests read this."
                                maxLength={1000}
                                autoFocus
                              />
                              <div className="flex gap-2">
                                <Button
                                  size="sm"
                                  onClick={() => postReply(review.id)}
                                  disabled={pending || !draft.trim()}
                                >
                                  {pending ? "Publishing…" : "Publish response"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setReplyingTo(null);
                                    setDraft("");
                                  }}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-3">
                              <Button
                                size="sm"
                                variant="secondary"
                                leadingIcon={<MessageSquare aria-hidden />}
                                onClick={() => {
                                  setReplyingTo(review.id);
                                  setDraft("");
                                }}
                              >
                                Respond
                              </Button>
                              <Badge tone="warning" size="sm">No response yet</Badge>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </DashboardShell>
  );
}
