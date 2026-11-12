"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as Icons from "lucide-react";
import { ChevronLeft, Circle, Menu, X } from "lucide-react";

import { LogOut } from "lucide-react";

import { signOutAction } from "@/lib/auth/actions";
import { Logo } from "./logo";
import { MobileTabBar, type TabItem } from "./mobile-tab-bar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/safe-image";
import type { User } from "@/lib/data/types";
import { cn, initials } from "@/lib/utils";

export type NavItem = {
  href: string;
  label: string;
  /**
   * lucide-react icon NAME, not the component.
   *
   * Nav manifests are built in Server Components and handed to this Client
   * Component. React cannot serialise a function across that boundary, so the
   * icon travels as a string and is resolved here.
   */
  icon: string;
  badge?: number;
  /** Exact match only — stops a parent route staying highlighted on every child. */
  exact?: boolean;
};

export type NavGroup = { heading?: string; items: NavItem[] };

function NavIcon({ name, className }: { name: string; className?: string }) {
  const Icon = (Icons as unknown as Record<string, React.ElementType>)[name] ?? Circle;
  return <Icon className={className} aria-hidden />;
}

/**
 * One shell, three dashboards.
 *
 * Guest, host and admin share this layout and differ only by navigation
 * manifest, accent and density — so a fix to focus handling or the mobile
 * drawer lands in all three at once.
 */
function SignOutItem() {
  const [pending, startTransition] = React.useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => void (await signOutAction()))}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-body text-danger-fg transition-colors hover:bg-danger-bg disabled:opacity-60"
    >
      <LogOut className="size-4.5 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1 truncate">{pending ? "Signing out…" : "Sign out"}</span>
    </button>
  );
}

export function DashboardShell({
  user,
  groups,
  title,
  subtitle,
  actions,
  children,
  role,
  backHref,
  banner,
  tabs,
}: {
  user: User;
  groups: NavGroup[];
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  role: "guest" | "host" | "admin";
  backHref?: string;
  banner?: React.ReactNode;
  /** Thumb-reachable navigation. Falls back to the drawer when omitted. */
  tabs?: TabItem[];
}) {
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);

  /*
   * Close the drawer on navigation by adjusting state during render rather
   * than in an effect. React documents this pattern precisely for "reset when
   * a prop changes": it avoids the extra render pass an effect would cause.
   */
  const [lastPath, setLastPath] = React.useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setOpen(false);
  }

  const roleLabel = role === "guest" ? "Your account" : role === "host" ? "Hosting" : "Admin";

  const isActive = (item: NavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const nav = (
    <nav className="space-y-6" aria-label={`${roleLabel} navigation`}>
      {groups.map((group, gi) => (
        <div key={gi}>
          {group.heading && (
            <p className="mb-2 px-3 text-overline text-fg-subtle">{group.heading}</p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-body transition-colors",
                      active
                        ? "bg-brand-subtle font-semibold text-brand-subtle-fg"
                        : "text-fg-muted hover:bg-bg-muted hover:text-fg",
                    )}
                  >
                    <NavIcon
                      name={item.icon}
                      className={cn("size-4.5 shrink-0", active && "text-brand")}
                    />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.badge ? (
                      <Badge tone={active ? "brand" : "neutral"} size="sm" className="tnum">
                        {item.badge}
                      </Badge>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {/*
        Sign out, on every dashboard.

        It lived only in the header's account menu, so leaving the site meant
        going back to the front page first — from the account pages, the host
        dashboard and the admin console alike. On a phone that is three taps
        and a guess about where it went, and "how do I get out of this" is not
        a puzzle to set somebody.

        Here rather than in each nav list because this one shell renders all
        three, so one entry covers the sidebar and the mobile drawer at once.
      */}
      <div className="border-t border-border-subtle pt-4">
        <SignOutItem />
      </div>
    </nav>
  );

  return (
    <div className="min-h-dvh bg-bg-subtle">
      {/* ------------------------------------------------------------ topbar */}
      <header className="sticky top-0 z-40 border-b border-border-subtle bg-surface/90 backdrop-blur-xl">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex size-10 items-center justify-center rounded-md text-fg hover:bg-bg-muted lg:hidden"
            aria-label="Open navigation"
            aria-expanded={open}
          >
            <Menu className="size-5" aria-hidden />
          </button>

          <Logo />

          <span className="hidden rounded-full bg-bg-muted px-2.5 py-1 text-caption font-semibold text-fg-muted sm:inline">
            {roleLabel}
          </span>

          <div className="ml-auto flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              <Link href="/">Back to site</Link>
            </Button>
            <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-caption font-semibold text-brand-fg">
              <SafeImage
                src={user.avatarUrl}
                alt={user.displayName}
                fill
                sizes="36px"
                className="object-cover"
                wrapperClassName="absolute inset-0"
              />
              <span className="sr-only">{initials(user.displayName)}</span>
            </span>
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-[1400px] gap-8 px-4 py-6 sm:px-6">
        {/* ---------------------------------------------------- sidebar (lg) */}
        <aside className="hidden w-60 shrink-0 lg:block">
          <div className="sticky top-24">{nav}</div>
        </aside>

        {/* ------------------------------------------------------ drawer (sm) */}
        {open && (
          <>
            <div
              className="fixed inset-0 z-50 bg-black/45 animate-fade-in lg:hidden"
              onClick={() => setOpen(false)}
              aria-hidden
            />
            <div className="fixed inset-y-0 left-0 z-50 w-72 overflow-y-auto overscroll-contain border-r border-border bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] animate-fade-in lg:hidden">
              <div className="mb-6 flex items-center justify-between">
                <Logo />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex size-9 items-center justify-center rounded-md text-fg hover:bg-bg-muted"
                  aria-label="Close navigation"
                >
                  <X className="size-5" aria-hidden />
                </button>
              </div>
              {nav}
            </div>
          </>
        )}

        {/* ------------------------------------------------------------ main */}
        <main
          id="main"
          className={cn(
            "min-w-0 flex-1",
            // Clear the fixed bar plus the iOS home indicator.
            tabs ? "pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-16" : "pb-16",
          )}
        >
          {banner && <div className="mb-5">{banner}</div>}

          <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              {backHref && (
                <Link
                  href={backHref}
                  className="mb-2 inline-flex items-center gap-1 text-body-sm text-fg-muted transition-colors hover:text-fg"
                >
                  <ChevronLeft className="size-3.5" aria-hidden />
                  Back
                </Link>
              )}
              <h1 className="text-h1">{title}</h1>
              {subtitle && <p className="mt-1.5 text-body text-fg-muted">{subtitle}</p>}
            </div>
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
          </div>

          {children}
        </main>
      </div>

      {tabs && <MobileTabBar items={tabs} />}
    </div>
  );
}
