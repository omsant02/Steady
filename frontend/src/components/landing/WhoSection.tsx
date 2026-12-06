import Link from "next/link";

const MODES = [
  { name: "Savings", body: "No goal, no exit fee. Add or withdraw any time." },
  {
    name: "Goals",
    body: "Set a target and a date. Steady auto-invests monthly toward it. Leaving early costs about 1%.",
  },
];

export function WhoSection() {
  return (
    <section id="who" className="py-24">
      <div className="flex flex-wrap items-center gap-14">
        <div className="min-w-[320px] flex-1">
          <div className="font-steady-mono text-xs tracking-[0.08em] text-accent">
            FOR ANYONE HOLDING CRYPTO
          </div>
          <h2 className="mt-4 text-[40px] font-medium leading-[1.1] tracking-[-0.03em]">
            You don’t need to be a market expert.
          </h2>
          <p className="mt-5 max-w-[520px] text-[17px] leading-[1.6] text-ink-soft">
            If you hold USDC or tokenized stocks and want them working, that’s all it takes. Tell
            Steady your goal in plain words. It builds the plan, explains why, and waits for your yes.
          </p>
          <div className="mt-8 border-t border-rule">
            {MODES.map((m) => (
              <div key={m.name} className="flex gap-5 border-b border-rule py-[18px]">
                <div className="w-[84px] flex-none font-medium">{m.name}</div>
                <div className="leading-normal text-ink-soft">{m.body}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="box-border min-w-[320px] flex-1 rounded-[20px] border border-rule bg-white p-6">
          <div className="flex justify-between font-steady-mono text-xs tracking-[0.06em] text-ink-muted">
            <span>STEADY AGENT</span>
            <span>EXAMPLE</span>
          </div>
          <div className="mt-5 flex justify-end">
            <div className="max-w-[80%] rounded-[14px] rounded-br-sm bg-ink px-4 py-3 text-[15px] leading-normal text-white">
              I want to save $3,000 for an iPhone in 12 months.
            </div>
          </div>
          <div className="mt-3 flex">
            <div className="max-w-[88%] rounded-[14px] rounded-bl-sm border border-rule bg-paper px-4 py-3 text-[15px] leading-[1.55]">
              Here’s a plan: $250 a month, split between crypto strategies and stock tokens. You can
              withdraw before the date for a small fee. Shall I set it up?
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Link
              href="/app"
              className="inline-flex min-h-11 items-center rounded-[10px] bg-accent px-5 text-[15px] font-medium text-white"
            >
              Approve in wallet
            </Link>
            <Link
              href="/app"
              className="inline-flex min-h-11 items-center rounded-[10px] border border-rule px-5 text-[15px] font-medium text-ink"
            >
              Change plan
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}