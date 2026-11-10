"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { Field, Select, Textarea } from "@/components/ui/form";
import { startThreadAction } from "@/server/actions/message";

type Recipient = {
  hostId: string;
  hostName: string;
  propertyId: string;
  propertyTitle: string;
  context: string;
};

const Schema = z.object({
  propertyId: z.string().min(1, "Choose who you are writing to"),
  body: z.string().trim().min(10, "Write at least a sentence"),
});

/**
 * Compose a new message.
 *
 * The recipient is a SELECT over hosts the guest already has a relationship
 * with, not a free-text field. The server re-derives the recipient from the
 * chosen property and refuses anything else — if this component let you pick
 * an arbitrary user id, the server would still reject it.
 */
export function NewMessageForm({
  recipients,
  preselectPropertyId,
}: {
  recipients: Recipient[];
  preselectPropertyId?: string;
}) {
  const router = useRouter();
  const [propertyId, setPropertyId] = React.useState(preselectPropertyId ?? "");
  const [body, setBody] = React.useState("");
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [sending, setSending] = React.useState(false);

  if (recipients.length === 0) {
    return (
      <EmptyState
        icon={Send}
        title="Nobody to message yet"
        description="You can message a host from any listing page, or once you have a booking with them."
        primaryAction={{ label: "Browse stays", href: "/search" }}
      />
    );
  }

  const chosen = recipients.find((r) => r.propertyId === propertyId);

  /**
   * Flag contact details BEFORE sending rather than silently stripping them
   * server-side. The redaction happens either way, but telling someone their
   * number will be removed is less confusing than them discovering the host
   * never received it.
   */
  const looksLikeContact =
    /\b\d{7,}\b/.test(body) ||
    /[\w.+-]+@[\w-]+\.[\w.]+/.test(body) ||
    /\b(whatsapp|telegram|instagram)\b/i.test(body);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Schema.safeParse({ propertyId, body });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSending(true);

    const result = await startThreadAction({
      propertyId: parsed.data.propertyId,
      subject: chosen?.propertyTitle,
      body: parsed.data.body,
    });

    setSending(false);

    if (!result.ok) {
      toast.error("Not sent", { description: result.error });
      return;
    }

    toast.success("Message sent", {
      description: `${chosen?.hostName ?? "The host"} has been notified.`,
    });
    // Straight into the conversation rather than the inbox — they just wrote
    // something and will want to see it as the host will.
    router.push(`/messages/${result.threadId}`);
    router.refresh();
  }

  return (
    <Card>
      <CardHeader title="Write a message" />
      <form onSubmit={submit} className="space-y-5 p-5 pt-0" noValidate>
        <Field label="About" htmlFor="propertyId" required error={errors.propertyId}>
          <Select
            id="propertyId"
            value={propertyId}
            onChange={(e) => setPropertyId(e.target.value)}
          >
            <option value="">Choose a property</option>
            {recipients.map((r) => (
              <option key={r.propertyId} value={r.propertyId}>
                {r.propertyTitle} — {r.hostName} ({r.context})
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Message" htmlFor="body" required error={errors.body}>
          <Textarea
            id="body"
            rows={6}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Is early check-in possible on the 14th? Our flight lands at 7am."
          />
        </Field>

        {looksLikeContact && (
          <p className="rounded-lg border border-warning-fg/30 bg-warning-bg p-3 text-body-sm text-warning-fg">
            That looks like a phone number or email address. Contact details are removed from
            messages until a booking is confirmed — the host will see the rest of your message
            with those parts missing.
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={sending} loadingText="Sending…" leadingIcon={<Send aria-hidden />}>
            Send message
          </Button>
          <Button type="button" variant="ghost" asChild>
            <Link href="/messages">Cancel</Link>
          </Button>
        </div>
      </form>
    </Card>
  );
}
