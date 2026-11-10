import Link from "next/link";
import type { Metadata } from "next";
import { CalendarX, Home, LifeBuoy, MessageCircle, ShieldAlert } from "lucide-react";

import { ContentPage } from "@/components/layout/content-page";
import { Badge } from "@/components/ui/badge";
import { HELP_ARTICLES } from "@/lib/content/help";

export const metadata: Metadata = {
  title: "Help centre",
  description: "Answers for guests and hosts, and how to reach a person.",
};

const ICONS: Record<string, typeof LifeBuoy> = {
  cancellations: CalendarX,
  hosting: Home,
  report: ShieldAlert,
};

export default function HelpIndexPage() {
  return (
    <ContentPage
      title="Help centre"
      intro="The questions we are asked most. If none of these cover it, a person will answer."
    >
      <ul className="not-prose grid gap-3 sm:grid-cols-2">
        {HELP_ARTICLES.map((a) => {
          const Icon = ICONS[a.slug] ?? LifeBuoy;
          return (
            <li key={a.slug}>
              <Link
                href={`/help/${a.slug}`}
                className="flex h-full flex-col gap-2 rounded-xl border border-border bg-surface p-5 transition-colors hover:border-border-strong hover:bg-bg-subtle"
              >
                <span className="flex items-center gap-2">
                  <Icon className="size-4 shrink-0 text-brand" aria-hidden />
                  <span className="text-body font-semibold text-fg">{a.title}</span>
                </span>
                <span className="text-body-sm text-fg-muted">{a.summary}</span>
                <Badge tone="neutral" size="sm" className="mt-auto w-fit">
                  {a.audience === "both" ? "Guests and hosts" : a.audience === "host" ? "Hosts" : "Guests"}
                </Badge>
              </Link>
            </li>
          );
        })}

        <li>
          <Link
            href="/help/contact"
            className="flex h-full flex-col gap-2 rounded-xl border border-brand bg-brand-subtle p-5 transition-colors hover:bg-brand-subtle/70"
          >
            <span className="flex items-center gap-2">
              <MessageCircle className="size-4 shrink-0 text-brand" aria-hidden />
              <span className="text-body font-semibold text-fg">Contact us</span>
            </span>
            <span className="text-body-sm text-fg-muted">
              Message support directly. Include a booking reference and the answer arrives faster.
            </span>
          </Link>
        </li>
      </ul>
    </ContentPage>
  );
}
