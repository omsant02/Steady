import type { ReactNode } from "react";

type Props = {
  name: string;
  tag: string;
  /** True when the children are joined by MapLinks and need no gap. */
  joined?: boolean;
  children: ReactNode;
};

export function MapRegion({ name, tag, joined, children }: Props) {
  return (
    <div className="box-border flex flex-1 flex-col gap-3.5 rounded-2xl border border-rule px-5 py-4">
      <div className="flex justify-between font-steady-mono text-xs tracking-[0.06em] text-ink-muted">
        <span>{name}</span>
        <span>{tag}</span>
      </div>
      <div className={`flex flex-1 items-center ${joined ? "" : "gap-3"}`}>{children}</div>
    </div>
  );
}