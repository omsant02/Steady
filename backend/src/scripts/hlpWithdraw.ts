import { getHlpEquity } from "../hyperliquid/hl.js";
import { getCoreUsdc } from "../hyperliquid/bridge.js";
import { hlpWithdraw, perpWithdrawable } from "../hyperliquid/vaults.js";

// Withdraws USDC from the HLP vault back to HyperCore.
// Usage: npx tsx src/scripts/hlpWithdraw.ts 35      (a number, or "all" for the full equity)
const arg = process.argv[2] ?? "all";

async function show(label: string) {
  const eq = (await getHlpEquity()) as any;
  console.log(`\n--- ${label} ---`);
  console.log("HLP equity:", eq.equity);
  console.log("Core spot USDC (free):", await getCoreUsdc());
  console.log("Perp account withdrawable:", await perpWithdrawable());
}

await show("before");

const eq = (await getHlpEquity()) as any;
const amount = arg === "all" ? Math.floor(Number(eq.equity) * 1e6) / 1e6 : Number(arg);

console.log("\n=== withdraw from HLP ===", amount);
console.log(JSON.stringify(await hlpWithdraw(amount), null, 2));

await new Promise((r) => setTimeout(r, 4000));
await show("after");