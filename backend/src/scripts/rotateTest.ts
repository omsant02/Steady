import "dotenv/config";
import type { Address } from "viem";
import { currentUser, isAddress, withUser } from "../agent/state.js";
import { rotateBySymbol } from "../chain/rotation.js";

// Forces a rotation for one stock so the Uniswap v4 path can be tested.
// Usage: tsx src/scripts/rotateTest.ts TSLA 50 0xWalletAddress
// The number is the percent of that holding that should sit in USDG (0 to 100).
// The wallet is optional and defaults to WALLET_A.
const symbol = (process.argv[2] ?? "TSLA").toUpperCase();
const pct = Number(process.argv[3] ?? 20);
const wallet = (process.argv[4] ?? currentUser()).toLowerCase();

if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
  throw new Error("percent must be between 0 and 100");
}
if (!isAddress(wallet)) {
  throw new Error("wallet must be a valid address");
}

console.log(`Rotating ${symbol} to ${pct}% for ${wallet}`);
const actions = await withUser(wallet, () =>
  rotateBySymbol(wallet as Address, { [symbol]: pct }),
);
console.log(
  JSON.stringify(actions, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2),
);