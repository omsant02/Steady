import { GoalCalculator } from "./GoalCalculator";

const TONES = {
  mint: { border: "border-mint/50", title: "text-mint" },
  periwinkle: { border: "border-periwinkle/50", title: "text-periwinkle" },
} as const;

function Engine({
  tone,
  title,
  body,
}: {
  tone: keyof typeof TONES;
  title: string;
  body: string;
}) {
  return (
    <div className={`border-l-2 pl-5 ${TONES[tone].border}`}>
      <div
        className={`font-display text-[28px] font-bold leading-none tracking-[-0.02em] ${TONES[tone].title}`}
      >
        {title}
      </div>
      <div className="mt-2 max-w-[420px] text-[18px] leading-snug text-muted">
        {body}
      </div>
    </div>
  );
}

function Mode({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <div className="font-display text-xl font-bold">{title}</div>
      <div className="mt-1 text-base leading-snug text-muted">{body}</div>
    </div>
  );
}

export function Hero() {
  return (
    <section id="top" className="mx-auto max-w-[1200px] px-6 pb-20 pt-12">
      <div className="grid items-center gap-14 lg:grid-cols-[minmax(0,1fr)_500px]">
        <div className="flex min-w-0 flex-col gap-8">
          <h1 className="font-display text-[clamp(44px,6vw,80px)] font-extrabold leading-[0.95] tracking-[-0.045em]">
            <span className="block">Save calmly.</span>
            <span className="block">Steady does</span>
            <span className="block">the rest.</span>
          </h1>
          <p className="max-w-[500px] text-[21px] leading-[1.45] text-muted">
            An AI agent proposes, you approve, and hard limits enforced in code
            keep it in check. Every move explained.
          </p>
          <div className="flex flex-col gap-6">
            <Engine
              tone="mint"
              title="Crypto yield"
              body="Earns while the market moves, inside hard risk limits."
            />
            <Engine
              tone="periwinkle"
              title="Stock tokens"
              body="Sold high into dollars that earn interest while they wait."
            />
          </div>
          <div className="grid gap-6 border-t border-line pt-6 sm:grid-cols-2">
            <Mode
              title="Savings"
              body="Park your money and let it work. Leave any time, no exit fee."
            />
            <Mode
              title="Goals"
              body="Pick a target and a date. A monthly auto-invest gets you there."
            />
          </div>
        </div>

        <div>
          <GoalCalculator />
          <p className="mt-3 text-sm text-dim">
            The calculator is for Goals. For Savings, connect and tell Steady
            what you want to park.
          </p>
        </div>
      </div>
    </section>
  );
}