const POINTS = [
  {
    n: "01",
    title: "An agent that does the thinking",
    body: "It reads live market data and carries tooling for Hyperliquid and Robinhood Chain, plus trading playbooks written from real trading experience. It reasons first, then proposes where your money should go.",
  },
  {
    n: "02",
    title: "Crypto and stocks in one portfolio",
    body: "Crypto strategies and tokenized stocks don’t always fall together. If one drops, the other can hold. If both drop, funds move into stablecoins and earn lending yield until conditions improve.",
  },
  {
    n: "03",
    title: "Guards you don’t have to take on trust",
    body: "Every move needs your approval in your own wallet. Caps and limits are enforced by smart contracts, including a Uniswap v4 hook that rejects any swap priced away from the oracle.",
  },
];

export function PointsSection() {
  return (
    <section id="how" className="pb-6 pt-24">
      <div className="font-steady-mono text-xs tracking-[0.08em] text-accent">HOW IT WORKS</div>
      <h2 className="mt-4 max-w-[720px] text-[40px] font-medium leading-[1.1] tracking-[-0.03em]">
        One agent. Both markets. Built to stay steady.
      </h2>
      <div className="mt-12 flex flex-wrap gap-6">
        {POINTS.map((p) => (
          <div key={p.n} className="min-w-[280px] flex-1 border-t border-ink pt-5">
            <div className="font-steady-mono text-xs text-ink-muted">{p.n}</div>
            <h3 className="mt-3 text-[21px] font-medium tracking-[-0.02em]">{p.title}</h3>
            <p className="mt-3 text-base leading-[1.6] text-ink-soft">{p.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}