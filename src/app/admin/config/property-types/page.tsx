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
import { PROPERTY_CATEGORIES, PROPERTY_TYPES } from "@/lib/data/taxonomy";
import { requireMyProfile } from "@/server/queries/profiles";

export const metadata: Metadata = {
  title: "Property types",
  robots: { index: false, follow: false },
};

/**
 * The accommodation taxonomy.
 *
 * Each type belongs to a CATEGORY, and the category is what actually drives
 * behaviour: an entire_place books the whole unit, a hotel_room books one of
 * many identical instances, a shared_room books a single bed. Moving a type
 * between categories changes how its inventory is allocated, which is why that
 * column is called out rather than buried.
 */
export default async function AdminPropertyTypesPage() {
  const admin = await requireMyProfile();

  // Counted from real listings; this used to walk the property fixtures.
  const { propertyTypes } = await getTaxonomyUsage();
  const usage = new Map<string, number>(
    Object.entries(propertyTypes).map(([key, v]) => [key, v.total]),
  );
  const live = new Map<string, number>(
    Object.entries(propertyTypes).map(([key, v]) => [key, v.published]),
  );

  return (
    <DashboardShell
      user={admin}
      role="admin"
      tabs={adminTabs()}
      groups={await adminNav()}
      title="Property types"
      subtitle={`${PROPERTY_TYPES.length} types across ${PROPERTY_CATEGORIES.length} categories`}
      actions={
        <AddTaxonomyButton kind="property_type" groups={[]} label="Add type" />
      }
    >
      <div className="space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/admin/config">Back to configuration</Link>
        </Button>

        <Alert tone="info" icon={Info} title="Category drives inventory behaviour">
          Changing a type's category changes how its rooms are allocated at booking time, for
          listings that already exist. An entire_place reserves the whole unit; a hotel room
          reserves one instance out of many. Do not reclassify a type with live listings without
          migrating them deliberately.
        </Alert>

        {PROPERTY_CATEGORIES.map((category) => {
          const types = PROPERTY_TYPES.filter((t) => t.category === category.key);
          if (types.length === 0) return null;

          return (
            <Card key={category.key}>
              <CardHeader title={category.label} description={category.description} />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left">
                  <caption className="sr-only">{category.label} property types</caption>
                  <thead className="border-y border-border-subtle bg-bg-subtle">
                    <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                      <th scope="col" className="px-5 py-3 font-semibold">Type</th>
                      <th scope="col" className="px-5 py-3 font-semibold">Key</th>
                      <th scope="col" className="px-5 py-3 text-right font-semibold">Listings</th>
                      <th scope="col" className="px-5 py-3 text-right font-semibold">Published</th>
                      <th scope="col" className="px-5 py-3 text-right font-semibold">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {types.map((t) => {
                      const total = usage.get(t.key) ?? 0;
                      const published = live.get(t.key) ?? 0;
                      return (
                        <tr key={t.key}>
                          <th scope="row" className="px-5 py-3 font-normal">
                            <span className="block text-body-sm font-medium text-fg">{t.label}</span>
                            <span className="block max-w-80 text-body-sm text-fg-subtle">
                              {t.description}
                            </span>
                          </th>
                          <td className="px-5 py-3 font-mono text-body-sm text-fg-muted">{t.key}</td>
                          <td className="px-5 py-3 text-right text-body-sm tnum">
                            <span className={total === 0 ? "text-fg-subtle" : "text-fg"}>{total}</span>
                          </td>
                          <td className="px-5 py-3 text-right text-body-sm tnum">
                            {published > 0 ? (
                              <Badge tone="success" size="sm">{published} live</Badge>
                            ) : (
                              <span className="text-fg-subtle">—</span>
                            )}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <TaxonomyEditor
                              kind="property_type"
                              groups={[]}
                              existing={{ key: t.key, name: t.label }}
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
