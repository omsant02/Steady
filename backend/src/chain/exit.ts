import type { Address } from "viem";
import { getHubPosition } from "./vault.js";
import { getHubLiquidity } from "./hubState.js";
import { recallFromCore } from "./hubFlow.js";
import { getCoreUsdc } from "../hyperliquid/bridge.js";
import { closeCarry, lendWithdraw } from "../hyperliquid/hl.js";
import { getRealPositions } from "../hyperliquid/positions.js";

const MIN_STEP_USD = 0.01;
const KEEP_LENDING_USD = 1; // Hyperliquid refuses to leave less than $1 supplied

const toUsd = (v: bigint) => Number(v) / 1e6;
const to6 = (usd: number) => BigInt(Math.floor(usd * 1e6));
const floor2 = (n: number) => Math.floor(n * 100) / 100;
const round2 = (n: number) => Math.round(n * 100) / 100;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type ExitAction = {
  name: string;
  usd?: number;
  result?: unknown;
  error?: string;
};

// The user's hub principal, and how much of it can leave the hub right now.
async function snapshot(user: Address) {
  const [pos, liq] = await Promise.all([getHubPosition(user), getHubLiquidity()]);
  const principalUsd = toUsd(pos.hubPrincipal);
  return {
    principalUsd,
    availableUsd: Math.min(principalUsd, toUsd(liq.withdrawable)),
    deployedUsd: toUsd(liq.deployed),
  };
}

// Brings enough USDC back to the hub for a withdrawal. The user still signs the withdrawal
// in their wallet; this only frees the money. Order: hub money idle on HyperCore, then lending,
// then closing carry. HLP is never touched (4-day lock), so it shows up as a shortfall.
export async function prepareExit(user: Address, amountUsd?: number) {
  const before = await snapshot(user);
  const wanted = Math.min(amountUsd ?? before.principalUsd, before.principalUsd);
  const real = await getRealPositions();
  const actions: ExitAction[] = [];

  let need = wanted - before.availableUsd;
  let recallUsd = 0;

  if (need > MIN_STEP_USD) {
    const idle = Math.max(0, before.deployedUsd - real.investedUsd);
    const use = Math.min(need, idle);
    recallUsd += use;
    need -= use;
  }

  if (need > MIN_STEP_USD && real.lendingUsd - KEEP_LENDING_USD > MIN_STEP_USD) {
    const take = floor2(Math.min(need, real.lendingUsd - KEEP_LENDING_USD));
    if (take >= MIN_STEP_USD) {
      try {
        const result = await lendWithdraw(take.toFixed(2));
        actions.push({ name: "lend_withdraw", usd: take, result });
        recallUsd += take;
        need -= take;
      } catch (e) {
        actions.push({ name: "lend_withdraw", usd: take, error: errMsg(e) });
      }
    }
  }

  if (need > MIN_STEP_USD && real.carrySize > 0) {
    try {
      const coreBefore = await getCoreUsdc();
      const result = await closeCarry(String(real.carrySize));
      const freed = Math.max(0, (await getCoreUsdc()) - coreBefore);
      actions.push({ name: "close_carry", usd: round2(freed), result });
      const use = Math.min(need, freed);
      recallUsd += use;
      need -= use;
    } catch (e) {
      actions.push({ name: "close_carry", error: errMsg(e) });
    }
  }

  if (recallUsd >= MIN_STEP_USD) {
    const usd = floor2(recallUsd);
    try {
      const result = await recallFromCore(to6(usd));
      actions.push({ name: "recall_to_hub", usd, result });
    } catch (e) {
      actions.push({ name: "recall_to_hub", usd, error: errMsg(e) });
    }
  }

  const after = await snapshot(user);
  return {
    requestedUsd: round2(wanted),
    availableNowUsd: round2(after.availableUsd),
    shortfallUsd: round2(Math.max(0, wanted - after.availableUsd)),
    hlpUsd: round2(real.hlpUsd),
    hlpLockedUntil:
      real.hlpLockedUntilMs > Date.now()
        ? new Date(real.hlpLockedUntilMs).toISOString()
        : null,
    actions,
  };
}