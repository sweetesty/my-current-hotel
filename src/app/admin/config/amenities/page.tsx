import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, Info, Plus } from "lucide-react";

import { AddTaxonomyButton, TaxonomyEditor } from "@/components/admin/taxonomy-editor";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { adminNav } from "@/components/layout/admin-nav";
import { adminTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { getTaxonomyUsage } from "@/server/queries/taxonomy-usage";
import { AMENITIES, AMENITY_GROUPS } from "@/lib/data/taxonomy";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = { title: "Amenities", robots: { index: false, follow: false } };

/**
 * The amenity vocabulary, grouped as hosts see it when they build a listing.
 *
 * Usage counts are real — computed across every listing — because the decision
 * this page exists to support is "can we retire this amenity", and that is
 * unanswerable without knowing who still depends on it.
 */
export default async function AdminAmenitiesPage() {
  const admin = await requireMyProfile();

  /**
   * Real usage, counted in the database.
   *
   * This looped over the property FIXTURES, so every count described the demo
   * catalogue and no real listing was represented at all.
   */
  const { amenities: amenityUsage } = await getTaxonomyUsage();
  const usage = new Map<string, number>(Object.entries(amenityUsage));

  const unused = AMENITIES.filter((a) => !usage.has(a.key));

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Amenities"
      subtitle={`${AMENITIES.length} amenities in ${AMENITY_GROUPS.length} groups`}
      actions={
        <AddTaxonomyButton
          kind="amenity"
          groups={AMENITY_GROUPS.map((g) => g.key)}
          label="Add amenity"
        />
      }
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/admin/config">Back to configuration</Link>
        </Button>

        <Alert tone="info" icon={Info} title="Changing this vocabulary is not free">
          Amenity keys are referenced by every listing and by saved search filters. Renaming a
          label is safe; removing a key orphans it on {usage.size} listing
          {usage.size === 1 ? "" : "s"} and silently breaks any saved search using it. Retire
          rather than delete.
        </Alert>

        {unused.length > 0 && (
          <Card>
            <CardHeader
              title={`${unused.length} unused`}
              description="Not selected by any listing. These are the only ones safe to remove outright."
            />
            <div className="flex flex-wrap gap-1.5 p-5 pt-0">
              {unused.map((a) => (
                <Badge key={a.key} tone="neutral" size="sm">{a.label}</Badge>
              ))}
            </div>
          </Card>
        )}

        {AMENITY_GROUPS.map((group) => {
          const items = AMENITIES.filter((a) => a.group === group.key);
          if (items.length === 0) return null;

          return (
            <Card key={group.key}>
              <CardHeader
                title={group.label}
                description={`${items.length} amenit${items.length === 1 ? "y" : "ies"}`}
              />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-left">
                  <caption className="sr-only">{group.label} amenities</caption>
                  <thead className="border-y border-border-subtle bg-bg-subtle">
                    <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                      <th scope="col" className="px-5 py-3 font-semibold">Label</th>
                      <th scope="col" className="px-5 py-3 font-semibold">Key</th>
                      <th scope="col" className="px-5 py-3 text-right font-semibold">In use</th>
                      <th scope="col" className="px-5 py-3 text-right font-semibold">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {items.map((a) => {
                      const count = usage.get(a.key) ?? 0;
                      return (
                        <tr key={a.key}>
                          <th scope="row" className="px-5 py-3 text-body-sm font-medium text-fg">
                            {a.label}
                            {a.isHighlight && (
                              <Badge tone="brand" size="sm" className="ml-2">Highlight</Badge>
                            )}
                          </th>
                          <td className="px-5 py-3 font-mono text-body-sm text-fg-muted">{a.key}</td>
                          <td className="px-5 py-3 text-right text-body-sm tnum">
                            <span className={count === 0 ? "text-fg-subtle" : "text-fg"}>
                              {count}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <TaxonomyEditor
                              kind="amenity"
                              groups={AMENITY_GROUPS.map((g) => g.key)}
                              existing={{
                                key: a.key,
                                name: a.label,
                                groupKey: a.group,
                              }}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          );
        })}
      </div>
    </DashboardShell>
  );
}
