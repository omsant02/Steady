import { getCoreUsdc } from "../hyperliquid/bridge.js";
import { deployToCoreChecked, operatorEvmUsdc, recallFromCore } from "../chain/hubFlow.js";
import { getDeployedToCore } from "../chain/vault.js";
import { parseUnits, formatUnits } from "viem";

// Sends USDC from the hub to HyperCore and brings it back, fully automated.
// Needs real user principal in the hub (a deposit from a user wallet first).
// Usage: npx tsx src/scripts/coreRoundTrip.ts 0.5
const amount6 = parseUnits(process.argv[2] ?? "0.5", 6);

async function show(label: string) {
  console.log(`\n--- ${label} ---`);
  console.log("HyperCore spot USDC (B):", await getCoreUsdc());
  console.log("HyperEVM USDC (B):", formatUnits(await operatorEvmUsdc(), 6));
  console.log("hub deployedToCore:", formatUnits(await getDeployedToCore(), 6));
}

await show("before");

console.log("\n=== 1. hub -> HyperCore ===");
const deploy = await deployToCoreChecked(amount6);
console.log(deploy);
await show("after deploy");

if (deploy.deployed === "0") {
  console.log("\nNothing was deployed, so there is nothing to recall. Deposit into the hub first, then rerun.");
  process.exit(0);
}

console.log("\n=== 2. HyperCore -> hub ===");
console.log(await recallFromCore(parseUnits(deploy.deployed, 6)));
await show("after recall");