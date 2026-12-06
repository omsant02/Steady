import { hubDeployPct } from "../config.js";
import { getHubLiquidity } from "../chain/hubState.js";
import {
  CARRY_COIN,
  getCarryHealth,
  getCarryPair,
  type CarryHealth,
} from "../hyperliquid/hl.js";

// Both legs of a carry must be at least this notional (Hyperliquid's $10 minimum, plus margin).
// Keep in sync with MIN_CARRY_USD in hlExecute.ts.
const MIN_CARRY_NOTIONAL_USD = 11;

// Carry uses at most this share of the free Hyperliquid room, so the short leg keeps some
// margin and rounding never pushes the order under the minimum.
const CARRY_ROOM_SHARE = 0.8;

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

export type CarryPlan = {
  coin: string;
  alreadyOpen: boolean;
  // True when carry can be opened right now with the room that is free.
  fitsNow: boolean;
  minOpenUsd: number | null;
  // Size to use when opening, in percent of the whole portfolio (null when it does not fit).
  sizePct: number | null;
  reason: string | null;
};

// Everything the agent needs to decide on carry, worked out here so the model does no sums.
export async function getCarryPlan(
  roomUsd: number | null,
  totalUsd: number,
  carryUsd: number,
): Promise<CarryPlan> {
  const base: CarryPlan = {
    coin: CARRY_COIN,
    alreadyOpen: carryUsd > 0.5,
    fitsNow: false,
    minOpenUsd: null,
    sizePct: null,
    reason: null,
  };

  const health = await getCarryHealth().catch(() => null);
  if (!health) return { ...base, reason: "the carry market could not be read" };
  if (!health.ok) return { ...base, reason: health.reason };

  const minOpenUsd = await minCarryOpenUsd(health).catch(() => null);
  if (minOpenUsd === null) {
    return { ...base, reason: "the minimum carry size could not be worked out" };
  }
  if (base.alreadyOpen) {
    return { ...base, minOpenUsd, reason: "carry is already open and is never resized" };
  }
  if (roomUsd === null || totalUsd <= 0) {
    return { ...base, minOpenUsd, reason: "the free Hyperliquid room could not be read" };
  }

  const sizePct = Math.floor(((roomUsd * CARRY_ROOM_SHARE) / totalUsd) * 1000) / 10;
  const sizeUsd = (sizePct / 100) * totalUsd;
  if (sizeUsd < minOpenUsd) {
    return {
      ...base,
      minOpenUsd,
      reason: `free room is $${roomUsd.toFixed(2)}, which leaves $${sizeUsd.toFixed(2)} for carry, below its $${minOpenUsd.toFixed(2)} minimum`,
    };
  }
  return { ...base, minOpenUsd, fitsNow: true, sizePct };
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