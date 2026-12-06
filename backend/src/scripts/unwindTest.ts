import "dotenv/config";
import type { Address } from "viem";
import { isAddress, withUser } from "../agent/state.js";
import { setShockPct } from "../chain/priceShock.js";
import { creditSurplusYield, rotateBySymbol } from "../chain/rotation.js";

// Buys a stock back out of USDG for one wallet. Mirrors POST /api/unwind in server.ts.
// Usage: tsx src/scripts/unwindTest.ts TSLA 0xWalletAddress
const symbol = (process.argv[2] ?? "TSLA").toUpperCase();
const wallet = (process.argv[3] ?? "").toLowerCase();
if (!isAddress(wallet)) throw new Error("pass the wallet address as the second argument");

// Demo price control for the buy-back, same setting the API uses.
const shock = Number(process.env.UNWIND_SHOCK_PCT ?? -3);

console.log(`Unwinding ${symbol} for ${wallet} (demo price shock ${shock}%)`);
await setShockPct(shock);
const actions = await withUser(wallet, async () => {
  const unwound = await rotateBySymbol(wallet as Address, { [symbol]: 0 });
  const credited = await creditSurplusYield(wallet as Address);
  return [...unwound, ...credited];
});
console.log(
  JSON.stringify(actions, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2),
);