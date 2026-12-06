import Link from "next/link";

const TRUST = ["You approve every move", "Limits enforced on-chain", "Withdraw whenever you want"];

export function HeroSection() {
  return (
    <section className="pb-12 pt-16">
      <div className="font-steady-mono text-xs font-medium uppercase tracking-[0.08em] text-accent">
        AI fund manager · crypto and stock tokens
      </div>
      <h1 className="mt-5 max-w-[880px] text-[clamp(38px,5.2vw,64px)] font-medium leading-[1.04] tracking-[-0.035em]">
        Tell it what you’re saving for. It puts your money to work.
      </h1>
      <p className="mt-6 max-w-[660px] text-[19px] leading-[1.55] text-ink-soft">
        Steady is an AI fund manager for anyone holding crypto. It reads live markets, spreads your
        funds across crypto strategies and stock tokens, and moves to stablecoin lending when
        markets fall. You just talk to it.
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Link
          href="/app"
          className="inline-flex min-h-12 items-center rounded-[10px] bg-ink px-6 text-base font-medium text-white"
        >
          Launch app
        </Link>
        <a
          href="#how"
          className="inline-flex min-h-12 items-center rounded-[10px] border border-ink px-6 text-base font-medium text-ink"
        >
          See how it works
        </a>
      </div>
      <ul className="mt-7 flex flex-wrap gap-x-7 gap-y-2 font-steady-mono text-[12.5px] text-ink-muted">
        {TRUST.map((t) => (
          <li key={t}>● {t}</li>
        ))}
      </ul>
    </section>
  );
}