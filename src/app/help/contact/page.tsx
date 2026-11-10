"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Mail, MessageCircle } from "lucide-react";
import { z } from "zod";

import { ContentPage } from "@/components/layout/content-page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";

const TOPICS = [
  { value: "booking", label: "A booking I made" },
  { value: "payment", label: "A payment or refund" },
  { value: "listing", label: "A listing or a host" },
  { value: "hosting", label: "Hosting and payouts" },
  { value: "account", label: "My account" },
  { value: "safety", label: "A safety concern" },
  { value: "other", label: "Something else" },
] as const;

const ContactSchema = z.object({
  topic: z.string().min(1, "Choose what this is about"),
  email: z.string().trim().email("Enter a valid email address"),
  reference: z.string().trim().optional(),
  message: z.string().trim().min(20, "Give us at least a sentence or two — it saves a round trip"),
});

export default function ContactPage() {
  const [form, setForm] = React.useState({ topic: "", email: "", reference: "", message: "" });
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [sending, setSending] = React.useState(false);
  const [sent, setSent] = React.useState(false);

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();

    const parsed = ContactSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0])] = issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setSending(true);

    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(parsed.data),
    });

    setSending(false);
    if (res.ok) setSent(true);
    else setErrors({ message: "We could not send that. Try again, or email support@mycurrenthotel.com." });
  }

  if (sent) {
    return (
      <ContentPage title="Message sent">
        <Alert tone="success" icon={CheckCircle2} title="We have it">
          <p>
            A confirmation is on its way to <strong>{form.email}</strong>. We reply to most messages
            within one business day, and sooner for anything marked as a safety concern.
          </p>
        </Alert>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href="/help">Back to help centre</Link>
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setForm({ topic: "", email: "", reference: "", message: "" });
              setSent(false);
            }}
          >
            Send another
          </Button>
        </div>
      </ContentPage>
    );
  }

  return (
    <ContentPage
      title="Contact us"
      intro="A person reads every message. Telling us the booking reference up front removes an entire round trip."
    >
      <Card>
        <form onSubmit={submit} className="space-y-5 p-5" noValidate>
          <Field label="What is this about" htmlFor="topic" required error={errors.topic}>
            <Select
              id="topic"
              value={form.topic}
              onChange={(e) => set("topic", e.target.value)}
            >
              <option value="">Choose a topic</option>
              {TOPICS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Your email" htmlFor="email" required error={errors.email}>
            <Input
              id="email"
              type="email"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              leadingIcon={<Mail aria-hidden />}
            />
          </Field>

          <Field
            label="Booking reference"
            htmlFor="reference"
            hint="Optional, but it is the difference between an answer today and an answer after we ask you for it."
            error={errors.reference}
          >
            <Input
              id="reference"
              value={form.reference}
              onChange={(e) => set("reference", e.target.value)}
              placeholder="MCH-XXXXXX"
            />
          </Field>

          <Field label="Message" htmlFor="message" required error={errors.message}>
            <Textarea
              id="message"
              rows={6}
              value={form.message}
              onChange={(e) => set("message", e.target.value)}
              placeholder="What happened, and what you would like us to do about it."
            />
          </Field>

          <Button type="submit" loading={sending} loadingText="Sending…" leadingIcon={<MessageCircle aria-hidden />}>
            Send message
          </Button>
        </form>
      </Card>

      <Card>
        <div className="flex items-start gap-3 p-5">
          <Clock className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
          <div className="text-body-sm text-fg-muted">
            <p className="font-medium text-fg">Response times</p>
            <p>Most messages: within one business day.</p>
            <p>Safety concerns and active-stay problems: prioritised, usually within two hours.</p>
            <p>
              If someone is in immediate danger, contact local emergency services first — see{" "}
              <Link href="/help/report" className="text-brand underline underline-offset-4">
                reporting a problem
              </Link>
              .
            </p>
          </div>
        </div>
      </Card>
    </ContentPage>
  );
}
