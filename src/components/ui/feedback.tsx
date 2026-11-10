import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle, CheckCircle2, Info, type LucideIcon, RefreshCw, XCircle,
} from "lucide-react";

import { Button } from "./button";
import { cn } from "@/lib/utils";

/* ----------------------------------------------------------------- alerts */

const ALERT_TONES = {
  info: { bg: "bg-info-bg", fg: "text-info-fg", border: "border-info/25", Icon: Info },
  success: { bg: "bg-success-bg", fg: "text-success-fg", border: "border-success/25", Icon: CheckCircle2 },
  warning: { bg: "bg-warning-bg", fg: "text-warning-fg", border: "border-warning/25", Icon: AlertTriangle },
  danger: { bg: "bg-danger-bg", fg: "text-danger-fg", border: "border-danger/25", Icon: XCircle },
} as const;

export function Alert({
  tone = "info",
  title,
  children,
  action,
  className,
  icon: IconOverride,
}: {
  tone?: keyof typeof ALERT_TONES;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  icon?: LucideIcon;
}) {
  const { bg, fg, border, Icon } = ALERT_TONES[tone];
  const Final = IconOverride ?? Icon;

  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex gap-3 rounded-lg border p-4", bg, border, className)}
    >
      <Final className={cn("mt-0.5 size-4.5 shrink-0", fg)} aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <p className={cn("text-body font-semibold", fg)}>{title}</p>}
        {children && (
          <div className={cn("text-body-sm", fg, title && "mt-1", "opacity-90")}>{children}</div>
        )}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

/* ------------------------------------------------------------ empty state */

/**
 * Empty states always offer a way out. "No results" on its own is a dead end;
 * every one of these carries at least one concrete next action.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  className,
  size = "md",
}: {
  icon: LucideIcon;
  title: string;
  description: React.ReactNode;
  primaryAction?: { label: string; href?: string; onClick?: () => void };
  secondaryAction?: { label: string; href?: string; onClick?: () => void };
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-bg-subtle text-center",
        size === "sm" ? "px-6 py-10" : "px-6 py-16",
        className,
      )}
    >
      <span
        className={cn(
          "mb-4 flex items-center justify-center rounded-full bg-surface text-fg-subtle shadow-e1",
          size === "sm" ? "size-12" : "size-14",
        )}
      >
        <Icon className={size === "sm" ? "size-5" : "size-6"} aria-hidden />
      </span>
      <h3 className={size === "sm" ? "text-h3" : "text-h2"}>{title}</h3>
      <p className="mt-2 max-w-md text-body text-fg-muted">{description}</p>
      {(primaryAction || secondaryAction) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {primaryAction &&
            (primaryAction.href ? (
              <Button asChild><Link href={primaryAction.href}>{primaryAction.label}</Link></Button>
            ) : (
              <Button onClick={primaryAction.onClick}>{primaryAction.label}</Button>
            ))}
          {secondaryAction &&
            (secondaryAction.href ? (
              <Button variant="secondary" asChild>
                <Link href={secondaryAction.href}>{secondaryAction.label}</Link>
              </Button>
            ) : (
              <Button variant="secondary" onClick={secondaryAction.onClick}>
                {secondaryAction.label}
              </Button>
            ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ error state */

/**
 * Error states say what failed, whose fault it was, and what to do — plus a
 * reference the support team can search for.
 */
export function ErrorState({
  title = "Something went wrong on our side",
  description = "This is our problem, not yours. Try again — if it keeps happening, quote the reference below to support.",
  traceId,
  onRetry,
  className,
}: {
  title?: string;
  description?: React.ReactNode;
  traceId?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-danger/25 bg-danger-bg px-6 py-14 text-center",
        className,
      )}
    >
      <span className="mb-4 flex size-14 items-center justify-center rounded-full bg-surface text-danger shadow-e1">
        <AlertTriangle className="size-6" aria-hidden />
      </span>
      <h3 className="text-h2 text-danger-fg">{title}</h3>
      <p className="mt-2 max-w-md text-body text-danger-fg/85">{description}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {onRetry && (
          <Button onClick={onRetry} leadingIcon={<RefreshCw aria-hidden />}>
            Try again
          </Button>
        )}
        <Button variant="secondary" asChild>
          <Link href="/help/contact">Contact support</Link>
        </Button>
      </div>
      {traceId && (
        <p className="mt-5 text-caption text-danger-fg/70">
          Reference <code className="rounded bg-surface px-1.5 py-0.5 font-mono">{traceId}</code>
        </p>
      )}
    </div>
  );
}

/* --------------------------------------------------------- inline notices */

export function FieldError({ children, id }: { children: React.ReactNode; id?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-body-sm text-danger-fg">
      <XCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

/** Marks demo data so it is never mistaken for a live database record. */
export function SampleDataNotice({ className }: { className?: string }) {
  return (
    <Alert tone="info" className={cn("text-body-sm", className)}>
      You are viewing <strong>sample data</strong>. These records are seeded for development and are
      not live reservations.
    </Alert>
  );
}
