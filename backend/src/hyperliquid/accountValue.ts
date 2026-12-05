import { getCarryHealth, getCoreState } from "./hl.js";
import { getRealPositions } from "./positions.js";

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// Total value of the operator's HyperCore account in USD: spot USDC, the carry's spot token,
// lending, HLP and the unrealised PnL of open perp positions.
// Assumes a unified account, where perp margin sits inside the spot USDC balance.
export async function getAccountValueUsd() {
  const [core, real, health] = await Promise.all([
    getCoreState(),
    getRealPositions(),
    getCarryHealth(),
  ]);
  const usdc = num(core.balances.find((b) => b.coin === "USDC")?.total);
  const spotTokenUsd =
    real.strayToken > 0 && health.spotBid ? real.strayToken * health.spotBid : 0;
  const perpPnl = (core.perpPositions as any[]).reduce(
    (a, p) => a + num(p?.unrealizedPnl),
    0,
  );
  return {
    totalUsd: usdc + spotTokenUsd + real.lendingUsd + real.hlpUsd + perpPnl,
    parts: {
      spotUsdc: usdc,
      spotTokenUsd,
      lendingUsd: real.lendingUsd,
      hlpUsd: real.hlpUsd,
      perpPnl,
    },
  };
}