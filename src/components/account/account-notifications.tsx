"use client";

import * as React from "react";

import type { User } from "@/lib/data/types";
import { Lock, Save } from "lucide-react";
import { toast } from "sonner";
import { saveNotificationPrefsAction } from "@/server/actions/notification-prefs";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Switch } from "@/components/ui/form";
import {
  CHANNEL_LABELS, NOTIFICATION_CATEGORIES, defaultEnabled, eventsFor, isRequired,
  type Channel,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";

const CHANNELS: Channel[] = ["in_app", "email", "push", "sms"];

type Prefs = Record<string, Partial<Record<Channel, boolean>>>;

export function AccountNotifications({
  user,
  stored,
}: {
  user: User;
  /** What is actually saved, from notification_preferences. */
  stored: Record<string, Record<string, boolean>>;
}) {
  // A guest who also hosts sees both sets; roles are additive on one identity.
  const audience = user.roles.includes("host") ? "host" : "guest";
  const events = React.useMemo(
    () => [...eventsFor("guest"), ...(audience === "host" ? eventsFor("host") : [])]
      .filter((e, i, arr) => arr.findIndex((x) => x.key === e.key) === i),
    [audience],
  );

  const [prefs, setPrefs] = React.useState<Prefs>(() => {
    const initial: Prefs = {};
    for (const event of events) {
      initial[event.key] = Object.fromEntries(
        // A stored row wins; no row means this was never configured, so the
        // event default applies — the same rule enqueue_notification uses.
        CHANNELS.map((c) => [c, stored[event.key]?.[c] ?? defaultEnabled(event, c)]),
      );
    }
    return initial;
  });
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  function toggle(eventKey: string, channel: Channel, value: boolean) {
    setPrefs((p) => ({ ...p, [eventKey]: { ...p[eventKey], [channel]: value } }));
    setDirty(true);
  }

  /**
   * Saves for real.
   *
   * This was setTimeout(600) and a success toast — every switch reset on
   * reload, and somebody who turned marketing email off kept receiving it.
   *
   * REQUIRED events are not sent.
   *
   * Payment receipts and cancellation notices are always emailed, and the UI
   * shows them locked. Writing `enabled: true` rows for them anyway would put
   * a user-owned record in the way of something the user cannot change — and
   * the day that rule is relaxed, those stale rows would quietly become the
   * setting. The absence of a row is the honest representation.
   */
  async function save() {
    setSaving(true);

    const payload = events.flatMap((event) =>
      CHANNELS.filter((channel) => !isRequired(event, channel)).map((channel) => ({
        eventKey: event.key,
        channel,
        enabled: prefs[event.key]?.[channel] ?? defaultEnabled(event, channel),
      })),
    );

    const result = await saveNotificationPrefsAction({ prefs: payload });
    setSaving(false);

    if (!result.ok) {
      // `dirty` stays true: the switches on screen are not what is stored, and
      // disabling Save would strand the user with unsaved changes.
      toast.error(result.error);
      return;
    }

    setDirty(false);
    toast.success("Notification preferences saved");
  }

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="Notification preferences"
      subtitle="Choose which events reach you, and how."
      backHref="/notifications"
      actions={
        <Button onClick={save} loading={saving} loadingText="Saving…" disabled={!dirty} leadingIcon={<Save aria-hidden />}>
          Save changes
        </Button>
      }
    >
      <div className="max-w-4xl space-y-6">
        <Alert tone="info" icon={Lock} title="Some notifications can't be switched off">
          Payment receipts, failed charges and cancellation notices are always emailed. They are
          records you may need for a refund, an expense claim or a dispute, so we don&apos;t let you
          silence them. Everything marked <strong>Required</strong> below is in that category.
        </Alert>

        {NOTIFICATION_CATEGORIES.map((category) => {
          const inCategory = events.filter((e) => e.category === category.key);
          if (!inCategory.length) return null;

          return (
            <Card key={category.key}>
              <CardHeader title={category.label} description={category.description} />

              {/* Wide: a channel matrix. Narrow: stacked per-event switches. */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[640px] text-left">
                  <caption className="sr-only">
                    {category.label} notification channels
                  </caption>
                  <thead className="border-y border-border-subtle bg-bg-subtle">
                    <tr className="text-caption uppercase tracking-wide text-fg-subtle">
                      <th scope="col" className="px-5 py-2.5 font-semibold">Event</th>
                      {CHANNELS.map((c) => (
                        <th key={c} scope="col" className="w-24 px-3 py-2.5 text-center font-semibold">
                          {CHANNEL_LABELS[c]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {inCategory.map((event) => (
                      <tr key={event.key}>
                        <th scope="row" className="px-5 py-3.5 font-normal">
                          <span className="block text-body font-medium text-fg">{event.label}</span>
                          <span className="block text-body-sm text-fg-muted">{event.description}</span>
                        </th>
                        {CHANNELS.map((channel) => {
                          const supported = event.channels.includes(channel);
                          const required = isRequired(event, channel);
                          return (
                            <td key={channel} className="px-3 py-3.5 text-center">
                              {!supported ? (
                                <span className="text-body-sm text-fg-subtle" aria-label="Not available">
                                  —
                                </span>
                              ) : required ? (
                                <Badge tone="neutral" size="sm" className="mx-auto">
                                  <Lock aria-hidden />
                                  Required
                                </Badge>
                              ) : (
                                <span className="inline-flex">
                                  <Switch
                                    checked={!!prefs[event.key]?.[channel]}
                                    onCheckedChange={(v) => toggle(event.key, channel, v === true)}
                                    aria-label={`${event.label} via ${CHANNEL_LABELS[channel]}`}
                                  />
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-border-subtle md:hidden">
                {inCategory.map((event) => (
                  <div key={event.key} className="p-5">
                    <p className="text-body font-medium text-fg">{event.label}</p>
                    <p className="mb-3 text-body-sm text-fg-muted">{event.description}</p>
                    <div className="space-y-3">
                      {CHANNELS.filter((c) => event.channels.includes(c)).map((channel) => {
                        const required = isRequired(event, channel);
                        return (
                          <div key={channel} className="flex items-center justify-between gap-4">
                            <span className="text-body-sm text-fg">{CHANNEL_LABELS[channel]}</span>
                            {required ? (
                              <Badge tone="neutral" size="sm">
                                <Lock aria-hidden />
                                Required
                              </Badge>
                            ) : (
                              <Switch
                                checked={!!prefs[event.key]?.[channel]}
                                onCheckedChange={(v) => toggle(event.key, channel, v === true)}
                                aria-label={`${event.label} via ${CHANNEL_LABELS[channel]}`}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          );
        })}

        <Card>
          <CardHeader
            title="Quiet hours"
            description="Push and SMS are held back overnight in your local timezone. Anything urgent — a host cancelling on you — still comes through."
          />
          <div className="px-5 pb-5">
            <p className="text-body text-fg tnum">22:00 – 07:00 · {user.timezone ?? "Africa/Lagos"}</p>
          </div>
        </Card>

        <div className={cn("flex items-center gap-3", !dirty && "opacity-60")}>
          <Button onClick={save} loading={saving} loadingText="Saving…" disabled={!dirty}>
            Save changes
          </Button>
          {dirty && <p className="text-body-sm text-fg-muted">You have unsaved changes.</p>}
        </div>
      </div>
    </DashboardShell>
  );
}
