import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Mismo <select> nativo con estilo de input que usa create-charger-dialog.tsx. */
export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        className,
      )}
      {...props}
    />
  );
}
