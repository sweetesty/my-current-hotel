"use client";

import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { Check, ChevronDown, Minus } from "lucide-react";

import { FieldError } from "./feedback";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ field */

/**
 * Wraps a control with its label, hint and error, wiring `aria-describedby`
 * and `aria-invalid` so screen readers announce validation without the caller
 * having to remember to.
 */
export function Field({
  label,
  hint,
  error,
  required,
  htmlFor,
  children,
  className,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  error?: string;
  required?: boolean;
  htmlFor: string;
  children: React.ReactNode;
  className?: string;
}) {
  const hintId = hint ? `${htmlFor}-hint` : undefined;
  const errorId = error ? `${htmlFor}-error` : undefined;

  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={htmlFor} className="block text-body-sm font-medium text-fg">
        {label}
        {required && (
          <span className="ml-1 text-danger" aria-hidden>
            *
          </span>
        )}
        {!required && <span className="ml-1.5 text-fg-subtle">(optional)</span>}
      </label>
      {hint && (
        <p id={hintId} className="text-body-sm text-fg-muted">
          {hint}
        </p>
      )}
      {React.isValidElement(children)
        ? React.cloneElement(children as React.ReactElement<Record<string, unknown>>, {
            id: htmlFor,
            "aria-describedby": [hintId, errorId].filter(Boolean).join(" ") || undefined,
            "aria-invalid": error ? true : undefined,
          })
        : children}
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
}

/* ------------------------------------------------------------------ input */

const controlClass = [
  "w-full rounded-md border border-border bg-surface text-body text-fg",
  "transition-[border-color,box-shadow] duration-120",
  "placeholder:text-fg-subtle",
  "hover:border-border-strong",
  "focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20",
  "disabled:cursor-not-allowed disabled:bg-bg-muted disabled:text-fg-subtle",
  "aria-[invalid=true]:border-danger aria-[invalid=true]:focus:ring-danger/20",
].join(" ");

export function Input({
  className,
  leadingIcon,
  trailingSlot,
  ...props
}: React.ComponentProps<"input"> & {
  leadingIcon?: React.ReactNode;
  trailingSlot?: React.ReactNode;
}) {
  if (leadingIcon || trailingSlot) {
    return (
      <div className="relative">
        {leadingIcon && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-subtle [&_svg]:size-4">
            {leadingIcon}
          </span>
        )}
        <input
          className={cn(controlClass, "h-11 px-3", leadingIcon && "pl-10", trailingSlot && "pr-10", className)}
          {...props}
        />
        {trailingSlot && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2">{trailingSlot}</span>
        )}
      </div>
    );
  }
  return <input className={cn(controlClass, "h-11 px-3", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(controlClass, "min-h-28 resize-y px-3 py-2.5", className)} {...props} />;
}

export function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative">
      <select className={cn(controlClass, "h-11 appearance-none px-3 pr-9", className)} {...props}>
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
        aria-hidden
      />
    </div>
  );
}

/** Character counter for description fields — hosts need to know the limit. */
export function TextareaWithCount({
  value,
  maxLength,
  className,
  ...props
}: React.ComponentProps<"textarea"> & { value: string; maxLength: number }) {
  const remaining = maxLength - value.length;
  return (
    <div className="space-y-1.5">
      <Textarea value={value} maxLength={maxLength} className={className} {...props} />
      <p
        className={cn(
          "text-right text-caption tnum",
          remaining < 50 ? "text-warning-fg" : "text-fg-subtle",
        )}
        aria-live="polite"
      >
        {remaining} characters left
      </p>
    </div>
  );
}

/* --------------------------------------------------------------- checkbox */

export function Checkbox({
  label,
  description,
  indeterminate,
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root> & {
  label?: React.ReactNode;
  description?: React.ReactNode;
  indeterminate?: boolean;
}) {
  const id = React.useId();
  const control = (
    <CheckboxPrimitive.Root
      id={id}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface",
        "transition-colors duration-120",
        "hover:border-fg-muted",
        "data-[state=checked]:border-brand data-[state=checked]:bg-brand",
        "data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="text-brand-fg">
        {indeterminate ? <Minus className="size-3.5" aria-hidden /> : <Check className="size-3.5" aria-hidden />}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );

  if (!label) return control;

  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5">{control}</span>
      <label htmlFor={id} className="cursor-pointer select-none">
        <span className="block text-body text-fg">{label}</span>
        {description && <span className="block text-body-sm text-fg-muted">{description}</span>}
      </label>
    </div>
  );
}

/* ------------------------------------------------------------------ radio */

export function RadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  return <RadioGroupPrimitive.Root className={cn("space-y-2", className)} {...props} />;
}

export function RadioCard({
  value,
  label,
  description,
  className,
}: {
  value: string;
  label: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
}) {
  const id = React.useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface p-4",
        "transition-[border-color,box-shadow] duration-120 hover:border-border-strong",
        "has-[[data-state=checked]]:border-brand has-[[data-state=checked]]:ring-2 has-[[data-state=checked]]:ring-brand/15",
        className,
      )}
    >
      <RadioGroupPrimitive.Item
        id={id}
        value={value}
        className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface transition-colors data-[state=checked]:border-brand"
      >
        <RadioGroupPrimitive.Indicator className="size-2.5 rounded-full bg-brand" />
      </RadioGroupPrimitive.Item>
      <span className="min-w-0">
        <span className="block text-body font-medium text-fg">{label}</span>
        {description && <span className="block text-body-sm text-fg-muted">{description}</span>}
      </span>
    </label>
  );
}

/* ----------------------------------------------------------------- switch */

export function Switch({
  label,
  description,
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  label?: React.ReactNode;
  description?: React.ReactNode;
}) {
  const id = React.useId();
  const control = (
    <SwitchPrimitive.Root
      id={id}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full border-2 border-transparent bg-border-strong",
        "transition-colors duration-150 data-[state=checked]:bg-brand",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-5 rounded-full bg-white shadow-e1 transition-transform duration-150 data-[state=checked]:translate-x-5" />
    </SwitchPrimitive.Root>
  );

  if (!label) return control;

  return (
    <div className="flex items-start justify-between gap-6">
      <label htmlFor={id} className="cursor-pointer select-none">
        <span className="block text-body font-medium text-fg">{label}</span>
        {description && <span className="block text-body-sm text-fg-muted">{description}</span>}
      </label>
      {control}
    </div>
  );
}

/* ------------------------------------------------------------- filter pill */

export function FilterPill({
  active,
  className,
  ...props
}: React.ComponentProps<"button"> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-body-sm font-medium",
        "transition-[background-color,border-color,color] duration-120",
        active
          ? "border-brand bg-brand text-brand-fg"
          : "border-border bg-surface text-fg hover:border-border-strong hover:bg-bg-subtle",
        "[&_svg]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}
