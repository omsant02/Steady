import type { Decision } from "@/lib/api";

export type HookTotals = { swappedUsd: number; parkedUsd: number };

type Action = Decision["actions"][number] & { error?: string };

/**
 * What this wallet's own decision log says went through the Uniswap hook.
 * swappedUsd: USDG received from successful sells.
 * parkedUsd: that, minus USDG spent on buy-backs.
 */
export function hookTotals(decisions: Decision[]): HookTotals {
  let swappedUsd = 0;
  let boughtBackUsd = 0;
  for (const d of decisions) {
    for (const a of (d.actions ?? []) as Action[]) {
      if (a.error) continue;
      const sold = a.args?.expectedUsdg;
      const spent = a.args?.usdgSpent;
      if (a.name === "rh_sell" && typeof sold === "number") swappedUsd += sold;
      if (a.name === "rh_buyback" && typeof spent === "number") boughtBackUsd += spent;
    }
  }
  return { swappedUsd, parkedUsd: Math.max(0, swappedUsd - boughtBackUsd) };
}