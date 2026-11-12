"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input } from "@/components/ui/form";
import {
  saveAmenityAction,
  savePropertyTypeAction,
  setTaxonomyActiveAction,
} from "@/server/actions/admin-taxonomy";

/**
 * Add or edit one entry in a taxonomy list.
 *
 * Both config screens had an "Add" button and a per-row "Edit" button, none
 * of which did anything — so the vocabulary every listing is described with
 * could only be changed by writing a migration.
 *
 * One component for both lists and for both operations: adding and editing
 * differ only in whether the key is already taken, and the database handles
 * that with an upsert. Two components would be two places to forget a field.
 */

type Kind = "amenity" | "property_type";

export function TaxonomyEditor({
  kind,
  /** Present when editing; absent when adding. */
  existing,
  groups,
  trigger,
}: {
  kind: Kind;
  existing?: {
    key: string;
    name: string;
    groupKey?: string;
    category?: string;
    description?: string;
    isFilterable?: boolean;
    isHighlight?: boolean;
    isActive?: boolean;
  };
  /** Valid group keys (amenities) or categories (property types). */
  groups: string[];
  trigger?: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, startTransition] = React.useTransition();

  const [form, setForm] = React.useState({
    key: existing?.key ?? "",
    name: existing?.name ?? "",
    group: existing?.groupKey ?? existing?.category ?? groups[0] ?? "",
    description: existing?.description ?? "",
    isFilterable: existing?.isFilterable ?? true,
    isHighlight: existing?.isHighlight ?? false,
    isActive: existing?.isActive ?? true,
  });

  function set<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  function save() {
    startTransition(async () => {
      const result =
        kind === "amenity"
          ? await saveAmenityAction({
              key: form.key,
              name: form.name,
              groupKey: form.group,
              isFilterable: form.isFilterable,
              isHighlight: form.isHighlight,
              isActive: form.isActive,
            })
          : await savePropertyTypeAction({
              key: form.key,
              name: form.name,
              category: form.group,
              description: form.description,
              isActive: form.isActive,
            });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setOpen(false);
      toast.success(existing ? "Saved." : "Added.");
      router.refresh();
    });
  }

  if (!open) {
    return (
      <span onClick={() => setOpen(true)} className="contents">
        {trigger ?? (
          <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
            Edit
          </Button>
        )}
      </span>
    );
  }

  return (
    <Card className="w-full">
      <div className="space-y-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Key"
            htmlFor="key"
            hint={
              existing
                ? "Fixed — listings already reference it."
                : "Lowercase, underscores. Permanent once listings use it."
            }
          >
            <Input
              value={form.key}
              onChange={(e) => set("key", e.target.value)}
              disabled={Boolean(existing)}
            />
          </Field>

          <Field label="Name" htmlFor="name" required>
            <Input value={form.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
        </div>

        <Field label={kind === "amenity" ? "Group" : "Category"} htmlFor="group" required>
          <Input
            value={form.group}
            onChange={(e) => set("group", e.target.value)}
            list={`${kind}-groups`}
          />
          <datalist id={`${kind}-groups`}>
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </Field>

        {kind === "property_type" && (
          <Field label="Description" htmlFor="description">
            <Input
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
        )}

        <div className="flex flex-wrap gap-5">
          {kind === "amenity" && (
            <>
              <Checkbox
                checked={form.isFilterable}
                onCheckedChange={(v) => set("isFilterable", v === true)}
                label="Filterable"
                description="Guests can search on it."
              />
              <Checkbox
                checked={form.isHighlight}
                onCheckedChange={(v) => set("isHighlight", v === true)}
                label="Highlight"
                description="Shown near the top of a listing."
              />
            </>
          )}
          <Checkbox
            checked={form.isActive}
            onCheckedChange={(v) => set("isActive", v === true)}
            label="Active"
            description="Offered on new listings and in filters."
          />
        </div>

        <div className="flex gap-2">
          <Button size="sm" disabled={pending || !form.name || !form.key} onClick={save}>
            {pending ? "Saving…" : existing ? "Save changes" : "Add"}
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** The add button, which opens the same editor with an empty form. */
export function AddTaxonomyButton({ kind, groups, label }: { kind: Kind; groups: string[]; label: string }) {
  const [open, setOpen] = React.useState(false);

  if (open) {
    return <TaxonomyEditor kind={kind} groups={groups} trigger={null} />;
  }

  return (
    <Button size="sm" onClick={() => setOpen(true)} leadingIcon={<Plus aria-hidden />}>
      {label}
    </Button>
  );
}

/** Deactivate or restore, without a form. */
export function TaxonomyActiveToggle({
  kind,
  entryKey,
  active,
}: {
  kind: Kind;
  entryKey: string;
  active: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();

  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await setTaxonomyActiveAction(kind, entryKey, !active);
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          toast.success(active ? "Hidden from new listings." : "Available again.");
          router.refresh();
        })
      }
    >
      {pending ? "…" : active ? "Deactivate" : "Restore"}
    </Button>
  );
}
