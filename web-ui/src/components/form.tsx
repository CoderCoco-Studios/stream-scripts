// shadcn-style form controls.
import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib";

const button = cva(
  "inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-gold text-ground hover:brightness-110",
        quiet:
          "border border-line bg-transparent text-muted hover:text-inherit",
      },
    },
    defaultVariants: { variant: "primary" },
  },
);

export function Button({
  className,
  variant,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof button>) {
  return <button className={cn(button({ variant }), className)} {...props} />;
}

const field =
  "w-full rounded-lg border border-line bg-ground px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-gold";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(field, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(field, "min-h-16", className)} {...props} />;
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return (
    <label
      className={cn("mb-1 mt-3 block text-xs text-muted", className)}
      {...props}
    />
  );
}

export function Check({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="mt-3 flex items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-gold" {...props} />
      {label}
    </label>
  );
}
