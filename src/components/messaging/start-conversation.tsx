"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Textarea } from "@/components/ui/form";
import { startThreadAction } from "@/server/actions/message";

/**
 * The first message in a conversation that does not exist yet.
 *
 * Every "Message guest" button on the host side linked to
 * /host/inbox?booking=<id>, and the inbox only ever SELECTED a thread that
 * already existed. If host and guest had never spoken — which is the case for
 * most reservations — the link opened an inbox with nothing selected, no
 * composer, and no explanation. The host could reply to a guest forever but
 * could never speak first.
 *
 * startThreadAction has existed the whole time and takes a bookingId. Nothing
 * called it from the host side.
 */
export function StartConversation({
  bookingId,
  propertyId,
  withName,
  basePath,
  subject,
}: {
  bookingId?: string;
  propertyId?: string;
  /** Who this will go to, for the heading. */
  withName: string;
  /** Where the inbox lives, so the new thread can be opened after sending. */
  basePath: string;
  subject?: string;
}) {
  const router = useRouter();
  const [body, setBody] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  function send() {
    const text = body.trim();
    if (!text) {
      toast.error("Write a message first.");
      return;
    }

    startTransition(async () => {
      const result = await startThreadAction({ bookingId, propertyId, subject, body: text });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      setBody("");
      toast.success("Message sent.");

      /**
       * Straight into the new thread.
       *
       * router.refresh() alone would re-render the inbox with the thread in
       * the list but nothing selected — the host would have to find the
       * conversation they just started, which is exactly the dead end this
       * component exists to remove.
       */
      router.push(`${basePath}?thread=${result.threadId}`);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader
        title={`Message ${withName}`}
        description="You haven't spoken about this reservation yet. This starts the conversation."
      />
      <div className="space-y-3 px-5 pb-5">
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          placeholder={`Hello ${withName.split(" ")[0] ?? ""}, …`}
          aria-label="Your message"
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter breaks the line — the convention every
            // messaging app uses, and the one a host's hands expect.
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />

        <div className="flex items-center justify-between gap-3">
          <p className="text-body-sm text-fg-subtle">
            Contact details are hidden until 48 hours before check-in.
          </p>
          <Button onClick={send} disabled={pending} leadingIcon={<Send aria-hidden />}>
            {pending ? "Sending…" : "Send"}
          </Button>
        </div>
      </div>
    </Card>
  );
}
