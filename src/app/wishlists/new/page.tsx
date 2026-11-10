"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Globe, Lock } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guestNav } from "@/components/layout/guest-nav";
import { guestTabs } from "@/components/layout/mobile-tabs";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Input, RadioCard, RadioGroup } from "@/components/ui/form";
import { currentGuest } from "@/lib/data/users";

const Schema = z.object({
  name: z.string().trim().min(1, "Give the list a name").max(60, "Keep it under 60 characters"),
  visibility: z.enum(["private", "public"]),
});

/**
 * Create a saved list.
 *
 * Private is the default and is listed first. A sharing control that defaults
 * to public is how people share things they did not mean to — and a list of
 * places someone is considering staying is more revealing than it looks.
 */
export default function NewWishlistPage() {
  const router = useRouter();
  const user = currentGuest;

  const [name, setName] = React.useState("");
  const [visibility, setVisibility] = React.useState("private");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [saving, setSaving] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Schema.safeParse({ name, visibility });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSaving(true);

    await new Promise((r) => setTimeout(r, 400));

    setSaving(false);
    toast.success("List created", { description: `“${parsed.data.name}” is ready to save into.` });
    router.push("/wishlists");
    router.refresh();
  }

  return (
    <DashboardShell
      user={user}
      role="guest"
      tabs={guestTabs(user.id)}
      groups={guestNav(user.id)}
      title="New list"
      subtitle="Group saved places by trip, by city, or however suits you."
    >
      <div className="max-w-xl space-y-5">
        <Button variant="ghost" size="sm" leadingIcon={<ArrowLeft aria-hidden />} asChild>
          <Link href="/wishlists">Back to lists</Link>
        </Button>

        <Card>
          <CardHeader title="Create a list" />
          <form onSubmit={submit} className="space-y-5 p-5 pt-0" noValidate>
            <Field label="Name" htmlFor="name" required error={errors.name}>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Lagos, December"
                maxLength={60}
                autoFocus
              />
            </Field>

            <Field label="Who can see it" htmlFor="visibility" required error={errors.visibility}>
              <RadioGroup value={visibility} onValueChange={setVisibility}>
                <RadioCard
                  value="private"
                  label="Private"
                  description="Only you. This is the default."
                />
                <RadioCard
                  value="public"
                  label="Anyone with the link"
                  description="No sign-in needed, and it will not appear in search. Anyone you send the link to can forward it."
                />
              </RadioGroup>
            </Field>

            <p className="flex items-start gap-2 rounded-lg border border-border bg-bg-subtle p-3 text-body-sm text-fg-muted">
              {visibility === "public" ? (
                <Globe className="mt-0.5 size-4 shrink-0" aria-hidden />
              ) : (
                <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
              )}
              {visibility === "public"
                ? "A shared list shows where you are thinking of staying and roughly when. Share it with people you would tell anyway."
                : "Nobody else can open this list, even with the link. You can change this later."}
            </p>

            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={saving} loadingText="Creating…">
                Create list
              </Button>
              <Button type="button" variant="ghost" onClick={() => router.back()}>
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </DashboardShell>
  );
}
