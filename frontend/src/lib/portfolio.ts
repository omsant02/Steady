import type {
  Allocation,
  Positions,
  RhStatus,
  StrategyKey,
} from "@/lib/api";

export type Portfolio = {
  totalUsd: number;
  readyUsd: number; // USDC sitting in the hub, ready to withdraw
  allocation: Allocation; // percent of the total
  amountsUsd: Record<StrategyKey, number>;
};

const pct = (usd: number, total: number) =>
  total > 0 ? Math.round((usd / total) * 1000) / 10 : 0;

/** Combines the user's hub USDC, the real Hyperliquid positions and the stock side. */
export function buildPortfolio(
  principalUsd: number,
  positions?: Positions,
  rh?: RhStatus,
): Portfolio {
  const p = positions?.positions;
  const totalUsd = principalUsd + (rh?.totalUsd ?? 0);

  const amountsUsd: Record<StrategyKey, number> = {
    carry: p?.carryUsd ?? 0,
    lending: p?.lendingUsd ?? 0,
    hlp: p?.hlpUsd ?? 0,
    directional: 0,
    stocks: rh?.heldUsd ?? 0,
    robinhood: rh?.rotatedUsd ?? 0,
  };

  const investedOnHl = amountsUsd.carry + amountsUsd.lending + amountsUsd.hlp;
  const readyUsd = Math.max(0, principalUsd - investedOnHl);

  const allocation = Object.fromEntries(
    (Object.keys(amountsUsd) as StrategyKey[]).map((k) => [
      k,
      pct(amountsUsd[k], totalUsd),
    ]),
  ) as Allocation;

  return { totalUsd, readyUsd, allocation, amountsUsd };
}