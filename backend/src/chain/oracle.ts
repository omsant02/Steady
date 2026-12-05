import { parseAbi, type Address } from "viem";
import { RH_FEED, getRhTokens, rhPublic, rhWalletClient } from "./vault.js";
import { getPoolState, poolPriceUsd } from "./pool.js";
import { getTokenMeta } from "./robinhood.js";

// The Uniswap hook reads a price feed and blocks swaps when it is stale or far from the pool.
// On testnet that feed is MockFeed (owned by the operator). We keep it anchored to the pool
// price: no market API calls, no AI tokens. On mainnet this would be a Chainlink feed.
const feedAbi = parseAbi([
  "function setPrice(int256 newAnswer)",
  "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
]);

const REFRESH_MS = Number(process.env.ORACLE_REFRESH_MIN ?? 180) * 60_000; // hook limit is 6h
const REANCHOR_PCT = 0.5; // push again when the pool drifted this far from the oracle

export type OracleStatus = {
  pushed: boolean;
  poolPriceUsd: number;
  oraclePriceUsd: number;
  ageMin: number;
  deviationPct: number;
  hash?: string;
};

async function readOracle() {
  const r = (await rhPublic.readContract({
    address: RH_FEED,
    abi: feedAbi,
    functionName: "latestRoundData",
  })) as readonly [bigint, bigint, bigint, bigint, bigint];
  return { priceUsd: Number(r[1]) / 1e8, updatedAt: Number(r[3]) };
}

async function setOracle(priceUsd: number): Promise<string> {
  const hash = await rhWalletClient.writeContract({
    address: RH_FEED,
    abi: feedAbi,
    functionName: "setPrice",
    args: [BigInt(Math.round(priceUsd * 1e8))],
  });
  const receipt = await rhPublic.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("setPrice reverted");
  return hash;
}

// Push the oracle to the current pool price if it is old or has drifted. Cheap when not needed.
export async function ensureOracle(token: Address): Promise<OracleStatus> {
  const meta = await getTokenMeta(token);
  const poolUsd = poolPriceUsd(await getPoolState(token), meta.decimals);
  const o = await readOracle();
  const ageMs = Date.now() - o.updatedAt * 1000;
  const dev = o.priceUsd > 0 ? (Math.abs(poolUsd - o.priceUsd) / o.priceUsd) * 100 : 100;
  const base = {
    poolPriceUsd: poolUsd,
    ageMin: Math.round(ageMs / 60_000),
    deviationPct: Math.round(dev * 100) / 100,
  };

  if (ageMs < REFRESH_MS && dev < REANCHOR_PCT) {
    return { ...base, pushed: false, oraclePriceUsd: o.priceUsd };
  }
  const hash = await setOracle(poolUsd);
  return { ...base, pushed: true, oraclePriceUsd: poolUsd, hash };
}

// Keeper tick: keep the first (only) stock token's feed fresh.
export async function oracleTick(): Promise<OracleStatus | null> {
  const tokens = await getRhTokens();
  if (tokens.length === 0) return null;
  return ensureOracle(tokens[0]);
}

// Demo only: push a price that is off from the pool by deviationPct, so the hook's guard
// visibly blocks the next swap. ensureOracle() puts it back.
export async function pushOffPoolOracle(token: Address, deviationPct: number): Promise<string> {
  const meta = await getTokenMeta(token);
  const poolUsd = poolPriceUsd(await getPoolState(token), meta.decimals);
  return setOracle(poolUsd * (1 + deviationPct / 100));
}
