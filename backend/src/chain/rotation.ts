import { promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseAbi, type Address } from "viem";
import {
  RH_MORPHO,
  RH_USDG,
  account,
  getRhRotation,
  getRhSurplus,
  rhBuyBackStock,
  rhCreditYield,
  rhParkUsdg,
  rhPublic,
  rhRecognizeYield,
  rhSellToUsdg,
  rhUnparkUsdg,
  rhWalletClient,
} from "./vault.js";
import { fromUnits, getAllTokenMeta, getHoldings, toUnits, type StockHolding } from "./robinhood.js";
import { ensureOracle } from "./oracle.js";
import { getPoolState, poolPriceUsd, quoteExactIn } from "./pool.js";
import { getRhLedger, saveRhLedger, type ActionRecord, type RhLedger } from "../agent/state.js";

const usdgAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);
const morphoAbi = parseAbi(["function totalAssets() view returns (uint256)"]);

const MIN_TRADE_USD = 0.5; // ignore rotations smaller than this
// The pool is shallow and the hook allows at most 3% pool-vs-oracle deviation and 50 USDG per
// buy, so every swap is cut into chunks of at most this many USDG.
const CHUNK_USD = Math.min(Number(process.env.RH_CHUNK_USDG ?? 40), 45);
const CHUNK_RAW = BigInt(Math.floor(CHUNK_USD * 1e6));
const SELL_SLIPPAGE_PCT = 1n; // revert a sale if USDG out is >1% below the pool quote
const BUY_MARGIN_BPS = 5n; // ask for 0.05% less stock than quoted
const REENTRY_MARGIN_BPS = 50n; // only buy back if the quote beats the sold amount by 0.5%
const YEAR_MS = 365 * 24 * 3_600_000;
const MAX_ACCRUAL_MS = 7 * 24 * 3_600_000;
const MIN_ACCRUAL_6 = 1_000n; // 0.001 USDG; smaller amounts keep accumulating
const ACCRUAL_FILE = fileURLToPath(new URL("../../data/rh-accrual.json", import.meta.url));

const FRACTION_SCALE = 1_000_000n;
const scale = (units: bigint, fraction: number) =>
  fraction >= 1 ? units : (units * BigInt(Math.floor(fraction * 1_000_000))) / FRACTION_SCALE;

const errText = (e: unknown) => (e instanceof Error ? e.message.slice(0, 160) : String(e));

async function step(
  actions: ActionRecord[],
  name: string,
  args: unknown,
  fn: () => Promise<unknown>,
): Promise<boolean> {
  try {
    const result = await fn();
    actions.push({ name, args, result, simulated: false });
    return true;
  } catch (e) {
    actions.push({ name, args, result: null, simulated: false, error: errText(e) });
    return false;
  }
}

// Make sure the oracle is fresh and close to the pool before a guarded swap.
async function anchorOracle(token: Address, actions: ActionRecord[]) {
  const o = await ensureOracle(token);
  if (o.pushed) actions.push({ name: "oracle_anchor", args: { poolPriceUsd: o.poolPriceUsd }, result: o, simulated: false });
}

async function parkIdle(h: StockHolding, actions: ActionRecord[]) {
  const { usdgIdle } = await getRhRotation(h.token);
  if (usdgIdle >= 1_000n) {
    await step(actions, "rh_park", { symbol: h.symbol, usdg: Number(usdgIdle) / 1e6 }, () =>
      rhParkUsdg(h.token, usdgIdle),
    );
  }
}

// ───────────── sell stock (in chunks), park the USDG ─────────────

async function sellAndPark(h: StockHolding, units: bigint, ledger: RhLedger, actions: ActionRecord[]) {
  let left = units;
  while (left > 0n) {
    await anchorOracle(h.token, actions);
    const pool = await getPoolState(h.token);
    const price = poolPriceUsd(pool, h.decimals);
    const chunk = toUnits(CHUNK_USD / price, h.decimals);
    const u = chunk > 0n && left > chunk ? chunk : left;

    const expected = quoteExactIn(pool, true, u);
    const minOut = (expected * (100n - SELL_SLIPPAGE_PCT)) / 100n;
    const args = {
      symbol: h.symbol,
      units: fromUnits(u, h.decimals),
      poolPriceUsd: Math.round(price * 100) / 100,
      expectedUsdg: Number(expected) / 1e6,
    };

    const sold = await step(actions, "rh_sell", args, () => rhSellToUsdg(h.token, u, minOut));
    if (!sold) break;
    ledger.rotated[h.token] = (BigInt(ledger.rotated[h.token] ?? "0") + u).toString();
    await saveRhLedger(ledger);
    left -= u;
  }
  await parkIdle(h, actions);
}

// ───────────── take the USDG out, buy the stock back (in chunks) ─────────────

async function unwind(h: StockHolding, fraction: number, ledger: RhLedger, actions: ActionRecord[]) {
  const rot = await getRhRotation(h.token);
  const restore = scale(h.rotatedUnits, fraction);
  if (restore === 0n) return;

  const sharesToUnpark = scale(rot.parkedShares, fraction);
  const unparkedUsdg =
    rot.parkedShares > 0n ? (rot.parkedAssets * sharesToUnpark) / rot.parkedShares : 0n;
  const estimatedUsdg = rot.usdgIdle + unparkedUsdg;

  // The vault only accepts a buy-back that returns at least as many units as were sold.
  const wouldGet = quoteExactIn(await getPoolState(h.token), false, estimatedUsdg);
  if (wouldGet * 10_000n < restore * (10_000n + REENTRY_MARGIN_BPS)) {
    actions.push({
      name: "rh_buyback",
      args: { symbol: h.symbol },
      result: `waiting: buying ${h.symbol} back now would not return more units than were sold`,
      simulated: false,
    });
    return;
  }

  if (sharesToUnpark > 0n) {
    const ok = await step(
      actions,
      "rh_unpark",
      { symbol: h.symbol, usdg: Number(unparkedUsdg) / 1e6 },
      () => rhUnparkUsdg(h.token, sharesToUnpark),
    );
    if (!ok) return;
  }

  let idleLeft = (await getRhRotation(h.token)).usdgIdle;
  let restored = 0n;
  while (restored < restore && idleLeft > 0n) {
    await anchorOracle(h.token, actions);
    const pool = await getPoolState(h.token);
    const spend = idleLeft > CHUNK_RAW ? CHUNK_RAW : idleLeft;
    const expected = quoteExactIn(pool, false, spend);
    const quoted = (expected * (10_000n - BUY_MARGIN_BPS)) / 10_000n;
    const want = quoted < restore - restored ? quoted : restore - restored;
    if (want === 0n) break;

    const ok = await step(
      actions,
      "rh_buyback",
      {
        symbol: h.symbol,
        usdgSpent: Number(spend) / 1e6,
        unitsRestored: fromUnits(want, h.decimals),
        poolPriceUsd: Math.round(poolPriceUsd(pool, h.decimals) * 100) / 100,
      },
      () => rhBuyBackStock(h.token, spend, want),
    );
    if (!ok) break;
    restored += want;
    idleLeft -= spend;
    ledger.rotated[h.token] = (BigInt(ledger.rotated[h.token] ?? "0") - want).toString();
    await saveRhLedger(ledger);
  }
  await parkIdle(h, actions);
}

// Move the user's rotated amount (stock sold into USDG and lent on Morpho) to the target.
export async function rotateToTarget(user: Address, targetRotatedUsd: number): Promise<ActionRecord[]> {
  const actions: ActionRecord[] = [];
  const { holdings, heldUsd, rotatedUsd } = await getHoldings(user);
  const diff = targetRotatedUsd - rotatedUsd;
  if (Math.abs(diff) < MIN_TRADE_USD) return actions;

  const ledger = await getRhLedger();

  if (diff > 0) {
    if (heldUsd <= 0) return actions;
    const fraction = Math.min(1, diff / heldUsd);
    for (const h of holdings) {
      if (h.heldUnits === 0n || h.priceUsd === null) continue;
      const units = scale(h.heldUnits, fraction);
      if (units === 0n || fromUnits(units, h.decimals) * h.priceUsd < MIN_TRADE_USD) continue;
      await sellAndPark(h, units, ledger, actions);
    }
  } else {
    if (rotatedUsd <= 0) return actions;
    const fraction = Math.min(1, -diff / rotatedUsd);
    for (const h of holdings) {
      if (h.rotatedUnits === 0n || h.priceUsd === null) continue;
      await unwind(h, fraction, ledger, actions);
    }
  }
  return actions;
}

// Per-stock rotation: rotatePct[SYMBOL] is the percent of that holding that should sit in USDG.
// Stocks missing from the map are left as they are.
export async function rotateBySymbol(
  user: Address,
  rotatePct: Record<string, number>,
): Promise<ActionRecord[]> {
  const actions: ActionRecord[] = [];
  const { holdings } = await getHoldings(user);
  const ledger = await getRhLedger();

  for (const h of holdings) {
    const pct = rotatePct[h.symbol.toUpperCase()];
    if (pct === undefined || h.units === 0n || h.priceUsd === null) continue;

    const desired = scale(h.units, Math.min(100, Math.max(0, pct)) / 100);
    if (desired > h.rotatedUnits) {
      const wanted = desired - h.rotatedUnits;
      const units = wanted > h.heldUnits ? h.heldUnits : wanted;
      if (units > 0n && fromUnits(units, h.decimals) * h.priceUsd >= MIN_TRADE_USD) {
        await sellAndPark(h, units, ledger, actions);
      }
    } else if (desired < h.rotatedUnits) {
      const back = h.rotatedUnits - desired;
      if (fromUnits(back, h.decimals) * h.priceUsd >= MIN_TRADE_USD) {
        await unwind(h, Number(back) / Number(h.rotatedUnits), ledger, actions);
      }
    }
  }
  return actions;
}

// ───────────── Morpho yield (mock vault, real rate) ─────────────

async function readLastAccrual(): Promise<number | null> {
  try {
    return Number(JSON.parse(await fs.readFile(ACCRUAL_FILE, "utf8")).lastAt);
  } catch {
    return null;
  }
}

async function writeLastAccrual(at: number) {
  await fs.mkdir(fileURLToPath(new URL("../../data/", import.meta.url)), { recursive: true });
  await fs.writeFile(ACCRUAL_FILE, JSON.stringify({ lastAt: at }));
}

// The mock Morpho vault earns nothing by itself. Send it USDG at the real Morpho vault APY,
// sized to the time since the last accrual, so the share price rises like the real one.
export async function accrueMorphoYield(apyPct: number | null): Promise<ActionRecord | null> {
  if (apyPct === null || apyPct <= 0) return null;
  const now = Date.now();
  const last = await readLastAccrual();
  if (last === null) {
    await writeLastAccrual(now);
    return null;
  }

  const assets = (await rhPublic.readContract({
    address: RH_MORPHO,
    abi: morphoAbi,
    functionName: "totalAssets",
  })) as bigint;
  if (assets === 0n) {
    await writeLastAccrual(now);
    return null;
  }

  const elapsed = Math.min(now - last, MAX_ACCRUAL_MS);
  const amount6 = BigInt(Math.floor(Number(assets) * (apyPct / 100) * (elapsed / YEAR_MS)));
  if (amount6 < MIN_ACCRUAL_6) return null;

  const args = { apyPct, usdg: Number(amount6) / 1e6, elapsedHours: Math.round(elapsed / 36_000) / 100 };
  try {
    const bal = (await rhPublic.readContract({
      address: RH_USDG,
      abi: usdgAbi,
      functionName: "balanceOf",
      args: [account.address],
    })) as bigint;
    if (bal < amount6) throw new Error("operator wallet has too little USDG to fund yield");

    const hash = await rhWalletClient.writeContract({
      address: RH_USDG,
      abi: usdgAbi,
      functionName: "transfer",
      args: [RH_MORPHO, amount6],
    });
    const receipt = await rhPublic.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("accrual transfer reverted");
    await writeLastAccrual(now);
    return { name: "rh_accrue", args, result: hash, simulated: false };
  } catch (e) {
    return { name: "rh_accrue", args, result: null, simulated: false, error: errText(e) };
  }
}

// ───────────── gains become the user's yield ─────────────

// Surplus stock (cheaper re-entry plus Morpho yield) is recognised and credited to the user,
// who can then claim it from the vault. The demo assumes one active depositor per token.
export async function creditSurplusYield(user: Address): Promise<ActionRecord[]> {
  const actions: ActionRecord[] = [];
  for (const m of await getAllTokenMeta()) {
    const surplus = await getRhSurplus(m.token);
    if (surplus === 0n) continue;
    const args = { symbol: m.symbol, units: fromUnits(surplus, m.decimals) };
    const ok = await step(actions, "rh_recognize_yield", args, () => rhRecognizeYield(m.token, surplus));
    if (ok) await step(actions, "rh_credit_yield", args, () => rhCreditYield(user, m.token, surplus));
  }
  return actions;
}
