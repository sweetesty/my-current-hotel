import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import {
  AlertTriangle, Ban, CalendarClock, Check, CircleDot, Clock, FileSearch,
  Hourglass, Pencil, ShieldCheck, ShieldX, Sparkles, UserX, XCircle,
} from "lucide-react";

import type { BookingStatus, PaymentStatus, PayoutStatus, PropertyStatus, VerificationStatus } from "@/lib/data/types";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border font-medium whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "bg-bg-muted text-fg-muted border-transparent",
        brand: "bg-brand-subtle text-brand-subtle-fg border-transparent",
        accent: "bg-accent-subtle text-accent-subtle-fg border-transparent",
        success: "bg-success-bg text-success-fg border-transparent",
        warning: "bg-warning-bg text-warning-fg border-transparent",
        danger: "bg-danger-bg text-danger-fg border-transparent",
        info: "bg-info-bg text-info-fg border-transparent",
        outline: "bg-transparent text-fg-muted border-border",
      },
      size: {
        sm: "h-5 px-2 text-[11px] [&_svg]:size-3",
        md: "h-6 px-2.5 text-caption [&_svg]:size-3.5",
        lg: "h-7 px-3 text-body-sm [&_svg]:size-4",
      },
    },
    defaultVariants: { tone: "neutral", size: "md" },
  },
);

export type BadgeProps = React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>;

export function Badge({ className, tone, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone, size }), className)} {...props} />;
}

/* ------------------------------------------------------------------------ */
/* Status badges always pair colour with an icon and a word — colour alone is */
/* never the only carrier of meaning (WCAG 1.4.1).                            */
/* ------------------------------------------------------------------------ */

type StatusMeta = { label: string; tone: NonNullable<BadgeProps["tone"]>; Icon: React.ElementType };

const BOOKING_STATUS: Record<BookingStatus, StatusMeta> = {
  hold: { label: "Holding", tone: "warning", Icon: Hourglass },
  pending_host: { label: "Awaiting host", tone: "warning", Icon: Clock },
  pending_payment: { label: "Awaiting payment", tone: "warning", Icon: CalendarClock },
  confirmed: { label: "Confirmed", tone: "success", Icon: Check },
  in_stay: { label: "Staying now", tone: "brand", Icon: CircleDot },
  completed: { label: "Completed", tone: "neutral", Icon: Check },
  cancelled_guest: { label: "Cancelled by guest", tone: "danger", Icon: XCircle },
  cancelled_host: { label: "Cancelled by host", tone: "danger", Icon: XCircle },
  cancelled_admin: { label: "Cancelled by support", tone: "danger", Icon: XCircle },
  expired: { label: "Expired", tone: "neutral", Icon: Ban },
  declined: { label: "Declined", tone: "danger", Icon: Ban },
  no_show: { label: "No-show", tone: "danger", Icon: UserX },
};

const PROPERTY_STATUS: Record<PropertyStatus, StatusMeta> = {
  draft: { label: "Draft", tone: "neutral", Icon: Pencil },
  pending_review: { label: "In review", tone: "warning", Icon: FileSearch },
  changes_requested: { label: "Changes requested", tone: "warning", Icon: AlertTriangle },
  approved: { label: "Approved", tone: "info", Icon: Check },
  published: { label: "Live", tone: "success", Icon: Check },
  unpublished: { label: "Unlisted", tone: "neutral", Icon: Ban },
  suspended: { label: "Suspended", tone: "danger", Icon: ShieldX },
  archived: { label: "Archived", tone: "neutral", Icon: Ban },
};

const PAYMENT_STATUS: Record<PaymentStatus, StatusMeta> = {
  requires_payment: { label: "Unpaid", tone: "warning", Icon: Clock },
  processing: { label: "Processing", tone: "info", Icon: Hourglass },
  succeeded: { label: "Paid", tone: "success", Icon: Check },
  partially_refunded: { label: "Part-refunded", tone: "info", Icon: CircleDot },
  refunded: { label: "Refunded", tone: "neutral", Icon: CircleDot },
  failed: { label: "Failed", tone: "danger", Icon: XCircle },
  disputed: { label: "Disputed", tone: "danger", Icon: AlertTriangle },
};

const PAYOUT_STATUS: Record<PayoutStatus, StatusMeta> = {
  scheduled: { label: "Scheduled", tone: "info", Icon: CalendarClock },
  on_hold: { label: "On hold", tone: "warning", Icon: AlertTriangle },
  processing: { label: "Processing", tone: "info", Icon: Hourglass },
  paid: { label: "Paid out", tone: "success", Icon: Check },
  failed: { label: "Failed", tone: "danger", Icon: XCircle },
  reversed: { label: "Reversed", tone: "danger", Icon: XCircle },
};

const VERIFICATION_STATUS: Record<VerificationStatus, StatusMeta> = {
  unverified: { label: "Not verified", tone: "neutral", Icon: CircleDot },
  pending: { label: "Verification pending", tone: "warning", Icon: Hourglass },
  verified: { label: "Verified", tone: "success", Icon: ShieldCheck },
  rejected: { label: "Verification failed", tone: "danger", Icon: ShieldX },
  expired: { label: "Verification expired", tone: "warning", Icon: AlertTriangle },
};

function makeStatusBadge<T extends string>(map: Record<T, StatusMeta>) {
  return function StatusBadge({
    status,
    size = "md",
    className,
    showIcon = true,
  }: {
    status: T;
    size?: BadgeProps["size"];
    className?: string;
    showIcon?: boolean;
  }) {
    const meta = map[status];
    if (!meta) return null;
    const { label, tone, Icon } = meta;
    return (
      <Badge tone={tone} size={size} className={className}>
        {showIcon && <Icon aria-hidden />}
        {label}
      </Badge>
    );
  };
}

export const BookingStatusBadge = makeStatusBadge(BOOKING_STATUS);
export const PropertyStatusBadge = makeStatusBadge(PROPERTY_STATUS);
export const PaymentStatusBadge = makeStatusBadge(PAYMENT_STATUS);
export const PayoutStatusBadge = makeStatusBadge(PAYOUT_STATUS);
export const VerificationBadge = makeStatusBadge(VERIFICATION_STATUS);

export function SuperhostBadge({ className }: { className?: string }) {
  return (
    <Badge tone="accent" size="sm" className={cn("font-semibold", className)}>
      <Sparkles aria-hidden />
      Superhost
    </Badge>
  );
}

export { badgeVariants };
