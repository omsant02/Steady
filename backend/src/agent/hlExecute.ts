import { parseUnits } from "viem";
import {
  CARRY_COIN,
  closeCarry,
  getCarryHealth,
  getCarryPair,
  hlpDeposit,
  lendSupply,
  lendWithdraw,
  openCarry,
} from "../hyperliquid/hl.js";
import { getRealPositions, type RealPositions } from "../hyperliquid/positions.js";
import { deployToCoreChecked, deployedOnCoreUsd } from "../chain/hubFlow.js";
import type { Allocation } from "./guardrails.js";
import type { ActionRecord } from "./state.js";

// Hyperliquid minimums.
const MIN_LEND_USD = 1;
const MIN_HLP_USD = 5; // "Vault deposits must be at least $5"
const MIN_CARRY_USD = 11; // minimum order value is $10; keep a margin for both legs

const NO_ROOM = "not enough hub money on HyperCore (deploy cap or funds)";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const cents = (n: number) => Math.floor(n * 100) / 100;
const floorTo = (n: number, decimals: number) => {
  const f = 10 ** decimals;
  return Math.floor(n * f) / f;
};

async function step(
  actions: ActionRecord[],
  name: string,
  args: unknown,
  fn: () => Promise<unknown>,
) {
  try {
    actions.push({ name, args, result: await fn(), simulated: false });
  } catch (e) {
    actions.push({ name, args, result: null, simulated: false, error: msg(e) });
  }
}

const skip = (actions: ActionRecord[], name: string, args: unknown, reason: string) =>
  actions.push({ name, args, result: `skipped: ${reason}`, simulated: false });

// Runs the Hyperliquid part of an approved allocation.
// Strategies can only spend hub money: the budget ("room") is what the hub deployed to
// HyperCore minus what the strategies already hold. The operator's own funds are never used.
export async function executeHyperliquid(
  current: Allocation,
  target: Allocation,
  totalUsd: number,
): Promise<ActionRecord[]> {
  const actions: ActionRecord[] = [];
  const delta = (s: keyof Allocation) => ((target[s] - current[s]) / 100) * totalUsd;

  const lendDelta = delta("lending");
  const hlpDelta = delta("hlp");
  const opensCarry = current.carry <= 0 && target.carry > 0;
  const closesCarry = current.carry > 0 && target.carry <= 0;
  const carryWanted = opensCarry ? (target.carry / 100) * totalUsd : 0;

  // 1) Release money first: lending withdrawals and closing carry.
  if (lendDelta <= -MIN_LEND_USD) {
    const amt = cents(-lendDelta).toFixed(2);
    await step(actions, "lend_withdraw", { usd: amt }, () => lendWithdraw(amt));
  }
  if (closesCarry) {
    try {
      const { carrySize } = await getRealPositions();
      const args = { coin: CARRY_COIN, size: String(carrySize) };
      if (carrySize === 0) skip(actions, "close_carry", args, "no open carry position");
      else await step(actions, "close_carry", args, () => closeCarry(String(carrySize)));
    } catch (e) {
      actions.push({ name: "close_carry", args: {}, result: null, simulated: false, error: msg(e) });
    }
  }

  // 2) Work out the budget and move money from the hub to HyperCore if it is short.
  const wantLend = Math.max(lendDelta, 0);
  const wantHlp = Math.max(hlpDelta, 0);
  const needed = wantLend + wantHlp + carryWanted;
  if (needed <= 0) return actions;

  let room = 0;
  let pos: RealPositions | null = null;
  try {
    pos = await getRealPositions();
    const idle = Math.max(0, (await deployedOnCoreUsd()) - pos.investedUsd);
    const shortfall = needed - idle;
    if (shortfall > 0) {
      const args = { usd: shortfall.toFixed(2) };
      try {
        const d = await deployToCoreChecked(parseUnits(shortfall.toFixed(6), 6));
        actions.push({ name: "deploy_to_core", args, result: d, simulated: false });
      } catch (e) {
        actions.push({ name: "deploy_to_core", args, result: null, simulated: false, error: msg(e) });
      }
    }
    room = Math.max(0, (await deployedOnCoreUsd()) - pos.investedUsd);
  } catch (e) {
    actions.push({ name: "check_hub_funds", args: {}, result: null, simulated: false, error: msg(e) });
  }

  // Takes up to `want` from the budget; returns 0 if less than `min` is available.
  const take = (want: number, min: number) => {
    const amt = cents(Math.min(want, room));
    if (amt < min) return 0;
    room -= amt;
    return amt;
  };

  // 3) Lending
  if (wantLend > 0) {
    const amt = take(wantLend, MIN_LEND_USD);
    if (amt === 0) {
      skip(actions, "lend_supply", { usd: wantLend.toFixed(2) }, wantLend < MIN_LEND_USD ? "below $1 minimum" : NO_ROOM);
    } else {
      await step(actions, "lend_supply", { usd: amt.toFixed(2) }, () => lendSupply(amt.toFixed(2)));
    }
  }

  // 4) Carry: opens on the transition only (no resizing)
  if (opensCarry) {
    try {
      if (pos && pos.strayToken > 0.001 && pos.carrySize === 0) {
        skip(actions, "check_unhedged_spot", { coin: CARRY_COIN, held: pos.strayToken }, "spot held on HyperCore without a matching short");
      }
      const health = await getCarryHealth();
      if (!health.ok) {
        skip(actions, "open_carry", { coin: CARRY_COIN }, health.reason ?? "carry market not usable");
      } else {
        const pair = await getCarryPair();
        const decimals = Math.min(pair.spotSzDecimals, pair.perpSzDecimals);
        const usd = cents(Math.min(carryWanted, room));
        const size = floorTo(usd / health.spotAsk!, decimals);
        const notional = size * Math.min(health.spotAsk!, health.perpMark!);
        const args = { coin: CARRY_COIN, size: size.toFixed(decimals), usd: usd.toFixed(2) };
        if (size <= 0 || notional < MIN_CARRY_USD) {
          skip(actions, "open_carry", args, room < carryWanted ? NO_ROOM : "below minimum order size");
        } else {
          room -= size * health.spotAsk!;
          await step(actions, "open_carry", args, () => openCarry(size.toFixed(decimals)));
        }
      }
    } catch (e) {
      actions.push({ name: "open_carry", args: {}, result: null, simulated: false, error: msg(e) });
    }
  }

  // 5) HLP: only grows, 4-day lock after each deposit
  if (wantHlp > 0) {
    const amt = take(wantHlp, MIN_HLP_USD);
    if (amt === 0) {
      skip(actions, "hlp_deposit", { usd: wantHlp.toFixed(2) }, wantHlp < MIN_HLP_USD ? "below $5 minimum" : NO_ROOM);
    } else {
      await step(actions, "hlp_deposit", { usd: amt }, () => hlpDeposit(amt));
    }
  }

  return actions;
}