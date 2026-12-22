import * as React from "react";
import { cn } from "@/lib/utils";

interface CadenceLogoProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
}

/**
 * Cadence "Horizon Beat" main mark:
 * two balanced horizontal pills + one coral-red beat dot.
 * Adapts automatically between Light and Dark modes.
 */
export function CadenceLogo({ size = 20, className, ...props }: CadenceLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0", className)}
      {...props}
    >
      <rect x="8" y="16" width="48" height="12" rx="6" fill="currentColor" />
      <rect x="8" y="36" width="29" height="12" rx="6" fill="currentColor" />
      <circle cx="49" cy="42" r="6" className="fill-system-red" />
    </svg>
  );
}
