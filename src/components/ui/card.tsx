import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

/**
 * min-w-0 is load-bearing, not cosmetic.
 *
 * A card is almost always a flex or grid child, and both default those
 * children to min-width:auto — meaning the card refuses to be narrower than
 * its widest content. So a card containing an 880px table inside an
 * overflow-x-auto wrapper does not let that wrapper scroll: it grows to 912px
 * instead, drags the document with it, and the whole page scrolls sideways on
 * a phone.
 *
 * Measured on /admin/users at 393px before this: document 909px, with the
 * table reported at right=929. And on /admin, two queue cards each 513px wide
 * in a 361px column. It is the single cause behind "the site is not mobile
 * responsive", reported many times and misdiagnosed by me twice.
 *
 * Added to the base rather than to each usage, because the next card someone
 * writes will have the same problem and no reason to suspect it.
 */
const cardVariants = cva("min-w-0 bg-surface border border-border-subtle", {
  variants: {
    elevation: {
      flat: "shadow-none",
      low: "shadow-e1",
      raised: "shadow-e2",
    },
    radius: {
      md: "rounded-md",
      lg: "rounded-lg",
      xl: "rounded-xl",
      "2xl": "rounded-2xl",
    },
    interactive: {
      true: "hover-lift hover:border-border",
      false: "",
    },
  },
  defaultVariants: { elevation: "low", radius: "xl", interactive: false },
});

export type CardProps = React.ComponentProps<"div"> & VariantProps<typeof cardVariants>;

export function Card({ className, elevation, radius, interactive, ...props }: CardProps) {
  return <div className={cn(cardVariants({ elevation, radius, interactive }), className)} {...props} />;
}

export function CardHeader({
  className,
  title,
  description,
  action,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-5 pt-5 pb-4", className)} {...props}>
      {(title || description) && (
        <div className="min-w-0 space-y-1">
          {title && <h3 className="text-h3 text-fg">{title}</h3>}
          {description && <p className="text-body-sm text-fg-muted">{description}</p>}
        </div>
      )}
      {children}
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("px-5 pb-5", className)} {...props} />;
}

export function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex items-center gap-3 border-t border-border-subtle px-5 py-4", className)}
      {...props}
    />
  );
}

/** Section heading used above card grids throughout the marketing and dashboard pages. */
export function SectionHeader({
  title,
  description,
  action,
  className,
  level = 2,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  level?: 1 | 2 | 3;
}) {
  const Tag = (`h${level}` as const) satisfies keyof React.JSX.IntrinsicElements;
  return (
    <div className={cn("mb-5 flex flex-wrap items-end justify-between gap-3", className)}>
      <div className="space-y-1.5">
        <Tag className={level === 1 ? "text-h1" : "text-h2"}>{title}</Tag>
        {description && <p className="text-body text-fg-muted prose-measure">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export { cardVariants };
