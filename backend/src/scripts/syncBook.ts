import "dotenv/config";
import { getBook, withUser } from "../agent/state.js";
import { syncBookFromReal } from "../agent/bookSync.js";

const user = (process.env.WALLET_A ?? "").toLowerCase() as `0x${string}`;

await withUser(user, async () => {
  console.log("\n--- before");
  console.log(JSON.stringify((await getBook()).allocation));
  const after = await syncBookFromReal(user);
  console.log("\n--- after (rebuilt from real positions)");
  console.log(JSON.stringify(after));
});