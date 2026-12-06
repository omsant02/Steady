import type { ReactNode } from "react";

type Props = {
  name: string;
  right: string;
  /** True when the children are joined by MapLinks and need no gap. */
  joined?: boolean;
  children: ReactNode;
};

export function LiveRegion({ name, right, joined, children }: Props) {
  return (
    <div className="box-border flex flex-1 flex-col gap-2.5 rounded-2xl border border-rule px-4 py-3.5">
      <div className="flex justify-between font-steady-mono text-xs tracking-[0.06em] text-ink-muted">
        <span>{name}</span>
        <span className="text-ink">{right}</span>
      </div>
      <div className={`flex flex-1 items-center ${joined ? "" : "gap-2.5"}`}>{children}</div>
    </div>
  );
}