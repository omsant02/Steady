import "dotenv/config";
import { parseAbi, type Address } from "viem";
import { rhPublic } from "../chain/vault.js";
import { getAllTokenMeta } from "../chain/robinhood.js";
import { getPoolState, poolPriceUsd } from "../chain/pool.js";
import { currentUser } from "../agent/state.js";

// Read-only: per stock token, the Uniswap v4 pool state and who holds how much.
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const STOCK_VAULT = "0x34E38c7Fb5900D63Ac45b1C662f17F1813944425" as Address;
const user = currentUser() as Address;

for (const m of await getAllTokenMeta()) {
  const read = (who: Address) =>
    rhPublic.readContract({
      address: m.token,
      abi: erc20,
      functionName: "balanceOf",
      args: [who],
    }) as Promise<bigint>;
  const [wallet, vault] = await Promise.all([read(user), read(STOCK_VAULT)]);

  let pool: unknown;
  try {
    const p = await getPoolState(m.token);
    pool = {
      priceUsd: Math.round(poolPriceUsd(p, m.decimals) * 100) / 100,
      liquidity: p.liquidity.toString(),
      feePct: p.fee / 10000,
    };
  } catch (e) {
    pool = "no usable pool: " + (e instanceof Error ? e.message.slice(0, 80) : String(e));
  }

  console.log(m.symbol, {
    walletUnits: Number(wallet) / 10 ** m.decimals,
    vaultUnits: Number(vault) / 10 ** m.decimals,
    pool,
  });
}