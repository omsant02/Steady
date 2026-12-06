import type { Decision } from "@/lib/api";

export function DecisionsCard({ decisions }: { decisions: Decision[] }) {
  if (decisions.length === 0) return null;

  return (
    <section className="rounded-2xl border border-line bg-field p-6">
      <h2 className="font-display text-xl font-semibold">
        What Steady has done
      </h2>
      <p className="mt-1 text-sm text-muted">
        The agent proposes. Code-enforced limits approve or block each move.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {decisions.slice(0, 5).map((d) => (
          <li key={d.time} className="grid gap-1 py-4">
            <div className="flex items-center gap-3 text-xs">
              <span className="text-dim">
                {new Date(d.time).toLocaleString()}
              </span>
              <span
                className={
                  d.approved
                    ? "rounded-full border border-mint/40 px-2 py-0.5 text-mint"
                    : "rounded-full border border-line-strong px-2 py-0.5 text-muted"
                }
              >
                {d.approved ? "Approved by guardrails" : "Held by guardrails"}
              </span>
            </div>
            <p className="line-clamp-3 text-sm text-muted">{d.reasoning}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}