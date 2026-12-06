import { cssVars } from "@/lib/cssVars";

type Props = {
  title: string;
  sub?: string;
  label?: string;
  /** Seconds into the 24s loop when this node lights up. Omit for a node that never lights. */
  litAt?: number;
  /** Ink border instead of the light rule. */
  strong?: boolean;
  /** Smaller card used inside the chain regions. */
  compact?: boolean;
  className?: string;
};

export function MapNode({ title, sub, label, litAt, strong, compact, className = "" }: Props) {
  const lit = litAt !== undefined;
  const shape = compact ? "rounded-xl px-3.5 py-3" : "rounded-[14px] px-4 py-3.5";
  const titleSize = compact ? "text-sm" : "text-[15px]";

  return (
    <div
      style={lit ? cssVars({ "--d": `${litAt}s` }) : undefined}
      className={`box-border border bg-white ${shape} ${strong ? "border-ink" : "border-rule"} ${lit ? "steady-lit" : ""} ${className}`}
    >
      {label && (
        <div className="font-steady-mono text-[11px] tracking-[0.06em] text-ink-muted">{label}</div>
      )}
      <div className={`${titleSize} font-medium ${label ? "mt-1.5" : ""}`}>{title}</div>
      {sub && <div className="mt-1 text-[12.5px] leading-[1.4] text-ink-muted">{sub}</div>}
    </div>
  );
}