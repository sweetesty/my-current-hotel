import Link from "next/link";
import type { Metadata } from "next";

import { ContentPage } from "@/components/layout/content-page";
import { COMPANY_PAGES } from "@/lib/content/company";
import { HELP_ARTICLES } from "@/lib/content/help";
import { LEGAL_DOCS } from "@/lib/content/legal";
import { destinations } from "@/lib/data/destinations";
import { publishedProperties } from "@/lib/data/properties";

export const metadata: Metadata = {
  title: "Sitemap",
  description: "Every public page on My Current Hotel.",
};

/**
 * Human-readable sitemap.
 *
 * Built from the same sources the pages themselves render from, so it cannot
 * drift: adding a legal document or publishing a listing adds it here with no
 * second edit. A hand-maintained list of links is a list of links that will be
 * wrong within a month.
 *
 * Signed-in areas are named but not enumerated — the dashboards are behind
 * auth and listing their sub-routes helps nobody who cannot reach them.
 */
export default function SitemapPage() {
  const groups: { title: string; links: { href: string; label: string }[] }[] = [
    {
      title: "Browse",
      links: [
        { href: "/", label: "Home" },
        { href: "/search", label: "Search stays" },
        ...destinations.slice(0, 8).map((d) => ({
          href: `/search?destination=${encodeURIComponent(d.slug)}`,
          label: `Stays in ${d.city}`,
        })),
      ],
    },
    {
      title: "Accommodation",
      links: publishedProperties.map((p) => ({
        href: `/rooms/${p.slug}`,
        label: `${p.title} — ${p.city}`,
      })),
    },
    {
      title: "Company",
      links: COMPANY_PAGES.map((p) => ({ href: `/${p.slug}`, label: p.title })),
    },
    {
      title: "Help",
      links: [
        { href: "/help", label: "Help centre" },
        { href: "/help/contact", label: "Contact us" },
        ...HELP_ARTICLES.map((a) => ({ href: `/help/${a.slug}`, label: a.title })),
      ],
    },
    {
      title: "Legal",
      links: LEGAL_DOCS.map((d) => ({ href: `/legal/${d.slug}`, label: d.title })),
    },
    {
      title: "Your account",
      links: [
        { href: "/sign-in", label: "Sign in" },
        { href: "/sign-up", label: "Create an account" },
        { href: "/forgot-password", label: "Reset your password" },
        { href: "/trips", label: "My trips" },
        { href: "/wishlists", label: "Saved properties" },
        { href: "/messages", label: "Messages" },
        { href: "/account", label: "Profile and settings" },
      ],
    },
    {
      title: "Hosting",
      links: [
        { href: "/host/onboarding", label: "Become a host" },
        { href: "/host", label: "Host dashboard" },
        { href: "/host/calculator", label: "Earnings calculator" },
        { href: "/help/hosting", label: "Getting started as a host" },
        { href: "/legal/host-terms", label: "Host terms" },
      ],
    },
  ];

  return (
    <ContentPage title="Sitemap" intro="Every public page, generated from the live route data.">
      <div className="not-prose grid gap-8 sm:grid-cols-2">
        {groups.map((group) => (
          <section key={group.title}>
            <h2 className="mb-2 text-body font-semibold text-fg">{group.title}</h2>
            <ul className="space-y-1.5">
              {group.links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="text-body-sm text-fg-muted underline-offset-4 transition-colors hover:text-brand hover:underline"
                  >
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </ContentPage>
  );
}
