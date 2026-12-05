import "dotenv/config";
import { getHubLiquidity } from "../chain/hubState.js";
import { recallFromCore } from "../chain/hubFlow.js";
import { getRealPositions } from "../hyperliquid/positions.js";

// npx tsx src/scripts/recall.ts status   -> show deployed vs invested
// npx tsx src/scripts/recall.ts idle     -> recall hub money that sits idle on HyperCore
// npx tsx src/scripts/recall.ts <usd>    -> recall a specific amount
const arg = process.argv[2] ?? "status";

const liq = await getHubLiquidity();
const real = await getRealPositions();
const deployed = Number(liq.deployed) / 1e6;
const idle = Math.max(0, deployed - real.investedUsd);

console.log("\n--- hub");
console.log(`principal ${Number(liq.principal) / 1e6}, deployed to Core ${deployed}`);
console.log(`withdrawable now ${Number(liq.withdrawable) / 1e6}`);
console.log("\n--- invested on HyperCore");
console.log(
  `lending ${real.lendingUsd}, hlp ${real.hlpUsd}, carry ${real.carryUsd}, total ${real.investedUsd}`,
);
console.log(`idle hub money on Core (deployed - invested): ${idle.toFixed(2)}`);

if (arg !== "status") {
  const usd = arg === "idle" ? Math.floor(idle * 100) / 100 : Number(arg);
  if (!(usd > 0)) throw new Error("nothing to recall");
  console.log(`\n--- recalling ${usd} USDC`);
  console.log(await recallFromCore(BigInt(Math.round(usd * 1e6))));
}