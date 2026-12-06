import type { MapNodeData, NodeId } from "@/lib/mapModel";

type Props = {
  node: MapNodeData;
  selected: boolean;
  onSelect: (id: NodeId) => void;
};

export function LiveNode({ node, selected, onSelect }: Props) {
  const dark = node.holds;

  return (
    <button
      type="button"
      onClick={() => onSelect(node.id)}
      aria-pressed={selected}
      className={`box-border min-w-0 flex-1 rounded-xl border px-3.5 py-3 text-left transition-shadow ${
        dark ? "border-ink bg-ink text-white" : "border-rule bg-white text-ink"
      } ${selected ? "ring-2 ring-accent ring-offset-2" : ""}`}
    >
      <div className="text-[13.5px] font-medium">{node.title}</div>
      <div className="mt-2 font-steady-mono text-[17px] font-medium">{node.amountLabel}</div>
      <div className={`mt-0.5 text-xs ${dark ? "text-[#a9b8b0]" : "text-ink-muted"}`}>
        {node.sub}
      </div>
    </button>
  );
}