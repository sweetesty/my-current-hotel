import Link from "next/link";
import { ShieldCheck } from "lucide-react";

import { Logo } from "./logo";
import { brand } from "@/lib/brand";
import { destinations } from "@/lib/data/destinations";

const COLUMNS: { heading: string; links: { label: string; href: string }[] }[] = [
  {
    heading: "Support",
    links: [
      { label: "Help centre", href: "/help" },
      { label: "Safety information", href: "/trust" },
      { label: "Cancellation options", href: "/help/cancellations" },
      { label: "Report a listing", href: "/help/report" },
      { label: "Contact us", href: "/help/contact" },
    ],
  },
  {
    heading: "Hosting",
    links: [
      { label: "List your property", href: "/host" },
      { label: "Earnings calculator", href: "/host/calculator" },
      { label: "Host resources", href: "/help/hosting" },
      { label: "Community standards", href: "/trust#standards" },
      { label: "Host dashboard", href: "/host/listings" },
    ],
  },
  {
    heading: "Company",
    links: [
      { label: "About us", href: "/about" },
      { label: "Careers", href: "/careers" },
      { label: "Press", href: "/press" },
      { label: "Partners", href: "/partners" },
      { label: "Sitemap", href: "/sitemap" },
    ],
  },
  {
    heading: "Legal",
    links: [
      { label: "Terms of service", href: "/legal/terms" },
      { label: "Privacy policy", href: "/legal/privacy" },
      { label: "Cookie policy", href: "/legal/cookies" },
      { label: "Host terms", href: "/legal/host-terms" },
      { label: "Guest refund policy", href: "/legal/guest-refund-policy" },
    ],
  },
];

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-20 border-t border-border-subtle bg-bg-subtle">
      <div className="mx-auto max-w-[1320px] px-4 py-14 sm:px-6">
        <div className="grid gap-10 lg:grid-cols-[1.4fr_3fr]">
          <div>
            <Logo />
            <p className="mt-4 max-w-sm text-body text-fg-muted">{brand.description}</p>
            <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-success-bg px-3 py-1.5 text-body-sm font-medium text-success-fg">
              <ShieldCheck className="size-4" aria-hidden />
              Every host identity-verified
            </p>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            {COLUMNS.map((col) => (
              <div key={col.heading}>
                <h2 className="mb-3 text-overline text-fg-subtle">{col.heading}</h2>
                <ul className="space-y-2.5">
                  {col.links.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        className="link-underline text-body-sm text-fg-muted hover:text-fg"
                      >
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="mt-12 border-t border-border-subtle pt-8">
          <h2 className="mb-3 text-overline text-fg-subtle">Popular destinations</h2>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {destinations.map((d) => (
              <li key={d.slug}>
                <Link
                  href={`/search?place=${d.slug}`}
                  className="link-underline text-body-sm text-fg-muted hover:text-fg"
                >
                  Stays in {d.city}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-10 flex flex-col-reverse items-start justify-between gap-4 border-t border-border-subtle pt-6 sm:flex-row sm:items-center">
          <p className="text-body-sm text-fg-muted">
            © {year} {brand.legalName}. All rights reserved.
          </p>
          <ul className="flex items-center gap-5">
            {[
              { label: "Instagram", href: brand.social.instagram },
              { label: "X", href: brand.social.x },
              { label: "LinkedIn", href: brand.social.linkedin },
            ].map((s) => (
              <li key={s.label}>
                <a
                  href={s.href}
                  className="link-underline text-body-sm text-fg-muted hover:text-fg"
                >
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
