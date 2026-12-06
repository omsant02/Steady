import type { Address } from "viem";
import { appendDecision, getBook, withUser } from "../agent/state.js";
import { rotateBySymbol } from "../chain/rotation.js";

// Testnet demo trigger. Runs the real rotation (Uniswap v4 sells, Morpho parking)
// for one stock and saves it in the decision log so the app can show the swaps.
export async function demoRotate(user: string, symbol: string, pct: number) {
  return withUser(user, async () => {
    const actions = await rotateBySymbol(user as Address, { [symbol]: pct });
    if (actions.length === 0) return { ok: true, actions, note: "Nothing to rotate" };

    const book = await getBook();
    await appendDecision({
      time: new Date().toISOString(),
      tier: book.tier,
      from: book.allocation,
      to: book.allocation,
      approved: true,
      reasons: [],
      reasoning: `Testnet demo: a rotation of ${symbol} to ${pct}% was triggered manually. The swaps below are real and went through the Uniswap v4 hook.`,
      actions,
    });
    return { ok: true, actions };
  });
}