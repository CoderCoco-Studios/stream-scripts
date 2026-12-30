// A shadcn-style tab strip on Radix Tabs.
import * as TabsPrimitive from "@radix-ui/react-tabs";
import type { ComponentProps } from "react";
import { cn } from "../lib";

export const Tabs = TabsPrimitive.Root;

export function TabsList({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        "inline-flex gap-1 rounded-full border border-line bg-panel p-1",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({
  className,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        "rounded-full px-4 py-1.5 text-sm text-muted transition-colors focus-visible:outline-2 focus-visible:outline-gold data-[state=active]:bg-gold data-[state=active]:font-semibold data-[state=active]:text-ground",
        className,
      )}
      {...props}
    />
  );
}
