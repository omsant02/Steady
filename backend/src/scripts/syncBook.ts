import "dotenv/config";
import { getBook, saveBook, withUser } from "../agent/state.js";
import { getFundSplit } from "../chain/robinhood.js";
import { getRealPositions } from "../hyperliquid/positions.js";

const user = (process.env.WALLET_A ?? "").toLowerCase() as `0x${string}`;

await withUser(user, async () => {
  const book = await getBook();
  const split = await getFundSplit(user);
  const real = await getRealPositions();
  const pct = (usd: number) => Math.round((usd / split.totalUsd) * 1000) / 10;

  const allocation = {
    ...book.allocation,
    lending: pct(real.lendingUsd),
    hlp: pct(real.hlpUsd),
    carry: pct(real.carryUsd),
    directional: 0,
  };

  console.log("\n--- before");
  console.log(JSON.stringify(book.allocation));
  await saveBook({ ...book, totalUsd: split.totalUsd, allocation });
  console.log("\n--- after (rebuilt from real positions)");
  console.log(JSON.stringify(allocation));
});