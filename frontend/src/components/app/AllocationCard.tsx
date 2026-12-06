import type { Allocation, StrategyKey } from "@/lib/api";
import {
  STRATEGY_ORDER,
  STRATEGY_COLOR,
  STRATEGY_LABEL,
  money,
} from "@/lib/allocation";
import { HL_ACCOUNT_URL } from "@/lib/links";
import { Donut } from "@/components/app/Donut";

function note(
  key: StrategyKey,
  stockApy?: number | null,
  hlpLockedUntil?: string | null,
): string | null {
  if (key === "hlp" && hlpLockedUntil)
    return `locked until ${new Date(hlpLockedUntil).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  if (key === "robinhood" && stockApy != null)
    return `${stockApy.toFixed(1)}% APY`;
  return null;
}

export function AllocationCard({
  allocation,
  amountsUsd,
  totalUsd,
  readyUsd,
  stockApy,
  hlpLockedUntil,
}: {
  allocation: Allocation;
  amountsUsd: Record<StrategyKey, number>;
  totalUsd: number;
  readyUsd: number;
  stockApy?: number | null;
  hlpLockedUntil?: string | null;
}) {
  const rows = STRATEGY_ORDER.filter((k) => k !== "directional");
  const investedPct = STRATEGY_ORDER.reduce((s, k) => s + allocation[k], 0);
  const readyPct = Math.max(0, Math.round((100 - investedPct) * 10) / 10);

  return (
    <section className="rounded-2xl border border-line bg-field p-6">
      <h2 className="font-display text-xl font-semibold">Where your money is</h2>
      <div className="mt-6 grid items-center gap-8 md:grid-cols-[240px_1fr]">
        <Donut allocation={allocation} total={totalUsd} />
        <div>
          <div className="flex items-center gap-3 pb-2 text-xs text-dim">
            <span className="flex-1">Strategy</span>
            <span className="w-12 text-right">Share</span>
            <span className="w-24 text-right">Amount</span>
          </div>
          <ul className="divide-y divide-line">
            {rows.map((key) => {
              const extra = note(key, stockApy, hlpLockedUntil);
              return (
                <li key={key} className="flex items-center gap-3 py-3">
                  <span
                    className="h-3 w-3 shrink-0 rounded-sm"
                    style={{ background: STRATEGY_COLOR[key] }}
                  />
                  <span className="flex-1">
                    {STRATEGY_LABEL[key]}
                    {extra && (
                      <span className="block text-xs text-periwinkle">
                        {extra}
                      </span>
                    )}
                  </span>
                  <span className="w-12 text-right tabular-nums">
                    {allocation[key]}%
                  </span>
                  <span className="w-24 text-right tabular-nums text-muted">
                    {money(amountsUsd[key])}
                  </span>
                </li>
              );
            })}
            <li className="flex items-center gap-3 py-3 text-muted">
              <span className="h-3 w-3 shrink-0 rounded-sm bg-line-strong" />
              <span className="flex-1">
                Ready in the vault
                <span className="block text-xs text-dim">
                  withdrawable any time
                </span>
              </span>
              <span className="w-12 text-right tabular-nums">{readyPct}%</span>
              <span className="w-24 text-right tabular-nums">
                {money(readyUsd)}
              </span>
            </li>
          </ul>
        </div>
      </div>
      <p className="mt-4 text-xs text-dim">
        Amounts are read from the real positions on Hyperliquid and Robinhood
        Chain (testnet).{" "}
        <a
          href={HL_ACCOUNT_URL}
          target="_blank"
          rel="noreferrer"
          className="text-periwinkle underline"
        >
          See them on Hyperliquid
        </a>
      </p>
    </section>
  );
}