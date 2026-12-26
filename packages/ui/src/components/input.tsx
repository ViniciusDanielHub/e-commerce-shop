import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

export const Input = ({ className, ...props }: ComponentProps<"input">) =>
  <input data-slot="input" className={cn("h-9 w-full min-w-0 py-1 border-input bg-background rounded-md border px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50", className)} {...props} />;
