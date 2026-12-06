import type { MapNodeData } from "@/lib/mapModel";

export function NodeDetail({ node }: { node: MapNodeData }) {
  return (
    <div className="mt-5 flex flex-wrap items-start justify-between gap-x-8 gap-y-3 border-t border-rule pt-[18px]">
      <div className="min-w-[280px] flex-1">
        <div className="flex items-baseline gap-3">
          <h3 className="m-0 text-base font-medium">{node.title}</h3>
          <span className="font-steady-mono text-[15px] font-medium">{node.amountLabel}</span>
        </div>
        <p className="mt-2 text-[14.5px] leading-[1.6] text-ink-soft">{node.detail}</p>
      </div>
      <span className="rounded-full border border-rule px-3 py-2 font-steady-mono text-[12.5px] text-ink-muted">
        {node.meta}
      </span>
    </div>
  );
}