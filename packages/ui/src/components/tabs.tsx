import * as TabsPrimitive from "@radix-ui/react-tabs";
import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

export const Tabs = TabsPrimitive.Root;
export const TabsList = ({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) =>
  <TabsPrimitive.List className={cn("bg-accent inline-flex h-9 w-fit items-center rounded-lg p-1", className)} {...props} />;
export const TabsTrigger = ({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) =>
  <TabsPrimitive.Trigger className={cn("rounded-md px-3 py-1 text-sm font-medium data-[state=active]:bg-background data-[state=active]:shadow-sm", className)} {...props} />;
export const TabsContent = ({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) =>
  <TabsPrimitive.Content className={cn("mt-4 space-y-4", className)} {...props} />;
