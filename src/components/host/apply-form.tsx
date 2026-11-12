"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { applyToHostAction } from "@/server/actions/host-application";

/**
 * Applying to host.
 *
 * Two optional questions, deliberately. The identity check does the
 * verifying; this is context for whoever reviews it, and a long form in
 * front of somebody who has not been accepted yet is how you lose the
 * applicants you wanted.
 */
export function ApplyForm() {
  const router = useRouter();
  const [about, setAbout] = React.useState("");
  const [propertySummary, setPropertySummary] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  return (
    <div className="space-y-4">
      <Field
        label="What would you like to host?"
        htmlFor="propertySummary"
        hint="A flat in Lekki, two rooms in a guesthouse — a sentence is plenty."
      >
        <Textarea
          value={propertySummary}
          onChange={(e) => setPropertySummary(e.target.value)}
          rows={2}
        />
      </Field>

      <Field
        label="Anything we should know?"
        htmlFor="about"
        hint="Optional. Previous hosting, how you manage the place, who meets guests."
      >
        <Textarea value={about} onChange={(e) => setAbout(e.target.value)} rows={4} />
      </Field>

      <Button
        disabled={pending}
        leadingIcon={<Send aria-hidden />}
        onClick={() =>
          startTransition(async () => {
            const result = await applyToHostAction({ about, propertySummary });

            if (!result.ok) {
              toast.error(result.error);
              return;
            }

            toast.success("Application sent", {
              description: "We will email you when it has been reviewed.",
            });
            router.refresh();
          })
        }
      >
        {pending ? "Sending…" : "Apply to host"}
      </Button>
    </div>
  );
}
