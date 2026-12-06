import type { CSSProperties } from "react";

/** Lets us set CSS custom properties (like --d or --dx) in an inline style without TS errors. */
export function cssVars(vars: Record<`--${string}`, string | number>): CSSProperties {
  return vars as CSSProperties;
}