import { setShockPct } from "../chain/priceShock.js";
import { getStockQuotes } from "../chain/prices.js";

// Demo control for the market view: shifts the displayed price and the signals the agent
// reads (rangePct, day move). It does not touch the on-chain oracle, which follows the pool.
// Usage: npx tsx src/scripts/priceShock.ts -10   (market view 10% lower)
//        npx tsx src/scripts/priceShock.ts 0     (back to the real quote)
const pct = Number(process.argv[2] ?? 0);
if (!Number.isFinite(pct)) throw new Error("pass a number, e.g. -10");

await setShockPct(pct);
console.log(`price shock set to ${pct}%`);
console.log(JSON.stringify(await getStockQuotes(["TSLA"]), null, 2));