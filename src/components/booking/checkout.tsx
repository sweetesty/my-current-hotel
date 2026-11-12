"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Banknote, BedDouble, Building2, CalendarX2, Check, CreditCard, Hash,
  Lock, Shield, Smartphone, Users,
} from "lucide-react";
import { toast } from "sonner";

import { HoldTimer } from "./hold-timer";
import { TransferPayment } from "./transfer-payment";
import { PriceBreakdown } from "@/components/property/price-breakdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Checkbox, Field, Input, RadioCard, RadioGroup, Textarea } from "@/components/ui/form";
import { SafeImage } from "@/components/ui/safe-image";
import { CANCELLATION_POLICIES } from "@/lib/data/taxonomy";
import type { PriceBreakdown as Breakdown, Property, Unit } from "@/lib/data/types";
import { formatDate, formatDateRange, formatMoney } from "@/lib/format";
import { freeCancellationUntil } from "@/lib/pricing";
import {
  createHoldAction,
  createQuoteAction,
  initializePaymentAction,
} from "@/server/actions/booking";
import { bankTransferConfigured, getBankDetails } from "@/lib/bank-details";
import { payWithInline } from "@/lib/paystack-inline";
import { cn } from "@/lib/utils";

/**
 * Paystack channels available for a Nigerian merchant account. The provider is
 * abstracted so Flutterwave or an additional PSP can be added without touching
 * this component.
 */
/**
 * Two ways to pay, and they work very differently.
 *
 * `paystack` is one choice, not four. Card, USSD and mobile money were listed
 * as separate options here, but all three are Paystack channels chosen on
 * Paystack's own hosted page — offering them up front asked the guest to
 * decide something twice, and the second screen was the one that counted.
 *
 * `bank_transfer` is a different thing entirely: the guest moves the money
 * themselves and uploads proof, and an admin matches it to the bank statement
 * before the booking is confirmed. Nothing about it is instant, and the copy
 * says so rather than implying otherwise — the old "Confirms in seconds" was
 * describing a Paystack virtual account that was never wired up.
 */
const PAYMENT_METHODS = [
  {
    key: "paystack",
    label: "Pay with Paystack",
    description: "Card, bank, USSD or mobile money. Confirms instantly.",
    Icon: CreditCard,
  },
  {
    key: "bank_transfer",
    label: "Bank transfer",
    description: "Transfer from your bank, then upload the receipt. We confirm once it lands.",
    Icon: Banknote,
  },
] as const;

type Step = "details" | "payment" | "processing" | "transfer";

export function Checkout({
  property,
  unit,
  breakdown,
  checkIn,
  checkOut,
  adults,
  childrenCount,
  rooms,
  guest,
}: {
  /**
   * The SIGNED-IN guest.
   *
   * These fields were prefilled from `guest` — one hardcoded fixture
   * person — so the "Who is staying" form opened with somebody else's name,
   * email and phone already in it. Anyone who did not notice and edit every
   * field would have sent a stranger's contact details to the host, on their
   * own booking, and received no confirmation themselves.
   */
  guest: { givenName: string; familyName: string; email: string; phone?: string };
  property: Property;
  unit: Unit;
  breakdown: Breakdown;
  checkIn: string;
  checkOut: string;
  adults: number;
  /** Named to avoid colliding with React's reserved `children` prop. */
  childrenCount: number;
  rooms: number;
}) {
  const router = useRouter();
  const [step, setStep] = React.useState<Step>("details");
  const [method, setMethod] = React.useState<string>("paystack");
  const [expired, setExpired] = React.useState(false);
  const [errors, setErrors] = React.useState<Record<string, string>>({});

  const [form, setForm] = React.useState({
    firstName: guest.givenName,
    lastName: guest.familyName,
    email: guest.email,
    phone: guest.phone ?? "",
    requests: "",
    arrivalTime: "",
    agreed: false,
    travellingForWork: false,
  });

  /**
   * The booking reference, once a hold exists.
   *
   * Needed by the transfer step: the receipt is attached to a real booking,
   * so the hold has to be created before the guest can upload anything.
   */
  const [bookingRef, setBookingRef] = React.useState<string | null>(null);

  /**
   * Where transfers go, and whether to offer them at all.
   *
   * An unconfigured account hides the option rather than showing a
   * placeholder: a guest who picks transfer, follows the instructions and
   * sends money nowhere is far worse off than one who only saw Paystack.
   */
  const bankDetails = getBankDetails();
  const methods = PAYMENT_METHODS.filter(
    (m) => m.key !== "bank_transfer" || bankTransferConfigured(),
  );

  /** The server-issued quote. Null until the guest reaches the payment step. */
  const [quoteId, setQuoteId] = React.useState<string | null>(null);
  const [quoting, setQuoting] = React.useState(false);

  /**
   * Hold deadline, set from the QUOTE's expires_at once the server issues one.
   *
   * It used to be `Date.now() + PLATFORM.holdMinutes` guessed on the client,
   * which meant the countdown was decorative — it could disagree with the
   * database by any amount and the guest would never know until their booking
   * failed. Now the timer only appears once there is a real deadline to count
   * down to.
   */
  const [holdExpiresAt, setHoldExpiresAt] = React.useState<number | null>(null);

  const policy = CANCELLATION_POLICIES[property.cancellationTier];
  const freeCancel = freeCancellationUntil(property.cancellationTier, checkIn);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  }

  function validateDetails() {
    const next: Record<string, string> = {};
    if (!form.firstName.trim()) next.firstName = "Enter the first name on the booking";
    if (!form.lastName.trim()) next.lastName = "Enter the last name on the booking";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email)) next.email = "Enter a valid email address";
    if (form.phone.replace(/\D/g, "").length < 10) {
      next.phone = "Enter a phone number the host can reach you on";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  /**
   * Step 1 → 2. Creates the QUOTE.
   *
   * The quote is where the price is decided, and it is decided by the
   * DATABASE: createQuoteAction sends a unit and dates, never an amount.
   * Migration 0009 revoked the client's ability to insert a quote at all,
   * which is what makes a forged ₦0.01 booking impossible.
   *
   * It happens here rather than on confirm so the guest sees the real hold
   * countdown while they are entering card details, instead of discovering at
   * the last moment that the price moved.
   */
  async function goToPayment() {
    if (!validateDetails()) {
      toast.error("Check the highlighted fields", {
        description: "We need these details to confirm your booking with the host.",
      });
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
      return;
    }

    setQuoting(true);
    const result = await createQuoteAction({
      unitId: unit.id,
      checkIn,
      checkOut,
      adults,
      children: childrenCount,
      infants: 0,
      rooms,
    });
    setQuoting(false);

    if (!result.ok) {
      toast.error("We could not hold those dates", { description: result.error });
      return;
    }

    setQuoteId(result.quoteId);
    setHoldExpiresAt(new Date(result.expiresAt).getTime());
    setStep("payment");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /**
   * Step 2 → Paystack. Creates the HOLD, then starts the payment.
   *
   * Two separate server calls on purpose:
   *
   *   createHoldAction      reserves a specific physical room via
   *                         FOR UPDATE SKIP LOCKED and the exclusion
   *                         constraint. This is the moment the dates become
   *                         genuinely unavailable to anyone else.
   *   initializePaymentAction  reads the amount from the booking ROW — never
   *                         from this component — and returns a Paystack
   *                         authorization URL.
   *
   * The booking is NOT marked paid here. It is marked paid only when the
   * signed `charge.success` webhook is verified server-side. A client that
   * claims it paid is a client, not a receipt.
   */
  async function pay() {
    if (!form.agreed) {
      setErrors({ agreed: "You need to accept the terms and cancellation policy to continue" });
      return;
    }
    if (expired) {
      toast.error("Your hold expired", { description: "Re-check availability to get a fresh quote." });
      return;
    }
    if (!quoteId) {
      toast.error("Something went wrong", { description: "Go back and re-enter your details." });
      setStep("details");
      return;
    }

    setStep("processing");

    const hold = await createHoldAction({
      quoteId,
      guestMessage: form.travellingForWork ? "Travelling for work." : undefined,
      specialRequests: form.requests.trim() || undefined,
      // The host needs a way to reach whoever is arriving.
      guestPhone: form.phone.trim() || undefined,
    });

    if (!hold.ok) {
      setStep("payment");
      toast.error("We could not complete your booking", { description: hold.error });
      return;
    }

    /**
     * Bank transfer stops here, with a real booking and no payment.
     *
     * The hold is what protects the dates while the guest goes to their
     * banking app, and expire_stale_holds releases them if they never come
     * back. Paystack is not called at all — there is no transaction for it to
     * initialise.
     */
    if (method === "bank_transfer") {
      setBookingRef(hold.bookingRef);
      setStep("transfer");
      return;
    }

    const payment = await initializePaymentAction(hold.bookingRef);

    if (!payment.ok) {
      /**
       * The booking exists but is unpaid, and that is a RECOVERABLE state
       * rather than a failure: the hold still protects the dates, and
       * expire_stale_holds() releases them if the guest walks away. Sending
       * them to the booking page lets them retry payment on the real
       * reservation instead of starting over and racing themselves for the
       * same room.
       */
      toast.error("We could not start the payment", {
        description: `${payment.error} Your dates are held — you can retry from your trip.`,
      });
      router.push(`/trips/${hold.bookingRef}`);
      return;
    }

    /**
     * Paystack opens as a modal over this page.
     *
     * The guest keeps our header, our colours and the booking summary beside
     * them. It also removes the callback redirect entirely — a missing
     * /processing route is what previously left a paying guest on a 404 — and
     * it behaves identically on a dev machine and in production, with no
     * public URL involved.
     *
     * It RESUMES the transaction the server priced. Nothing about the amount
     * comes from here.
     */
    const outcome = await payWithInline(payment.accessCode).catch((err) => ({
      kind: "error" as const,
      message: err instanceof Error ? err.message : "Paystack could not be opened",
    }));

    if (outcome.kind === "cancelled") {
      setStep("payment");
      toast.message("Payment cancelled", {
        description: "Your dates are still held — you can try again.",
      });
      return;
    }

    if (outcome.kind === "error") {
      setStep("payment");
      toast.error("That payment did not go through", {
        description: `${outcome.message} Your dates are still held.`,
      });
      return;
    }

    /**
     * `success` means the guest finished at Paystack — NOT that the booking
     * is confirmed.
     *
     * A browser callback is a hint, never proof: it is client-side and
     * therefore forgeable. The processing page asks our own server, which
     * asks Paystack with our secret key, and settles only on that answer.
     */
    router.push(`/bookings/${hold.bookingRef}/processing`);
  }

  const guestLabel = `${adults} adult${adults === 1 ? "" : "s"}${childrenCount ? `, ${childrenCount} child${childrenCount === 1 ? "" : "ren"}` : ""}`;

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-8 sm:px-6">
      {/* ----------------------------------------------------------- header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-h1">
            {step === "payment" ? "Payment" : step === "processing" ? "Confirming your booking" : "Your details"}
          </h1>
          <p className="mt-1 text-body text-fg-muted">
            Step {step === "details" ? 1 : 2} of 2 · {property.title}
          </p>
        </div>
        {step !== "processing" && holdExpiresAt !== null && (
          <HoldTimer expiresAt={holdExpiresAt} onExpire={() => setExpired(true)} />
        )}
      </div>

      {/* --------------------------------------------------------- progress */}
      <ol className="mb-8 flex items-center gap-2" aria-label="Checkout progress">
        {(["details", "payment"] as const).map((s, i) => {
          const done = step === "payment" && s === "details";
          const active = step === s;
          return (
            <li key={s} className="flex flex-1 items-center gap-2">
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-caption font-semibold tnum",
                  done
                    ? "bg-success text-white"
                    : active
                      ? "bg-brand text-brand-fg"
                      : "bg-bg-muted text-fg-subtle",
                )}
                aria-current={active ? "step" : undefined}
              >
                {done ? <Check className="size-3.5" aria-hidden /> : i + 1}
              </span>
              <span className={cn("text-body-sm", active ? "font-semibold text-fg" : "text-fg-muted")}>
                {s === "details" ? "Your details" : "Payment"}
              </span>
              <span className={cn("ml-1 h-px flex-1", done ? "bg-success" : "bg-border")} aria-hidden />
            </li>
          );
        })}
      </ol>

      {expired && (
        <Alert tone="danger" title="Your hold has expired" className="mb-6">
          These dates are back in general availability. Nothing has been charged. Re-check
          availability on the listing to get a fresh quote.
          <div className="mt-3">
            <Button size="sm" variant="secondary" asChild>
              <Link href={`/rooms/${property.slug}`}>Back to the listing</Link>
            </Button>
          </div>
        </Alert>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_380px] lg:gap-10">
        {/* ------------------------------------------------------------ main */}
        <div className="min-w-0 space-y-6">
          {step === "details" && (
            <>
              <Card>
                <div className="space-y-5 p-5">
                  <h2 className="text-h2">Who is staying</h2>
                  <p className="-mt-3 text-body-sm text-fg-muted">
                    These details go to the host so they can prepare for your arrival and reach you
                    if plans change.
                  </p>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="First name" htmlFor="firstName" required error={errors.firstName}>
                      <Input
                        value={form.firstName}
                        onChange={(e) => set("firstName", e.target.value)}
                        autoComplete="given-name"
                      />
                    </Field>
                    <Field label="Last name" htmlFor="lastName" required error={errors.lastName}>
                      <Input
                        value={form.lastName}
                        onChange={(e) => set("lastName", e.target.value)}
                        autoComplete="family-name"
                      />
                    </Field>
                  </div>

                  <Field
                    label="Email"
                    htmlFor="email"
                    required
                    error={errors.email}
                    hint="Your confirmation and check-in instructions go here."
                  >
                    <Input
                      type="email"
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                      autoComplete="email"
                      inputMode="email"
                    />
                  </Field>

                  <Field
                    label="Phone"
                    htmlFor="phone"
                    required
                    error={errors.phone}
                    hint="Shared with the host 48 hours before check-in, not before."
                  >
                    <Input
                      type="tel"
                      value={form.phone}
                      onChange={(e) => set("phone", e.target.value)}
                      autoComplete="tel"
                      inputMode="tel"
                      placeholder="+234 800 000 0000"
                    />
                  </Field>
                </div>
              </Card>

              <Card>
                <div className="space-y-5 p-5">
                  <h2 className="text-h2">Anything the host should know</h2>

                  <Field
                    label="Estimated arrival time"
                    htmlFor="arrivalTime"
                    hint={`Check-in is from ${property.checkInFrom}. Late arrivals are usually fine if you say so now.`}
                  >
                    <Input
                      type="time"
                      value={form.arrivalTime}
                      onChange={(e) => set("arrivalTime", e.target.value)}
                    />
                  </Field>

                  <Field
                    label="Special requests"
                    htmlFor="requests"
                    hint="Requests aren't guaranteed, but hosts do their best. Don't include payment or contact details here."
                  >
                    <Textarea
                      value={form.requests}
                      onChange={(e) => set("requests", e.target.value)}
                      placeholder="A cot for a toddler, a quiet room, early check-in…"
                      maxLength={500}
                    />
                  </Field>

                  <Checkbox
                    checked={form.travellingForWork}
                    onCheckedChange={(v) => set("travellingForWork", v === true)}
                    label="I'm travelling for work"
                    description="We'll make the invoice available with your company details."
                  />
                </div>
              </Card>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="ghost" asChild>
                  <Link href={`/rooms/${property.slug}`}>Back to listing</Link>
                </Button>
                {/*
                  This now makes a server round trip to price the stay, so it
                  needs a pending state. Without one the button looks dead for
                  the duration and invites a second click — which would create
                  a second quote.
                */}
                <Button
                  size="lg"
                  onClick={goToPayment}
                  disabled={expired || quoting}
                  loading={quoting}
                  loadingText="Checking availability…"
                >
                  Continue to payment
                </Button>
              </div>
            </>
          )}

          {step === "payment" && (
            <>
              <Card>
                <div className="space-y-5 p-5">
                  <h2 className="text-h2">How would you like to pay?</h2>
                  <p className="-mt-3 text-body-sm text-fg-muted">
                    You&apos;ll be charged {formatMoney(breakdown.totalMinor, breakdown.currency)} now.
                    We hold it and release it to the host 24 hours after you check in.
                  </p>

                  <RadioGroup value={method} onValueChange={setMethod}>
                    {methods.map((m) => (
                      <RadioCard
                        key={m.key}
                        value={m.key}
                        label={
                          <span className="flex items-center gap-2">
                            <m.Icon className="size-4 text-fg-muted" aria-hidden />
                            {m.label}
                          </span>
                        }
                        description={m.description}
                      />
                    ))}
                  </RadioGroup>

                  <Alert tone="info" icon={Lock}>
                    Card details are entered on our payment provider&apos;s secure page, never on
                    this site. We never see or store your card number.
                  </Alert>
                </div>
              </Card>

              <Card>
                <div className="space-y-4 p-5">
                  <h2 className="text-h2">Cancellation terms</h2>
                  <p className="flex items-center gap-2 text-body font-semibold text-fg">
                    <CalendarX2 className="size-4 text-fg-muted" aria-hidden />
                    {policy.label}
                  </p>
                  <p className="text-body text-fg-muted">{policy.summary}</p>
                  {freeCancel && (
                    <p className="flex items-start gap-2 rounded-lg bg-success-bg p-3 text-body-sm text-success-fg">
                      <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
                      Cancel free of charge until {formatDate(freeCancel, "en-GB", "long")}. After
                      that the refund ladder above applies and we show you the exact figure before
                      you confirm.
                    </p>
                  )}

                  <div className="space-y-3 border-t border-border-subtle pt-4">
                    <Checkbox
                      checked={form.agreed}
                      onCheckedChange={(v) => set("agreed", v === true)}
                      label={
                        <>
                          I agree to the{" "}
                          <Link href="/legal/terms" className="font-medium text-brand underline underline-offset-4">
                            terms of service
                          </Link>
                          ,{" "}
                          <Link href="/legal/guest-refund-policy" className="font-medium text-brand underline underline-offset-4">
                            refund policy
                          </Link>{" "}
                          and this property&apos;s house rules.
                        </>
                      }
                    />
                    {errors.agreed && (
                      <p role="alert" className="text-body-sm text-danger-fg">{errors.agreed}</p>
                    )}
                  </div>
                </div>
              </Card>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="ghost" onClick={() => setStep("details")}>
                  Back
                </Button>
                <Button size="lg" onClick={pay} disabled={expired} leadingIcon={<Lock aria-hidden />}>
                  Pay {formatMoney(breakdown.totalMinor, breakdown.currency)}
                </Button>
              </div>
            </>
          )}

          {step === "processing" && (
            <Card>
              <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
                <span className="size-10 animate-spin rounded-full border-2 border-border border-t-brand" aria-hidden />
                <h2 className="text-h2">Holding your dates</h2>
                <p className="max-w-md text-body text-fg-muted">
                  Don&apos;t close this page. We confirm your booking only once the payment is
                  verified on our side — never from the browser.
                </p>
              </div>
            </Card>
          )}

          {/*
            * Bank transfer: the booking exists, nothing has been paid.
            *
            * Reached only after the hold succeeds, so there is a real booking
            * reference for the guest to put in the transfer narration and for
            * the receipt to be attached to.
            */}
          {step === "transfer" && bookingRef && (
            <TransferPayment
              bookingRef={bookingRef}
              amountMinor={breakdown.totalMinor}
              currency={breakdown.currency}
              bankDetails={bankDetails}
            />
          )}
        </div>

        {/* -------------------------------------------------------- summary */}
        <aside className="lg:relative">
          <div className="space-y-4 lg:sticky lg:top-24">
            <Card>
              <div className="flex gap-3 p-4">
                <div className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-bg-muted">
                  {property.photos[0] && (
                    <SafeImage
                      src={property.photos[0].url}
                      alt=""
                      fill
                      sizes="80px"
                      className="object-cover"
                      wrapperClassName="absolute inset-0"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="line-clamp-2 text-body font-semibold text-fg">{property.title}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-body-sm text-fg-muted">
                    <Building2 className="size-3.5" aria-hidden />
                    {property.neighbourhood ?? property.city}
                  </p>
                  {property.bookingMode === "request" && (
                    <Badge tone="warning" size="sm" className="mt-1.5">
                      Request to book
                    </Badge>
                  )}
                </div>
              </div>

              <dl className="space-y-2.5 border-t border-border-subtle p-4 text-body-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-fg-muted">Dates</dt>
                  <dd className="text-right font-medium text-fg tnum">
                    {formatDateRange(checkIn, checkOut, "en-GB")}
                  </dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-fg-muted">Nights</dt>
                  <dd className="font-medium text-fg tnum">{breakdown.nights}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="inline-flex items-center gap-1.5 text-fg-muted">
                    <Users className="size-3.5" aria-hidden /> Guests
                  </dt>
                  <dd className="text-right font-medium text-fg">{guestLabel}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="inline-flex items-center gap-1.5 text-fg-muted">
                    <BedDouble className="size-3.5" aria-hidden /> Room
                  </dt>
                  <dd className="text-right font-medium text-fg">
                    {unit.name}
                    {rooms > 1 && ` × ${rooms}`}
                  </dd>
                </div>
              </dl>
            </Card>

            <Card>
              <div className="p-4">
                <h2 className="mb-4 text-h3">Price details</h2>
                <PriceBreakdown breakdown={breakdown} />
              </div>
            </Card>

            <p className="flex items-start gap-2 px-1 text-body-sm text-fg-muted">
              <Shield className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              Your money is held by us, not the host, until 24 hours after check-in. If the property
              isn&apos;t as described, tell us within 24 hours and we&apos;ll rehouse or refund you.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
