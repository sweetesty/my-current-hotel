"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import * as Icons from "lucide-react";
import { Circle } from "lucide-react";

import { cn } from "@/lib/utils";

export type TabItem = {
  href: string;
  label: string;
  /** lucide-react icon NAME — these manifests cross the server/client boundary. */
  icon: string;
  badge?: number;
  exact?: boolean;
};

function TabIcon({ name, className }: { name: string; className?: string }) {
  const Icon = (Icons as unknown as Record<string, React.ElementType>)[name] ?? Circle;
  return <Icon className={className} aria-hidden />;
}

/**
 * Mobile bottom navigation.
 *
 * A collapsed desktop sidebar is not a mobile navigation pattern — it buries
 * the four things people actually do behind a hamburger. This puts them under
 * the thumb instead, which is where a phone is actually held.
 *
 * Three details that matter on a real device:
 *   · `pb-[env(safe-area-inset-bottom)]` keeps the bar clear of the iOS home
 *     indicator, which otherwise sits on top of the last row of targets
 *   · every target is at least 56px tall — comfortably past the 44px minimum
 *   · the page needs matching bottom padding, or the last item of any list sits
 *     permanently underneath this bar
 */
export function MobileTabBar({ items }: { items: TabItem[] }) {
  const pathname = usePathname();

  const isActive = (item: TabItem) =>
    item.exact
      ? pathname === item.href
      : pathname === item.href || pathname.startsWith(`${item.href}/`);

  return (
    <nav
      aria-label="Primary"
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-border-subtle bg-surface/95 backdrop-blur-xl lg:hidden",
        "pb-[env(safe-area-inset-bottom)]",
      )}
    >
      <ul className="mx-auto flex max-w-lg items-stretch">
        {items.map((item) => {
          const active = isActive(item);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-2",
                  "transition-colors duration-150",
                  active ? "text-brand" : "text-fg-muted active:text-fg",
                )}
              >
                <span className="relative">
                  <TabIcon name={item.icon} className="size-5" />
                  {item.badge ? (
                    <span
                      className={cn(
                        "absolute -right-2 -top-1.5 flex min-w-4 items-center justify-center rounded-full px-1",
                        "bg-brand text-[10px] font-semibold leading-4 text-brand-fg tnum",
                      )}
                    >
                      {item.badge > 9 ? "9+" : item.badge}
                      <span className="sr-only"> unread</span>
                    </span>
                  ) : null}
                </span>
                <span className="text-[11px] font-medium leading-tight">{item.label}</span>

                {/* Active indicator sits on the top edge, away from the thumb. */}
                {active && (
                  <span
                    className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-brand"
                    aria-hidden
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
