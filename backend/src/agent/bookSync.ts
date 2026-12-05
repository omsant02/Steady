import type { Address } from "viem";
import { getBook, saveBook } from "./state.js";
import { getFundSplit, getHoldings } from "../chain/robinhood.js";
import { getRealPositions } from "../hyperliquid/positions.js";

const round1 = (n: number) => Math.round(n * 10) / 10;

// Rebuilds the stored allocation from what really exists on Hyperliquid and Robinhood Chain,
// so deposits, withdrawals, interest and price moves never leave the book stale.
// Must run inside withUser().
export async function syncBookFromReal(user: Address) {
  const book = await getBook();
  const split = await getFundSplit(user);
  if (!(split.totalUsd > 0)) return book.allocation;

  const pct = (usd: number) => round1((usd / split.totalUsd) * 100);
  const allocation = { ...book.allocation, directional: 0 };

  if (split.hubUsd > 0) {
    const real = await getRealPositions();
    allocation.lending = pct(real.lendingUsd);
    allocation.hlp = pct(real.hlpUsd);
    allocation.carry = pct(real.carryUsd);
  } else {
    allocation.lending = 0;
    allocation.hlp = 0;
    allocation.carry = 0;
  }

  try {
    const h = await getHoldings(user);
    allocation.stocks = pct(h.heldUsd);
    allocation.robinhood = pct(h.rotatedUsd);
  } catch {
    // keep the stored stock numbers if Robinhood Chain cannot be read
  }

  await saveBook({ ...book, totalUsd: split.totalUsd, allocation });
  return allocation;
}