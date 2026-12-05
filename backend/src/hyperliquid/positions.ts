import { CARRY_COIN, getCarryPair, getCoreState, getHlpEquity, getLendingState } from "./hl.js";

const USDC_TOKEN = 0;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export type RealPositions = {
  lendingUsd: number; // USDC supplied on Hyperliquid lending
  hlpUsd: number; // HLP vault equity
  hlpLockedUntilMs: number; // 0 when not locked
  carryUsd: number; // notional of the open carry perp short
  carrySize: number; // size of the open carry perp short
  strayToken: number; // spot carry token held on HyperCore (dust below two lots ignored)
  investedUsd: number; // lending + hlp + carry
};

// What the operator's HyperCore account really holds right now, read from Hyperliquid.
// Positions are pooled in one account, so this assumes a single hub user for the demo.
export async function getRealPositions(): Promise<RealPositions> {
  const [lending, hlp, core, pair] = await Promise.all([
    getLendingState(),
    getHlpEquity(),
    getCoreState(),
    getCarryPair().catch(() => null),
  ]);

  const usdc = lending.tokenToState.find(([token]) => token === USDC_TOKEN)?.[1];
  const lendingUsd = num(usdc?.supply?.value);
  const hlpUsd = num(hlp?.equity);
  const hlpLockedUntilMs = num(hlp?.lockedUntilTimestamp);

  const short = (core.perpPositions as any[]).find((p) => p?.coin === CARRY_COIN);
  const carrySize = short ? Math.abs(num(short.szi)) : 0;
  const carryUsd = short ? Math.abs(num(short.positionValue)) : 0;

  const heldSpot = pair
    ? num(core.balances.find((b) => b.coin === pair.spotToken)?.total)
    : 0;
  const lot = pair ? 10 ** -pair.spotSzDecimals : 0;
  const strayToken = heldSpot >= lot * 2 ? heldSpot : 0;

  return {
    lendingUsd,
    hlpUsd,
    hlpLockedUntilMs,
    carryUsd,
    carrySize,
    strayToken,
    investedUsd: lendingUsd + hlpUsd + carryUsd,
  };
}