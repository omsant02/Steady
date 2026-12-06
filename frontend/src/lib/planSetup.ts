import type { Mode, Tier } from "@/lib/api";
import { calcPlan } from "@/lib/plan";

/** What the wallet is asked to set up on the hub after a deposit. */
export type DepositPlan = {
  mode: Mode;
  tier: Tier;
  goalDateSec?: number; // goals only: end of the goal month, unix seconds
  monthlyUsd?: number; // goals only: monthly auto-invest, 0 = none
  months?: number; // goals only: how many monthly investments are expected
};

type PlanInput = {
  mode: Mode;
  tier: Tier;
  targetUsd?: number;
  goalMonth?: string;
  monthlyUsd?: number;
};

function parseMonth(month: string): [number, number] {
  const [y, m] = month.split("-").map(Number);
  return [y, m];
}

/** The goal date on-chain is the end of the goal month. */
export function goalEndSec(month: string): number {
  const [y, m] = parseMonth(month);
  return Math.floor(Date.UTC(y, m, 1) / 1000);
}

/** Monthly investments from now to the end of the goal month. */
export function monthsLeft(month: string, now = new Date()): number {
  const [y, m] = parseMonth(month);
  const n = (y - now.getUTCFullYear()) * 12 + (m - 1 - now.getUTCMonth()) + 1;
  return Math.max(1, n);
}

/**
 * Savings has no goal. Goals gets a goal date and a monthly auto-invest. The monthly amount is
 * the one agreed in chat; if the agent gave none, it is worked out from what is still missing.
 */
export function buildPlan(
  a: PlanInput,
  amountUsd: number,
  alreadyInUsd: number,
): DepositPlan {
  if (a.mode === "savings") return { mode: "savings", tier: a.tier };
  if (!a.goalMonth || !(a.targetUsd && a.targetUsd > 0)) {
    throw new Error("A goal needs a target and a month");
  }
  const months = monthsLeft(a.goalMonth);
  const remaining = Math.max(a.targetUsd - alreadyInUsd - amountUsd, 0);
  const monthlyUsd =
    a.monthlyUsd && a.monthlyUsd > 0
      ? a.monthlyUsd
      : remaining > 0
        ? calcPlan(remaining, months, a.tier).pmt
        : 0;
  return {
    mode: "goals",
    tier: a.tier,
    goalDateSec: goalEndSec(a.goalMonth),
    monthlyUsd,
    months,
  };
}