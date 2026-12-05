import { parseAbi, type Address } from "viem";
import {
  HUB,
  hubAbi,
  hubPublic,
  hubWalletClient,
  hubWrite,
  getHubPosition,
} from "./vault.js";
import { getHubLiquidity } from "./hubState.js";
import { operatorEvmUsdc } from "./hubFlow.js";
import { getCoreUsdc, sendUsdcCoreToEvm } from "../hyperliquid/bridge.js";
import { getAccountValueUsd } from "../hyperliquid/accountValue.js";
import { loadSettlement, saveSettlement } from "./settlementState.js";

const MIN_SETTLE_USD = 0.005;
const KEEP_ON_CORE_USD = 1;

const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function pollUntil(label: string, check: () => Promise<boolean>, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) return;
    await sleep(3_000);
  }
  throw new Error(`timed out waiting for ${label}`);
}

type Rec = { index: number; remaining: bigint; since: number };

// The user's deposit records on the hub side. Checked against hubPrincipal so a wrong
// side number can never credit Robinhood-side records.
async function hubSideDeposits(user: Address): Promise<Rec[]> {
  const [views, pos] = await Promise.all([
    hubPublic.readContract({
      address: HUB,
      abi: hubAbi,
      functionName: "getDeposits",
      args: [user],
    }) as Promise<any[]>,
    getHubPosition(user),
  ]);
  for (const side of [0, 1]) {
    const recs = views
      .map((v, index) => ({
        index,
        side: Number(v.rec.side),
        remaining: v.rec.remaining as bigint,
        since: Number(v.rec.timestamp),
      }))
      .filter((r) => r.side === side);
    const sum = recs.reduce((a, r) => a + r.remaining, 0n);
    if (sum === pos.hubPrincipal)
      return recs.map(({ index, remaining, since }) => ({ index, remaining, since }));
  }
  throw new Error("could not tell which deposit records are on the hub side");
}

// Splits total6 by weight. The rounding remainder goes to the heaviest record.
function splitByWeight(total6: bigint, weights: bigint[]): bigint[] {
  const sum = weights.reduce((a, w) => a + w, 0n);
  const out = weights.map((w) => (sum === 0n ? 0n : (total6 * w) / sum));
  const given = out.reduce((a, x) => a + x, 0n);
  let heaviest = 0;
  weights.forEach((w, i) => {
    if (w > weights[heaviest]) heaviest = i;
  });
  if (out.length > 0) out[heaviest] += total6 - given;
  return out;
}

async function measure() {
  const [val, liq, st] = await Promise.all([
    getAccountValueUsd(),
    getHubLiquidity(),
    loadSettlement(),
  ]);
  const deployedUsd = Number(liq.deployed) / 1e6;
  const profitUsd =
    st.baselineUsd === null ? null : val.totalUsd - st.baselineUsd - deployedUsd;
  return { st, val, deployedUsd, profitUsd };
}

// Marks the current account value as "no profit yet". Everything above it counts as hub profit.
export async function calibrate(force = false) {
  const { st, val, deployedUsd } = await measure();
  if (st.baselineUsd !== null && !force)
    throw new Error("already calibrated; pass force to recalibrate");
  st.baselineUsd = val.totalUsd - deployedUsd;
  st.lastSettleMs = Date.now();
  await saveSettlement(st);
  return { baselineUsd: st.baselineUsd, accountValueUsd: val.totalUsd, deployedUsd };
}

export async function getYieldStatus() {
  const { st, val, deployedUsd, profitUsd } = await measure();
  return {
    calibrated: st.baselineUsd !== null,
    accountValueUsd: val.totalUsd,
    deployedUsd,
    baselineUsd: st.baselineUsd,
    unsettledProfitUsd: profitUsd,
    totalSettledUsd: st.totalSettledUsd,
    lastSettleMs: st.lastSettleMs,
    history: st.history.slice(-10),
  };
}

// Pays measured profit to the hub's depositors. override is for testing the pipeline only.
export async function settleYield(
  user: Address,
  opts: { dryRun?: boolean; overrideUsd?: number } = {},
) {
  const { st, val, deployedUsd, profitUsd } = await measure();
  if (st.baselineUsd === null) return { status: "not calibrated" };

  const profit = opts.overrideUsd ?? profitUsd ?? 0;
  const info = {
    accountValueUsd: val.totalUsd,
    baselineUsd: st.baselineUsd,
    deployedUsd,
    profitUsd: profit,
    testOverride: opts.overrideUsd !== undefined,
  };
  if (profit < MIN_SETTLE_USD) return { status: "nothing to settle", ...info };

  const liquid = (await getCoreUsdc()) - KEEP_ON_CORE_USD;
  const payUsd = Math.floor(Math.min(profit, liquid) * 1e4) / 1e4;
  if (payUsd < MIN_SETTLE_USD) return { status: "not enough liquid USDC on Core", ...info };

  const recs = await hubSideDeposits(user);
  const nowSec = Math.floor(Date.now() / 1000);
  const fromSec = Math.floor(st.lastSettleMs / 1000);
  const weights = recs.map((r) => {
    const secs = nowSec - Math.max(r.since, fromSec);
    return secs > 0 ? r.remaining * BigInt(secs) : 0n;
  });
  if (weights.every((w) => w === 0n)) return { status: "no hub deposits to credit", ...info };

  const amount6 = BigInt(Math.round(payUsd * 1e4)) * 100n;
  const credits = splitByWeight(amount6, weights);
  const plan = recs
    .map((r, i) => ({ index: r.index, usd: Number(credits[i]) / 1e6 }))
    .filter((c) => c.usd > 0);
  if (opts.dryRun) return { status: "dry run", payUsd, credits: plan, ...info };

  // Core -> operator on HyperEVM -> hub reserve -> credit each deposit record.
  const evmBefore = await operatorEvmUsdc();
  await sendUsdcCoreToEvm(payUsd.toFixed(4));
  await pollUntil("USDC to arrive on HyperEVM", async () => (await operatorEvmUsdc()) >= evmBefore + amount6);

  const asset = (await hubPublic.readContract({
    address: HUB,
    abi: hubAbi,
    functionName: "asset",
  })) as Address;
  const approveHash = await hubWalletClient.writeContract({
    address: asset,
    abi: erc20Abi,
    functionName: "approve",
    args: [HUB, amount6],
  });
  await hubPublic.waitForTransactionReceipt({ hash: approveHash });
  const funded = await hubWrite("fundYield", [amount6]);

  const credited: { index: number; usd: number; hash: string }[] = [];
  for (let i = 0; i < recs.length; i++) {
    if (credits[i] <= 0n) continue;
    const r = await hubWrite("updateYield", [user, BigInt(recs[i].index), credits[i]]);
    credited.push({ index: recs[i].index, usd: Number(credits[i]) / 1e6, hash: r.hash });
  }

  st.lastSettleMs = Date.now();
  st.totalSettledUsd += payUsd;
  st.history.push({ time: new Date().toISOString(), usd: payUsd });
  await saveSettlement(st);
  return { status: "settled", payUsd, fundHash: funded.hash, credited, ...info };
}