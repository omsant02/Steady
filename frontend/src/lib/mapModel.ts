import type { Positions, RhStatus, RhToken } from "@/lib/api";
import { money } from "@/lib/allocation";
import type { HookTotals } from "@/lib/hookTotals";

export type NodeId = "carry" | "lending" | "hlp" | "stocks" | "uniswap" | "morpho";

export type MapNodeData = {
  id: NodeId;
  title: string;
  /** null = the node guards money but does not hold any. */
  amountUsd: number | null;
  amountLabel: string;
  sub: string;
  meta: string;
  detail: string;
  /** Dark node: money is in it or has moved through it. */
  holds: boolean;
};

export type MapModel = {
  totalUsd: number;
  hyperUsd: number;
  hyperIdleUsd: number;
  robinUsd: number;
  nodes: Record<NodeId, MapNodeData>;
};

const HOLDS_MIN = 0.005;

function node(
  id: NodeId,
  title: string,
  amountUsd: number | null,
  sub: string,
  meta: string,
  detail: string,
): MapNodeData {
  return {
    id,
    title,
    amountUsd,
    amountLabel: amountUsd === null ? "Armed" : money(amountUsd),
    sub,
    meta,
    detail,
    holds: amountUsd !== null && amountUsd > HOLDS_MIN,
  };
}

// Stock units still held (not rotated into USDG).
const heldUnitsOf = (t: RhToken) => (t.priceUsd ? t.heldUsd / t.priceUsd : t.units);

/**
 * Builds the money map from the same data the dashboard already loads.
 * The vault is shared between wallets, so the USDG parked on Morpho is limited to what this
 * wallet's own swaps put there (hook.parkedUsd). The Uniswap node shows the USDG this
 * wallet's stock was swapped into; that money is the same USDG that ends up on Morpho,
 * so it is not added to the total.
 */
export function buildMapModel(
  principalUsd: number,
  positions?: Positions,
  rh?: RhStatus,
  hook: HookTotals = { swappedUsd: 0, parkedUsd: 0 },
): MapModel {
  const p = positions?.positions;
  const carryUsd = p?.carryUsd ?? 0;
  const lendingUsd = p?.lendingUsd ?? 0;
  const hlpUsd = p?.hlpUsd ?? 0;
  const hyperIdleUsd = Math.max(0, principalUsd - carryUsd - lendingUsd - hlpUsd);

  const tokens = rh?.tokens ?? [];
  const heldUsd = rh?.heldUsd ?? 0;

  const vaultUsdg = (rh?.morphoUsd ?? 0) + tokens.reduce((s, t) => s + t.usdgIdle, 0);
  const ownRotated = (rh?.rotatedUsd ?? 0) > HOLDS_MIN;
  const usdgUsd = !ownRotated
    ? 0
    : hook.swappedUsd > HOLDS_MIN
      ? Math.min(vaultUsdg, hook.parkedUsd)
      : vaultUsdg;
  const robinUsd = heldUsd + usdgUsd;

  const hlpLocked = p?.hlpLockedUntil ?? null;
  const held = tokens.filter((t) => heldUnitsOf(t) > 0.0005);
  const heldSummary = held.length
    ? held.map((t) => `${heldUnitsOf(t).toFixed(3)} ${t.symbol}`).join(" · ")
    : "No stock tokens held";
  const anyDeposited = tokens.some((t) => t.units > 0);
  const apy = rh?.morphoApyPct;
  const swapped = hook.swappedUsd > HOLDS_MIN;

  const nodes: Record<NodeId, MapNodeData> = {
    carry: node(
      "carry",
      "Delta-neutral carry",
      carryUsd,
      carryUsd > HOLDS_MIN ? "Earning funding" : "Closed for now",
      carryUsd > HOLDS_MIN ? "Open" : "Closed",
      "Holds the spot token against a short perpetual to earn funding. Steady opens it only when the funding is worth more than the cost of the spot and perp price gap.",
    ),
    lending: node(
      "lending",
      "USDC lending",
      lendingUsd,
      "Idle dollars earn yield",
      "Withdrawable any time",
      "USDC lent out on Hyperliquid, inside the hub’s deploy cap. You can withdraw it any time by asking Steady.",
    ),
    hlp: node(
      "hlp",
      "HLP vault",
      hlpUsd,
      hlpLocked
        ? `Locked until ${new Date(hlpLocked).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
        : "Market-making vault",
      hlpLocked ? `Locked until ${new Date(hlpLocked).toLocaleString()}` : "Not locked",
      "Your share of Hyperliquid’s market-making vault. Deposits stay locked for a period, so the agent sizes this position with that in mind.",
    ),
    stocks: node(
      "stocks",
      "Stock tokens",
      heldUsd,
      held.length ? heldSummary : anyDeposited ? "All swapped to USDG" : "None deposited",
      heldSummary,
      "Stock tokens still held in your vault on Robinhood Chain. Steady decides per stock from where its price sits in the 52-week range: expensive stocks are sold into USDG to earn on Morpho, cheap ones are held. It only buys back if it gets at least as many tokens as it sold.",
    ),
    uniswap: node(
      "uniswap",
      "Uniswap v4 hook",
      swapped ? hook.swappedUsd : null,
      swapped ? "Swapped through the hook" : "Guards every swap",
      "Max 3% off oracle · 50 USDG buy cap",
      "Every stock swap goes through this hook.",
    ),
    morpho: node(
      "morpho",
      "Morpho · USDG",
      usdgUsd,
      apy != null ? `${apy.toFixed(1)}% APY` : "Stablecoin shelter",
      apy != null ? `${apy.toFixed(2)}% APY, simulated on testnet` : "Simulated on testnet",
      "Where the USDG from a rotation is parked to earn lending yield. On testnet this market is simulated.",
    ),
  };

  return {
    totalUsd: principalUsd + robinUsd,
    hyperUsd: principalUsd,
    hyperIdleUsd,
    robinUsd,
    nodes,
  };
}