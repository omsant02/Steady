import "dotenv/config";
import {
  CARRY_COIN,
  closeCarry,
  getCarryHealth,
  getCarryPair,
  openCarry,
} from "../hyperliquid/hl.js";
import { getRealPositions } from "../hyperliquid/positions.js";

// Usage:
//   npx tsx src/scripts/carryTest.ts            -> status only (health and positions)
//   npx tsx src/scripts/carryTest.ts open 15    -> open a carry using about 15 USD of spot
//   npx tsx src/scripts/carryTest.ts close      -> close it
const [cmd = "status", arg] = process.argv.slice(2);

console.log("\n--- carry coin:", CARRY_COIN);
const health = await getCarryHealth();
console.log("\n--- health");
console.log(JSON.stringify(health, null, 2));

console.log("\n--- positions");
console.log(JSON.stringify(await getRealPositions(), null, 2));

if (cmd === "open") {
  if (!health.ok) throw new Error(`not opening: ${health.reason}`);
  const pair = await getCarryPair();
  const decimals = Math.min(pair.spotSzDecimals, pair.perpSzDecimals);
  const usd = Number(arg ?? 15);
  const f = 10 ** decimals;
  const size = (Math.floor((usd / health.spotAsk!) * f) / f).toFixed(decimals);
  console.log(`\n--- opening carry: size ${size} ${CARRY_COIN}`);
  console.log(JSON.stringify(await openCarry(size), null, 2));
} else if (cmd === "close") {
  const { carrySize } = await getRealPositions();
  if (carrySize === 0) throw new Error("no open carry position");
  console.log(`\n--- closing carry: size ${carrySize}`);
  console.log(JSON.stringify(await closeCarry(String(carrySize)), null, 2));
}