import Link from "next/link";
import type { Metadata } from "next";
import { Search, ShieldCheck, UserCog } from "lucide-react";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge, VerificationBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Input } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import { formatDate } from "@/lib/format";
import type { AccountStatus } from "@/lib/data/types";
import { SignInMethod } from "@/components/admin/sign-in-method";
import { AccountStatusButton } from "@/components/admin/user-actions";
import { getAllBookings, getAllProperties, getAllUsers, getSignInMethods } from "@/server/queries/admin";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Users", robots: { index: false, follow: false } };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "hosts", label: "Hosts" },
  { key: "guests", label: "Guests only" },
  { key: "suspended", label: "Suspended" },
  { key: "unverified", label: "Unverified" },
] as const;

const STATUS_TONE: Record<AccountStatus, "success" | "danger" | "warning" | "neutral"> = {
  active: "success",
  suspended: "danger",
  pending_deletion: "warning",
  deleted: "neutral",
};

type Props = { searchParams: Promise<{ filter?: string; status?: string; q?: string }> };

export default async function AdminUsersPage({ searchParams }: Props) {
  const { filter, status, q } = await searchParams;
  const admin = await requireMyProfile();

  const activeKey = status === "suspended" ? "suspended" : (filter ?? "all");

  /**
   * Everyone, plus what they have on the platform.
   *
   * The listing and booking counts beside each row are read from two
   * collections fetched once, rather than a query per person — a page of two
   * hundred accounts would otherwise be four hundred round trips.
   */
  const [users, allProperties, allBookings] = await Promise.all([
    getAllUsers(500),
    getAllProperties(500),
    getAllBookings(500),
  ]);

  // Which of these accounts have a password and which came from Google.
  // Must follow the user fetch — it takes its ids from it.
  const signInMethods = await getSignInMethods(users.map((u) => u.id));

  let list = users.filter((u) => {
    switch (activeKey) {
      case "hosts":
        return u.roles.includes("host");
      case "guests":
        return !u.roles.includes("host") && !u.roles.some((r) => r.startsWith("admin_"));
      case "suspended":
        return u.accountStatus === "suspended";
      case "unverified":
        return u.identityStatus !== "verified";
      default:
        return true;
    }
  });

  if (q) {
    const needle = q.toLowerCase();
    list = list.filter(
      (u) =>
        u.displayName.toLowerCase().includes(needle) ||
        u.email.toLowerCase().includes(needle) ||
        (u.city ?? "").toLowerCase().includes(needle),
    );
  }

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Users"
      subtitle={`${users.length} accounts · ${users.filter((u) => u.roles.includes("host")).length} hosts`}
    >
      <div className="space-y-5">
        <Alert tone="info" icon={ShieldCheck}>
          Viewing a user record is logged. Impersonation is read-only, time-boxed to 30 minutes,
          requires a written reason and writes an audit entry on entry and exit.
        </Alert>

        <Card>
          <div className="flex flex-wrap items-center gap-3 p-4">
            <form className="min-w-56 flex-1" role="search">
              <label htmlFor="q" className="sr-only">
                Search users
              </label>
              <Input
                id="q"
                name="q"
                type="search"
                defaultValue={q}
                placeholder="Search by name, email or city"
                leadingIcon={<Search aria-hidden />}
              />
            </form>
            <nav className="flex flex-wrap gap-1.5" aria-label="Filter users">
              {FILTERS.map((f) => (
                <Link
                  key={f.key}
                  href={f.key === "all" ? "/admin/users" : `/admin/users?filter=${f.key}`}
                  aria-current={f.key === activeKey ? "page" : undefined}
                  className={
                    f.key === activeKey
                      ? "rounded-full bg-brand px-3.5 py-1.5 text-body-sm font-medium text-brand-fg"
                      : "rounded-full bg-bg-muted px-3.5 py-1.5 text-body-sm font-medium text-fg-muted transition-colors hover:text-fg"
                  }
                >
                  {f.label}
                </Link>
              ))}
            </nav>
          </div>
        </Card>

        {list.length === 0 ? (
          <EmptyState
            icon={UserCog}
            title="No users match"
            description={q ? `Nothing found for “${q}”.` : "No accounts in this filter."}
            primaryAction={{ label: "Clear filters", href: "/admin/users" }}
          />
        ) : (
          <Card>
            <CardHeader title={`${list.length} user${list.length === 1 ? "" : "s"}`} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left">
                <caption className="sr-only">User accounts</caption>
                <thead className="border-y border-border-subtle bg-bg-subtle">
                  <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                    <th scope="col" className="px-5 py-3 font-semibold">User</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Roles</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Identity</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Activity</th>
                    <th scope="col" className="px-5 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-5 py-3 text-right font-semibold">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {list.map((u) => {
                    const isHost = u.roles.includes("host");
                    const trips = allBookings.filter((b) => b.guestId === u.id).length;
                    const hosted = isHost ? allBookings.filter((b) => b.hostId === u.id).length : 0;
                    const listings = isHost ? allProperties.filter((p) => p.hostId === u.id).length : 0;

                    return (
                      <tr key={u.id}>
                        <th scope="row" className="px-5 py-4 font-normal">
                          <div className="flex items-center gap-3">
                            <span className="relative size-10 shrink-0 overflow-hidden rounded-full bg-brand-subtle">
                              <SafeImage
                                src={u.avatarUrl ?? ""}
                                alt=""
                                fill
                                sizes="40px"
                                className="object-cover"
                                wrapperClassName="absolute inset-0"
                              />
                            </span>
                            <div className="min-w-0">
                              <Link
                                href={`/admin/users/${u.id}`}
                                className="block truncate text-body font-semibold text-fg hover:text-brand"
                              >
                                {u.displayName}
                              </Link>
                              <span className="flex items-center gap-1 truncate text-body-sm text-fg-muted">
                                <SignInMethod providers={signInMethods[u.id] ?? []} />
                                {u.email}
                              </span>
                              <span className="block text-body-sm text-fg-subtle">
                                {u.city ? `${u.city}, ` : ""}
                                {u.countryCode} · joined {formatDate(u.memberSince, "en-GB")}
                              </span>
                            </div>
                          </div>
                        </th>

                        <td className="px-5 py-4">
                          <div className="flex flex-wrap gap-1">
                            {u.roles.map((r) => (
                              <Badge
                                key={r}
                                tone={r.startsWith("admin_") ? "danger" : r === "host" ? "brand" : "neutral"}
                                size="sm"
                              >
                                {r.replace("admin_", "admin · ")}
                              </Badge>
                            ))}
                          </div>
                        </td>

                        <td className="px-5 py-4">
                          <VerificationBadge status={u.identityStatus} size="sm" />
                        </td>

                        <td className="px-5 py-4 text-body-sm text-fg-muted tnum">
                          <span className="block">{trips} trips</span>
                          {isHost && (
                            <span className="block">
                              {listings} listings · {hosted} hosted
                            </span>
                          )}
                          {/*
                            "Active N ago" is gone, deliberately.

                            The fixture carried lastActiveAt; profiles has no
                            such column, so the platform does not track it.
                            Showing a plausible-looking recency from some other
                            field would be worse than showing nothing — an
                            admin deciding whether an account is dormant would
                            be reading a number we invented.
                          */}
                        </td>

                        <td className="px-5 py-4">
                          <Badge tone={STATUS_TONE[u.accountStatus]} size="sm">
                            {u.accountStatus === "active" ? "Active" : u.accountStatus.replace("_", " ")}
                          </Badge>
                        </td>

                        <td className="px-5 py-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button size="sm" variant="secondary" asChild>
                              <Link href={`/admin/users/${u.id}`}>View</Link>
                            </Button>
                            <AccountStatusButton userId={u.id} status={u.accountStatus} />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>
    </DashboardShell>
  );
}
