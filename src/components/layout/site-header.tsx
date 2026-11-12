"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowUpRight, Globe, Heart, LayoutDashboard, LogOut, type LucideIcon, MessageSquare,
  Monitor, Moon, Plane, Settings, Shield, Sun, User, Menu, X,
} from "lucide-react";

import { Logo } from "./logo";
import { Button } from "@/components/ui/button";
import { SafeImage } from "@/components/ui/safe-image";
import { SearchBar } from "@/components/search/search-bar";
import { useTheme } from "@/components/theme-provider";
import { CURRENCIES, type CurrencyCode } from "@/lib/format";
import { cn, initials } from "@/lib/utils";
import { ProductTabs } from "./product-tabs";
import { AUTOGO_URL } from "@/lib/partners";
import { signOutAction } from "@/lib/auth/actions";
import { useSession, type ClientSession } from "@/lib/auth/use-session";

/**
 * Global header.
 *
 * Signed-in state comes from the live Supabase session. The menu is a
 * CAPABILITY list, not a role switcher: one identity can hold guest and host
 * at the same time, so "My trips" stays visible to a host and the hosting and
 * admin entries appear only when those roles are actually held.
 */
export function SiteHeader({
  variant = "default",
}: {
  /** "transparent" overlays the homepage hero; "search" shows the compact search bar. */
  variant?: "default" | "transparent" | "search";
}) {
  // Real session, read on the client. See useSession() for why it is not
  // threaded down from the root layout.
  const { status, session } = useSession();
  const pathname = usePathname();
  const [scrolled, setScrolled] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Reset on navigation during render — see the note in dashboard-shell.
  const [lastPath, setLastPath] = React.useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    setMobileOpen(false);
  }

  const overlay = variant === "transparent" && !scrolled;

  return (
    <header
      className={cn(
        "sticky top-0 z-40 transition-[background-color,border-color,box-shadow] duration-200",
        overlay
          ? "border-b border-transparent bg-transparent"
          : "border-b border-border-subtle bg-surface/85 backdrop-blur-xl supports-[backdrop-filter]:bg-surface/75",
        scrolled && !overlay && "shadow-e1",
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:gap-4 sm:px-6">
        {/*
          The logo collapses to the mark alone once the compact search bar is
          present, so the two can never overlap on mid-size screens.
        */}
        <Logo
          className={cn("shrink-0", overlay && "text-white [&_span]:text-white")}
          showWordmark={variant !== "search"}
        />

        {/*
          Product strip. Hidden on the compact-search variant, where the search
          bar already competes with the logo for the same horizontal space.
        */}
        {variant !== "search" && <ProductTabs overlay={overlay} />}

        {variant === "search" && (
          <>
            <span className="hidden font-display text-[19px] leading-none tracking-tight text-fg xl:inline">
              <span className="font-normal">My Current</span>
              <span className="font-semibold">Hotel</span>
            </span>
            <div className="hidden min-w-0 flex-1 justify-center md:flex">
              <SearchBar size="compact" />
            </div>
          </>
        )}

        <div className={cn("ml-auto flex shrink-0 items-center gap-1", variant === "search" && "md:ml-0")}>
          {/*
            Points at the right destination for who is actually reading it,
            rather than at /host for everyone and letting the layout guard
            bounce non-hosts into onboarding. That redirect worked, but it
            dropped an admin or a guest into a host context with no warning —
            it reads as "the app logged me into someone else's account".
          */}
          <Link
            href={session?.isHost ? "/host/listings" : "/host/onboarding"}
            className={cn(
              "hidden whitespace-nowrap rounded-full px-3.5 py-2 text-body-sm font-medium transition-colors lg:block",
              overlay ? "text-white hover:bg-white/15" : "text-fg hover:bg-bg-muted",
            )}
          >
            {session?.isHost ? "My listings" : "List your property"}
          </Link>

          <CurrencyMenu overlay={overlay} />
          <ThemeMenu overlay={overlay} />

          {status === "loading" ? (
            // Reserve the trigger's footprint so the header does not reflow
            // once the session resolves.
            <div className="ml-1 size-[38px] rounded-full border border-border/50" aria-hidden />
          ) : session ? (
            <AccountMenu overlay={overlay} session={session} />
          ) : (
            <div className="hidden items-center gap-2 sm:flex">
              <Button variant={overlay ? "ghost" : "ghost"} size="sm" asChild>
                <Link href="/sign-in" className={cn(overlay && "text-white hover:bg-white/15")}>
                  Sign in
                </Link>
              </Button>
              <Button size="sm" asChild>
                <Link href="/sign-up">Register</Link>
              </Button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            className={cn(
              "ml-1 flex size-10 items-center justify-center rounded-md md:hidden",
              overlay ? "text-white hover:bg-white/15" : "text-fg hover:bg-bg-muted",
            )}
          >
            {mobileOpen ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </div>

      {mobileOpen && <MobileNav session={session} />}
    </header>
  );
}

/* ------------------------------------------------------------------ menus */

/**
 * Sign out.
 *
 * Not a link: a GET to /sign-in navigates away while leaving the session
 * cookie intact, which looks like a sign-out and is not one.
 *
 * Not a <form> inside DropdownMenu.Item either — that was the first attempt
 * and it silently did nothing. Radix closes the menu on select, which unmounts
 * the form before the browser submits it. preventDefault() on onSelect keeps
 * the item from closing the menu, and startTransition drives the Server Action
 * directly so there is no form to unmount.
 */
function SignOutMenuItem() {
  const [pending, startTransition] = React.useTransition();

  return (
    <DropdownMenu.Item
      onSelect={(e) => {
        e.preventDefault();
        startTransition(async () => {
          await signOutAction();
        });
      }}
      className="flex w-full cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-left text-body text-danger-fg outline-none transition-colors data-highlighted:bg-danger-bg"
    >
      <LogOut className="size-4" aria-hidden />
      {pending ? "Signing out…" : "Sign out"}
    </DropdownMenu.Item>
  );
}

function MenuItem({
  href,
  icon: Icon,
  children,
  danger,
}: {
  href: string;
  icon: LucideIcon;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <DropdownMenu.Item asChild>
      <Link
        href={href}
        className={cn(
          "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-body outline-none transition-colors",
          danger ? "text-danger-fg data-highlighted:bg-danger-bg" : "text-fg data-highlighted:bg-bg-muted",
        )}
      >
        <Icon className="size-4 shrink-0 text-fg-subtle" aria-hidden />
        {children}
      </Link>
    </DropdownMenu.Item>
  );
}

const menuContentClass =
  "z-50 min-w-56 rounded-xl border border-border bg-surface-overlay p-1.5 shadow-e3 animate-scale-in";

function AccountMenu({ overlay, session }: { overlay: boolean; session: ClientSession }) {
  const user = session;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          className={cn(
            /**
             * Hidden below md. On a phone the hamburger beside it opens a
             * DIFFERENT menu with different entries — two menus, overlapping
             * but not matching, inches apart. Whichever one you opened, you
             * could not be sure you had seen everything.
             *
             * The hamburger wins on mobile because it also carries Search
             * stays and Car rentals, which the account dropdown never had.
             * Sign out is added to it below so nothing is lost.
             */
            "ml-1 hidden items-center gap-2 rounded-full border p-1 pl-2.5 transition-colors md:flex",
            overlay
              ? "border-white/30 text-white hover:bg-white/15"
              : "border-border text-fg hover:border-border-strong hover:shadow-e1",
          )}
          aria-label="Account menu"
        >
          {/*
            * Hidden on small screens.
            *
            * The mobile nav button sits directly beside this one and is also
            * a hamburger, so a phone showed two identical icons a few pixels
            * apart opening different menus. On desktop there is no mobile
            * button, so the bars still do their job of marking this as a menu
            * rather than a bare avatar.
            */}
          <Menu className="hidden size-4 md:block" aria-hidden />
          <span className="relative flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-caption font-semibold text-brand-fg">
            {user.avatarUrl ? (
              <SafeImage
                src={user.avatarUrl}
                alt=""
                fill
                sizes="28px"
                className="object-cover"
                wrapperClassName="absolute inset-0"
              />
            ) : (
              initials(user.displayName)
            )}
          </span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={10} className={menuContentClass}>
          <div className="px-3 py-2">
            <p className="truncate text-body font-semibold text-fg">{user.displayName}</p>
            <p className="truncate text-body-sm text-fg-muted">{user.email}</p>
          </div>
          <DropdownMenu.Separator className="my-1.5 h-px bg-border-subtle" />
          <MenuItem href="/trips" icon={Plane}>My trips</MenuItem>
          <MenuItem href="/wishlists" icon={Heart}>Saved</MenuItem>
          <MenuItem href="/messages" icon={MessageSquare}>Messages</MenuItem>
          {/*
            A capability menu, not a role switcher. The same identity can be a
            guest and a host at once, so "My trips" stays visible to a host —
            what changes is whether the hosting and admin entries exist at all.

            A guest who has never hosted sees neither. They reach hosting
            through the "List your property" call to action, which leads to
            onboarding rather than a dashboard that would redirect them.
          */}
          {(user.isHost || user.isAdmin) && (
            <DropdownMenu.Separator className="my-1.5 h-px bg-border-subtle" />
          )}
          {user.isHost && (
            <MenuItem href="/host" icon={LayoutDashboard}>Host dashboard</MenuItem>
          )}
          {user.isAdmin && (
            <MenuItem href="/admin" icon={Shield}>Admin console</MenuItem>
          )}
          <DropdownMenu.Separator className="my-1.5 h-px bg-border-subtle" />
          <MenuItem href="/account" icon={User}>Profile</MenuItem>
          <MenuItem href="/account/preferences" icon={Settings}>Settings</MenuItem>
          <SignOutMenuItem />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const QUICK_CURRENCIES: CurrencyCode[] = ["NGN", "USD", "EUR", "GBP", "ZAR", "GHS", "KES"];

function CurrencyMenu({ overlay }: { overlay: boolean }) {
  const [currency, setCurrency] = React.useState<CurrencyCode>("NGN");
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          className={cn(
            "hidden items-center gap-1.5 rounded-full px-3 py-2 text-body-sm font-medium transition-colors sm:flex",
            overlay ? "text-white hover:bg-white/15" : "text-fg hover:bg-bg-muted",
          )}
          aria-label={`Currency: ${currency}. Change currency`}
        >
          <Globe className="size-4" aria-hidden />
          {currency}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={10} className={menuContentClass}>
          <p className="px-3 pb-1.5 pt-2 text-overline text-fg-subtle">Display currency</p>
          {QUICK_CURRENCIES.map((code) => (
            <DropdownMenu.Item
              key={code}
              onSelect={() => setCurrency(code)}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-6 rounded-md px-3 py-2 text-body outline-none transition-colors data-highlighted:bg-bg-muted",
                code === currency ? "font-semibold text-brand" : "text-fg",
              )}
            >
              <span>{CURRENCIES[code].name}</span>
              <span className="text-fg-muted">{CURRENCIES[code].symbol} {code}</span>
            </DropdownMenu.Item>
          ))}
          <p className="px-3 pb-2 pt-2 text-caption text-fg-subtle">
            Prices convert for display. You are charged in the property&apos;s currency.
          </p>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function ThemeMenu({ overlay }: { overlay: boolean }) {
  const { theme, setTheme } = useTheme();
  const options = [
    { key: "light", label: "Light", Icon: Sun },
    { key: "dark", label: "Dark", Icon: Moon },
    { key: "system", label: "System", Icon: Monitor },
  ] as const;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          className={cn(
            "flex size-10 items-center justify-center rounded-full transition-colors",
            overlay ? "text-white hover:bg-white/15" : "text-fg hover:bg-bg-muted",
          )}
          aria-label="Change theme"
        >
          <Sun className="size-4 dark:hidden" aria-hidden />
          <Moon className="hidden size-4 dark:block" aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={10} className={menuContentClass}>
          {options.map(({ key, label, Icon }) => (
            <DropdownMenu.Item
              key={key}
              onSelect={() => setTheme(key)}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-body outline-none transition-colors data-highlighted:bg-bg-muted",
                theme === key ? "font-semibold text-brand" : "text-fg",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The same action as the desktop menu item, as a plain button. */
function MobileSignOut() {
  const [pending, startTransition] = React.useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(async () => { await signOutAction(); })}
      className="mt-2 flex min-h-12 w-full items-center gap-3 border-t border-border-subtle text-body text-danger-fg"
    >
      <LogOut className="size-4" aria-hidden />
      {pending ? "Signing out…" : "Sign out"}
    </button>
  );
}

function MobileNav({ session }: { session: ClientSession | null }) {
  const signedIn = Boolean(session);
  const links = [
    { href: "/search", label: "Search stays", show: true },
    // Leaves this site. Flagged so it renders as a real anchor with
    // target="_blank" — next/link would replace the current page, which on a
    // phone means losing the search you were in the middle of.
    { href: AUTOGO_URL, label: "Car rentals", show: true, external: true },
    { href: "/trips", label: "My trips", show: signedIn },
    { href: "/wishlists", label: "Saved", show: signedIn },
    { href: "/messages", label: "Messages", show: signedIn },
    // Mirrors AccountMenu: hosting and admin appear only as capabilities the
    // signed-in identity actually holds.
    { href: "/host", label: "Host dashboard", show: Boolean(session?.isHost) },
    { href: "/admin", label: "Admin console", show: Boolean(session?.isAdmin) },
    { href: "/account", label: "Profile & settings", show: signedIn },
  ].filter((l) => l.show);

  return (
    <nav
      id="mobile-nav"
      className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-border-subtle bg-surface px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-2 md:hidden animate-fade-in"
    >
      <ul className="divide-y divide-border-subtle">
        {links.map((l) => (
          <li key={l.href}>
            {"external" in l && l.external ? (
              <a
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-12 items-center gap-1.5 text-body text-fg"
                aria-label={`${l.label} — opens autogo.ng in a new tab`}
              >
                {l.label}
                <ArrowUpRight className="size-3.5 shrink-0 opacity-60" aria-hidden />
              </a>
            ) : (
              <Link href={l.href} className="flex min-h-12 items-center text-body text-fg">
                {l.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
      {signedIn ? (
        /**
         * Sign out lives here now.
         *
         * It was only in the account dropdown, which is desktop-only as of
         * this change — so without it a phone would have no way to sign out
         * at all.
         */
        <MobileSignOut />
      ) : (
        <div className="mt-4 flex gap-2">
          <Button variant="secondary" block asChild><Link href="/sign-in">Sign in</Link></Button>
          <Button block asChild><Link href="/sign-up">Register</Link></Button>
        </div>
      )}
    </nav>
  );
}
