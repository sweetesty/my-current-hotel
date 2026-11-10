"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { addImportFeedAction, removeFeedAction } from "@/server/actions/calendar-sync";

/**
 * Imported iCal feeds.
 *
 * Validation is stricter than "looks like a URL" on purpose: this value is
 * fetched by our server on a schedule, so an unvalidated field here is a
 * server-side request forgery waiting to happen. Only https, and the server
 * re-checks and resolves the host before fetching — a client-side check alone
 * stops typos, not attackers.
 */

const FeedSchema = z.object({
  unitId: z.string().min(1, "Choose which room type this feed covers"),
  label: z.string().trim().min(1, "Give it a name so you can tell feeds apart"),
  url: z
    .string()
    .trim()
    .url("Enter the full URL, starting with https://")
    .refine((u) => u.startsWith("https://"), "The feed must be served over https")
    .refine(
      (u) => !/^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.|\[?::1)/i.test(u),
      "That address is not reachable from our servers",
    ),
});

type Feed = { id: string; unitId: string; label: string; url: string; lastSyncedAt?: string };

export function CalendarSyncForm({
  units,
  initialFeeds = [],
}: {
  units: { id: string; name: string }[];
  /** Feeds already stored. Previously this list always started empty, which
   *  is why a reload made every connected calendar disappear. */
  initialFeeds?: Feed[];
}) {
  const [feeds, setFeeds] = React.useState<Feed[]>(initialFeeds);
  const [form, setForm] = React.useState({ unitId: units[0]?.id ?? "", label: "", url: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const parsed = FeedSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);

    const result = await addImportFeedAction({
      unitId: parsed.data.unitId,
      label: parsed.data.label,
      url: parsed.data.url,
    });

    setSaving(false);

    if (!result.ok) {
      toast.error("Not connected", { description: result.error });
      return;
    }

    // The id comes from the row that was actually written, so removing it
    // afterwards addresses the real feed rather than a local placeholder.
    setFeeds((f) => [
      ...f,
      { id: result.feed.id, unitId: parsed.data.unitId, label: parsed.data.label, url: parsed.data.url },
    ]);
    setForm({ unitId: units[0]?.id ?? "", label: "", url: "" });
    toast.success("Calendar connected", {
      description: "Dates booked elsewhere will be blocked here from the next sync.",
    });
  }

  async function remove(id: string) {
    const previous = feeds;
    setFeeds((f) => f.filter((x) => x.id !== id));

    const result = await removeFeedAction(id);
    if (!result.ok) {
      // Put it back. A feed that still exists but has vanished from the list
      // is worse than one that never disappeared: the host stops expecting
      // it to block dates, and it carries on doing so.
      setFeeds(previous);
      toast.error("Not disconnected", { description: result.error });
      return;
    }

    toast.success("Calendar disconnected", {
      description: "Dates it was blocking are bookable again after the next sync.",
    });
  }

  return (
    <div className="space-y-5">
      {feeds.length > 0 && (
        <ul className="divide-y divide-border-subtle rounded-lg border border-border">
          {feeds.map((feed) => (
            <li key={feed.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-48 flex-1">
                <p className="text-body-sm font-medium text-fg">{feed.label}</p>
                <p className="truncate text-body-sm text-fg-subtle">{feed.url}</p>
                <p className="text-body-sm text-fg-subtle">
                  {units.find((u) => u.id === feed.unitId)?.name}
                </p>
              </div>
              <Badge tone={feed.lastSyncedAt ? "success" : "neutral"} size="sm">
                {feed.lastSyncedAt ? "Synced" : "Awaiting first sync"}
              </Badge>
              <Button
                size="sm"
                variant="ghost"
                className="text-danger-fg"
                leadingIcon={<Trash2 aria-hidden />}
                onClick={() => remove(feed.id)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Room type" htmlFor="unitId" required error={errors.unitId}>
            <Select
              id="unitId"
              value={form.unitId}
              onChange={(e) => setForm((f) => ({ ...f, unitId: e.target.value }))}
            >
              {units.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Name"
            htmlFor="label"
            required
            hint="Where it comes from, so you can tell feeds apart."
            error={errors.label}
          >
            <Input
              id="label"
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              placeholder="e.g. Airbnb — studio"
            />
          </Field>
        </div>

        <Field
          label="iCal URL"
          htmlFor="url"
          required
          hint="The export link from the other platform. Must be https."
          error={errors.url}
        >
          <Input
            id="url"
            type="url"
            inputMode="url"
            value={form.url}
            onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
            placeholder="https://…/calendar.ics"
          />
        </Field>

        <Button type="submit" variant="secondary" loading={saving} loadingText="Adding…" leadingIcon={<Plus aria-hidden />}>
          Add feed
        </Button>
      </form>
    </div>
  );
}
