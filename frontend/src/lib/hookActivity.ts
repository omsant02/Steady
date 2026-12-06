import type { Decision, DecisionAction } from "@/lib/api";

export type HookEventKind = "sell" | "buyback" | "oracle" | "park" | "unpark" | "wait";

export type HookEvent = {
  id: string;
  time: string;
  kind: HookEventKind;
  title: string;
  detail: string;
  hash: string | null;
  failed: boolean;
};

type ActionWithError = DecisionAction & { error?: string };

const HASH = /^0x[0-9a-fA-F]{64}$/;

function hashOf(result: unknown): string | null {
  if (typeof result === "string") return HASH.test(result) ? result : null;
  if (result && typeof result === "object" && "hash" in result) {
    const h = (result as { hash?: unknown }).hash;
    return typeof h === "string" && HASH.test(h) ? h : null;
  }
  return null;
}

function num(args: Record<string, unknown> | undefined, key: string): number | null {
  const v = args?.[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function str(args: Record<string, unknown> | undefined, key: string): string {
  const v = args?.[key];
  return typeof v === "string" ? v : "stock";
}

const fix = (n: number | null, digits: number) => (n === null ? "?" : n.toFixed(digits));

function toEvent(a: ActionWithError, time: string, id: string): HookEvent | null {
  const args = a.args;
  const symbol = str(args, "symbol");
  const failed = Boolean(a.error);
  const hash = failed ? null : hashOf(a.result);
  const base = { id, time, hash, failed };
  const blocked = failed ? `Blocked: ${a.error}` : "";

  switch (a.name) {
    case "rh_sell":
      return {
        ...base,
        kind: "sell",
        title: `Sold ${fix(num(args, "units"), 3)} ${symbol} for about ${fix(num(args, "expectedUsdg"), 2)} USDG`,
        detail: failed ? blocked : `Pool price $${fix(num(args, "poolPriceUsd"), 2)}`,
      };
    case "rh_buyback": {
      if (typeof a.result === "string" && !hash && !failed) {
        return {
          ...base,
          kind: "wait",
          title: `Buy-back on hold for ${symbol}`,
          detail: a.result,
        };
      }
      return {
        ...base,
        kind: "buyback",
        title: `Bought back ${fix(num(args, "unitsRestored"), 3)} ${symbol} with ${fix(num(args, "usdgSpent"), 2)} USDG`,
        detail: failed ? blocked : `Pool price $${fix(num(args, "poolPriceUsd"), 2)}`,
      };
    }
    case "oracle_anchor":
      return {
        ...base,
        kind: "oracle",
        title: `Oracle anchored to the pool at $${fix(num(args, "poolPriceUsd"), 2)}`,
        detail: failed ? blocked : "Keeps the next swap inside the 3% guard",
      };
    case "rh_park":
      return {
        ...base,
        kind: "park",
        title: `Parked ${fix(num(args, "usdg"), 2)} USDG on Morpho`,
        detail: failed ? blocked : "Earns the lending rate while it waits",
      };
    case "rh_unpark":
      return {
        ...base,
        kind: "unpark",
        title: `Took ${fix(num(args, "usdg"), 2)} USDG back from Morpho`,
        detail: failed ? blocked : "Ready to buy the stock back",
      };
    default:
      return null;
  }
}

/** Latest Robinhood Chain actions from the decision log, newest first. */
export function hookEvents(decisions: Decision[], limit = 8): HookEvent[] {
  const out: HookEvent[] = [];
  for (const d of decisions) {
    const actions = d.actions ?? [];
    for (let i = actions.length - 1; i >= 0; i--) {
      const e = toEvent(actions[i] as ActionWithError, d.time, `${d.time}-${i}`);
      if (e) out.push(e);
    }
  }
  return out.slice(0, limit);
}