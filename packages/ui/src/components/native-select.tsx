import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

export const NativeSelect = ({ className, ...props }: ComponentProps<"select">) =>
  <select data-slot="native-select" className={cn("h-9 border-input bg-background rounded-md border px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50", className)} {...props} />;
