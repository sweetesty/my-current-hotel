"use client";

import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  [
    "relative inline-flex items-center justify-center gap-2 whitespace-nowrap",
    "font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-120",
    "disabled:pointer-events-none disabled:opacity-50",
    "active:translate-y-px",
    "[&_svg]:shrink-0 [&_svg]:pointer-events-none",
  ].join(" "),
  {
    variants: {
      variant: {
        primary: "bg-brand text-brand-fg shadow-e1 hover:bg-brand-hover active:bg-brand-active",
        secondary:
          "bg-surface text-fg border border-border shadow-e1 hover:bg-bg-subtle hover:border-border-strong",
        ghost: "text-fg hover:bg-bg-muted",
        subtle: "bg-brand-subtle text-brand-subtle-fg hover:brightness-95",
        danger: "bg-danger text-white shadow-e1 hover:brightness-110",
        accent: "bg-accent text-accent-fg shadow-e1 hover:brightness-105",
        link: "text-brand underline-offset-4 hover:underline p-0 h-auto",
        outline: "border border-border-strong text-fg hover:bg-bg-subtle",
      },
      size: {
        sm: "h-9 rounded-md px-3 text-body-sm [&_svg]:size-4",
        md: "h-11 rounded-md px-4 text-body [&_svg]:size-[18px]",
        lg: "h-13 rounded-lg px-6 text-body-lg [&_svg]:size-5",
        icon: "size-10 rounded-md [&_svg]:size-[18px]",
        "icon-sm": "size-8 rounded-md [&_svg]:size-4",
      },
      block: { true: "w-full", false: "" },
    },
    defaultVariants: { variant: "primary", size: "md", block: false },
  },
);

export type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Shows a spinner and blocks interaction. Width is preserved to avoid layout shift. */
    loading?: boolean;
    loadingText?: string;
    leadingIcon?: React.ReactNode;
    trailingIcon?: React.ReactNode;
  };

export function Button({
  className,
  variant,
  size,
  block,
  asChild,
  loading = false,
  loadingText,
  leadingIcon,
  trailingIcon,
  children,
  disabled,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";

  if (asChild) {
    return (
      <Comp className={cn(buttonVariants({ variant, size, block }), className)} {...props}>
        {children}
      </Comp>
    );
  }

  return (
    <Comp
      className={cn(buttonVariants({ variant, size, block }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <>
          <Loader2 className="animate-spin" aria-hidden />
          <span>{loadingText ?? children}</span>
        </>
      ) : (
        <>
          {leadingIcon}
          {children}
          {trailingIcon}
        </>
      )}
    </Comp>
  );
}

export { buttonVariants };
