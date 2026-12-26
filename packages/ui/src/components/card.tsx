import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

const part = (slot: string, base: string) => ({ className, ...props }: ComponentProps<"div">) =>
  <div data-slot={slot} className={cn(base, className)} {...props} />;

export const Card = part("card", "bg-card text-card-foreground flex flex-col gap-4 rounded-xl border py-4 overflow-hidden");
export const CardHeader = part("card-header", "flex flex-col gap-1 px-4");
export const CardTitle = part("card-title", "font-semibold leading-snug");
export const CardDescription = part("card-description", "text-muted-foreground text-sm");
export const CardContent = part("card-content", "px-4");
