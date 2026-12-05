import "dotenv/config";
import { calibrate, getYieldStatus, settleYield } from "../chain/yield.js";

// npx tsx src/scripts/settleYield.ts status
// npx tsx src/scripts/settleYield.ts calibrate [force]
// npx tsx src/scripts/settleYield.ts settle [dry]
// npx tsx src/scripts/settleYield.ts test <usd>   (pipeline test: pays <usd> of operator float as yield)
const user = (process.env.WALLET_A ?? "").toLowerCase() as `0x${string}`;
const [cmd = "status", arg] = process.argv.slice(2);

if (cmd === "calibrate") {
  console.log("\n--- calibrated");
  console.log(await calibrate(arg === "force"));
} else if (cmd === "settle") {
  console.log("\n--- settlement");
  console.log(JSON.stringify(await settleYield(user, { dryRun: arg === "dry" }), null, 2));
} else if (cmd === "test") {
  const usd = Number(arg);
  if (!(usd > 0)) throw new Error("usage: test <usd>");
  console.log("\n--- TEST settlement (operator float, not profit)");
  console.log(JSON.stringify(await settleYield(user, { overrideUsd: usd }), null, 2));
} else {
  console.log("\n--- yield status");
  console.log(JSON.stringify(await getYieldStatus(), null, 2));
}