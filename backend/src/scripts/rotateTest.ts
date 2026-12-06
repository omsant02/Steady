import "dotenv/config";
import type { Address } from "viem";
import { currentUser } from "../agent/state.js";
import { rotateBySymbol } from "../chain/rotation.js";

// Forces a rotation for one stock so the Uniswap v4 path can be tested.
// Usage: tsx src/scripts/rotateTest.ts TSLA 20
// The number is the percent of that holding that should sit in USDG (0 to 100).
const symbol = (process.argv[2] ?? "TSLA").toUpperCase();
const pct = Number(process.argv[3] ?? 20);
if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
  throw new Error("percent must be between 0 and 100");
}

const user = currentUser() as Address;
const actions = await rotateBySymbol(user, { [symbol]: pct });
console.log(
  JSON.stringify(actions, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2),
);