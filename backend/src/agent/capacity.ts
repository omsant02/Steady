import { hubDeployPct } from "../config.js";
import { getHubLiquidity } from "../chain/hubState.js";
import { getCarryPair, type CarryHealth } from "../hyperliquid/hl.js";

// Both legs of a carry must be at least this notional (Hyperliquid's $10 minimum, plus margin).
// Keep in sync with MIN_CARRY_USD in hlExecute.ts.
const MIN_CARRY_NOTIONAL_USD = 11;

// The smallest USDC amount that can open a carry right now. The perp leg is worth size x perp
// mark and the spot leg size x spot ask; the cheaper leg must reach the minimum.
export async function minCarryOpenUsd(health: CarryHealth): Promise<number | null> {
  if (!health.ok || !health.spotAsk || !health.perpMark) return null;
  const pair = await getCarryPair(health.coin);
  const lot = 10 ** -pair.spotSzDecimals;
  const cheaperLeg = Math.min(health.spotAsk, health.perpMark);
  const lots = Math.ceil(MIN_CARRY_NOTIONAL_USD / cheaperLeg / lot - 1e-9);
  return Math.round(lots * lot * health.spotAsk * 100) / 100;
}

// How much more USDC the Hyperliquid strategies may take: limited by the deploy cap (hub
// principal x HUB_DEPLOY_PCT) and by the Hyperliquid share of the portfolio.
export async function hubInvestRoomUsd(
  totalUsd: number,
  investablePct: number,
  investedUsd: number,
): Promise<number> {
  const liq = await getHubLiquidity();
  const capUsd = (Number(liq.principal) / 1e6) * (hubDeployPct() / 100);
  const shareRoomUsd = (totalUsd * investablePct) / 100 - investedUsd;
  return Math.max(0, Math.min(capUsd - investedUsd, shareRoomUsd));
}