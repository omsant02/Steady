import fs from "node:fs";
import { formatUnits, parseAbi, type Address } from "viem";
import {
  HUB,
  RH_FEED,
  RH_MORPHO,
  RH_USDG,
  RH_VAULT,
  account,
  getRhRotation,
  getRhSurplus,
  hubAbi,
  hubPublic,
  rhPublic,
} from "../chain/vault.js";
import { getAllTokenMeta } from "../chain/robinhood.js";
import { getPoolState, poolPriceUsd } from "../chain/pool.js";

// Prints (and saves to data/snapshot-<label>.json) every balance that matters for a flow test:
// HyperEVM USDC, Robinhood USDG, Morpho, and each stock token with its pool and oracle price.
// Usage: npx tsx src/scripts/snapshot.ts before
const A = (process.env.WALLET_A ?? "0x0011D6E1FD8a043B9e4965F058e2d00901a383e7") as Address;
const B = account.address; // operator wallet

const erc = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function totalAssets() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
]);
const feedAbi = parseAbi([
  "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
]);

// The two chains have different viem client types, so the client is typed loosely here.
const bal = async (client: any, token: Address, who: Address): Promise<bigint> =>
  (await client.readContract({
    address: token,
    abi: erc,
    functionName: "balanceOf",
    args: [who],
  })) as bigint;

const f = (v: bigint | undefined, d: number) =>
  v === undefined ? "n/a" : Number(formatUnits(v, d)).toFixed(6);

const safe = async <T>(p: Promise<T>): Promise<T | undefined> => {
  try {
    return await p;
  } catch {
    return undefined;
  }
};

async function main() {
  const out: any = { at: new Date().toISOString() };

  // HyperEVM: USDC in the two wallets and in the hub
  const usdc = (await hubPublic.readContract({
    address: HUB,
    abi: hubAbi,
    functionName: "asset",
  })) as Address;
  out.hyperEvmUsdc = {
    walletA: f(await bal(hubPublic, usdc, A), 6),
    walletB: f(await bal(hubPublic, usdc, B), 6),
    hub: f(await bal(hubPublic, usdc, HUB), 6),
  };

  // Robinhood Chain: USDG and the Morpho position
  out.rhUsdg = {
    walletA: f(await bal(rhPublic, RH_USDG, A), 6),
    walletB: f(await bal(rhPublic, RH_USDG, B), 6),
    vault: f(await bal(rhPublic, RH_USDG, RH_VAULT), 6),
    morphoTotalAssets: f(
      (await rhPublic.readContract({ address: RH_MORPHO, abi: erc, functionName: "totalAssets" })) as bigint,
      6,
    ),
    morphoShareSupply: f(
      (await rhPublic.readContract({ address: RH_MORPHO, abi: erc, functionName: "totalSupply" })) as bigint,
      6,
    ),
    vaultHoldsMorphoShares: f(await bal(rhPublic, RH_MORPHO, RH_VAULT), 6),
  };

  // Oracle
  const round = await safe(
    rhPublic.readContract({ address: RH_FEED, abi: feedAbi, functionName: "latestRoundData" }) as Promise<
      readonly [bigint, bigint, bigint, bigint, bigint]
    >,
  );
  out.oracle = {
    priceUsd: round ? Number(round[1]) / 1e8 : "n/a",
    ageMin: round ? Math.round((Date.now() / 1000 - Number(round[3])) / 60) : "n/a",
  };

  // Stock tokens
  out.stocks = {};
  for (const m of await getAllTokenMeta()) {
    const rot = await safe(getRhRotation(m.token));
    const sur = await safe(getRhSurplus(m.token));
    const pool = await safe(getPoolState(m.token));
    out.stocks[m.symbol] = {
      walletA: f(await bal(rhPublic, m.token, A), m.decimals),
      walletB: f(await bal(rhPublic, m.token, B), m.decimals),
      vault: f(await bal(rhPublic, m.token, RH_VAULT), m.decimals),
      rotatedStock: rot ? f(rot.stockRotated, m.decimals) : "n/a",
      usdgIdle: rot ? f(rot.usdgIdle, 6) : "n/a",
      parkedAssets: rot ? f(rot.parkedAssets, 6) : "n/a",
      surplus: f(sur, m.decimals),
      poolPriceUsd: pool ? Number(poolPriceUsd(pool, m.decimals).toFixed(4)) : "n/a",
    };
  }

  console.log(JSON.stringify(out, null, 2));
  const label = process.argv[2] || "snap";
  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync(`data/snapshot-${label}.json`, JSON.stringify(out, null, 2));
  console.log(`\nsaved data/snapshot-${label}.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});