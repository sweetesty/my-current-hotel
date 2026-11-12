import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { BadgeCheck, Clock, Languages, MessageSquare, Star } from "lucide-react";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { PropertyCard } from "@/components/property/property-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SafeImage } from "@/components/ui/safe-image";
import { getPublishedPropertiesByHost } from "@/server/queries/properties";
import { getReviewsForHost } from "@/server/queries/reviews";
import { getPublicProfile } from "@/server/queries/profiles";
import { formatDate } from "@/lib/format";

type Props = { params: Promise<{ hostId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { hostId } = await params;
  const host = await getPublicProfile(hostId);
  if (!host) return { title: "Host not found" };
  return {
    title: `${host.displayName} — host`,
    description: host.bio?.slice(0, 160),
  };
}

/**
 * Public host profile.
 *
 * PUBLIC, so it shows only what the public_profiles view exposes: display
 * name, photo, bio, response metrics, and the listings that are actually
 * published. Never the email, the phone number, the address, or anything about
 * their earnings — a guest deciding whether to trust someone needs the first
 * set and has no business with the second.
 */
export default async function HostProfilePage({ params }: Props) {
  const { hostId } = await params;

  /**
   * Real data, through the public profile view.
   *
   * This page read getUser, propertiesByHost and reviewsForHost from the
   * FIXTURES, so a real host id found nobody and a fixture id showed a
   * person who does not exist alongside listings that are not theirs.
   */
  const host = await getPublicProfile(hostId);
  if (!host) notFound();

  const [listings, allReviews] = await Promise.all([
    getPublishedPropertiesByHost(host.id),
    getReviewsForHost(host.id),
  ]);

  /**
   * A host with no published listing 404s.
   *
   * The old check asked isHost() and the account status. getPublicProfile
   * exposes neither — deliberately, since account status is nobody else's
   * business — so the test is the one that actually matters to a visitor:
   * is there anything here to see. An empty profile page still confirms an
   * account exists, which is what the original note was guarding against.
   */
  if (listings.length === 0) notFound();

  const reviews = allReviews.filter((r) => r.status === "published");

  const avgRating = listings.length
    ? listings.reduce((n, p) => n + p.ratingAvg * p.ratingCount, 0) /
      Math.max(1, listings.reduce((n, p) => n + p.ratingCount, 0))
    : null;

  const totalReviews = listings.reduce((n, p) => n + p.ratingCount, 0);

  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6 sm:py-14">
        {/* ------------------------------------------------------- identity */}
        <header className="mb-10 flex flex-wrap items-start gap-6">
          <span className="relative size-24 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
            <SafeImage
              src={host.avatarUrl}
              alt=""
              fill
              sizes="96px"
              priority
              className="object-cover"
              wrapperClassName="absolute inset-0"
            />
          </span>

          <div className="min-w-56 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-h2 text-fg">{host.displayName}</h1>
              {host.isSuperhost && <Badge tone="brand">Superhost</Badge>}
              {host.identityStatus === "verified" && (
                <Badge tone="success">
                  <span className="flex items-center gap-1">
                    <BadgeCheck className="size-3" aria-hidden />
                    Identity verified
                  </span>
                </Badge>
              )}
            </div>

            <p className="mt-1 text-body text-fg-muted">
              Hosting since {formatDate(host.memberSince, "en-GB")}
              {host.city && ` · based in ${host.city}`}
            </p>

            {host.bio && <p className="mt-3 max-w-[60ch] text-body text-fg">{host.bio}</p>}
          </div>

          <Button variant="secondary" leadingIcon={<MessageSquare aria-hidden />} asChild>
            <Link href={`/messages?host=${host.id}`}>Message host</Link>
          </Button>
        </header>

        {/* -------------------------------------------------------- metrics */}
        <ul className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric
            icon={Star}
            label="Rating"
            value={avgRating ? avgRating.toFixed(1) : "No reviews yet"}
            hint={totalReviews ? `${totalReviews} review${totalReviews === 1 ? "" : "s"}` : undefined}
          />
          <Metric
            icon={Clock}
            label="Response rate"
            value={host.responseRatePct ? `${host.responseRatePct}%` : "—"}
            hint={host.responseTimeMins ? `typically within ${formatMinutes(host.responseTimeMins)}` : undefined}
          />
          <Metric
            icon={BadgeCheck}
            label="Listings"
            value={String(listings.length)}
            hint={listings.length ? `in ${new Set(listings.map((l) => l.city)).size} ${new Set(listings.map((l) => l.city)).size === 1 ? "city" : "cities"}` : undefined}
          />
          <Metric
            icon={Languages}
            label="Speaks"
            value={host.languages?.length ? String(host.languages.length) : "—"}
            hint={host.languages?.join(", ")}
          />
        </ul>

        {/* ------------------------------------------------------- listings */}
        {listings.length > 0 && (
          <section className="mb-10">
            <h2 className="mb-5 text-h3 text-fg">
              {host.displayName.split(" ")[0]}&apos;s places
            </h2>
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {listings.map((property, i) => (
                <li key={property.id}>
                  <PropertyCard property={property} priority={i < 3} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* -------------------------------------------------------- reviews */}
        {reviews.length > 0 && (
          <section>
            <h2 className="mb-5 text-h3 text-fg">What guests say</h2>
            <ul className="grid gap-4 sm:grid-cols-2">
              {reviews.slice(0, 6).map((review) => (
                <li key={review.id}>
                  <Card>
                    <div className="p-5">
                      <div className="mb-2 flex items-center gap-1 text-warning-fg">
                        {Array.from({ length: 5 }, (_, i) => (
                          <Star
                            key={i}
                            className={i < Math.round(review.ratingOverall) ? "size-3.5 fill-current" : "size-3.5 opacity-30"}
                            aria-hidden
                          />
                        ))}
                        <span className="sr-only">{review.ratingOverall} out of 5</span>
                      </div>
                      <p className="text-body-sm text-fg">{review.body}</p>
                      <p className="mt-2 text-body-sm text-fg-subtle">
                        {formatDate(review.publishedAt ?? review.submittedAt, "en-GB")}
                      </p>
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <SiteFooter />
    </>
  );
}

/** "2 hours" / "35 minutes" — response time reads badly in raw minutes. */
function formatMinutes(mins: number) {
  if (mins < 60) return `${mins} minutes`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"}`;
}

function Metric({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof Star;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <li>
      <Card>
        <div className="p-5">
          <p className="flex items-center gap-2 text-caption uppercase tracking-wide text-fg-subtle">
            <Icon className="size-3.5" aria-hidden />
            {label}
          </p>
          <p className="mt-1 text-h4 text-fg tnum">{value}</p>
          {hint && <p className="truncate text-body-sm text-fg-muted">{hint}</p>}
        </div>
      </Card>
    </li>
  );
}
