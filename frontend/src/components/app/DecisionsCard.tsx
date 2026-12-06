import type { Decision } from "@/lib/api";

export function DecisionsCard({ decisions }: { decisions: Decision[] }) {
  if (decisions.length === 0) return null;

  return (
    <section className="rounded-[20px] border border-rule bg-white p-6">
      <h2 className="m-0 text-[17px] font-medium tracking-[-0.01em]">Agent decisions</h2>
      <p className="mt-1 text-sm text-ink-muted">
        The agent proposes. Code-enforced limits approve or block each move.
      </p>
      <ul className="mt-3 divide-y divide-rule border-t border-rule">
        {decisions.slice(0, 5).map((d) => (
          <li key={d.time} className="grid gap-1.5 py-4">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-steady-mono text-ink-muted">
                {new Date(d.time).toLocaleString()}
              </span>
              <span
                className={
                  d.approved
                    ? "rounded-full border border-accent px-2.5 py-0.5 text-accent"
                    : "rounded-full border border-rule-strong px-2.5 py-0.5 text-ink-muted"
                }
              >
                {d.approved ? "Approved by guardrails" : "Held by guardrails"}
              </span>
            </div>
            <p className="line-clamp-3 text-sm leading-normal text-ink-soft">{d.reasoning}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}